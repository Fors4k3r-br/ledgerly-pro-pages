// Relatórios auxiliares de IRPF: Bens e Direitos com discriminação pronta, Rendimentos por ficha RFB,
// Apuração Mensal (isenção R$ 20 mil, prejuízo acumulado e DARF), Operações e exportação PDF/Excel.

import { makeSheetXml, zipStore } from './excel-export.js';
import { buildIrpfReportDataset } from './irpf.js';
import { db } from '../core/state.js';
import { PROV_TIPOS, escapeSavedNoteText, isoToBR, toISODate } from '../core/utils.js';
import { queryAll } from '../core/database.js';
import { showToast } from '../ui/navigation.js';

const REPORT_VIEWS = ['irpf', 'rendimentos', 'apuracao', 'operacoes'];
let reportView = 'irpf';
let reportCache = null;

const reportBRL = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const reportSignedBRL = v => {
  const n = Number(v) || 0;
  if (Math.abs(n) < 0.005) return reportBRL(0);
  return (n > 0 ? '+' : '−') + reportBRL(Math.abs(n));
};
const reportQty = v => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 8 });

function initReportYearOptions() {
  const sel = document.getElementById('reportCalendarYear');
  if (!sel) return;
  const current = new Date().getFullYear();
  let firstYear = current;
  try {
    const firstPurchase = queryAll("SELECT data_operacao FROM operacoes WHERE tipo_ordem = 'C'")
      .map(r => toISODate(r.data_operacao)).filter(Boolean).sort()[0];
    if (firstPurchase) firstYear = Math.min(current, Number(firstPurchase.slice(0, 4)) || current);
  } catch (e) {
    console.warn('Não foi possível determinar a primeira compra para o filtro do IRPF:', e);
  }
  const years = [];
  for (let y = current; y >= firstYear; y--) years.push(y);
  const selected = sel.value && years.includes(Number(sel.value)) ? Number(sel.value) : current;
  sel.innerHTML = years.map(y => y === current
    ? `<option value="${y}">${y} — Exercício ${y + 1} (Prévia)</option>`
    : `<option value="${y}">${y} — Exercício ${y + 1}</option>`).join('');
  sel.value = String(selected);
}

function buildReportDataset(year) {
  const ops = queryAll(`
    SELECT o.id, o.data_operacao, o.ticker, o.especificacao, o.tipo_ordem,
           o.quantidade, o.preco_unitario, o.valor_operacao,
           o.taxa_cblc, o.taxa_bovespa, o.taxa_corretagem, o.corretora_id,
           c.nome AS corretora_nome, c.cnpj AS corretora_cnpj
    FROM operacoes o
    LEFT JOIN corretoras c ON c.id = o.corretora_id
    ORDER BY o.id ASC
  `);
  const proventos = queryAll(`
    SELECT p.id, p.ticker, p.tipo, p.data_pagamento, p.quantidade,
           p.valor_bruto, p.imposto, p.valor_liquido, p.observacao,
           c.nome AS corretora_nome
    FROM proventos p
    LEFT JOIN corretoras c ON c.id = p.corretora_id
    ORDER BY p.data_pagamento ASC, p.id ASC
  `);
  return buildIrpfReportDataset({ year, ops, proventos });
}

function reportSummaryCard(label, value, sub = '', valCls = 'text-white') {
  return `
    <div class="glass-card rounded-xl p-3 min-w-0">
      <span class="block text-[10px] leading-tight text-slate-400">${label}</span>
      <strong class="block mt-1 text-sm font-bold font-mono ${valCls} break-words">${value}</strong>
      ${sub ? `<span class="block mt-1 text-[10px] text-slate-500">${sub}</span>` : ''}
    </div>`;
}

function reportEmpty(msg) {
  return `<div class="glass-card rounded-2xl p-5 text-center text-xs text-slate-400">${msg}</div>`;
}

async function copyTextToClipboard(text, successMsg) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg, 'success');
  } catch (err) {
    console.warn('Falha ao copiar texto do IRPF:', err);
    showToast('Não foi possível copiar automaticamente.', 'error');
  }
}

export async function copyIrpfDiscriminacao(ticker) {
  if (!reportCache) return;
  const item = (reportCache.bensEDireitos || []).find(x => x.ticker === ticker);
  if (!item) {
    showToast('Ativo não encontrado no relatório atual.', 'error');
    return;
  }
  await copyTextToClipboard(item.discriminacao, `Discriminação de ${item.ticker} copiada!`);
}

