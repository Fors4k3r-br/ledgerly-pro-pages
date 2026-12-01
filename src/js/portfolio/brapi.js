// Integração com a API brapi.dev para configuração de token, controle de cota/intervalo e atualização de cotações online.

import { db, isAppExited } from '../core/state.js';
import { refreshAllViews, registerQuotesSyncHandler } from '../core/events.js';
import { getSetting, persistSQLiteToIndexedDB, setSetting, setSettingsBatch, upsertAssetMetadata } from '../core/database.js';
import { getConsolidatedPositions, updateQuotesLabel } from './positions.js';
import { ledgerlyModal, showToast } from '../ui/navigation.js';

// =========================================================================
// 7. INTEGRAÇÃO DE COTAÇÕES ONLINE (BRAPI.DEV) + CONTROLE DE REQUISIÇÕES
// =========================================================================
const DEFAULT_MONTHLY_LIMIT = 15000;
const DAYS_IN_MONTH_DIVISOR = 30;
const MIN_INTERVAL_MINUTES = 30; // a brapi.dev renova cotações a cada 30 min
const B3_OPEN_HOUR = 10;
const B3_CLOSE_HOUR = 18;
const B3_CLOSE_READY_HOUR = 18;
const B3_CLOSE_READY_MINUTE = 35; // 18h00 + 30 min de atraso da brapi.dev + 5 min de margem
const B3_CLOSE_READY_MIN_OF_DAY = B3_CLOSE_READY_HOUR * 60 + B3_CLOSE_READY_MINUTE;
const B3_TRADING_MINUTES = (B3_CLOSE_HOUR - B3_OPEN_HOUR) * 60; // 480 min (10h às 18h)
const B3_WEEKDAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
const FALLBACK_COOLDOWN_MS = 30000; // trava mínima (30 s) quando não há token/intervalo calculado
const REQUEST_PACING_MS = 350; // pausa curta entre ativos para evitar 429 por velocidade
const MAX_RETRIES_PER_TICKER = 2; // até 2 repetições extras para erros transitórios (429/500/503)
const MAX_AUTO_RETRY_WAIT_MS = 15000; // teto de espera automática (15 s) para não travar a interface
const RATE_LIMIT_FALLBACK_BASE_MS = 2000; // espera padrão para 429 sem header Retry-After (2 s → 4 s)
const SERVER_ERROR_RETRY_DELAY_MS = 1500; // espera para HTTP 500 (1,5 s → 3 s)
const UNAVAILABLE_BACKOFF_BASE_MS = 1000; // backoff crescente para HTTP 503 (1 s → 2,5 s)

function pauseMs(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

let isBrapiSyncing = false;
let allowNextTokenTest = false;
let brapiCooldownTimer = null;
let preferQueryTokenFallback = false;

function getB3TimeParts(date = new Date()) {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
    const parts = Object.fromEntries(fmt.formatToParts(date).map(p => [p.type, p.value]));
    const year = Number(parts.year) || date.getUTCFullYear();
    const month = Number(parts.month) || (date.getUTCMonth() + 1);
    const day = Number(parts.day) || date.getUTCDate();
    const hour = (Number(parts.hour) || 0) % 24;
    const minute = Number(parts.minute) || 0;
    const dayKey = `${parts.year}-${parts.month}-${parts.day}`;
    const monthKey = `${parts.year}-${parts.month}`;
    return { year, month, day, dayKey, monthKey, weekday: parts.weekday, hour, minute };
  } catch (_) {
    const y = date.getFullYear();
    const mNum = date.getMonth() + 1;
    const dNum = date.getDate();
    const m = String(mNum).padStart(2, '0');
    const d = String(dNum).padStart(2, '0');
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return {
      year: y,
      month: mNum,
      day: dNum,
      dayKey: `${y}-${m}-${d}`,
      monthKey: `${y}-${m}`,
      weekday: names[date.getDay()],
      hour: date.getHours(),
      minute: date.getMinutes()
    };
  }
}

