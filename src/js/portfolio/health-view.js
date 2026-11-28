// Tela do Painel de Desempenho e Saúde da Carteira (#tab-desempenho).
// Reúne retorno consolidado real, evolução de snapshots, proventos mensais, contribuidores,
// custo operacional, concentração e diagnóstico de saúde.

import { db, dailyDb, isPrivacyMode } from '../core/state.js';
import {
  autoHideTooltipPlugin,
  escapeSavedNoteText,
  formatMoney,
  formatPercent,
  todayISO
} from '../core/utils.js';
import { getSetting, queryAll, rowsFromDatabase } from '../core/database.js';
import { getConsolidatedPositions } from './positions.js';
import { buildPortfolioHealthAndPerformance, filterSnapshotsByRange } from './health.js';
import { themeRgb } from '../ui/navigation.js';

const HEALTH_SUBTABS = ['desempenho', 'saude'];
const HEALTH_RANGES = ['1m', '6m', '12m', 'tudo'];

let activeSubTab = 'desempenho';
let activeRange = 'tudo';
let healthEvoChart = null;
let healthProvChart = null;

function fmtSignedMoney(v) {
  if (isPrivacyMode) return 'R$ •••••';
  const n = Number(v) || 0;
  if (Math.abs(n) < 0.005) return formatMoney(0);
  return (n > 0 ? '+' : '−') + formatMoney(Math.abs(n));
}

function fmtSignedPercent(v) {
  if (isPrivacyMode) return '•••%';
  const n = Number(v) || 0;
  return (n > 0 ? '+' : n < 0 ? '−' : '') + formatPercent(Math.abs(n));
}

function destroyCharts() {
  if (healthEvoChart) {
    healthEvoChart.destroy();
    healthEvoChart = null;
  }
  if (healthProvChart) {
    healthProvChart.destroy();
    healthProvChart = null;
  }
}

function queryPortfolioSnapshots() {
  if (!dailyDb) return [];
  try {
    return rowsFromDatabase(
      dailyDb,
      `SELECT data_referencia, total_investido, valor_mercado, resultado, proventos_recebidos
       FROM snapshots_patrimonio
       ORDER BY data_referencia ASC`
    );
  } catch (_) {
    return [];
  }
}

function checkDatabaseHealth() {
  if (!db) return { dbOk: false, fkIssues: 0 };
  try {
    const ic = queryAll('PRAGMA integrity_check');
    const dbOk = Boolean(ic.length && ic[0].integrity_check === 'ok');
    const fkIssues = queryAll('PRAGMA foreign_key_check').length;
    return { dbOk, fkIssues };
  } catch (_) {
    return { dbOk: false, fkIssues: 0 };
  }
}

export function setHealthSubTab(tab) {
  activeSubTab = HEALTH_SUBTABS.includes(tab) ? tab : 'desempenho';
  renderHealthView();
}

export function setHealthRange(range) {
  activeRange = HEALTH_RANGES.includes(range) ? range : 'tudo';
  renderHealthView();
}