export async function copyIrpfAllDiscriminacoes() {
  if (!reportCache || !reportCache.bensEDireitos.length) {
    showToast('Nenhum bem para copiar neste ano.', 'info');
    return;
  }
  const lines = reportCache.bensEDireitos.map(x =>
    `[${x.fiscal.grupoCodigo} · ${x.ticker}]\n` +
    `31/12/${reportCache.prevYear}: ${reportBRL(x.prevCost)} | 31/12/${reportCache.year}: ${reportBRL(x.nowCost)}\n` +
    `Discriminação: ${x.discriminacao}`
  );
  await copyTextToClipboard(lines.join('\n\n'), `Todas as ${reportCache.bensEDireitos.length} discriminações copiadas!`);
}

// =========================================================================
// SUB-ABA 1: BENS E DIREITOS (Grupo/Código RFB + Discriminação pronta)
// =========================================================================
function renderReportIRPF(d) {
  const esc = escapeSavedNoteText;
  const rows = d.bensEDireitos || [];
  const groups = d.bensPorGrupo || [];

  const groupsBlock = groups.length ? `
    <div class="glass-card rounded-2xl p-3.5 space-y-2">
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-xs font-bold text-white">Resumo por Grupo / Código RFB</h3>
        <button type="button" data-click="copyIrpfAllDiscriminacoes" class="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-emerald-300 transition inline-flex items-center gap-1 whitespace-nowrap">
          <i data-lucide="copy" class="w-3.5 h-3.5"></i>
          <span>Copiar tudo</span>
        </button>
      </div>
      <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
        ${groups.map(g => `
          <div class="flex items-baseline justify-between gap-2 py-2 text-[11px]">
            <dt class="text-slate-300 min-w-0 truncate">${esc(g.label)} <span class="text-slate-500">(${g.count})</span></dt>
            <dd class="font-mono font-bold text-white whitespace-nowrap shrink-0">${reportBRL(g.nowCost)}</dd>
          </div>`).join('')}
      </dl>
    </div>` : '';

  const cardsHtml = rows.length ? rows.map(x => `
    <article class="glass-card rounded-2xl p-3.5 space-y-2.5 border border-slate-800">
      <div class="space-y-1">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <strong class="font-mono text-sm font-extrabold text-white shrink-0">${esc(x.ticker)}</strong>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 whitespace-nowrap">Grupo ${esc(x.fiscal.grupo)} · Cód. ${esc(x.fiscal.codigo)}</span>
          </div>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 whitespace-nowrap shrink-0">${esc(x.fiscal.categoria)}</span>
        </div>
        <p class="text-[11px] text-slate-500 truncate">${esc(x.especificacao || x.fiscal.descricaoRFB)}</p>
      </div>

      <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
        <div class="flex items-baseline justify-between gap-2 py-2 text-xs">
          <dt class="text-slate-400">Situação em 31/12/${d.prevYear}</dt>
          <dd class="text-right font-mono whitespace-nowrap">
            <strong class="text-slate-200">${reportBRL(x.prevCost)}</strong>
            <span class="block text-[10px] text-slate-500">${x.prevQty > 0 ? `Qtd. ${reportQty(x.prevQty)} · PM ${reportBRL(x.prevPm)}` : 'Zerada'}</span>
          </dd>
        </div>
        <div class="flex items-baseline justify-between gap-2 py-2 text-xs">
          <dt class="text-slate-400">Situação em 31/12/${d.year}</dt>
          <dd class="text-right font-mono whitespace-nowrap">
            <strong class="${x.nowQty > 0 ? 'text-emerald-400' : 'text-slate-400'}">${reportBRL(x.nowCost)}</strong>
            <span class="block text-[10px] text-slate-500">${x.nowQty > 0 ? `Qtd. ${reportQty(x.nowQty)} · PM ${reportBRL(x.nowPm)}` : 'Encerrada no ano'}</span>
          </dd>
        </div>
      </dl>

      <div class="rounded-xl bg-slate-900/80 border border-slate-800 p-2.5 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Discriminação sugerida</span>
          <button type="button" data-click="copyIrpfDiscriminacao" data-arg="${esc(x.ticker)}" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold transition inline-flex items-center gap-1 whitespace-nowrap">
            <i data-lucide="copy" class="w-3 h-3"></i>
            <span>Copiar</span>
          </button>
        </div>
        <p class="text-[11px] leading-relaxed text-slate-300">${esc(x.discriminacao)}</p>
      </div>
    </article>`).join('') : reportEmpty('Nenhuma posição encontrada para os dois encerramentos.');

  return `
    <div class="grid grid-cols-2 gap-2">
      ${reportSummaryCard(`Custo em 31/12/${d.prevYear}`, reportBRL(d.totals.custoAnterior), 'Custo de aquisição')}
      ${reportSummaryCard(`Custo em 31/12/${d.year}`, reportBRL(d.totals.custoAtual), 'Custo de aquisição', 'text-emerald-400')}
    </div>
    ${groupsBlock}
    <div class="flex items-center justify-between gap-2 pt-1">
      <h2 class="text-sm font-bold text-white">Bens e Direitos — por ativo</h2>
      <span class="text-[10px] text-slate-500">${rows.length} ${rows.length === 1 ? 'ativo' : 'ativos'}</span>
    </div>
    ${cardsHtml}
    <div class="rounded-xl border border-slate-800 p-3 text-[11px] leading-relaxed text-slate-400">
      Os valores representam o custo de aquisição ponderado (compras + taxas), não a cotação de mercado em 31/12. Confira o CNPJ do emissor (ou da administradora, no caso de FIIs/ETFs) diretamente no informe de rendimentos antes de enviar a declaração.
    </div>`;
}

