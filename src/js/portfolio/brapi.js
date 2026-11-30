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
const B3_OPEN_HOUR = 10;
const B3_CLOSE_HOUR = 18;
const B3_TRADING_MINUTES = (B3_CLOSE_HOUR - B3_OPEN_HOUR) * 60; // 480 min (10h às 18h)
const B3_WEEKDAYS = new Set(['Mon', 'Tue', 'Wed', 'Thu', 'Fri']);
const FALLBACK_COOLDOWN_MS = 30000; // trava mínima (30 s) quando não há token/intervalo calculado

let isBrapiSyncing = false;
let allowNextTokenTest = false;
let brapiCooldownTimer = null;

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
    const hour = (Number(parts.hour) || 0) % 24;
    const minute = Number(parts.minute) || 0;
    const dayKey = `${parts.year}-${parts.month}-${parts.day}`;
    const monthKey = `${parts.year}-${parts.month}`;
    return { dayKey, monthKey, weekday: parts.weekday, hour, minute };
  } catch (_) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return {
      dayKey: `${y}-${m}-${d}`,
      monthKey: `${y}-${m}`,
      weekday: names[date.getDay()],
      hour: date.getHours(),
      minute: date.getMinutes()
    };
  }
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

  let intervalMinutes = null;
  if (assetCount > 0 && reqPerAssetDay > 0) {
    intervalMinutes = reqPerAssetDay === 1
      ? B3_TRADING_MINUTES
      : Math.max(1, Math.ceil(B3_TRADING_MINUTES / reqPerAssetDay));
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
// respeitando limite mensal, limite diário, intervalo no pregão da B3 e a exceção de fechamento.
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
  const syncIso = lastSyncIso !== null ? lastSyncIso : (getSetting('brapi_last_sync_iso') || '');
  const lastSyncMs = syncIso ? Date.parse(syncIso) : NaN;

  if (inTradingHours) {
    if (Number.isFinite(lastSyncMs) && plan.intervalMinutes > 0) {
      const elapsedMin = (now.getTime() - lastSyncMs) / 60000;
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

  // Pregão fechado (antes das 10h, após 18h ou fim de semana):
  // Se o limite diário ainda não foi utilizado hoje, libera 1 consulta para buscar o preço de fechamento.
  if (plan.dailyUsed === 0) {
    return { allowed: true, reason: 'after_hours_closing' };
  }

  // Se já houve consulta durante o pregão mas ainda há cota diária disponível após as 18h,
  // permite uma última atualização de fechamento se ainda não foi feita depois das 18h de hoje.
  if (B3_WEEKDAYS.has(nowParts.weekday) && nowParts.hour >= B3_CLOSE_HOUR) {
    let alreadyFetchedClose = false;
    if (Number.isFinite(lastSyncMs)) {
      const lastParts = getB3TimeParts(new Date(lastSyncMs));
      alreadyFetchedClose = lastParts.dayKey === nowParts.dayKey && lastParts.hour >= B3_CLOSE_HOUR;
    }
    if (!alreadyFetchedClose) {
      return { allowed: true, reason: 'after_hours_closing' };
    }
  }

  return { allowed: false, reason: 'market_closed' };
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
  const syncIso = lastSyncIso !== null ? lastSyncIso : (getSetting('brapi_last_sync_iso') || '');
  const lastSyncMs = syncIso ? Date.parse(syncIso) : NaN;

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

export function classifyBrapiApiError(status, payload) {
  const rawMsg = (payload && (payload.message || payload.errorMessage || (typeof payload.error === 'string' ? payload.error : ''))) || '';
  const norm = normalizeErrorText(rawMsg);

  const isPerSecondOrMinute = /(por\s*segundo|per\s*second|por\s*minuto|per\s*minute|too\s*fast|muitas\s*requisicoes\s*por)/.test(norm);
  const mentionsMonthlyOrQuota = /(limite\s*(mensal|de\s*requisic|atingido|excedido)|monthly\s*(request|quota|limit)|quota\s*(exceeded|limit|reached)|request\s*limit|plan\s*limit|atingiu\s*o\s*limite|excedeu\s*o\s*limite|cota\s*mensal|upgrade|plano)/.test(norm);

  if (status === 402 || (status === 429 && !isPerSecondOrMinute) || ((status >= 400 || (payload && payload.error === true)) && mentionsMonthlyOrQuota)) {
    return {
      kind: 'monthly_limit',
      message: rawMsg || 'A API brapi.dev informou que o limite mensal de requisições foi atingido.'
    };
  }
  if (status === 429 && isPerSecondOrMinute) {
    return {
      kind: 'rate_limit_temp',
      message: rawMsg || 'Muitas requisições em sequência. Aguarde alguns instantes e tente novamente.'
    };
  }
  return {
    kind: 'other',
    message: rawMsg || `HTTP ${status}`
  };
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
      ruleHint.textContent = 'Intervalo calculado no horário de pregão da B3 (10h–18h, seg–sex). Com pregão fechado, permite 1 consulta se houver limite diário disponível para obter o preço de fechamento.';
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
  let monthlyLimitHitMsg = '';
  let tempRateLimitMsg = '';

  try {
    for (const ticker of tickersToFetch) {
      if (isAppExited || !db) return;
      const url = `https://brapi.dev/api/quote/${encodeURIComponent(ticker)}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
      const resp = await fetch(url);
      if (isAppExited || !db) return;

      const data = await resp.json().catch(() => null);
      if (isAppExited || !db) return;

      if (!resp.ok || (data && data.error === true)) {
        const classified = classifyBrapiApiError(resp.status, data);
        if (classified.kind === 'monthly_limit') {
          monthlyLimitHitMsg = classified.message;
          break;
        }
        if (classified.kind === 'rate_limit_temp') {
          tempRateLimitMsg = classified.message;
          break;
        }
        throw new Error(`HTTP ${resp.status} ao consultar ${ticker}: ${classified.message}`);
      }

      requestsConsumed++;
      const result = data?.results?.[0];
      if (result && typeof result.regularMarketPrice === 'number') {
        const cleanTicker = ticker.toUpperCase().trim();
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
      }
    }

    if (isAppExited || !db) return;

    const nextDailyUsed = plan.dailyUsed + requestsConsumed;
    const nextMonthlyUsed = plan.monthlyUsed + requestsConsumed;

    if (monthlyLimitHitMsg) {
      writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_month', plan.monthKey]);
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_msg', monthlyLimitHitMsg]);
      if (updatedCount > 0) {
        const nowStr = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
        db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync', nowStr]);
        db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync_iso', new Date().toISOString()]);
      }
      await persistSQLiteToIndexedDB({ userEdit: false });
      if (isAppExited || !db) return;

      loadBrapiSettingsToUI();
      refreshAllViews();

      if (statusText) {
        statusText.textContent = 'Limite mensal da API brapi.dev atingido neste mês.';
      }
      if (!silent) {
        const partialNote = updatedCount > 0 ? `\n\nForam atualizadas ${updatedCount} cotação(ões) antes do bloqueio.` : '';
        await ledgerlyModal({
          title: 'Limite mensal da brapi.dev atingido',
          message: `A API brapi.dev informou que seu limite mensal de requisições chegou ao fim.\n\nRetorno da API: ${monthlyLimitHitMsg}${partialNote}\n\nAs atualizações automáticas ficarão pausadas até a virada do mês (ou até você atualizar o plano/token).`,
          buttons: [{ label: 'Entendi', value: 'ok', primary: true }]
        });
      } else {
        showToast('Limite mensal da API brapi.dev chegou ao fim. Atualizações pausadas até o próximo mês.', 'error');
      }
      return;
    }

    if (tempRateLimitMsg) {
      if (requestsConsumed > 0) {
        writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
        await persistSQLiteToIndexedDB({ userEdit: false });
        if (isAppExited || !db) return;
        loadBrapiSettingsToUI();
        refreshAllViews();
      }
      if (statusText) statusText.textContent = 'Limite temporário de velocidade da API. Tente novamente em instantes.';
      if (!silent) showToast(tempRateLimitMsg, 'error');
      return;
    }

    const nowStr = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
    writeUsageCountersToDb(plan.dayKey, nextDailyUsed, plan.monthKey, nextMonthlyUsed);
    // Se a consulta teve sucesso total, limpa qualquer sinalização antiga de cota mensal esgotada.
    if (plan.apiMonthlyExhausted && requestsConsumed > 0) {
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_month', '']);
      db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_api_exhausted_msg', '']);
    }
    db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync', nowStr]);
    db.run('INSERT OR REPLACE INTO configuracoes_seguranca (chave, valor) VALUES (?, ?)', ['brapi_last_sync_iso', new Date().toISOString()]);
    await persistSQLiteToIndexedDB({ userEdit: false });
    if (isAppExited || !db) return;

    loadBrapiSettingsToUI();
    refreshAllViews();

    if (statusText) {
      statusText.textContent = `Conectado! Último teste: ${nowStr}`;
    }
    if (!silent) {
      showToast(`${updatedCount} cotação(ões) atualizada(s) via brapi.dev!`, 'success');
    }
  } catch (err) {
    console.error('Erro na API brapi.dev:', err);
    if (requestsConsumed > 0 && !isAppExited && db) {
      try {
        writeUsageCountersToDb(plan.dayKey, plan.dailyUsed + requestsConsumed, plan.monthKey, plan.monthlyUsed + requestsConsumed);
        await persistSQLiteToIndexedDB({ userEdit: false });
        loadBrapiSettingsToUI();
      } catch (_) {}
    }
    if (statusText) {
      statusText.textContent = 'Falha ao validar token ou consultar ativo.';
    }
    if (!silent) {
      showToast('Erro ao buscar na brapi.dev. Verifique se o Token API é necessário ou válido.', 'error');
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