function renderEvolutionChart(data) {
  const canvas = document.getElementById('healthEvoChart');
  const wrap = document.getElementById('healthEvoChartWrap');
  const empty = document.getElementById('healthEvoChartEmpty');
  const note = document.getElementById('healthEvoChartNote');
  if (!canvas) return;

  if (healthEvoChart) {
    healthEvoChart.destroy();
    healthEvoChart = null;
  }

  const today = todayISO();
  const filtered = filterSnapshotsByRange(data.snapshots, activeRange, today);

  if (filtered.length < 2 || typeof Chart === 'undefined') {
    if (wrap) wrap.classList.add('hidden');
    if (empty) {
      empty.textContent = filtered.length === 1
        ? 'Há 1 fotografia diária registrada no aparelho. A curva histórica será traçada automaticamente a partir do próximo dia de uso.'
        : 'A evolução patrimonial diária será exibida aqui conforme o aplicativo registrar seus snapshots diários.';
      empty.classList.remove('hidden');
    }
    if (note) note.classList.add('hidden');
    return;
  }

  if (wrap) wrap.classList.remove('hidden');
  if (empty) empty.classList.add('hidden');

  const fmtD = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const money = v => (isPrivacyMode ? 'R$ ••••' : formatMoney(v));
  const labels = filtered.map(s => fmtD(String(s.data_referencia)));
  const invested = filtered.map(s => Number(s.total_investido) || 0);
  const market = filtered.map(s => Number(s.valor_mercado) || 0);
  const lastM = market[market.length - 1] || 0;
  const lastI = invested[invested.length - 1] || 0;
  const accent = lastM >= lastI ? '16,185,129' : '244,63,94';
  const lastIdx = labels.length - 1;
  const step = Math.max(1, Math.ceil(lastIdx / 3));

  healthEvoChart = new Chart(canvas.getContext('2d'), {
    type: 'line',
    plugins: [autoHideTooltipPlugin()],
    data: {
      labels,
      datasets: [
        {
          label: 'Investido',
          data: invested,
          borderColor: 'rgb(129,140,248)',
          borderWidth: 2,
          pointRadius: filtered.length <= 6 ? 3 : 0,
          pointHoverRadius: 4,
          tension: 0.15,
          fill: false
        },
        {
          label: 'Valor de mercado',
          data: market,
          borderColor: `rgb(${accent})`,
          backgroundColor: `rgba(${accent},0.12)`,
          borderWidth: 2,
          pointRadius: filtered.length <= 6 ? 3 : 0,
          pointHoverRadius: 5,
          tension: 0.2,
          fill: true
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 8, top: 6 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ` ${ctx.dataset.label}: ${money(ctx.parsed.y)}`,
            afterBody: items => {
              if (isPrivacyMode || !items.length) return '';
              const i = items[0].dataIndex;
              const diff = market[i] - invested[i];
              const pct = invested[i] > 0 ? (diff / invested[i]) * 100 : 0;
              return ` Resultado aberto: ${fmtSignedMoney(diff)} (${fmtSignedPercent(pct)})`;
            }
          }
        }
      },
      scales: {
        x: {
          ticks: {
            color: themeRgb(400),
            font: { size: 11 },
            autoSkip: false,
            maxRotation: 0,
            callback(v, i) {
              return (i === 0 || i === lastIdx || (i % step === 0 && lastIdx - i >= step))
                ? this.getLabelForValue(v)
                : '';
            }
          },
          grid: { display: false }
        },
        y: { display: false, grace: '10%' }
      }
    }
  });

  if (note) {
    note.textContent = `${filtered.length} snapshots diários exibidos (${data.performance.snapshotCount} no total).`;
    note.classList.remove('hidden');
  }
}

function renderProventosBarChart(data) {
  const canvas = document.getElementById('healthProvChart');
  const wrap = document.getElementById('healthProvChartWrap');
  const empty = document.getElementById('healthProvChartEmpty');
  if (!canvas) return;

  if (healthProvChart) {
    healthProvChart.destroy();
    healthProvChart = null;
  }

  const series = data.performance.monthlyProventos || [];
  const hasAny = series.some(b => b.valor > 0);
  if (!hasAny || typeof Chart === 'undefined') {
    if (wrap) wrap.classList.add('hidden');
    if (empty) empty.classList.remove('hidden');
    return;
  }

  if (wrap) wrap.classList.remove('hidden');
  if (empty) empty.classList.add('hidden');

  const money = v => (isPrivacyMode ? 'R$ ••••' : formatMoney(v));
  healthProvChart = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    plugins: [autoHideTooltipPlugin()],
    data: {
      labels: series.map(b => b.label),
      datasets: [{
        label: 'Proventos líquidos',
        data: series.map(b => b.valor),
        backgroundColor: 'rgba(16,185,129,0.75)',
        borderColor: 'rgb(16,185,129)',
        borderWidth: 1,
        borderRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: ctx => ` Recebido: ${money(ctx.parsed.y)}`
          }
        }
      },
      scales: {
        x: {
          ticks: { color: themeRgb(400), font: { size: 10 }, maxRotation: 0 },
          grid: { display: false }
        },
        y: { display: false, beginAtZero: true }
      }
    }
  });
}