// =========================================================================
// SUB-ABA 2: RENDIMENTOS (Isentos vs. Tributação Exclusiva)
// =========================================================================
function renderFichaList(title, subtitle, badgeCls, rows, mode, esc) {
  if (!rows.length) return '';
  return `
    <div class="space-y-2">
      <div class="space-y-0.5 pt-1">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-xs font-bold text-white">${title}</h3>
          <span class="px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${badgeCls}">${rows.length} ${rows.length === 1 ? 'ativo' : 'ativos'}</span>
        </div>
        <p class="text-[11px] text-slate-500">${subtitle}</p>
      </div>
      ${rows.map(x => `
        <article class="glass-card rounded-2xl p-3.5 border border-slate-800 space-y-2">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <strong class="font-mono text-sm font-extrabold text-white">${esc(x.ticker)}</strong>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300 whitespace-nowrap">Cód. ${esc(x.codigoRFB)}</span>
            </div>
            <strong class="font-mono text-sm font-extrabold text-emerald-400 whitespace-nowrap shrink-0">${reportBRL(x.liquido)}</strong>
          </div>
          <p class="text-[10px] text-slate-400">${esc(x.codigoLabel)}</p>
          ${mode === 'exclusiva' ? `
            <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
              <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]">
                <dt class="text-slate-400">Valor bruto</dt>
                <dd class="font-mono text-slate-200 whitespace-nowrap">${reportBRL(x.bruto)}</dd>
              </div>
              <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]">
                <dt class="text-slate-400">IR retido na fonte</dt>
                <dd class="font-mono text-amber-300 whitespace-nowrap">${reportBRL(x.imposto)}</dd>
              </div>
              <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]">
                <dt class="text-slate-400">Valor líquido a declarar</dt>
                <dd class="font-mono font-bold text-emerald-400 whitespace-nowrap">${reportBRL(x.liquido)}</dd>
              </div>
            </dl>` : `
            <p class="text-[10px] font-mono text-slate-500">${x.count} ${x.count === 1 ? 'pagamento' : 'pagamentos'} · ${Object.entries(x.tipos).map(([k, v]) => `${esc(PROV_TIPOS[k] || k)}: ${reportBRL(v)}`).join(' · ')}</p>`}
        </article>`).join('')}
    </div>`;
}

function renderReportIncome(d) {
  const esc = escapeSavedNoteText;
  const f = d.incomeFichas;
  const hasAny = d.rendimentos.length > 0 || d.totals.lucroIsentoAcoes > 0;

  const lucroIsentoBlock = d.totals.lucroIsentoAcoes > 0 ? `
    <div class="glass-card rounded-2xl p-3.5 border border-emerald-500/30 space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300">Rendimentos Isentos · Cód. 20</span>
        <strong class="font-mono text-sm font-extrabold text-emerald-400 whitespace-nowrap">${reportBRL(d.totals.lucroIsentoAcoes)}</strong>
      </div>
      <p class="text-[11px] text-slate-300">Ganhos líquidos em vendas de ações no mercado à vista com alienações mensais de até R$ 20.000,00.</p>
    </div>` : '';

  return `
    <div class="grid grid-cols-2 gap-2">
      ${reportSummaryCard('Isentos (Div. / Rend.)', reportBRL(d.totals.isentosProventos), 'Ficha Isentos (Cód. 09/26)', 'text-emerald-400')}
      ${reportSummaryCard('Trib. Exclusiva (JCP)', reportBRL(d.totals.jcpLiquido), `Líquido · IR ${reportBRL(d.totals.jcpIr)}`, 'text-indigo-300')}
      ${reportSummaryCard('Lucro isento ações', reportBRL(d.totals.lucroIsentoAcoes), 'Vendas ≤ R$ 20 mil (Cód. 20)', d.totals.lucroIsentoAcoes > 0 ? 'text-emerald-400' : 'text-white')}
      ${reportSummaryCard('IR retido na fonte', reportBRL(d.totals.impostoRetido), `${d.rendimentos.length} lançamentos`, 'text-amber-300')}
    </div>
    ${lucroIsentoBlock}
    ${hasAny ? `
      ${renderFichaList('Rendimentos Isentos e Não Tributáveis', 'Dividendos (Cód. 09) e Rendimentos de FII/FIAGRO (Cód. 26).', 'bg-emerald-500/15 text-emerald-300', f.isentos, 'isentos', esc)}
      ${renderFichaList('Tributação Exclusiva / Definitiva', 'Juros sobre Capital Próprio (Cód. 10) — declarar pelo valor líquido creditado.', 'bg-indigo-500/15 text-indigo-300', f.exclusiva, 'exclusiva', esc)}
      ${renderFichaList('Outros / Amortizações', 'Amortizações reduzem o custo de aquisição em Bens e Direitos.', 'bg-slate-800 text-slate-300', f.outros, 'outros', esc)}
    ` : reportEmpty('Nenhum provento ou ganho isento registrado no ano selecionado.')}`;
}

