// Tela de Evolução Individual de Ativo: gráfico (Investido × Mercado e Preço médio × Cotação),
// indicadores consolidados e linha do tempo unificada de operações e proventos.

import { db, dailyDb, isPrivacyMode } from '../core/state.js';
import {
  autoHideTooltipPlugin,
  escapeSavedNoteText,
  formatMoney,
  formatNumber,
  formatPercent,
  todayISO
} from '../core/utils.js';
import { getSetting, queryAll, rowsFromDatabase } from '../core/database.js';
import { classifyTicker } from './sectors.js';
import { buildAssetEvolutionData, filterAssetSeriesByRange } from './asset-evolution.js';
import { switchTab, themeRgb } from '../ui/navigation.js';

const EVO_RANGES = ['1s', '1m', '6m', '12m', 'tudo'];
const EVO_MODES = ['valor', 'preco'];
const EVO_TL_FILTERS = ['todos', 'operacoes', 'proventos'];

let activeEvoTicker = '';
let activeEvoMode = 'valor'; // 'valor' | 'preco'
let activeEvoRange = 'tudo'; // '1s' | '1m' | '6m' | '12m' | 'tudo'
let activeEvoTimelineFilter = 'todos'; // 'todos' | 'operacoes' | 'proventos'
let assetEvoChart = null;

function formatSignedMoney(value) {
  if (isPrivacyMode) return 'R$ •••••';
  const n = Number(value) || 0;
  if (Math.abs(n) < 0.005) return formatMoney(0);
  const sign = n > 0 ? '+' : '−';
  return `${sign}${formatMoney(Math.abs(n))}`;
}

function formatSignedPercent(value) {
  if (isPrivacyMode) return '•••%';
  const n = Number(value) || 0;
  const sign = n > 0 ? '+' : n < 0 ? '−' : '';
  return `${sign}${formatPercent(Math.abs(n))}`;
}

function getAllAvailableTickers() {
  if (!db) return [];
  return queryAll('SELECT DISTINCT UPPER(TRIM(ticker)) AS ticker FROM operacoes ORDER BY ticker ASC')
    .map(r => r.ticker)
    .filter(Boolean);
}

function queryAssetSnapshots(ticker) {
  if (!dailyDb || !ticker) return [];
  try {
    return rowsFromDatabase(
      dailyDb,
      `SELECT s.data_referencia, a.quantidade, a.preco_medio, a.custo_total, a.cotacao, a.valor_mercado, a.resultado
       FROM snapshot_patrimonio_ativos a
       INNER JOIN snapshots_patrimonio s ON s.id = a.snapshot_id
       WHERE UPPER(TRIM(a.ticker)) = ?
       ORDER BY s.data_referencia ASC`,
      [ticker]
    );
  } catch (_) {
    return [];
  }
}

export function openAssetEvolution(ticker) {
  const clean = String(ticker || '').toUpperCase().trim();
  if (!clean) return;
  activeEvoTicker = clean;
  activeEvoTimelineFilter = 'todos';
  switchTab('ativo');
}

export function onAssetEvoTickerChange() {
  const sel = document.getElementById('assetEvoTickerSelect');
  if (!sel || !sel.value) return;
  activeEvoTicker = sel.value.toUpperCase().trim();
  activeEvoTimelineFilter = 'todos';
  renderAssetEvolution();
}

export function setAssetEvoMode(mode) {
  activeEvoMode = EVO_MODES.includes(mode) ? mode : 'valor';
  renderAssetEvolution();
}

export function setAssetEvoRange(range) {
  activeEvoRange = EVO_RANGES.includes(range) ? range : 'tudo';
  renderAssetEvolution();
}

export function setAssetEvoTimelineFilter(filter) {
  activeEvoTimelineFilter = EVO_TL_FILTERS.includes(filter) ? filter : 'todos';
  renderAssetEvolution();
}