// Retorna o YYYY-MM-DD (horário de Brasília) do último pregão cujo fechamento definitivo
// já foi consolidado pela brapi.dev (a partir das 18h35 de cada dia útil).
function getLastCompletedB3CloseDayKey(nowParts) {
  const minOfDay = nowParts.hour * 60 + nowParts.minute;
  let deltaDays = 0;
  if (nowParts.weekday === 'Sat') {
    deltaDays = 1;
  } else if (nowParts.weekday === 'Sun') {
    deltaDays = 2;
  } else if (minOfDay < B3_CLOSE_READY_MIN_OF_DAY) {
    deltaDays = nowParts.weekday === 'Mon' ? 3 : 1;
  }
  const ref = new Date(Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day));
  ref.setUTCDate(ref.getUTCDate() - deltaDays);
  const y = ref.getUTCFullYear();
  const m = String(ref.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ref.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hasCapturedLatestB3Close(lastSyncMs, nowParts) {
  if (!Number.isFinite(lastSyncMs)) return false;
  const closeDayKey = getLastCompletedB3CloseDayKey(nowParts);
  const lastParts = getB3TimeParts(new Date(lastSyncMs));
  if (lastParts.dayKey > closeDayKey) return true;
  if (lastParts.dayKey < closeDayKey) return false;
  return (lastParts.hour * 60 + lastParts.minute) >= B3_CLOSE_READY_MIN_OF_DAY;
}

function getLatestRecordedSyncMs(explicitIso = null) {
  if (explicitIso !== null) {
    return explicitIso ? Date.parse(explicitIso) : NaN;
  }
  const syncMs = Date.parse(getSetting('brapi_last_sync_iso') || '');
  const attemptMs = Date.parse(getSetting('brapi_last_attempt_iso') || '');
  if (Number.isFinite(syncMs) && Number.isFinite(attemptMs)) return Math.max(syncMs, attemptMs);
  return Number.isFinite(syncMs) ? syncMs : attemptMs;
}

export function isB3TradingHours(date = new Date()) {
  const t = getB3TimeParts(date);
  return B3_WEEKDAYS.has(t.weekday) && t.hour >= B3_OPEN_HOUR && t.hour < B3_CLOSE_HOUR;
}

function parsePositiveInt(val, fallback = 0) {
  const n = Math.floor(Number(val));
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function formatIntBR(n) {
  return (Number(n) || 0).toLocaleString('pt-BR');
}

function formatIntervalLabel(intervalMinutes, reqPerAssetDay, assetCount) {
  if (assetCount <= 0) return 'Sem ativos';
  if (reqPerAssetDay <= 0 || !intervalMinutes) return 'Limite insuficiente';
  if (reqPerAssetDay === 1) return '1x por pregão';
  if (intervalMinutes < 60) return `a cada ${intervalMinutes} min`;
  const h = Math.floor(intervalMinutes / 60);
  const m = intervalMinutes % 60;
  return m > 0 ? `a cada ${h}h ${m}min` : `a cada ${h}h`;
}

// Calcula o plano completo de cotas e intervalo a partir das configurações salvas (ou valores em edição na tela).
export function computeBrapiQuotaPlan(overrides = {}) {
  const token = overrides.token !== undefined ? String(overrides.token || '').trim() : (getSetting('brapi_token') || '').trim();
  const hasToken = Boolean(token);
  const rawMode = overrides.mode !== undefined ? overrides.mode : (getSetting('brapi_control_mode') || 'auto');
  const mode = rawMode === 'manual' ? 'manual' : 'auto';

  const savedMonthly = parsePositiveInt(getSetting('brapi_monthly_limit'), DEFAULT_MONTHLY_LIMIT);
  const monthlyLimit = overrides.monthlyLimit !== undefined
    ? parsePositiveInt(overrides.monthlyLimit, 0)
    : savedMonthly;

  const autoDailyLimit = monthlyLimit > 0 ? Math.floor(monthlyLimit / DAYS_IN_MONTH_DIVISOR) : 0;
  const savedManualDaily = parsePositiveInt(getSetting('brapi_daily_limit'), Math.max(1, autoDailyLimit));
  const rawDailyLimit = mode === 'auto'
    ? autoDailyLimit
    : (overrides.dailyLimit !== undefined ? parsePositiveInt(overrides.dailyLimit, 0) : savedManualDaily);

  // No modo manual, o teto efetivo respeita também o limite mensal configurado (quando informado).
  const effectiveDailyLimit = monthlyLimit > 0 ? Math.min(rawDailyLimit, monthlyLimit) : rawDailyLimit;

  const assetCount = overrides.assetCount !== undefined
    ? Math.max(0, Math.floor(Number(overrides.assetCount) || 0))
    : (db ? getConsolidatedPositions().filter(p => p.qtdAtual > 0).length : 0);

  const reqPerAssetDay = assetCount > 0 && effectiveDailyLimit > 0
    ? Math.floor(effectiveDailyLimit / assetCount)
    : 0;

  const minIntervalEnabled = overrides.minIntervalEnabled !== undefined
    ? Boolean(overrides.minIntervalEnabled)
    : (getSetting('brapi_min_interval_30m') !== '0');

  let intervalMinutes = null;
  if (assetCount > 0 && reqPerAssetDay > 0) {
    const floorMinutes = minIntervalEnabled ? MIN_INTERVAL_MINUTES : 1;
    intervalMinutes = reqPerAssetDay === 1
      ? B3_TRADING_MINUTES
      : Math.max(floorMinutes, Math.ceil(B3_TRADING_MINUTES / reqPerAssetDay));
  }

  const nowParts = getB3TimeParts(overrides.now instanceof Date ? overrides.now : new Date());
  const dailyUsed = getSetting('brapi_usage_day') === nowParts.dayKey
    ? Math.max(0, Math.floor(Number(getSetting('brapi_usage_day_count')) || 0))
    : 0;
  const monthlyUsed = getSetting('brapi_usage_month') === nowParts.monthKey
    ? Math.max(0, Math.floor(Number(getSetting('brapi_usage_month_count')) || 0))
    : 0;

  const apiExhaustedMonth = getSetting('brapi_api_exhausted_month') || '';
  const apiMonthlyExhausted = hasToken && apiExhaustedMonth === nowParts.monthKey;
  const apiExhaustedMsg = apiMonthlyExhausted ? (getSetting('brapi_api_exhausted_msg') || '') : '';

  return {
    hasToken,
    mode,
    monthlyLimit,
    autoDailyLimit,
    dailyLimit: rawDailyLimit,
    effectiveDailyLimit,
    assetCount,
    reqPerAssetDay,
    intervalMinutes,
    minIntervalEnabled,
    dailyUsed,
    monthlyUsed,
    dailyRemaining: Math.max(0, effectiveDailyLimit - dailyUsed),
    monthlyRemaining: Math.max(0, monthlyLimit - monthlyUsed),
    apiMonthlyExhausted,
    apiExhaustedMsg,
    dayKey: nowParts.dayKey,
    monthKey: nowParts.monthKey
  };
}

// Avalia se uma atualização automática ao abrir o app pode ser executada agora,
// respeitando limite mensal, limite diário, intervalo mínimo de 30 min no pregão da B3
// e consulta única de fechamento somente após a consolidação da brapi.dev (18h35).
export function evaluateAutoSyncEligibility(plan, tickersCount, now = new Date(), lastSyncIso = null) {
  if (!plan.hasToken) return { allowed: false, reason: 'no_token' };
  if (plan.apiMonthlyExhausted) return { allowed: false, reason: 'api_monthly_exhausted' };
  if (tickersCount <= 0) return { allowed: false, reason: 'no_assets' };
  if (plan.monthlyLimit > 0 && plan.monthlyUsed + tickersCount > plan.monthlyLimit) {
    return { allowed: false, reason: 'monthly_limit' };
  }
  if (plan.effectiveDailyLimit <= 0 || plan.dailyUsed + tickersCount > plan.effectiveDailyLimit) {
    return { allowed: false, reason: 'daily_limit' };
  }

  const nowParts = getB3TimeParts(now);
  const inTradingHours = B3_WEEKDAYS.has(nowParts.weekday) && nowParts.hour >= B3_OPEN_HOUR && nowParts.hour < B3_CLOSE_HOUR;
  const lastCheckMs = getLatestRecordedSyncMs(lastSyncIso);

  if (inTradingHours) {
    if (Number.isFinite(lastCheckMs) && plan.intervalMinutes > 0) {
      const elapsedMin = (now.getTime() - lastCheckMs) / 60000;
      if (elapsedMin >= 0 && elapsedMin < plan.intervalMinutes) {
        return {
          allowed: false,
          reason: 'interval',
          waitMinutes: Math.max(1, Math.ceil(plan.intervalMinutes - elapsedMin))
        };
      }
    }
    return { allowed: true, reason: 'trading_hours' };
  }

  // Pregão fechado (antes das 10h, entre 18h–18h35, após 18h35 ou fim de semana):
  // Só libera 1 consulta de fechamento se o fechamento consolidado do último pregão (18h35)
  // ainda não tiver sido salvo — evitando gastar cota em fins de semana, segunda < 10h ou às 18h05.
  if (hasCapturedLatestB3Close(lastCheckMs, nowParts)) {
    return { allowed: false, reason: 'market_closed' };
  }

  return { allowed: true, reason: 'after_hours_closing' };
}

export function formatBrapiCooldown(remainingMs, detailed = true) {
  const totalSec = Math.max(1, Math.ceil((Number(remainingMs) || 0) / 1000));
  if (totalSec < 60) return `${totalSec} s`;
  if (totalSec < 3600) {
    const mins = detailed ? Math.floor(totalSec / 60) : Math.ceil(totalSec / 60);
    const secs = totalSec % 60;
    return detailed && secs > 0 ? `${mins} min ${secs} s` : `${mins} min`;
  }
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.ceil((totalSec % 3600) / 60);
  if (mins >= 60) return `${hours + 1}h`;
  return mins > 0 ? `${hours}h ${mins}min` : `${hours}h`;
}

// Calcula a trava persistente entre atualizações usando brapi_last_sync_iso salvo no SQLite
// e o intervalo do Controle de Requisições (plan.intervalMinutes), sobrevivendo a fechar/reabrir o app.
export function getBrapiSyncCooldownStatus(plan, now = new Date(), lastSyncIso = null) {
  const usesPlanInterval = Boolean(plan && plan.hasToken && plan.intervalMinutes > 0);
  const cooldownMs = usesPlanInterval ? plan.intervalMinutes * 60000 : FALLBACK_COOLDOWN_MS;
  const lastSyncMs = getLatestRecordedSyncMs(lastSyncIso);

  if (!Number.isFinite(lastSyncMs)) {
    return { locked: false, remainingMs: 0, cooldownMs, usesPlanInterval };
  }

  const elapsedMs = now.getTime() - lastSyncMs;
  if (elapsedMs < 0 || elapsedMs >= cooldownMs) {
    return { locked: false, remainingMs: 0, cooldownMs, usesPlanInterval };
  }

  // Para intervalo diário (1x por pregão = 480 min), libera ao virar o dia na B3 se a cota de hoje estiver intacta.
  if (usesPlanInterval && plan.intervalMinutes >= B3_TRADING_MINUTES && plan.dailyUsed === 0) {
    const nowParts = getB3TimeParts(now);
    const lastParts = getB3TimeParts(new Date(lastSyncMs));
    if (lastParts.dayKey !== nowParts.dayKey) {
      return { locked: false, remainingMs: 0, cooldownMs, usesPlanInterval };
    }
  }

  return {
    locked: true,
    remainingMs: cooldownMs - elapsedMs,
    cooldownMs,
    usesPlanInterval
  };
}

function updateBrapiCooldownSubLabel(planOverride = null) {
  if (brapiCooldownTimer) {
    clearTimeout(brapiCooldownTimer);
    brapiCooldownTimer = null;
  }
  const subEl = document.getElementById('brapiSyncSubLabel');
  if (!subEl || isAppExited || !db) return;

  if (isBrapiSyncing) {
    subEl.textContent = 'Atualizando cotações…';
    return;
  }

  const plan = planOverride || computeBrapiQuotaPlan();
  const status = getBrapiSyncCooldownStatus(plan);
  if (!status.locked) {
    subEl.textContent = 'Toque para atualizar';
    return;
  }

  subEl.textContent = `Próxima atualização em ${formatBrapiCooldown(status.remainingMs, false)}`;
  const nextTickMs = status.remainingMs <= 60000
    ? Math.min(status.remainingMs, 5000) + 50
    : ((status.remainingMs % 60000) || 60000) + 50;
  brapiCooldownTimer = setTimeout(() => {
    brapiCooldownTimer = null;
    if (isAppExited || !db) return;
    try { updateBrapiCooldownSubLabel(); } catch (_) {}
  }, nextTickMs);
}

function normalizeErrorText(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function parseRetryAfterSeconds(headerValue, payload = null, nowMs = Date.now()) {
  const candidates = [
    headerValue,
    payload && payload.retryAfter,
    payload && payload.retry_after
  ];
  for (const raw of candidates) {
    if (raw === null || raw === undefined) continue;
    const str = String(raw).trim();
    if (!str) continue;
    if (/^\d+(?:\.\d+)?$/.test(str)) {
      const secs = Math.ceil(Number(str));
      if (Number.isFinite(secs) && secs > 0) return secs;
      continue;
    }
    const targetMs = Date.parse(str);
    if (Number.isFinite(targetMs)) {
      const secs = Math.ceil((targetMs - nowMs) / 1000);
      if (secs > 0) return secs;
    }
  }
  return null;
}

export function classifyBrapiApiError(status, payload, retryAfterHeader = null) {
  const code = (payload && payload.code !== undefined && payload.code !== null)
    ? String(payload.code).trim()
    : '';
  const rawMsg = (payload && (payload.message || payload.errorMessage || (typeof payload.error === 'string' ? payload.error : ''))) || '';
  const norm = normalizeErrorText(`${code} ${rawMsg}`);
  const retryAfterSec = parseRetryAfterSeconds(retryAfterHeader, payload);

  const mentionsMonthlyQuota = /(limite\s*mensal|cota\s*mensal|monthly[\s_-]*(request|quota|limit)|requests?\s*(per|\/)\s*month|requisic[a-z]*\s*(por|\/)\s*mes|quota[\s_-]*(mensal|exceeded|reached|exhausted)|limite\s*de\s*requisic[a-z]*\s*(mensal|do\s*(seu\s*)?plano)|excedeu\s*(o\s*)?(seu\s*)?limite\s*(mensal|do\s*plano)|atingiu\s*(o\s*)?(seu\s*)?limite\s*(mensal|do\s*plano)|plan[\s_-]*(request[\s_-]*)?limit[\s_-]*(exceeded|reached))/.test(norm);
  const mentionsAuthError = /(token|unauthorized|nao\s*autorizado|chave\s*(invalida|obrigatoria)|api[\s_-]*key|invalid[\s_-]*key|missing[\s_-]*token|auth[\s_-]*(error|failed|invalid))/.test(norm);

  if (status === 402 || ((status >= 400 || (payload && payload.error === true)) && mentionsMonthlyQuota)) {
    return {
      kind: 'monthly_limit',
      status,
      code,
      retryAfterSec,
      message: rawMsg || 'A API brapi.dev informou que o limite mensal de requisições foi atingido.'
    };
  }
  // HTTP 429 sem indicação explícita de cota mensal é tratado como limite temporário de velocidade/simultaneidade.
  if (status === 429) {
    return {
      kind: 'rate_limit_temp',
      status,
      code,
      retryAfterSec,
      message: rawMsg || 'Limite temporário de requisições da API (HTTP 429). Aguarde antes de repetir.'
    };
  }
  if (status === 401 || (status === 403 && mentionsAuthError)) {
    return {
      kind: 'auth_error',
      status,
      code,
      retryAfterSec: null,
      message: rawMsg || `Token ausente, inválido ou não autorizado (HTTP ${status}).`
    };
  }
  if (status === 403) {
    return {
      kind: 'plan_restricted',
      status,
      code,
      retryAfterSec: null,
      message: rawMsg || 'Seu plano na brapi.dev não libera este ativo/recurso (HTTP 403).'
    };
  }
  if (status === 400) {
    return {
      kind: 'bad_request',
      status,
      code,
      retryAfterSec: null,
      message: rawMsg || 'Parâmetros inválidos ou regra do plano excedida (HTTP 400).'
    };
  }
  if (status === 404) {
    return {
      kind: 'not_found',
      status,
      code,
      retryAfterSec: null,
      message: rawMsg || 'Ativo ou rota não encontrado na brapi.dev (HTTP 404).'
    };
  }
  if (status === 503) {
    return {
      kind: 'service_unavailable',
      status,
      code,
      retryAfterSec,
      message: rawMsg || 'Serviço ou dado temporariamente indisponível na brapi.dev (HTTP 503).'
    };
  }
  if (status >= 500) {
    return {
      kind: 'server_error',
      status,
      code,
      retryAfterSec,
      message: rawMsg || `Falha interna da brapi.dev ao processar a chamada (HTTP ${status}).`
    };
  }
  return {
    kind: 'other',
    status,
    code,
    retryAfterSec,
    message: rawMsg || `HTTP ${status}`
  };
}

async function fetchBrapiQuote(ticker, token) {
  const baseUrl = `https://brapi.dev/api/quote/${encodeURIComponent(ticker)}`;
  if (!token) {
    return await fetch(baseUrl);
  }
  if (preferQueryTokenFallback) {
    return await fetch(`${baseUrl}?token=${encodeURIComponent(token)}`);
  }
  try {
    return await fetch(baseUrl, {
      headers: { Authorization: `Bearer ${token}` }
    });
  } catch (err) {
    // Fallback defensivo caso algum ambiente/proxy bloqueie o preflight CORS do header Authorization.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw err;
    console.warn(`brapi.dev: falha no preflight do header Authorization em ${ticker}; tentando fallback por parâmetro.`, err);
    const resp = await fetch(`${baseUrl}?token=${encodeURIComponent(token)}`);
    preferQueryTokenFallback = true;
    return resp;
  }
}

function formatErrorCodeSuffix(code) {
  return code ? ` [${code}]` : '';
}

function formatTickerListShort(tickers) {
  if (!tickers.length) return '';
  return tickers.length > 3
    ? `${tickers.slice(0, 3).join(', ')} e +${tickers.length - 3}`
    : tickers.join(', ');
}

function summarizeFailedTickers(failedTickers) {
  const groups = {
    plan_restricted: [],
    not_found: [],
    bad_request: [],
    transient_5xx: [],
    other: []
  };
  const codes = new Set();

  for (const item of failedTickers) {
    if (item.code) codes.add(item.code);
    if (item.kind === 'plan_restricted') groups.plan_restricted.push(item.ticker);
    else if (item.kind === 'not_found') groups.not_found.push(item.ticker);
    else if (item.kind === 'bad_request') groups.bad_request.push(item.ticker);
    else if (item.kind === 'server_error' || item.kind === 'service_unavailable') groups.transient_5xx.push(item.ticker);
    else groups.other.push(item.ticker);
  }

  const parts = [];
  if (groups.plan_restricted.length) parts.push(`plano não libera (403): ${formatTickerListShort(groups.plan_restricted)}`);
  if (groups.not_found.length) parts.push(`não encontrado (404): ${formatTickerListShort(groups.not_found)}`);
  if (groups.bad_request.length) parts.push(`parâmetro/regra inválido (400): ${formatTickerListShort(groups.bad_request)}`);
  if (groups.transient_5xx.length) parts.push(`instabilidade na API (500/503): ${formatTickerListShort(groups.transient_5xx)}`);
  if (groups.other.length) parts.push(`sem cotação: ${formatTickerListShort(groups.other)}`);

  const codeNote = codes.size > 0 ? ` [${Array.from(codes).slice(0, 3).join(', ')}]` : '';
  return `${parts.join(' · ')}${codeNote}`;
}

function renderBrapiQuotaUI(overrides = {}) {
  const plan = computeBrapiQuotaPlan(overrides);

  const fieldsWrap = document.getElementById('brapiQuotaFields');
  const lockedHint = document.getElementById('brapiQuotaLockedHint');
  const statusPill = document.getElementById('brapiQuotaStatusPill');
  const modeAuto = document.getElementById('brapiModeAuto');
  const modeManual = document.getElementById('brapiModeManual');
  const modeAutoCard = document.getElementById('brapiModeAutoCard');
  const modeManualCard = document.getElementById('brapiModeManualCard');
  const monthlyInput = document.getElementById('brapiMonthlyLimitInput');
  const dailyInput = document.getElementById('brapiDailyLimitInput');
  const dailyTag = document.getElementById('brapiDailyLimitTag');
  const saveBtn = document.getElementById('btnSaveBrapiQuota');

  const sumAssets = document.getElementById('brapiSummaryAssets');
  const sumPerAsset = document.getElementById('brapiSummaryPerAsset');
  const sumInterval = document.getElementById('brapiSummaryInterval');
  const sumUsage = document.getElementById('brapiSummaryUsage');
  const ruleHint = document.getElementById('brapiQuotaRuleHint');
  const exhaustedAlert = document.getElementById('brapiExhaustedAlert');
  const exhaustedAlertText = document.getElementById('brapiExhaustedAlertText');

  if (fieldsWrap) fieldsWrap.classList.toggle('opacity-60', !plan.hasToken);
  if (lockedHint) lockedHint.classList.toggle('hidden', plan.hasToken);

  if (statusPill) {
    if (!plan.hasToken) {
      statusPill.textContent = 'Bloqueado';
      statusPill.className = 'text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-400';
    } else if (plan.apiMonthlyExhausted) {
      statusPill.textContent = 'Cota mensal esgotada';
      statusPill.className = 'text-[10px] font-mono px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30';
    } else {
      statusPill.textContent = plan.mode === 'auto' ? 'Automático' : 'Manual';
      statusPill.className = 'text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30';
    }
  }

  if (exhaustedAlert) {
    exhaustedAlert.classList.toggle('hidden', !plan.apiMonthlyExhausted);
    if (plan.apiMonthlyExhausted && exhaustedAlertText) {
      exhaustedAlertText.textContent = plan.apiExhaustedMsg
        ? `${plan.apiExhaustedMsg} As atualizações automáticas ficam pausadas até a virada do mês (ou até você salvar um novo token).`
        : 'As atualizações automáticas foram pausadas até a virada do mês (ou até você salvar um novo token).';
    }
  }

  if (modeAuto) {
    modeAuto.checked = plan.mode === 'auto';
    modeAuto.disabled = !plan.hasToken;
  }
  if (modeManual) {
    modeManual.checked = plan.mode === 'manual';
    modeManual.disabled = !plan.hasToken;
  }

  const activeCardCls = 'flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-emerald-500 bg-emerald-500/15 text-emerald-300 text-xs font-bold cursor-pointer transition';
  const idleCardCls = 'flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-800 bg-slate-950 text-slate-300 text-xs font-semibold cursor-pointer transition';
  if (modeAutoCard) modeAutoCard.className = plan.mode === 'auto' ? activeCardCls : idleCardCls;
  if (modeManualCard) modeManualCard.className = plan.mode === 'manual' ? activeCardCls : idleCardCls;

  if (monthlyInput) {
    monthlyInput.disabled = !plan.hasToken;
    if (overrides.monthlyLimit === undefined) {
      monthlyInput.value = String(plan.monthlyLimit);
    }
  }
  if (dailyInput) {
    dailyInput.disabled = !plan.hasToken;
    dailyInput.readOnly = plan.mode === 'auto';
    if (plan.mode === 'auto') {
      dailyInput.value = String(plan.autoDailyLimit);
    } else if (overrides.dailyLimit === undefined) {
      dailyInput.value = String(plan.dailyLimit);
    }
  }
  if (dailyTag) {
    dailyTag.textContent = plan.mode === 'auto' ? 'Mensal ÷ 30 (auto)' : 'Editável (manual)';
    dailyTag.className = plan.mode === 'auto'
      ? 'text-[10px] font-mono text-emerald-400'
      : 'text-[10px] font-mono text-indigo-300';
  }
  if (saveBtn) saveBtn.disabled = !plan.hasToken;

  if (sumAssets) {
    sumAssets.textContent = `${plan.assetCount} ${plan.assetCount === 1 ? 'ativo' : 'ativos'}`;
  }
  if (sumPerAsset) {
    sumPerAsset.textContent = plan.assetCount > 0 ? `${formatIntBR(plan.reqPerAssetDay)}x` : '—';
    sumPerAsset.className = plan.assetCount > 0 && plan.reqPerAssetDay === 0
      ? 'font-mono text-amber-300'
      : 'font-mono text-emerald-400';
  }
  if (sumInterval) {
    sumInterval.textContent = formatIntervalLabel(plan.intervalMinutes, plan.reqPerAssetDay, plan.assetCount);
    sumInterval.className = plan.assetCount > 0 && plan.reqPerAssetDay === 0
      ? 'font-mono text-amber-300'
      : 'font-mono text-indigo-300';
  }
  if (sumUsage) {
    sumUsage.textContent = `${formatIntBR(plan.dailyUsed)} / ${formatIntBR(plan.effectiveDailyLimit)} · ${formatIntBR(plan.monthlyUsed)} / ${formatIntBR(plan.monthlyLimit)}`;
  }

  if (ruleHint) {
    if (plan.hasToken && plan.assetCount > 0 && plan.reqPerAssetDay === 0) {
      ruleHint.textContent = `O limite diário (${formatIntBR(plan.effectiveDailyLimit)} req.) é menor que a quantidade de ativos (${plan.assetCount}). Aumente o limite para liberar atualizações automáticas.`;
      ruleHint.className = 'text-[11px] text-amber-300 leading-relaxed pt-2 border-t border-slate-800/80';
    } else if (plan.hasToken && plan.mode === 'manual' && plan.monthlyLimit > 0 && plan.dailyLimit > plan.monthlyLimit) {
      ruleHint.textContent = `O limite diário informado (${formatIntBR(plan.dailyLimit)}) excede o limite mensal (${formatIntBR(plan.monthlyLimit)}); o controle respeitará o teto mensal.`;
      ruleHint.className = 'text-[11px] text-amber-300 leading-relaxed pt-2 border-t border-slate-800/80';
    } else {
      ruleHint.textContent = plan.minIntervalEnabled
        ? 'Intervalo mínimo de 30 min no pregão da B3 (10h–18h, seg–sex), acompanhando a renovação da brapi.dev. Após as 18h35, faz 1 consulta de fechamento se ainda não estiver salva.'
        : 'Intervalo calculado livremente no pregão da B3 (10h–18h, seg–sex) sem o piso de 30 min. Após as 18h35, faz 1 consulta de fechamento se ainda não estiver salva.';
      ruleHint.className = 'text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-800/80';
    }
  }

  updateBrapiCooldownSubLabel(plan);
}

export function renderApiStatus() {
  const b = document.getElementById('apiBrapiBadge');
  const hasToken = Boolean(getSetting('brapi_token'));
  if (b) {
    const plan = computeBrapiQuotaPlan();
    if (!hasToken) {
      b.textContent = 'Não configurado';
      b.className = 'inline-block mt-3 text-[11px] font-mono px-2.5 py-1 rounded-full border bg-slate-800 text-slate-400 border-slate-700';
    } else if (plan.apiMonthlyExhausted) {
      b.textContent = 'Limite mensal atingido';
      b.className = 'inline-block mt-3 text-[11px] font-mono px-2.5 py-1 rounded-full border bg-rose-500/15 text-rose-300 border-rose-500/30';
    } else {
      b.textContent = 'Configurado';
      b.className = 'inline-block mt-3 text-[11px] font-mono px-2.5 py-1 rounded-full border bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    }
  }
  renderBrapiQuotaUI();
}

export function loadBrapiSettingsToUI() {
  const token = getSetting('brapi_token') || '';
  const autoSync = getSetting('brapi_auto_sync') === '1';

  const input = document.getElementById('brapiTokenInput');
  if (input) input.value = token;

  const toggle = document.getElementById('brapiAutoSyncToggle');
  if (toggle) toggle.checked = autoSync;

  const minIntervalToggle = document.getElementById('brapiMinIntervalToggle');
  if (minIntervalToggle) minIntervalToggle.checked = getSetting('brapi_min_interval_30m') !== '0';

  const badge = document.getElementById('brapiConfigBadge');
  if (badge) {
    if (token) {
      badge.textContent = 'Token Configurado';
      badge.className = 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0';
    } else {
      badge.textContent = 'Sem Token';
      badge.className = 'text-[11px] font-mono px-2.5 py-1 rounded-full bg-slate-800 text-slate-400 shrink-0';
    }
  }

  renderApiStatus();
  updateQuotesLabel();
}

export function toggleBrapiTokenVisibility() {
  const input = document.getElementById('brapiTokenInput');
  if (!input) return;
  input.type = input.type === 'password' ? 'text' : 'password';
}

export async function saveBrapiConfig(event) {
  event.preventDefault();
  const prevToken = (getSetting('brapi_token') || '').trim();
  const token = document.getElementById('brapiTokenInput').value.trim();

  const updates = [['brapi_token', token]];
  // Ao salvar o token pela primeira vez, inicializa os padrões se ainda não existirem.
  if (token) {
    if (!getSetting('brapi_monthly_limit')) updates.push(['brapi_monthly_limit', String(DEFAULT_MONTHLY_LIMIT)]);
    if (!getSetting('brapi_control_mode')) updates.push(['brapi_control_mode', 'auto']);
    if (!getSetting('brapi_daily_limit')) {
      const m = parsePositiveInt(getSetting('brapi_monthly_limit'), DEFAULT_MONTHLY_LIMIT);
      updates.push(['brapi_daily_limit', String(Math.max(1, Math.floor(m / DAYS_IN_MONTH_DIVISOR)))]);
    }
  }
  // Se trocou ou removeu o token, limpa o aviso de limite mensal esgotado do token anterior.
  if (token !== prevToken) {
    updates.push(['brapi_api_exhausted_month', '']);
    updates.push(['brapi_api_exhausted_msg', '']);
    allowNextTokenTest = Boolean(token);
    preferQueryTokenFallback = false;
  }

  await setSettingsBatch(updates);
  loadBrapiSettingsToUI();
  showToast(
    token
      ? 'Chave de API brapi.dev salva! Controle de limites habilitado.'
      : 'Chave da API removida. Controle de limites desabilitado.',
    'success'
  );
}

export async function onBrapiControlModeChange(mode) {
  if (!getSetting('brapi_token')) return;
  const nextMode = mode === 'manual' ? 'manual' : 'auto';
  const monthlyInput = document.getElementById('brapiMonthlyLimitInput');
  const dailyInput = document.getElementById('brapiDailyLimitInput');
  const monthlyVal = parsePositiveInt(monthlyInput?.value, parsePositiveInt(getSetting('brapi_monthly_limit'), DEFAULT_MONTHLY_LIMIT));
  const autoDaily = Math.max(1, Math.floor(monthlyVal / DAYS_IN_MONTH_DIVISOR));
  const manualDaily = parsePositiveInt(dailyInput?.value, autoDaily);

  const updates = [
    ['brapi_control_mode', nextMode],
    ['brapi_monthly_limit', String(monthlyVal)]
  ];
  if (nextMode === 'manual') {
    updates.push(['brapi_daily_limit', String(manualDaily)]);
  }
  await setSettingsBatch(updates);
  renderBrapiQuotaUI();
  showToast(
    nextMode === 'auto'
      ? 'Controle Automático ativado (Limite Diário = Limite Mensal ÷ 30).'
      : 'Controle Manual ativado. Informe o Limite Diário desejado.',
    'info'
  );
}

export function onBrapiQuotaInput() {
  if (!getSetting('brapi_token')) return;
  const modeManual = document.getElementById('brapiModeManual');
  const mode = modeManual && modeManual.checked ? 'manual' : 'auto';
  const monthlyInput = document.getElementById('brapiMonthlyLimitInput');
  const dailyInput = document.getElementById('brapiDailyLimitInput');
  renderBrapiQuotaUI({
    mode,
    monthlyLimit: monthlyInput ? monthlyInput.value : undefined,
    dailyLimit: mode === 'manual' && dailyInput ? dailyInput.value : undefined
  });
}

export async function saveBrapiQuotaConfig(event) {
  event.preventDefault();
  if (!getSetting('brapi_token')) {
    showToast('Salve um token da brapi.dev antes de configurar os limites.', 'info');
    return;
  }

  const modeManual = document.getElementById('brapiModeManual');
  const mode = modeManual && modeManual.checked ? 'manual' : 'auto';
  const monthlyLimit = parsePositiveInt(document.getElementById('brapiMonthlyLimitInput')?.value, 0);
  if (monthlyLimit <= 0) {
    showToast('Informe um Limite Mensal válido (maior que zero).', 'error');
    return;
  }

  const autoDaily = Math.floor(monthlyLimit / DAYS_IN_MONTH_DIVISOR);
  let dailyLimit = autoDaily;
  if (mode === 'manual') {
    dailyLimit = parsePositiveInt(document.getElementById('brapiDailyLimitInput')?.value, 0);
    if (dailyLimit <= 0) {
      showToast('Informe um Limite Diário válido (maior que zero).', 'error');
      return;
    }
  }

  await setSettingsBatch([
    ['brapi_control_mode', mode],
    ['brapi_monthly_limit', String(monthlyLimit)],
    ['brapi_daily_limit', String(dailyLimit)]
  ]);
  renderBrapiQuotaUI();
  showToast('Configurações de controle da brapi.dev salvas!', 'success');
}

export async function toggleBrapiAutoSync(checked) {
  await setSetting('brapi_auto_sync', checked ? '1' : '0');
  showToast(checked ? 'Atualização automática ativada!' : 'Atualização automática desativada.', 'info');
}

export async function toggleBrapiMinInterval(checked) {
  await setSetting('brapi_min_interval_30m', checked ? '1' : '0');
  renderBrapiQuotaUI();
  showToast(
    checked
      ? 'Intervalo mínimo de 30 min ativado.'
      : 'Piso de 30 min desativado; vale o intervalo do Controle de Requisições.',
    'info'
  );
}

export async function testAndSyncBrapiConnection() {
  const inputToken = document.getElementById('brapiTokenInput').value.trim();
  const prevToken = (getSetting('brapi_token') || '').trim();
  let ignoreCooldown = allowNextTokenTest;
  if (inputToken && inputToken !== prevToken) {
    const updates = [['brapi_token', inputToken], ['brapi_api_exhausted_month', ''], ['brapi_api_exhausted_msg', '']];
    if (!getSetting('brapi_monthly_limit')) updates.push(['brapi_monthly_limit', String(DEFAULT_MONTHLY_LIMIT)]);
    if (!getSetting('brapi_control_mode')) updates.push(['brapi_control_mode', 'auto']);
    await setSettingsBatch(updates);
    loadBrapiSettingsToUI();
    ignoreCooldown = true;
  }
  allowNextTokenTest = false;
  await syncAllQuotesFromBrapi(false, true, { ignoreCooldown });
}

async function confirmManualOverrideIfLimited(plan, tickersCount) {
  if (!plan.hasToken) return true;

  const warnings = [];
  if (plan.apiMonthlyExhausted) {
    warnings.push('A API brapi.dev já informou que o limite mensal de requisições foi atingido neste mês.');
  }
  if (plan.monthlyLimit > 0 && plan.monthlyUsed + tickersCount > plan.monthlyLimit) {
    warnings.push(
      `Limite mensal configurado atingido/insuficiente: ${formatIntBR(plan.monthlyUsed)} de ${formatIntBR(plan.monthlyLimit)} req. usadas no mês (esta consulta precisa de ${tickersCount}).`
    );
  }
  if (plan.effectiveDailyLimit > 0 && plan.dailyUsed + tickersCount > plan.effectiveDailyLimit) {
    warnings.push(
      `Limite diário configurado atingido/insuficiente: ${formatIntBR(plan.dailyUsed)} de ${formatIntBR(plan.effectiveDailyLimit)} req. usadas hoje (esta consulta precisa de ${tickersCount}).`
    );
  } else if (plan.effectiveDailyLimit <= 0) {
    warnings.push('O limite diário atual está zerado para a configuração selecionada.');
  }

  if (warnings.length === 0) return true;

  const res = await ledgerlyModal({
    title: 'Limite de requisições atingido',
    message: `${warnings.join('\n\n')}\n\nDeseja consultar a API brapi.dev mesmo assim?`,
    buttons: [
      { label: 'Consultar mesmo assim', value: 'force', primary: true },
      { label: 'Cancelar', value: 'cancel' }
    ]
  });
  return res.value === 'force';
}

function writeUsageCountersToDb(dayKey, dailyCount, monthKey, monthlyCount) {
  db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_usage_day', dayKey]);
  db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_usage_day_count', String(dailyCount)]);
  db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_usage_month', monthKey]);
  db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_usage_month_count', String(monthlyCount)]);
}

export async function syncAllQuotesFromBrapi(silent = false, isTestFromConfig = false, options = {}) {
  if (isAppExited || !db) return;
  if (isBrapiSyncing) {
    if (!silent) showToast('Atualização de cotações já está em andamento.', 'info');
    return;
  }

  const token = (getSetting('brapi_token') || '').trim();
  const positions = getConsolidatedPositions().filter(p => p.qtdAtual > 0);

  const tickersToFetch = positions.length > 0
    ? positions.map(p => p.ticker)
    : (isTestFromConfig ? ['PETR4'] : []);

  if (tickersToFetch.length === 0) {
    if (!silent) {
      showToast('Adicione ativos à carteira antes de sincronizar as cotações.', 'info');
    }
    return;
  }

  const plan = computeBrapiQuotaPlan({ token, assetCount: positions.length });

  if (silent) {
    const check = evaluateAutoSyncEligibility(plan, tickersToFetch.length);
    if (!check.allowed) {
      if (check.reason === 'api_monthly_exhausted') {
        showToast('Limite mensal da API brapi.dev atingido neste mês. Atualização automática pausada.', 'error');
      }
      return;
    }
  } else {
    if (!options.ignoreCooldown) {
      const cooldown = getBrapiSyncCooldownStatus(plan);
      if (cooldown.locked) {
        updateBrapiCooldownSubLabel(plan);
        const waitText = formatBrapiCooldown(cooldown.remainingMs, true);
        const intervalInfo = cooldown.usesPlanInterval
          ? ` (intervalo: ${formatIntervalLabel(plan.intervalMinutes, plan.reqPerAssetDay, plan.assetCount)})`
          : '';
        showToast(`Aguarde ${waitText} para atualizar novamente${intervalInfo}.`, 'info');
        return;
      }
    }
    const proceed = await confirmManualOverrideIfLimited(plan, tickersToFetch.length);
    if (!proceed || isAppExited || !db) return;
  }

  isBrapiSyncing = true;
  const icon = document.getElementById('iconSyncBrapiCarteira');
  const btn = document.getElementById('btnSyncBrapiCarteira');
  if (icon) icon.classList.add('animate-spin');
  if (btn) btn.disabled = true;
  updateBrapiCooldownSubLabel(plan);

  const statusText = document.getElementById('brapiConfigStatusText');
  if (statusText) statusText.textContent = 'Consultando brapi.dev...';

  let updatedCount = 0;
  let requestsConsumed = 0;
  let monthlyLimitHit = null;
  let tempRateLimitError = null;
  let authError = null;
  const failedTickers = [];

  try {
    let abortBatch = false;

    for (let i = 0; i < tickersToFetch.length && !abortBatch; i++) {
      if (isAppExited || !db) return;
      if (i > 0) {
        await pauseMs(REQUEST_PACING_MS);
        if (isAppExited || !db) return;
      }

      const ticker = tickersToFetch[i];
      const cleanTicker = ticker.toUpperCase().trim();

      for (let attempt = 0; attempt <= MAX_RETRIES_PER_TICKER; attempt++) {
        if (isAppExited || !db) return;
        const resp = await fetchBrapiQuote(ticker, token);
        if (isAppExited || !db) return;

        // Toda resposta recebida da brapi.dev entra no contador (mesmo 400/403/404/429/5xx).
        requestsConsumed++;

        const retryAfterHeader = resp.headers ? resp.headers.get('Retry-After') : null;
        const data = await resp.json().catch(() => null);
        if (isAppExited || !db) return;

        if (!resp.ok || (data && data.error === true)) {
          const classified = classifyBrapiApiError(resp.status, data, retryAfterHeader);
          const codeTag = formatErrorCodeSuffix(classified.code);

          if (classified.kind === 'monthly_limit') {
            console.warn(`brapi.dev: limite mensal atingido em ${cleanTicker} (HTTP ${resp.status}${codeTag}):`, classified.message);
            monthlyLimitHit = classified;
            abortBatch = true;
            break;
          }

          if (classified.kind === 'auth_error') {
            console.warn(`brapi.dev: erro de autenticação (HTTP ${resp.status}${codeTag}):`, classified.message);
            authError = classified;
            abortBatch = true;
            break;
          }

          if (classified.kind === 'rate_limit_temp') {
            const waitMs = classified.retryAfterSec
              ? classified.retryAfterSec * 1000
              : RATE_LIMIT_FALLBACK_BASE_MS * Math.pow(2, attempt);
            console.warn(`brapi.dev: HTTP 429${codeTag} em ${cleanTicker} (tentativa ${attempt + 1}/${MAX_RETRIES_PER_TICKER + 1}, espera ${Math.ceil(waitMs / 1000)} s):`, classified.message);
            if (attempt < MAX_RETRIES_PER_TICKER && waitMs <= MAX_AUTO_RETRY_WAIT_MS) {
              if (statusText) statusText.textContent = `Limite temporário (429). Aguardando ${Math.ceil(waitMs / 1000)} s…`;
              await pauseMs(waitMs);
              continue;
            }
            tempRateLimitError = classified;
            abortBatch = true;
            break;
          }

          if (classified.kind === 'server_error') {
            console.warn(`brapi.dev: erro interno HTTP ${resp.status}${codeTag} em ${cleanTicker} (tentativa ${attempt + 1}/${MAX_RETRIES_PER_TICKER + 1}):`, classified.message);
            if (attempt < MAX_RETRIES_PER_TICKER) {
              const delayMs = SERVER_ERROR_RETRY_DELAY_MS * (attempt + 1);
              if (statusText) statusText.textContent = `Erro ${resp.status} em ${cleanTicker}. Tentando novamente…`;
              await pauseMs(delayMs);
              continue;
            }
            failedTickers.push({ ticker: cleanTicker, status: resp.status, kind: classified.kind, code: classified.code, message: classified.message });
            break;
          }

          if (classified.kind === 'service_unavailable') {
            const backoffMs = classified.retryAfterSec
              ? Math.min(MAX_AUTO_RETRY_WAIT_MS, classified.retryAfterSec * 1000)
              : Math.round(UNAVAILABLE_BACKOFF_BASE_MS * Math.pow(2.5, attempt));
            console.warn(`brapi.dev: indisponível HTTP 503${codeTag} em ${cleanTicker} (tentativa ${attempt + 1}/${MAX_RETRIES_PER_TICKER + 1}, backoff ${backoffMs} ms):`, classified.message);
            if (attempt < MAX_RETRIES_PER_TICKER) {
              if (statusText) statusText.textContent = `Serviço indisponível (503) em ${cleanTicker}. Aguardando…`;
              await pauseMs(backoffMs);
              continue;
            }
            failedTickers.push({ ticker: cleanTicker, status: resp.status, kind: classified.kind, code: classified.code, message: classified.message });
            break;
          }

          // Erros definitivos por ativo/chamada (400 bad_request, 403 plan_restricted, 404 not_found, other):
          // não repete com os mesmos parâmetros, registra status/code e segue para o próximo ativo.
          console.warn(`brapi.dev: HTTP ${resp.status}${codeTag} (${classified.kind}) em ${cleanTicker}:`, classified.message);
          failedTickers.push({ ticker: cleanTicker, status: resp.status, kind: classified.kind, code: classified.code, message: classified.message });
          break;
        }

        const result = data?.results?.[0];
        if (result && typeof result.regularMarketPrice === 'number') {
          const quoteTs = new Date().toISOString();
          db.run(
            `INSERT INTO cotacoes_atuais (ticker, preco_atual, atualizado_em)
             VALUES (?, ?, ?)
             ON CONFLICT(ticker) DO UPDATE SET
               preco_atual = excluded.preco_atual,
               atualizado_em = excluded.atualizado_em`,
            [cleanTicker, result.regularMarketPrice, quoteTs]
          );
          upsertAssetMetadata(cleanTicker, null, quoteTs);
          updatedCount++;
        } else {
          failedTickers.push({ ticker: cleanTicker, status: resp.status, kind: 'other', code: '', message: 'Sem preço retornado' });
        }
        break;
      }
    }

    if (isAppExited || !db) return;

    const nextDailyUsed = plan.dailyUsed + requestsConsumed;
    const nextMonthlyUsed = plan.monthlyUsed + requestsConsumed;
    const nowIso = new Date().toISOString();
    const nowStr = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

    if (monthlyLimitHit) {
      const codeTag = formatErrorCodeSuffix(monthlyLimitHit.code);
      const savedMsg = `${monthlyLimitHit.message}${codeTag}`;
      writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_month', plan.monthKey]);
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_msg', savedMsg]);
      if (updatedCount > 0) {
        db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync', nowStr]);
        db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync_iso', nowIso]);
      }
      await persistSQLiteToIndexedDB({ userEdit: false });
      if (isAppExited || !db) return;

      loadBrapiSettingsToUI();
      refreshAllViews();

      if (statusText) {
        statusText.textContent = `Limite mensal da API brapi.dev atingido neste mês${codeTag}.`;
      }
      if (!silent) {
        const partialNote = updatedCount > 0 ? `\n\nForam atualizadas ${updatedCount} cotação(ões) antes do bloqueio.` : '';
        await ledgerlyModal({
          title: 'Limite mensal da brapi.dev atingido',
          message: `A API brapi.dev informou que seu limite mensal de requisições chegou ao fim.\n\nRetorno da API: ${savedMsg}${partialNote}\n\nAs atualizações automáticas ficarão pausadas até a virada do mês (ou até você atualizar o plano/token).`,
          buttons: [{ label: 'Entendi', value: 'ok', primary: true }]
        });
      } else {
        showToast('Limite mensal da API brapi.dev chegou ao fim. Atualizações pausadas até o próximo mês.', 'error');
      }
      return;
    }

    if (authError) {
      const codeTag = formatErrorCodeSuffix(authError.code);
      if (requestsConsumed > 0) {
        writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
        await persistSQLiteToIndexedDB({ userEdit: false });
        if (isAppExited || !db) return;
        loadBrapiSettingsToUI();
      }
      if (statusText) statusText.textContent = `Token ausente ou inválido (HTTP ${authError.status}${codeTag}).`;
      if (!silent) showToast(`Token da brapi.dev ausente ou inválido (HTTP ${authError.status}${codeTag}). Verifique sua chave nas configurações.`, 'error');
      return;
    }

    if (tempRateLimitError) {
      const codeTag = formatErrorCodeSuffix(tempRateLimitError.code);
      const retryNote = tempRateLimitError.retryAfterSec
        ? ` Aguarde ${formatBrapiCooldown(tempRateLimitError.retryAfterSec * 1000, true)} (Retry-After).`
        : ' Aguarde alguns instantes e tente novamente.';
      if (requestsConsumed > 0) {
        writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
        if (updatedCount > 0) {
          db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync', nowStr]);
          db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync_iso', nowIso]);
        }
        await persistSQLiteToIndexedDB({ userEdit: false });
        if (isAppExited || !db) return;
        loadBrapiSettingsToUI();
        refreshAllViews();
      }
      if (statusText) {
        statusText.textContent = updatedCount > 0
          ? `${updatedCount} atualizada(s) antes do limite temporário (429${codeTag}).${retryNote}`
          : `Limite temporário da API (429${codeTag}).${retryNote}`;
      }
      if (!silent) {
        const extra = updatedCount > 0 ? ` (${updatedCount} cotação(ões) já salvas)` : '';
        showToast(`Limite temporário da brapi.dev (429${codeTag}).${retryNote}${extra}`, 'error');
      }
      return;
    }

    writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
    // Registra a tentativa concluída para respeitar o intervalo mesmo se algum/todos os ativos falharem (400/403/404/5xx).
    db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_attempt_iso', nowIso]);

    if (updatedCount > 0) {
      // Se houve cotações atualizadas, limpa qualquer sinalização antiga de cota mensal esgotada.
      if (plan.apiMonthlyExhausted) {
        db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_month', '']);
        db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_msg', '']);
      }
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync', nowStr]);
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync_iso', nowIso]);
    }
    await persistSQLiteToIndexedDB({ userEdit: false });
    if (isAppExited || !db) return;

    loadBrapiSettingsToUI();
    refreshAllViews();

    const detailSummary = summarizeFailedTickers(failedTickers);

    if (updatedCount > 0 && failedTickers.length === 0) {
      if (statusText) statusText.textContent = `Conectado! Última atualização: ${nowStr}`;
      if (!silent) showToast(`${updatedCount} cotação(ões) atualizada(s) via brapi.dev!`, 'success');
    } else if (updatedCount > 0 && failedTickers.length > 0) {
      if (statusText) statusText.textContent = `${updatedCount} atualizada(s) · ${detailSummary}`;
      if (!silent) showToast(`${updatedCount} cotação(ões) atualizada(s). Falhas — ${detailSummary}.`, 'info');
    } else if (failedTickers.length > 0) {
      if (statusText) statusText.textContent = `Nenhum ativo atualizado — ${detailSummary}.`;
      if (!silent) showToast(`Falha na brapi.dev — ${detailSummary}.`, 'error');
    }
  } catch (err) {
    console.error('Erro na API brapi.dev:', err);
    if ((requestsConsumed > 0 || updatedCount > 0) && !isAppExited && db) {
      try {
        writeUsageCountersToDb(plan.dayKey, plan.dailyUsed + requestsConsumed, plan.monthKey, plan.monthlyUsed + requestsConsumed);
        if (updatedCount > 0) {
          const nowStr = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
          db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync', nowStr]);
          db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync_iso', new Date().toISOString()]);
        }
        await persistSQLiteToIndexedDB({ userEdit: false });
        loadBrapiSettingsToUI();
        refreshAllViews();
      } catch (_) {}
    }
    if (statusText) {
      statusText.textContent = 'Falha de rede ao consultar a brapi.dev.';
    }
    if (!silent) {
      showToast('Erro de conexão ao consultar a brapi.dev. Verifique sua internet.', 'error');
    }
  } finally {
    isBrapiSyncing = false;
    const iconEl = document.getElementById('iconSyncBrapiCarteira');
    if (iconEl) iconEl.classList.remove('animate-spin');
    const btnEl = document.getElementById('btnSyncBrapiCarteira');
    if (btnEl) btnEl.disabled = false;
    if (!isAppExited && db) updateBrapiCooldownSubLabel();
  }
}

registerQuotesSyncHandler(() => syncAllQuotesFromBrapi());