// =========================================================================
// SUB-ABA 3: APURAÇÃO MENSAL (Vendas, Isenção R$ 20 mil, Prejuízo e DARF)
// =========================================================================
function renderReportApuracao(d) {
  const esc = escapeSavedNoteText;
  const months = d.monthlyApuracao || [];
  const startLoss = d.lossCarryStartOfYear || { comuns: 0, fii: 0 };
  const endLoss = d.lossCarryEndOfYear || { comuns: 0, fii: 0 };

  const carryBox = `
    <div class="glass-card rounded-2xl p-3.5 space-y-2 border border-slate-800">
      <h3 class="text-xs font-bold text-white">Prejuízo acumulado para compensação</h3>
      <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
        <div class="flex items-baseline justify-between gap-2 py-2 text-[11px]">
          <dt class="text-slate-400">Operações comuns (início → fim de ${d.year})</dt>
          <dd class="font-mono text-slate-200 whitespace-nowrap">${reportBRL(startLoss.comuns)} → <strong class="${endLoss.comuns > 0 ? 'text-amber-300' : 'text-white'}">${reportBRL(endLoss.comuns)}</strong></dd>
        </div>
        <div class="flex items-baseline justify-between gap-2 py-2 text-[11px]">
          <dt class="text-slate-400">FIIs / FIAGRO (início → fim de ${d.year})</dt>
          <dd class="font-mono text-slate-200 whitespace-nowrap">${reportBRL(startLoss.fii)} → <strong class="${endLoss.fii > 0 ? 'text-amber-300' : 'text-white'}">${reportBRL(endLoss.fii)}</strong></dd>
        </div>
      </dl>
    </div>`;

  const monthsHtml = months.length ? months.map(m => {
    const badges = [];
    if (m.isAcoesIsento) {
      badges.push('<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 whitespace-nowrap">Isento ≤ R$ 20 mil</span>');
    } else if (m.acimaLimite20k) {
      badges.push('<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 whitespace-nowrap">Ações > R$ 20 mil</span>');
    }
    if (m.darfTotal > 0.005) {
      badges.push(m.darfAbaixoMinimo
        ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 whitespace-nowrap">DARF < R$ 10 (acumula)</span>'
        : '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-300 whitespace-nowrap">DARF Cód. 6015</span>');
    } else {
      badges.push('<span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-400 whitespace-nowrap">Sem DARF</span>');
    }

    const kv = (label, val, cls = 'text-slate-200') => `
      <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]">
        <dt class="text-slate-400">${label}</dt>
        <dd class="font-mono text-right whitespace-nowrap ${cls}">${val}</dd>
      </div>`;

    const hasAcoes = m.acoesVendasBrutas > 0;
    const hasEtfBdr = m.etfBdrVendasBrutas > 0;
    const hasFii = m.fiiVendasBrutas > 0;

    return `
      <article class="glass-card rounded-2xl p-3.5 border ${m.darfTotal >= 10 ? 'border-rose-500/30' : 'border-slate-800'} space-y-2.5">
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-2">
            <strong class="text-sm font-extrabold text-white">${esc(m.monthLabel)}</strong>
            <strong class="font-mono text-sm font-extrabold ${m.darfTotal >= 10 ? 'text-rose-300' : m.darfTotal > 0 ? 'text-indigo-300' : 'text-slate-400'} whitespace-nowrap">
              ${m.darfTotal > 0.005 ? `DARF ${reportBRL(m.darfTotal)}` : 'R$ 0,00'}
            </strong>
          </div>
          <div class="flex items-center gap-1.5 flex-wrap">${badges.join('')}</div>
        </div>

        <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
          ${hasAcoes ? kv('Vendas de ações (bruto)', reportBRL(m.acoesVendasBrutas), m.acimaLimite20k ? 'text-amber-300 font-semibold' : 'text-slate-200') : ''}
          ${hasAcoes ? kv('Resultado ações', `${reportSignedBRL(m.acoesResultado)}${m.isAcoesIsento ? ' (isento)' : ''}`, m.acoesResultado >= 0 ? 'text-emerald-400' : 'text-rose-400') : ''}
          ${hasEtfBdr ? kv('Vendas ETFs / BDRs (bruto)', reportBRL(m.etfBdrVendasBrutas)) : ''}
          ${hasEtfBdr ? kv('Resultado ETFs / BDRs', reportSignedBRL(m.etfBdrResultado), m.etfBdrResultado >= 0 ? 'text-emerald-400' : 'text-rose-400') : ''}
          ${m.prejuizoCompensadoComuns > 0 ? kv('Prejuízo compensado (comuns)', `−${reportBRL(m.prejuizoCompensadoComuns)}`, 'text-indigo-300') : ''}
          ${m.darfComuns > 0 ? kv('IR Operações Comuns (15%)', reportBRL(m.darfComuns), 'text-rose-300 font-bold') : ''}
          ${hasFii ? kv('Vendas FIIs / FIAGRO (bruto)', reportBRL(m.fiiVendasBrutas)) : ''}
          ${hasFii ? kv('Resultado FIIs / FIAGRO', reportSignedBRL(m.fiiResultado), m.fiiResultado >= 0 ? 'text-emerald-400' : 'text-rose-400') : ''}
          ${m.prejuizoCompensadoFii > 0 ? kv('Prejuízo compensado (FIIs)', `−${reportBRL(m.prejuizoCompensadoFii)}`, 'text-indigo-300') : ''}
          ${m.darfFii > 0 ? kv('IR FIIs / FIAGRO (20%)', reportBRL(m.darfFii), 'text-rose-300 font-bold') : ''}
          ${m.prejuizoRestanteComuns > 0 ? kv('Prejuízo a carregar (comuns)', reportBRL(m.prejuizoRestanteComuns), 'text-amber-300') : ''}
          ${m.prejuizoRestanteFii > 0 ? kv('Prejuízo a carregar (FIIs)', reportBRL(m.prejuizoRestanteFii), 'text-amber-300') : ''}
        </dl>

        ${m.dayTradeTickers.length ? `
          <div class="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200 leading-relaxed">
            <strong>Atenção (possível Day Trade):</strong> houve compra e venda no mesmo pregão para <span class="font-mono font-bold">${esc(m.dayTradeTickers.join(', '))}</span>. Operações Day Trade têm alíquota de 20%, não entram na isenção de R$ 20 mil e exigem apuração separada.
          </div>` : ''}
      </article>`;
  }).join('') : reportEmpty(`Nenhuma venda registrada em ${d.year}. Sem apuração mensal de DARF.`);

  return `
    <div class="grid grid-cols-2 gap-2">
      ${reportSummaryCard('DARF estimado no ano', reportBRL(d.totals.darfAno), `Comuns ${reportBRL(d.totals.darfComuns)} · FIIs ${reportBRL(d.totals.darfFii)}`, d.totals.darfAno > 0 ? 'text-rose-300' : 'text-emerald-400')}
      ${reportSummaryCard('Lucro isento ações', reportBRL(d.totals.lucroIsentoAcoes), 'Vendas ≤ R$ 20 mil/mês', 'text-emerald-400')}
    </div>
    ${carryBox}
    <div class="flex items-center justify-between gap-2 pt-1">
      <h2 class="text-sm font-bold text-white">Apuração mensal de vendas</h2>
      <span class="text-[10px] text-slate-500">${months.length} ${months.length === 1 ? 'mês com venda' : 'meses com venda'}</span>
    </div>
    ${monthsHtml}
    <p class="text-[10px] leading-relaxed text-slate-500">
      Cálculo auxiliar para swing trade (15% em Operações Comuns com isenção para vendas de ações até R$ 20.000/mês; 20% em FIIs/FIAGRO sem isenção). Não deduz IRRF ("dedo-duro") automaticamente nem separa Day Trade; confirme antes de emitir o DARF (código 6015).
    </p>`;
}