function renderAssetEvolutionChart(data) {
  const canvas = document.getElementById('assetEvoChart');
  const wrap = document.getElementById('assetEvoChartWrap');
  const emptyEl = document.getElementById('assetEvoChartEmpty');
  const noteEl = document.getElementById('assetEvoChartNote');
  const legendEl = document.getElementById('assetEvoLegend');
  if (!canvas) return;

  if (assetEvoChart) {
    assetEvoChart.destroy();
    assetEvoChart = null;
  }

  const today = todayISO();
  const filtered = filterAssetSeriesByRange(data.series, activeEvoRange, today);

  if (!filtered.length || typeof Chart === 'undefined') {
    if (wrap) wrap.classList.add('hidden');
    if (emptyEl) emptyEl.classList.remove('hidden');
    if (noteEl) noteEl.classList.add('hidden');
    return;
  }

  if (wrap) wrap.classList.remove('hidden');
  if (emptyEl) emptyEl.classList.add('hidden');

  const isPriceMode = activeEvoMode === 'preco';
  const sum = data.summary;
  const isPositive = isPriceMode
    ? (sum.cotacaoAtual >= sum.precoMedio)
    : (sum.patrimonioAtual >= sum.valorInvestido);
  const accent = isPositive ? '16,185,129' : '244,63,94';

  const baseLabel = isPriceMode ? 'Preço médio' : 'Investido';
  const marketLabel = isPriceMode ? 'Cotação' : 'Valor de mercado';

  if (legendEl) {
    legendEl.innerHTML = `
      <span class="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
        <span class="w-2 h-2 rounded-full" style="background:rgb(129,140,248)"></span>${baseLabel}
      </span>
      <span class="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
        <span class="w-2 h-2 rounded-full" style="background:rgb(${accent})"></span>${marketLabel}
      </span>`;
  }

  const marketPointsCount = filtered.filter(pt => (isPriceMode ? pt.cotacao : pt.valorMercado) !== null).length;
  const onlyCurrentPoint = marketPointsCount === 1
    && filtered[filtered.length - 1].isCurrent
    && filtered.length >= 1;

  const fmtAxisDate = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const money = v => (isPrivacyMode ? 'R$ ••••' : formatMoney(v));

  let labels;
  let baseSeries;
  let marketSeries;
  let dashedCurrent = false;

  if (onlyCurrentPoint && filtered.length >= 2) {
    // Mesmo estilo limpo da Carteira: degrau do investido/PM até a última operação e traço pontilhado até "Atual"
    const historyPart = filtered.slice(0, -1);
    const curPt = filtered[filtered.length - 1];
    const lastHistVal = isPriceMode ? historyPart[historyPart.length - 1].precoMedio : historyPart[historyPart.length - 1].custoTotal;
    const curMarketVal = isPriceMode ? curPt.cotacao : curPt.valorMercado;
    labels = historyPart.map(p => fmtAxisDate(p.dateIso)).concat(['Atual']);
    baseSeries = historyPart.map(p => (isPriceMode ? p.precoMedio : p.custoTotal)).concat([null]);
    marketSeries = historyPart.map((_, i) => (i === historyPart.length - 1 ? lastHistVal : null)).concat([curMarketVal]);
    dashedCurrent = true;
  } else {
    labels = filtered.map(p => (p.isCurrent ? 'Atual' : fmtAxisDate(p.dateIso)));
    baseSeries = filtered.map(p => (isPriceMode ? p.precoMedio : p.custoTotal));
    marketSeries = filtered.map(p => (isPriceMode ? p.cotacao : p.valorMercado));
  }

  const n = labels.length;
  const lastIdx = n - 1;
  const step = Math.max(1, Math.ceil(lastIdx / 3));

  const isoSync = getSetting('brapi_last_sync_iso');
  let quoteTime = '';
  if (isoSync) {
    const d = new Date(isoSync);
    if (!Number.isNaN(d.getTime())) {
      quoteTime = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
  }

  const datasets = [
    {
      label: baseLabel,
      data: baseSeries,
      borderColor: 'rgb(129,140,248)',
      backgroundColor: 'rgb(129,140,248)',
      borderWidth: 2,
      stepped: 'after',
      pointRadius: baseSeries.filter(v => v != null).length <= 4 ? 3 : 0,
      pointHoverRadius: 4,
      fill: false
    },
    {
      label: marketLabel,
      data: marketSeries,
      borderColor: `rgb(${accent})`,
      backgroundColor: `rgb(${accent})`,
      borderWidth: 2,
      borderDash: dashedCurrent ? [6, 4] : [],
      spanGaps: true,
      tension: 0.2,
      fill: false,
      pointRadius: ctx => {
        if (dashedCurrent) return ctx.dataIndex === lastIdx ? 5 : 0;
        const val = marketSeries[ctx.dataIndex];
        if (val == null) return 0;
        return (marketPointsCount <= 8 || ctx.dataIndex === lastIdx) ? 4 : 2;
      },
      pointHoverRadius: 6,
      pointBackgroundColor: `rgb(${accent})`,
      pointBorderColor: 'rgb(255,255,255)',
      pointBorderWidth: 1.5
    }
  ];

  assetEvoChart = new Chart(canvas.getContext('2d'), {
    type: 'line',
    plugins: [autoHideTooltipPlugin()],
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { right: 10, top: 8 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          filter: item => !(dashedCurrent && item.datasetIndex === 1 && item.dataIndex !== lastIdx),
          callbacks: {
            title: items => {
              if (!items.length) return '';
              const idx = items[0].dataIndex;
              if (labels[idx] === 'Atual') {
                return 'Atual' + (quoteTime ? ` · cotações de ${quoteTime}` : '');
              }
              return items[0].label;
            },
            label: ctx => (ctx.parsed.y == null ? null : ` ${ctx.dataset.label}: ${money(ctx.parsed.y)}`),
            afterBody: items => {
              if (isPrivacyMode || !items.length) return '';
              const idx = items[0].dataIndex;
              if (dashedCurrent && idx === lastIdx) {
                const baseVal = isPriceMode ? sum.precoMedio : sum.valorInvestido;
                const mktVal = isPriceMode ? sum.cotacaoAtual : sum.patrimonioAtual;
                const diff = mktVal - baseVal;
                const pct = baseVal > 0 ? (diff / baseVal) * 100 : 0;
                return ` Diferença: ${formatSignedMoney(diff)} (${formatSignedPercent(pct)})`;
              }
              const bVal = baseSeries[idx];
              const mVal = marketSeries[idx];
              if (bVal != null && mVal != null && bVal > 0) {
                const diff = mVal - bVal;
                const pct = (diff / bVal) * 100;
                return ` Diferença: ${formatSignedMoney(diff)} (${formatSignedPercent(pct)})`;
              }
              return '';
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
        y: { display: false, grace: '12%' }
      }
    }
  });

  if (noteEl) {
    if (sum.snapshotCount >= 2) {
      noteEl.textContent = `Histórico com ${sum.snapshotCount} registros diários de mercado salvos no aparelho.`;
    } else if (sum.hasPosition) {
      noteEl.textContent = 'Custo e preço médio calculados pelas suas operações. O histórico diário de mercado acumula automaticamente a cada dia de uso.';
    } else {
      noteEl.textContent = 'Posição encerrada: exibindo a evolução do custo e preço médio ao longo das suas operações.';
    }
    noteEl.classList.remove('hidden');
  }
}

function renderTimelineCard(ev, esc) {
  if (ev.kind === 'provento') {
    const irPart = ev.imposto > 0 ? ` · IR ${formatMoney(ev.imposto)}` : '';
    const extraParts = [];
    if (ev.quantidade > 0) extraParts.push(`${formatNumber(ev.quantidade)} cotas`);
    if (ev.corretoraNome) extraParts.push(ev.corretoraNome);
    return `
      <article class="rounded-2xl bg-slate-950/80 border border-slate-800/80 p-3 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 whitespace-nowrap">${esc(ev.tipoLabel)}</span>
            <span class="text-[11px] font-mono text-slate-400 whitespace-nowrap">${esc(ev.dateBR)}</span>
          </div>
          <strong class="font-mono text-xs font-extrabold text-emerald-400 whitespace-nowrap shrink-0">+${formatMoney(ev.valorLiquido)}</strong>
        </div>
        <div class="flex items-baseline justify-between gap-2 text-[11px]">
          <span class="text-slate-400 truncate">${esc(extraParts.join(' · ') || 'Provento recebido')}</span>
          <span class="font-mono text-slate-500 whitespace-nowrap shrink-0">bruto ${formatMoney(ev.valorBruto)}${irPart}</span>
        </div>
        ${ev.observacao ? `<p class="text-[10px] text-slate-500 truncate">${esc(ev.observacao)}</p>` : ''}
      </article>`;
  }

  const isBuy = ev.kind === 'compra';
  const badgeCls = isBuy ? 'bg-emerald-500/15 text-emerald-300' : 'bg-amber-500/15 text-amber-300';
  const badgeTxt = isBuy ? 'Compra' : 'Venda';
  const metaParts = [];
  if (ev.corretoraNome) metaParts.push(ev.corretoraNome);
  if (ev.numeroNota) metaParts.push(`Nota ${ev.numeroNota}`);
  if (ev.taxas > 0) metaParts.push(`Taxas ${formatMoney(ev.taxas)}`);
  if (ev.irrf > 0) metaParts.push(`IRRF ${formatMoney(ev.irrf)}`);

  let impactLine = '';
  if (isBuy) {
    impactLine = ev.qtdAntes > 1e-6
      ? `PM: ${formatMoney(ev.pmAntes)} → ${formatMoney(ev.pmDepois)} · Saldo: ${formatNumber(ev.qtdDepois)}`
      : `PM inicial: ${formatMoney(ev.pmDepois)} · Saldo: ${formatNumber(ev.qtdDepois)}`;
  } else {
    const resTone = (ev.resultadoVenda || 0) >= 0 ? 'text-emerald-400' : 'text-rose-400';
    impactLine = `Resultado: <span class="${resTone} font-semibold">${formatSignedMoney(ev.resultadoVenda || 0)}</span> · Saldo: ${formatNumber(ev.qtdDepois)}`;
  }

  return `
    <article class="rounded-2xl bg-slate-950/80 border border-slate-800/80 p-3 space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeCls} whitespace-nowrap">${badgeTxt}</span>
          <span class="text-[11px] font-mono text-slate-400 whitespace-nowrap">${esc(ev.dateBR)}</span>
        </div>
        <strong class="font-mono text-xs font-extrabold text-white whitespace-nowrap shrink-0">${formatMoney(ev.valorEfetivo)}</strong>
      </div>
      <div class="flex items-baseline justify-between gap-2 text-[11px]">
        <span class="font-mono text-slate-200 whitespace-nowrap">${esc(formatNumber(ev.quantidade))} × ${formatMoney(ev.precoUnitario)}</span>
        <span class="text-[10px] text-slate-500 truncate text-right">${esc(metaParts.join(' · ') || 'Operação manual')}</span>
      </div>
      <p class="text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800/70">${impactLine}</p>
    </article>`;
}

export function renderAssetEvolution() {
  const section = document.getElementById('tab-ativo');
  if (!section || !db) return;

  const tickers = getAllAvailableTickers();
  const sel = document.getElementById('assetEvoTickerSelect');
  const esc = escapeSavedNoteText;

  if (!tickers.length) {
    if (sel) sel.innerHTML = '<option value="">Sem ativos</option>';
    const body = document.getElementById('assetEvoBody');
    if (body) {
      body.innerHTML = '<div class="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">Nenhum ativo registrado na carteira ainda.</div>';
    }
    return;
  }

  if (!activeEvoTicker || !tickers.includes(activeEvoTicker)) {
    activeEvoTicker = tickers[0];
  }

  if (sel) {
    sel.innerHTML = tickers.map(t => `<option value="${esc(t)}"${t === activeEvoTicker ? ' selected' : ''}>${esc(t)}</option>`).join('');
  }

  const ops = queryAll(
    `SELECT o.*, (SELECT nome FROM corretoras c WHERE c.id = o.corretora_id) AS corretora_nome
     FROM operacoes o
     WHERE UPPER(TRIM(o.ticker)) = ?
     ORDER BY o.id ASC`,
    [activeEvoTicker]
  );
  const provs = queryAll(
    `SELECT p.*, (SELECT nome FROM corretoras c WHERE c.id = p.corretora_id) AS corretora_nome
     FROM proventos p
     WHERE UPPER(TRIM(p.ticker)) = ?
     ORDER BY p.data_pagamento DESC, p.id DESC`,
    [activeEvoTicker]
  );
  const quoteRow = queryAll(
    'SELECT preco_atual, atualizado_em FROM cotacoes_atuais WHERE UPPER(TRIM(ticker)) = ?',
    [activeEvoTicker]
  )[0];
  const snapshots = queryAssetSnapshots(activeEvoTicker);

  const data = buildAssetEvolutionData({
    ticker: activeEvoTicker,
    ops,
    proventos: provs,
    snapshots,
    currentQuote: quoteRow ? Number(quoteRow.preco_atual) : null,
    quoteUpdatedAt: quoteRow ? quoteRow.atualizado_em : null,
    todayIso: todayISO()
  });

  const sum = data.summary;
  const cl = classifyTicker(data.ticker);

  // Cabeçalho do ativo
  const titleEl = document.getElementById('assetEvoTitle');
  const specEl = document.getElementById('assetEvoSpec');
  const statusEl = document.getElementById('assetEvoStatus');
  const metaEl = document.getElementById('assetEvoMeta');

  if (titleEl) titleEl.textContent = data.ticker;
  if (specEl) specEl.textContent = data.especificacao;
  if (statusEl) {
    statusEl.textContent = sum.hasPosition ? 'Em carteira' : 'Encerrada';
    statusEl.className = 'px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap '
      + (sum.hasPosition ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-800 text-slate-400');
  }
  if (metaEl) {
    const setorLabel = `${cl.setor}${cl.subsetor ? ' · ' + cl.subsetor : ''}`;
    const tenure = sum.primeiraCompraIso
      ? `Desde ${sum.primeiraCompraBR} (${sum.diasEmCarteira} ${sum.diasEmCarteira === 1 ? 'dia' : 'dias'})`
      : '';
    metaEl.innerHTML = `
      <button type="button" data-click="openSectorEditor" data-arg="${esc(data.ticker)}" class="text-[11px] text-indigo-300 hover:text-indigo-200 underline decoration-dotted underline-offset-2 text-left">${esc(setorLabel)}</button>
      ${tenure ? `<span class="text-[11px] text-slate-500 font-mono">· ${esc(tenure)}</span>` : ''}`;
  }

  // Card principal de resumo
  const heroEl = document.getElementById('assetEvoHero');
  if (heroEl) {
    const kv = (label, val, cls = 'text-slate-200') => `
      <div class="flex items-baseline justify-between gap-3 py-2">
        <dt class="text-xs text-slate-400">${label}</dt>
        <dd class="text-xs font-mono font-semibold text-right whitespace-nowrap ${cls}">${val}</dd>
      </div>`;

    if (sum.hasPosition) {
      const openTone = sum.lucroAberto >= 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300';
      const totalTone = sum.resultadoTotal >= 0 ? 'text-emerald-400' : 'text-rose-400';
      heroEl.innerHTML = `
        <div class="space-y-1.5">
          <span class="block text-xs text-slate-400">Patrimônio atual</span>
          <strong class="block text-2xl font-extrabold font-mono text-white">${formatMoney(sum.patrimonioAtual)}</strong>
          <div class="flex items-center gap-2 flex-wrap">
            <span class="px-2.5 py-1 rounded-full text-xs font-bold font-mono whitespace-nowrap ${openTone}">${formatSignedMoney(sum.lucroAberto)} (${formatSignedPercent(sum.rentabAberto)})</span>
            <span class="text-[11px] text-slate-400">resultado em aberto</span>
          </div>
        </div>
        <dl class="rounded-2xl bg-slate-950/80 border border-slate-800/80 px-3.5 divide-y divide-slate-800/70">
          ${kv('Posição atual', `${esc(formatNumber(sum.qtdAtual))} cotas · PM ${formatMoney(sum.precoMedio)}`, 'text-white')}
          ${kv('Cotação atual', `${formatMoney(sum.cotacaoAtual)}${sum.hasSavedQuote ? '' : ' (últ. negócio)'}`, 'text-white')}
          ${kv('Custo investido', formatMoney(sum.valorInvestido))}
          ${kv('Proventos recebidos', formatMoney(sum.proventosTotal), sum.proventosTotal > 0 ? 'text-emerald-400' : 'text-slate-300')}
          ${kv('Resultado total (c/ proventos)', `${formatSignedMoney(sum.resultadoTotal)} (${formatSignedPercent(sum.rentabTotal)})`, totalTone)}
        </dl>`;
    } else {
      const totalTone = sum.resultadoTotal >= 0 ? 'text-emerald-400' : 'text-rose-400';
      heroEl.innerHTML = `
        <div class="space-y-1.5">
          <span class="block text-xs text-slate-400">Resultado total da posição encerrada</span>
          <strong class="block text-2xl font-extrabold font-mono ${totalTone}">${formatSignedMoney(sum.resultadoTotal)}</strong>
          <span class="block text-[11px] text-slate-400">Retorno sobre o capital comprado: <b class="font-mono ${totalTone}">${formatSignedPercent(sum.rentabTotal)}</b></span>
        </div>
        <dl class="rounded-2xl bg-slate-950/80 border border-slate-800/80 px-3.5 divide-y divide-slate-800/70">
          ${kv('Total comprado', `${formatMoney(sum.totalComprado)} (${esc(formatNumber(sum.qtdComprada))})`)}
          ${kv('Total vendido', `${formatMoney(sum.totalVendido)} (${esc(formatNumber(sum.qtdVendida))})`)}
          ${kv('Resultado realizado', formatSignedMoney(sum.resultadoRealizado), sum.resultadoRealizado >= 0 ? 'text-emerald-400' : 'text-rose-400')}
          ${kv('Proventos recebidos', formatMoney(sum.proventosTotal), sum.proventosTotal > 0 ? 'text-emerald-400' : 'text-slate-300')}
        </dl>`;
    }
  }

  // Botões de modo e período do gráfico
  const btnVal = document.getElementById('assetEvoMode-valor');
  const btnPrc = document.getElementById('assetEvoMode-preco');
  if (btnVal && btnPrc) {
    const isVal = activeEvoMode === 'valor';
    btnVal.className = 'py-2 px-3 rounded-xl text-xs font-bold transition '
      + (isVal ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-300 hover:bg-slate-800/70');
    btnPrc.className = 'py-2 px-3 rounded-xl text-xs font-bold transition '
      + (!isVal ? 'bg-emerald-500 text-slate-950 shadow-md' : 'text-slate-300 hover:bg-slate-800/70');
  }

  const rangeChips = document.getElementById('assetEvoRangeChips');
  if (rangeChips) {
    const defs = [['1s', '1S'], ['1m', '1M'], ['6m', '6M'], ['12m', '1A'], ['tudo', 'Tudo']];
    rangeChips.innerHTML = defs.map(([id, label]) => {
      const on = activeEvoRange === id;
      const cls = on
        ? 'bg-emerald-500 border-emerald-500 text-slate-950 font-bold'
        : 'border-slate-700 text-slate-300 hover:bg-slate-800 font-semibold';
      return `<button type="button" data-click="setAssetEvoRange" data-arg="${id}" class="shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full text-xs border transition ${cls}">${label}</button>`;
    }).join('');
  }

  renderAssetEvolutionChart(data);

  // Indicadores detalhados
  const metricsEl = document.getElementById('assetEvoMetrics');
  if (metricsEl) {
    const kv = (label, val, cls = 'text-slate-200') => `
      <div class="flex items-baseline justify-between gap-3 py-2">
        <dt class="text-xs text-slate-400">${label}</dt>
        <dd class="text-xs font-mono font-semibold text-right whitespace-nowrap ${cls}">${val}</dd>
      </div>`;
    const realTone = sum.resultadoRealizado >= 0 ? 'text-emerald-400' : 'text-rose-400';
    metricsEl.innerHTML = `
      <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400">Indicadores do ativo</h3>
      <dl class="rounded-2xl bg-slate-950/80 border border-slate-800/80 px-3.5 divide-y divide-slate-800/70">
        ${kv('Resultado realizado (vendas)', formatSignedMoney(sum.resultadoRealizado), realTone)}
        ${kv('Proventos (últ. 12m)', formatMoney(sum.proventos12m), sum.proventos12m > 0 ? 'text-emerald-400' : 'text-slate-300')}
        ${kv('Yield on Cost (total)', sum.yocTotal > 0 ? formatPercent(sum.yocTotal) : '—', sum.yocTotal > 0 ? 'text-emerald-400' : 'text-slate-400')}
        ${sum.hasPosition ? kv('Yield on Cost (12m)', sum.yoc12m > 0 ? formatPercent(sum.yoc12m) : '—', sum.yoc12m > 0 ? 'text-emerald-400' : 'text-slate-400') : ''}
        ${kv('Comprado / vendido', `${esc(formatNumber(sum.qtdComprada))} / ${esc(formatNumber(sum.qtdVendida))}`)}
        ${kv('Taxas acumuladas', formatMoney(sum.totalTaxas))}
      </dl>
      ${sum.totalTaxas > 0 ? `<p class="text-[10px] font-mono text-slate-500">CBLC ${formatMoney(sum.totalTaxasCblc)} · Bovespa ${formatMoney(sum.totalTaxasBovespa)} · Corretagem ${formatMoney(sum.totalTaxasCorretagem)}</p>` : ''}`;
  }

  // Linha do tempo unificada
  const tlChipsEl = document.getElementById('assetEvoTimelineChips');
  const tlListEl = document.getElementById('assetEvoTimelineList');
  const tlCountEl = document.getElementById('assetEvoTimelineCount');

  if (tlCountEl) {
    tlCountEl.textContent = `${data.timeline.length} ${data.timeline.length === 1 ? 'evento' : 'eventos'}`;
  }

  if (tlChipsEl) {
    const defs = [
      ['todos', `Todos (${data.timeline.length})`],
      ['operacoes', `Operações (${sum.opsCount})`],
      ['proventos', `Proventos (${sum.provCount})`]
    ];
    tlChipsEl.innerHTML = defs.map(([id, label]) => {
      const on = activeEvoTimelineFilter === id;
      const cls = on
        ? 'bg-emerald-500 text-slate-950 border-emerald-500 font-bold'
        : 'bg-slate-900 hover:bg-slate-800 text-slate-300 border-slate-800 font-semibold';
      return `<button type="button" data-click="setAssetEvoTimelineFilter" data-arg="${id}" class="shrink-0 whitespace-nowrap px-3 py-1.5 rounded-full border text-[11px] transition ${cls}">${esc(label)}</button>`;
    }).join('');
  }

  if (tlListEl) {
    const filteredEvents = data.timeline.filter(ev => {
      if (activeEvoTimelineFilter === 'operacoes') return ev.kind !== 'provento';
      if (activeEvoTimelineFilter === 'proventos') return ev.kind === 'provento';
      return true;
    });

    if (!filteredEvents.length) {
      tlListEl.innerHTML = '<p class="text-xs text-slate-500 text-center py-4">Nenhum evento encontrado neste filtro.</p>';
    } else {
      const visible = filteredEvents.slice(0, 15).map(ev => renderTimelineCard(ev, esc)).join('');
      const rest = filteredEvents.length > 15
        ? `<details class="pt-1">
             <summary class="cursor-pointer text-xs font-semibold text-indigo-300 py-2 text-center select-none">Ver todos os ${filteredEvents.length} eventos</summary>
             <div class="space-y-2 pt-2">${filteredEvents.slice(15).map(ev => renderTimelineCard(ev, esc)).join('')}</div>
           </details>`
        : '';
      tlListEl.innerHTML = visible + rest;
    }
  }

  if (window.lucide) lucide.createIcons();
}

export function refreshAssetEvolutionIfOpen() {
  const sec = document.getElementById('tab-ativo');
  if (sec && !sec.classList.contains('hidden')) {
    renderAssetEvolution();
  }
}