function renderContributorList(title, items, positive, esc) {
  if (!items.length) return '';
  const valCls = positive ? 'text-emerald-400' : 'text-rose-400';
  return `
    <div class="glass-card rounded-2xl p-4 space-y-2.5 border border-slate-800">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-bold text-white">${title}</h3>
        <span class="text-[10px] text-slate-500">Toque para detalhar</span>
      </div>
      <div class="divide-y divide-slate-800/70">
        ${items.map(c => `
          <button type="button" data-click="openAssetEvolution" data-arg="${esc(c.ticker)}" class="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 rounded-xl px-1.5 transition">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <strong class="font-mono text-xs font-extrabold text-white">${esc(c.ticker)}</strong>
                ${c.hasPosition ? `<span class="text-[10px] font-mono text-slate-500">${c.pesoPct.toFixed(1)}%</span>` : '<span class="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400">Encerrada</span>'}
              </div>
              <p class="text-[10px] font-mono text-slate-500 truncate">
                Aberto ${fmtSignedMoney(c.open)} · Realiz. ${fmtSignedMoney(c.real)} · Prov. ${formatMoney(c.prov)}
              </p>
            </div>
            <div class="text-right shrink-0">
              <strong class="block font-mono text-xs font-bold ${valCls} whitespace-nowrap">${fmtSignedMoney(c.total)}</strong>
              ${c.pct !== null ? `<span class="block text-[10px] font-mono text-slate-400 whitespace-nowrap">${fmtSignedPercent(c.pct)}</span>` : ''}
            </div>
          </button>`).join('')}
      </div>
    </div>`;
}