// =========================================================================
// SUB-ABA 4: OPERAÇÕES DO ANO
// =========================================================================
function renderReportOperations(d) {
  const esc = escapeSavedNoteText;
  const rows = d.annualByTicker;
  return `
    <div class="grid grid-cols-2 gap-2">
      ${reportSummaryCard('Vendas líquidas registradas', reportBRL(d.totals.vendas))}
      ${reportSummaryCard('Resultado estimado', reportSignedBRL(d.totals.resultado), 'Preço médio líquido de taxas', d.totals.resultado >= 0 ? 'text-emerald-400' : 'text-rose-400')}
    </div>
    <h2 class="text-sm font-bold text-white pt-1">Resumo por ativo</h2>
    ${rows.length ? rows.map(x => `
      <article class="glass-card rounded-2xl p-3.5 border border-slate-800 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <strong class="font-mono text-sm font-extrabold text-white">${esc(x.ticker)}</strong>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-300">${esc(x.categoria)}</span>
          </div>
          <span class="text-[10px] text-slate-500 whitespace-nowrap">${x.operacoes} ${x.operacoes === 1 ? 'operação' : 'operações'}</span>
        </div>
        <dl class="rounded-xl bg-slate-950/80 border border-slate-800/80 px-3 divide-y divide-slate-800/70">
          <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]"><dt class="text-slate-400">Compras</dt><dd class="font-mono text-slate-200">${reportBRL(x.compras)}</dd></div>
          <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]"><dt class="text-slate-400">Vendas líquidas</dt><dd class="font-mono text-slate-200">${reportBRL(x.vendas)}</dd></div>
          <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]"><dt class="text-slate-400">Taxas</dt><dd class="font-mono text-slate-200">${reportBRL(x.taxas)}</dd></div>
          <div class="flex items-baseline justify-between gap-2 py-1.5 text-[11px]"><dt class="text-slate-400">Resultado em vendas</dt><dd class="font-mono font-bold ${x.resultado >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${reportSignedBRL(x.resultado)}</dd></div>
        </dl>
      </article>`).join('') : reportEmpty('Nenhuma operação registrada no ano selecionado.')}`;
}