function renderDesempenhoPanel(data, esc) {
  const p = data.performance;
  const totalTone = p.resultadoTotal >= 0 ? 'text-emerald-400' : 'text-rose-400';
  const badgeTone = p.resultadoTotal >= 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300';
  const kv = (label, val, cls = 'text-slate-200') => `
    <div class="flex items-baseline justify-between gap-3 py-2 text-xs">
      <dt class="text-slate-400">${label}</dt>
      <dd class="font-mono font-semibold text-right whitespace-nowrap ${cls}">${val}</dd>
    </div>`;

  const rangeDefs = [['1m', '1M'], ['6m', '6M'], ['12m', '1A'], ['tudo', 'Tudo']];
  const rangeBtns = rangeDefs.map(([id, lbl]) => {
    const on = activeRange === id;
    const cls = on
      ? 'bg-emerald-500 border-emerald-500 text-slate-950 font-bold'
      : 'border-slate-700 text-slate-300 hover:bg-slate-800 font-semibold';
    return `<button type="button" data-click="setHealthRange" data-arg="${id}" class="shrink-0 whitespace-nowrap px-3 py-1 rounded-full text-[11px] border transition ${cls}">${lbl}</button>`;
  }).join('');

  return `
    <!-- Retorno real consolidado -->
    <div class="glass-card rounded-3xl p-5 space-y-4">
      <div class="space-y-1.5">
        <span class="block text-xs text-slate-400">Resultado real consolidado</span>
        <strong class="block text-2xl font-extrabold font-mono ${totalTone}">${fmtSignedMoney(p.resultadoTotal)}</strong>
        <div class="flex items-center gap-2 flex-wrap">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold font-mono whitespace-nowrap ${badgeTone}">${fmtSignedPercent(p.rentabTotalPct)}</span>
          <span class="text-[11px] text-slate-400">aberto + vendas realizadas + proventos</span>
        </div>
      </div>

      <dl class="rounded-2xl bg-slate-950/80 border border-slate-800/80 px-3.5 divide-y divide-slate-800/70">
        ${kv('Ganho em aberto', `${fmtSignedMoney(p.ganhoAberto)} (${fmtSignedPercent(p.rentabAbertoPct)})`, p.ganhoAberto >= 0 ? 'text-emerald-400' : 'text-rose-400')}
        ${kv('Resultado realizado (vendas)', fmtSignedMoney(p.resultadoRealizado), p.resultadoRealizado >= 0 ? 'text-emerald-400' : 'text-rose-400')}
        ${kv('Proventos líquidos (total)', formatMoney(p.proventosTotal), p.proventosTotal > 0 ? 'text-emerald-400' : 'text-slate-300')}
        ${kv('Yield on Cost (12m / total)', `${formatPercent(p.yoc12mPct)} · ${formatPercent(p.yocTotalPct)}`, 'text-indigo-300')}
        ${kv('Impacto das taxas', `${formatMoney(p.totalTaxas)} (${formatPercent(p.impactoTaxasPct)})`)}
      </dl>
    </div>

    <!-- Evolução diária (daily.db) -->
    <div class="glass-card rounded-3xl p-4 space-y-3">
      <div class="flex items-center justify-between gap-2 flex-wrap">
        <h3 class="text-sm font-bold text-white flex items-center gap-1.5">
          <i data-lucide="trending-up" class="w-4 h-4 text-emerald-400"></i>
          <span>Evolução patrimonial diária</span>
        </h3>
        <div class="flex items-center gap-3 text-[11px] text-slate-400">
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full" style="background:rgb(129,140,248)"></span>Investido</span>
          <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-emerald-400"></span>Mercado</span>
        </div>
      </div>
      <div class="flex items-center gap-1.5 overflow-x-auto pb-1">${rangeBtns}</div>
      <div id="healthEvoChartWrap" class="relative h-52 w-full">
        <canvas id="healthEvoChart"></canvas>
      </div>
      <p id="healthEvoChartEmpty" class="hidden text-xs text-slate-500 text-center py-6 leading-relaxed"></p>
      <p id="healthEvoChartNote" class="hidden text-[11px] text-slate-500"></p>
    </div>

    <!-- Proventos mensais (12 meses) -->
    <div class="glass-card rounded-3xl p-4 space-y-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-sm font-bold text-white flex items-center gap-1.5">
          <i data-lucide="coins" class="w-4 h-4 text-emerald-400"></i>
          <span>Proventos mensais (12m)</span>
        </h3>
        <strong class="text-xs font-mono text-emerald-400 whitespace-nowrap">${formatMoney(p.proventos12m)}</strong>
      </div>
      <div id="healthProvChartWrap" class="relative h-44 w-full">
        <canvas id="healthProvChart"></canvas>
      </div>
      <p id="healthProvChartEmpty" class="hidden text-xs text-slate-500 text-center py-6">Nenhum provento líquido recebido nos últimos 12 meses.</p>
    </div>

    <!-- Maiores contribuidores -->
    ${renderContributorList('Maiores contribuidores positivos', p.topPositivos, true, esc)}
    ${renderContributorList('Maiores detratores (negativos)', p.topNegativos, false, esc)}

    <!-- Raio-X de custos operacionais -->
    <div class="glass-card rounded-2xl p-4 space-y-2.5 border border-slate-800">
      <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400">Raio-X de custos operacionais</h3>
      <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
        ${kv('Total comprado (histórico)', formatMoney(p.totalCompradoHistorico))}
        ${kv('Taxas CBLC', formatMoney(p.taxasCblc))}
        ${kv('Emolumentos / Bovespa', formatMoney(p.taxasBovespa))}
        ${kv('Corretagem / Despesas', formatMoney(p.taxasCorretagem))}
        ${p.totalIrrfVendas > 0 ? kv('IRRF Ret. Fonte (vendas)', formatMoney(p.totalIrrfVendas), 'text-amber-300') : ''}
        ${kv('Total de taxas (% sobre compras)', `${formatMoney(p.totalTaxas)} (${formatPercent(p.impactoTaxasPct)})`, 'text-white')}
      </dl>
    </div>`;
}

function renderSaudePanel(data, esc) {
  const h = data.health;
  const barColor = h.scoreTone === 'ok' ? '#10b981' : h.scoreTone === 'warn' ? '#f59e0b' : '#f43f5e';
  const badgeCls = h.scoreTone === 'ok'
    ? 'bg-emerald-500/15 text-emerald-300'
    : h.scoreTone === 'warn'
      ? 'bg-amber-500/15 text-amber-300'
      : h.scoreTone === 'alert'
        ? 'bg-rose-500/15 text-rose-300'
        : 'bg-slate-800 text-slate-400';

  const kv = (label, val, cls = 'text-slate-200') => `
    <div class="flex items-baseline justify-between gap-3 py-2 text-xs">
      <dt class="text-slate-400">${label}</dt>
      <dd class="font-mono font-semibold text-right whitespace-nowrap ${cls}">${val}</dd>
    </div>`;

  const sectorColors = ['#10b981', '#6366f1', '#f59e0b', '#06b6d4', '#ec4899', '#64748b'];
  const sectorsHtml = h.sectors.length ? `
    <div class="glass-card rounded-2xl p-4 space-y-3 border border-slate-800">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-bold text-white">Exposição por setor (${h.sectorsCount})</h3>
        <span class="text-[10px] text-slate-500">Toque para filtrar</span>
      </div>
      <div class="space-y-2.5">
        ${h.sectors.map((s, idx) => `
          <button type="button" data-click="focusSetor" data-arg="${esc(s.setor)}" class="w-full text-left space-y-1 hover:bg-slate-800/40 rounded-xl p-1.5 transition">
            <div class="flex items-baseline justify-between gap-2 text-xs">
              <span class="text-slate-200 font-semibold truncate">${esc(s.setor)} <span class="text-[10px] font-medium text-slate-500">(${s.count})</span></span>
              <span class="font-mono text-white shrink-0 whitespace-nowrap">${s.pct.toFixed(1)}% · ${formatMoney(s.valor)}</span>
            </div>
            <div class="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div class="h-2 rounded-full" style="width:${Math.min(100, s.pct).toFixed(1)}%;background:${sectorColors[idx % sectorColors.length]}"></div>
            </div>
          </button>`).join('')}
      </div>
    </div>` : '';

  const checksHtml = h.checks.length ? `
    <div class="space-y-2.5">
      <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 px-1">Diagnóstico e alertas</h3>
      ${h.checks.map(ch => {
        const iconName = ch.status === 'ok' ? 'check-circle-2' : ch.status === 'warn' ? 'alert-triangle' : 'shield-alert';
        const iconCls = ch.status === 'ok' ? 'text-emerald-400' : ch.status === 'warn' ? 'text-amber-300' : 'text-rose-400';
        const borderCls = ch.status === 'alert' ? 'border-rose-500/30' : ch.status === 'warn' ? 'border-amber-500/30' : 'border-slate-800';
        return `
          <article class="glass-card rounded-2xl p-3.5 border ${borderCls} flex items-start gap-3">
            <i data-lucide="${iconName}" class="w-4 h-4 ${iconCls} shrink-0 mt-0.5"></i>
            <div class="min-w-0 flex-1 space-y-1">
              <strong class="block text-xs font-bold text-white">${esc(ch.title)}</strong>
              <p class="text-[11px] text-slate-400 leading-relaxed">${esc(ch.detail)}</p>
            </div>
            ${ch.actionName ? `
              <button type="button" data-click="${esc(ch.actionName)}"${ch.actionArg ? ` data-arg="${esc(ch.actionArg)}"` : ''} class="shrink-0 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-indigo-300 whitespace-nowrap transition">
                ${esc(ch.actionLabel)}
              </button>` : ''}
          </article>`;
      }).join('')}
    </div>` : '';

  return `
    <!-- Índice de saúde -->
    <div class="glass-card rounded-3xl p-5 space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div class="space-y-1">
          <span class="block text-xs text-slate-400">Índice de saúde da carteira</span>
          <div class="flex items-baseline gap-2">
            <strong class="text-3xl font-extrabold font-mono text-white">${h.score}</strong>
            <span class="text-xs font-mono text-slate-500">/ 100</span>
          </div>
        </div>
        <span class="px-2.5 py-1 rounded-full text-xs font-bold whitespace-nowrap ${badgeCls}">${esc(h.scoreLabel)}</span>
      </div>

      <div class="h-2.5 rounded-full bg-slate-800 overflow-hidden">
        <div class="h-2.5 rounded-full transition-all duration-300" style="width:${h.score}%;background:${barColor}"></div>
      </div>

      <dl class="rounded-2xl bg-slate-950/80 border border-slate-800/80 px-3.5 divide-y divide-slate-800/70">
        ${kv('Ativos abertos / encerrados', `${h.activeCount} / ${h.closedCount}`)}
        ${kv('Maior ativo', h.top1Ticker ? `${esc(h.top1Ticker)} (${h.top1Pct.toFixed(1)}%)` : '—', h.top1Pct > 35 ? 'text-rose-400' : h.top1Pct > 25 ? 'text-amber-300' : 'text-emerald-400')}
        ${kv('Top 3 ativos', h.activeCount ? `${h.top3Pct.toFixed(1)}%` : '—', h.top3Pct > 80 && h.activeCount >= 4 ? 'text-rose-400' : 'text-slate-200')}
        ${kv('Maior setor', h.topSetorNome ? `${esc(h.topSetorNome)} (${h.topSetorPct.toFixed(1)}%)` : '—', h.topSetorPct > 50 ? 'text-rose-400' : h.topSetorPct > 35 ? 'text-amber-300' : 'text-slate-200')}
        ${kv('Setores classificados', `${h.classifiedPct.toFixed(0)}%`, h.pendingSectorsCount > 0 ? 'text-amber-300' : 'text-emerald-400')}
        ${kv('Cotações', esc(h.quoteLabel), h.quoteStatus === 'ok' ? 'text-emerald-400' : 'text-amber-300')}
        ${kv('Integridade SQLite', h.dbOk && h.fkIssues === 0 ? 'OK' : 'Verificar', h.dbOk && h.fkIssues === 0 ? 'text-emerald-400' : 'text-rose-400')}
      </dl>
    </div>

    ${sectorsHtml}
    ${checksHtml}`;
}