export function setReportView(view) {
  reportView = REPORT_VIEWS.includes(view) ? view : 'irpf';
  renderReports();
}

export function renderReports() {
  if (!db) return;
  initReportYearOptions();
  const year = Number(document.getElementById('reportCalendarYear')?.value) || new Date().getFullYear();
  reportCache = buildReportDataset(year);
  const root = document.getElementById('reportsContent');
  if (!root) return;

  if (reportView === 'rendimentos') root.innerHTML = renderReportIncome(reportCache);
  else if (reportView === 'apuracao') root.innerHTML = renderReportApuracao(reportCache);
  else if (reportView === 'operacoes') root.innerHTML = renderReportOperations(reportCache);
  else root.innerHTML = renderReportIRPF(reportCache);

  REPORT_VIEWS.forEach(v => {
    const b = document.getElementById('reportTab-' + v);
    if (!b) return;
    const on = v === reportView;
    b.className = 'rounded-xl py-2.5 px-2 text-xs font-bold border transition '
      + (on ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-slate-900 text-slate-400 border-slate-800 hover:bg-slate-800/70');
  });

  if (window.lucide) lucide.createIcons();
}

function getReportExportData() {
  const year = Number(document.getElementById('reportCalendarYear')?.value) || new Date().getFullYear();
  return buildReportDataset(year);
}

// =========================================================================
// EXPORTAÇÃO PDF (A4 Paisagem com Bens/Discriminação, Fichas, Apuração e Operações)
// =========================================================================
export function exportReportsPDF() {
  const d = getReportExportData();
  const win = window.open('', '_blank');
  if (!win) {
    showToast('O navegador bloqueou a janela de impressão. Permita pop-ups para exportar o PDF.', 'error');
    return;
  }
  const money = v => reportBRL(v);
  const esc = escapeSavedNoteText;

  const bensRows = d.bensEDireitos.map(x => `
    <tr>
      <td><strong>${esc(x.ticker)}</strong></td>
      <td>${esc(x.fiscal.grupoCodigo)} (${esc(x.fiscal.categoria)})</td>
      <td class="num">${reportQty(x.prevQty)}</td>
      <td class="num">${money(x.prevCost)}</td>
      <td class="num">${reportQty(x.nowQty)}</td>
      <td class="num">${money(x.nowCost)}</td>
      <td>${esc(x.discriminacao)}</td>
    </tr>`).join('');

  const apuracaoRows = d.monthlyApuracao.map(m => `
    <tr>
      <td>${esc(m.monthLabel)}</td>
      <td class="num">${money(m.acoesVendasBrutas)}</td>
      <td>${m.isAcoesIsento ? 'Isento ≤ 20k' : m.acimaLimite20k ? 'Tributável > 20k' : '—'}</td>
      <td class="num">${money(m.acoesResultado)}</td>
      <td class="num">${money(m.etfBdrResultado)}</td>
      <td class="num">${money(m.darfComuns)}</td>
      <td class="num">${money(m.fiiResultado)}</td>
      <td class="num">${money(m.darfFii)}</td>
      <td class="num"><strong>${money(m.darfTotal)}</strong></td>
    </tr>`).join('');

  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Ledgerly Pro — Relatório IRPF ${d.year}</title><style>body{font:11px Arial,sans-serif;color:#172033;margin:20px}h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;margin:20px 0 6px}p{line-height:1.45;margin:4px 0 8px}.muted{color:#596579;font-size:10px}@page{size:A4 landscape}table{width:100%;border-collapse:collapse;margin:6px 0 14px}th,td{border:1px solid #d7dce5;padding:5px 6px;text-align:left;font-size:10px;vertical-align:top}th{background:#eef1f6}.num{text-align:right;white-space:nowrap}.note{background:#f5f6f8;padding:10px;border-left:3px solid #d39b32}@media print{body{margin:10mm}h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body>
    <h1>Ledgerly Pro — Relatório Auxiliar para IRPF</h1>
    <p>Ano-calendário ${d.year} · Exercício ${d.year + 1}</p>

    <h2>1. Bens e Direitos — custo de aquisição e discriminação</h2>
    <p>Custo total em 31/12/${d.prevYear}: <strong>${money(d.totals.custoAnterior)}</strong> · Custo total em 31/12/${d.year}: <strong>${money(d.totals.custoAtual)}</strong></p>
    <table><thead><tr><th>Ativo</th><th>Grupo/Cód.</th><th class="num">Qtd. ${d.prevYear}</th><th class="num">Custo 31/12/${d.prevYear}</th><th class="num">Qtd. ${d.year}</th><th class="num">Custo 31/12/${d.year}</th><th>Discriminação sugerida</th></tr></thead>
    <tbody>${bensRows || '<tr><td colspan="7">Nenhuma posição encontrada.</td></tr>'}</tbody></table>

    <h2>2. Rendimentos — por ficha da Receita Federal</h2>
    <p>Isentos (Dividendos/Rend.): <strong>${money(d.totals.isentosProventos)}</strong> · Lucro isento ações (Cód. 20): <strong>${money(d.totals.lucroIsentoAcoes)}</strong> · Tributação Exclusiva (JCP líq.): <strong>${money(d.totals.jcpLiquido)}</strong> (IR retido: ${money(d.totals.jcpIr)})</p>
    <table><thead><tr><th>Ficha RFB</th><th>Cód.</th><th>Ativo</th><th>Tipo</th><th>Pagamento</th><th class="num">Bruto</th><th class="num">IR Retido</th><th class="num">Líquido</th></tr></thead>
    <tbody>${d.rendimentos.length ? d.rendimentos.map(x => `<tr><td>${esc(x.ficha.fichaLabel)}</td><td>${esc(x.ficha.codigoRFB)}</td><td>${esc(x.ticker)}</td><td>${esc(x.tipoLabel)}</td><td>${esc(isoToBR(x.data_pagamento))}</td><td class="num">${money(x.valor_bruto)}</td><td class="num">${money(x.imposto)}</td><td class="num">${money(x.valor_liquido)}</td></tr>`).join('') : '<tr><td colspan="8">Nenhum provento registrado no ano.</td></tr>'}</tbody></table>

    <h2>3. Apuração Mensal de Vendas e DARF (Swing Trade)</h2>
    <p>DARF estimado no ano: <strong>${money(d.totals.darfAno)}</strong> · Prejuízo acumulado ao fim de ${d.year}: Comuns <strong>${money(d.lossCarryEndOfYear.comuns)}</strong> · FIIs <strong>${money(d.lossCarryEndOfYear.fii)}</strong></p>
    <table><thead><tr><th>Mês</th><th class="num">Vendas Ações</th><th>Isenção 20k</th><th class="num">Result. Ações</th><th class="num">Result. ETF/BDR</th><th class="num">DARF 15%</th><th class="num">Result. FIIs</th><th class="num">DARF 20%</th><th class="num">DARF Total</th></tr></thead>
    <tbody>${apuracaoRows || '<tr><td colspan="9">Nenhuma venda registrada no ano.</td></tr>'}</tbody></table>

    <h2>4. Operações do ano</h2>
    <p>Vendas líquidas registradas: <strong>${money(d.totals.vendas)}</strong> · Resultado estimado: <strong>${money(d.totals.resultado)}</strong></p>
    <table><thead><tr><th>Data</th><th>Tipo</th><th>Ativo</th><th>Categoria</th><th>Corretora</th><th class="num">Quantidade</th><th class="num">Valor bruto</th><th class="num">Taxas</th><th class="num">Resultado venda</th></tr></thead>
    <tbody>${d.operations.length ? d.operations.map(x => `<tr><td>${esc(isoToBR(x.data))}</td><td>${esc(x.tipo)}</td><td>${esc(x.ticker)}</td><td>${esc(x.categoria)}</td><td>${esc(x.corretora || '—')}</td><td class="num">${reportQty(x.quantidade)}</td><td class="num">${money(x.valor)}</td><td class="num">${money(x.taxas)}</td><td class="num">${x.resultado === null ? '—' : money(x.resultado)}</td></tr>`).join('') : '<tr><td colspan="9">Nenhuma operação registrada no ano.</td></tr>'}</tbody></table>

    <p class="note">Relatório auxiliar baseado nos lançamentos cadastrados no Ledgerly Pro. Não substitui a declaração oficial nem o informe de rendimentos das corretoras. Confira CNPJ, eventos societários, IRRF e eventuais operações de Day Trade antes de transmitir a declaração ou emitir DARF.</p>
    <p class="muted">Gerado em ${new Date().toLocaleString('pt-BR')}.</p>
  </body></html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    try { win.focus(); win.print(); }
    catch (_) { showToast('Não foi possível abrir a impressão neste navegador.', 'error'); }
  }, 350);
}