export function renderHealthView() {
  const section = document.getElementById('tab-desempenho');
  const root = document.getElementById('healthPanelContent');
  if (!section || !root || !db) return;

  HEALTH_SUBTABS.forEach(t => {
    const btn = document.getElementById('healthTab-' + t);
    if (!btn) return;
    const on = t === activeSubTab;
    btn.className = 'py-2.5 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 '
      + (on ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-300 hover:bg-slate-800/70');
  });

  const positions = getConsolidatedPositions();
  const ops = queryAll('SELECT id, data_operacao, ticker, tipo_ordem, quantidade, preco_unitario, valor_operacao, taxa_cblc, taxa_bovespa, taxa_corretagem, COALESCE(irrf, 0) AS irrf FROM operacoes ORDER BY id ASC');
  const proventos = queryAll('SELECT id, ticker, tipo, data_pagamento, valor_bruto, imposto, valor_liquido FROM proventos ORDER BY data_pagamento ASC, id ASC');
  const snapshots = queryPortfolioSnapshots();
  const lastQuoteSyncIso = getSetting('brapi_last_sync_iso');
  const { dbOk, fkIssues } = checkDatabaseHealth();

  const data = buildPortfolioHealthAndPerformance({
    positions,
    ops,
    proventos,
    snapshots,
    lastQuoteSyncIso,
    dbOk,
    fkIssues,
    todayIso: todayISO()
  });

  destroyCharts();

  if (!data.hasData) {
    root.innerHTML = `
      <div class="glass-card rounded-3xl p-8 text-center space-y-2">
        <p class="text-sm font-semibold text-slate-300">Sua carteira ainda está vazia</p>
        <p class="text-xs text-slate-500">Importe notas de corretagem ou lance operações manuais para ver o desempenho consolidado e o diagnóstico de saúde.</p>
      </div>`;
    if (window.lucide) lucide.createIcons();
    return;
  }

  const esc = escapeSavedNoteText;
  if (activeSubTab === 'saude') {
    root.innerHTML = renderSaudePanel(data, esc);
  } else {
    root.innerHTML = renderDesempenhoPanel(data, esc);
    renderEvolutionChart(data);
    renderProventosBarChart(data);
  }

  if (window.lucide) lucide.createIcons();
}

export function refreshHealthViewIfOpen() {
  const sec = document.getElementById('tab-desempenho');
  if (sec && !sec.classList.contains('hidden')) {
    renderHealthView();
  }
}