// =========================================================================
// EXPORTAÇÃO EXCEL (.xlsx com 4 abas: Bens e Direitos, Rendimentos, Apuração Mensal, Operações)
// =========================================================================
export function exportReportsExcel() {
  const d = getReportExportData();

  const assets = [
    ['Ativo', 'Categoria', 'Grupo RFB', 'Código RFB', 'Descrição', 'Corretora(s)', `Quantidade 31/12/${d.prevYear}`, `Preço médio 31/12/${d.prevYear}`, `Custo 31/12/${d.prevYear}`, `Quantidade 31/12/${d.year}`, `Preço médio 31/12/${d.year}`, `Custo 31/12/${d.year}`, 'Discriminação sugerida'],
    ...d.bensEDireitos.map(x => [
      x.ticker, x.fiscal.categoria, x.fiscal.grupo, x.fiscal.codigo, x.especificacao,
      x.corretorasNomes.join(' / '),
      x.prevQty, x.prevQty > 0 ? x.prevPm : '', x.prevCost,
      x.nowQty, x.nowQty > 0 ? x.nowPm : '', x.nowCost,
      x.discriminacao
    ])
  ];

  const income = [
    ['Ficha RFB', 'Código RFB', 'Data de pagamento', 'Ativo', 'Tipo', 'Corretora', 'Valor bruto', 'Imposto retido', 'Valor líquido'],
    ...d.rendimentos.map(x => [
      x.ficha.fichaLabel, x.ficha.codigoRFB, x.data_pagamento, x.ticker, x.tipoLabel,
      x.corretora_nome || '', Number(x.valor_bruto) || 0, Number(x.imposto) || 0, Number(x.valor_liquido) || 0
    ])
  ];

  const apuracao = [
    ['Mês', 'Vendas Ações (bruto)', 'Isenção R$ 20 mil', 'Lucro Isento Ações (Cód. 20)', 'Resultado Ações', 'Vendas ETFs/BDRs (bruto)', 'Resultado ETFs/BDRs', 'Prej. Acum. Comuns (fim mês)', 'DARF Comuns (15%)', 'Vendas FIIs (bruto)', 'Resultado FIIs', 'Prej. Acum. FIIs (fim mês)', 'DARF FIIs (20%)', 'DARF Total (Cód. 6015)', 'Aviso Day Trade'],
    ...d.monthlyApuracao.map(m => [
      m.monthLabel, m.acoesVendasBrutas, m.isAcoesIsento ? 'Sim' : (m.acimaLimite20k ? 'Não (> 20k)' : '—'),
      m.lucroIsentoAcoes, m.acoesResultado, m.etfBdrVendasBrutas, m.etfBdrResultado,
      m.prejuizoRestanteComuns, m.darfComuns, m.fiiVendasBrutas, m.fiiResultado,
      m.prejuizoRestanteFii, m.darfFii, m.darfTotal,
      m.dayTradeTickers.length ? m.dayTradeTickers.join(', ') : ''
    ])
  ];

  const operations = [
    ['Data', 'Tipo', 'Ativo', 'Categoria', 'Corretora', 'Quantidade', 'Valor bruto', 'Taxas', 'Resultado estimado da venda'],
    ...d.operations.map(x => [
      x.data, x.tipo, x.ticker, x.categoria, x.corretora || '',
      x.quantidade, x.valor, x.taxas, x.resultado === null ? '' : x.resultado
    ])
  ];

  const files = [
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
    },
    {
      name: '_rels/.rels',
      data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'
    },
    {
      name: 'xl/workbook.xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bens e Direitos" sheetId="1" r:id="rId1"/><sheet name="Rendimentos" sheetId="2" r:id="rId2"/><sheet name="Apuracao Mensal" sheetId="3" r:id="rId3"/><sheet name="Operacoes" sheetId="4" r:id="rId4"/></sheets></workbook>'
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/></Relationships>'
    },
    { name: 'xl/worksheets/sheet1.xml', data: makeSheetXml(assets) },
    { name: 'xl/worksheets/sheet2.xml', data: makeSheetXml(income) },
    { name: 'xl/worksheets/sheet3.xml', data: makeSheetXml(apuracao) },
    { name: 'xl/worksheets/sheet4.xml', data: makeSheetXml(operations) }
  ];

  const blob = zipStore(files);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Ledgerly_IRPF_${d.year}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  showToast('Planilha Excel gerada (4 abas).', 'success');
}
