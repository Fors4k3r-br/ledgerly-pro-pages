// Motor puro do Painel de Desempenho e Saúde da Carteira.
// Calcula retorno consolidado real, Yield on Cost, impacto de taxas, contribuidores,
// distribuição setorial, concentração, diagnóstico de saúde (0-100) e séries temporais.

import { toISODate } from '../core/utils.js';
import { classifyTicker } from './sectors.js';

const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

function round2(v) {
  return Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;
}

function isoFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function filterSnapshotsByRange(snapshots, range, todayIso) {
  if (!Array.isArray(snapshots) || !snapshots.length) return [];
  const sorted = snapshots
    .filter(s => s && s.data_referencia)
    .slice()
    .sort((a, b) => String(a.data_referencia).localeCompare(String(b.data_referencia)));
  if (range === 'tudo' || !todayIso) return sorted;

  const baseDate = new Date(`${todayIso}T12:00:00`);
  const y = baseDate.getFullYear();
  const m = baseDate.getMonth();
  const dd = baseDate.getDate();
  const cutoffDate = {
    '1m': new Date(y, m - 1, dd),
    '6m': new Date(y, m - 6, dd),
    '12m': new Date(y - 1, m, dd)
  }[range];
  if (!cutoffDate) return sorted;

  const startIso = isoFromDate(cutoffDate);
  const filtered = sorted.filter(s => String(s.data_referencia) >= startIso);
  return filtered.length ? filtered : sorted.slice(-1);
}

function buildLast12MonthsProventos(proventos, todayIso) {
  const baseDate = todayIso ? new Date(`${todayIso}T12:00:00`) : new Date();
  const buckets = [];
  const map = new Map();
  for (let i = 11; i >= 0; i--) {
    const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const label = `${MONTH_SHORT[d.getMonth()]}/${String(d.getFullYear()).slice(-2)}`;
    const item = { ym, label, valor: 0, count: 0 };
    buckets.push(item);
    map.set(ym, item);
  }

  for (const p of proventos || []) {
    const iso = toISODate(p.data_pagamento);
    if (!iso) continue;
    const ym = iso.slice(0, 7);
    const b = map.get(ym);
    if (b) {
      b.valor += Number(p.valor_liquido) || 0;
      b.count += 1;
    }
  }

  buckets.forEach(b => { b.valor = round2(b.valor); });
  return buckets;
}

export function buildPortfolioHealthAndPerformance({
  positions = [],
  ops = [],
  proventos = [],
  snapshots = [],
  lastQuoteSyncIso = null,
  dbOk = true,
  fkIssues = 0,
  todayIso = ''
} = {}) {
  const allPos = Array.isArray(positions) ? positions : [];
  const activePos = allPos.filter(p => Number(p.qtdAtual) > 1e-6);
  const closedPos = allPos.filter(p => Number(p.qtdAtual) <= 1e-6);

  const totalInvestido = round2(activePos.reduce((a, p) => a + (Number(p.valorInvestido) || 0), 0));
  const patrimonioAtual = round2(activePos.reduce((a, p) => a + (Number(p.patrimonioAtual) || 0), 0));
  const ganhoAberto = round2(patrimonioAtual - totalInvestido);
  const rentabAbertoPct = totalInvestido > 0 ? (ganhoAberto / totalInvestido) * 100 : 0;
  const resultadoRealizado = round2(allPos.reduce((a, p) => a + (Number(p.resultadoRealizado) || 0), 0));

  // Totais históricos de operações, taxas e IRRF Ret. Fonte
  let totalCompradoHistorico = 0;
  let totalVendidoHistorico = 0;
  let taxasCblc = 0;
  let taxasBovespa = 0;
  let taxasCorretagem = 0;
  let totalIrrfVendas = 0;

  for (const op of ops || []) {
    const qtd = Number(op.quantidade) || 0;
    const val = Number(op.valor_operacao) || (qtd * (Number(op.preco_unitario) || 0));
    const tC = Number(op.taxa_cblc) || 0;
    const tB = Number(op.taxa_bovespa) || 0;
    const tK = Number(op.taxa_corretagem) || 0;
    const irrf = Math.max(0, Number(op.irrf) || 0);
    taxasCblc += tC;
    taxasBovespa += tB;
    taxasCorretagem += tK;
    totalIrrfVendas += irrf;
    if (op.tipo_ordem === 'C') totalCompradoHistorico += val + tC + tB + tK;
    else if (op.tipo_ordem === 'V') totalVendidoHistorico += Math.max(0, val - tC - tB - tK);
  }
  const totalTaxas = round2(taxasCblc + taxasBovespa + taxasCorretagem);
  const impactoTaxasPct = totalCompradoHistorico > 0 ? (totalTaxas / totalCompradoHistorico) * 100 : 0;

  // Proventos líquidos totais, 12m e mês atual
  const baseDate = todayIso ? new Date(`${todayIso}T12:00:00`) : new Date();
  const lim12mIso = isoFromDate(new Date(baseDate.getFullYear() - 1, baseDate.getMonth(), baseDate.getDate()));
  const currentYm = todayIso ? todayIso.slice(0, 7) : isoFromDate(baseDate).slice(0, 7);

  let proventosTotal = 0;
  let proventos12m = 0;
  let proventosMesAtual = 0;
  for (const p of proventos || []) {
    const iso = toISODate(p.data_pagamento);
    if (!iso || (todayIso && iso > todayIso)) continue;
    const liq = Number(p.valor_liquido) || 0;
    proventosTotal += liq;
    if (iso >= lim12mIso) proventos12m += liq;
    if (iso.slice(0, 7) === currentYm) proventosMesAtual += liq;
  }
  proventosTotal = round2(proventosTotal);
  proventos12m = round2(proventos12m);
  proventosMesAtual = round2(proventosMesAtual);

  const resultadoTotal = round2(ganhoAberto + resultadoRealizado + proventosTotal);
  const baseCapital = totalInvestido > 0 ? totalInvestido : totalCompradoHistorico;
  const rentabTotalPct = baseCapital > 0 ? (resultadoTotal / baseCapital) * 100 : 0;
  const yocTotalPct = baseCapital > 0 ? (proventosTotal / baseCapital) * 100 : 0;
  const yoc12mPct = totalInvestido > 0 ? (proventos12m / totalInvestido) * 100 : 0;

  // Contribuição total por ativo (ganho aberto + realizado + proventos líquidos)
  const contributors = allPos.map(p => {
    const hasPos = Number(p.qtdAtual) > 1e-6;
    const open = hasPos ? (Number(p.lucroPrejuizo) || 0) : 0;
    const real = Number(p.resultadoRealizado) || 0;
    const prov = Number(p.proventosRecebidos) || 0;
    const total = round2(open + real + prov);
    const inv = hasPos ? (Number(p.valorInvestido) || 0) : 0;
    const peso = patrimonioAtual > 0 && hasPos ? ((Number(p.patrimonioAtual) || 0) / patrimonioAtual) * 100 : 0;
    return {
      ticker: p.ticker,
      hasPosition: hasPos,
      patrimonio: hasPos ? round2(p.patrimonioAtual) : 0,
      pesoPct: peso,
      open: round2(open),
      real: round2(real),
      prov: round2(prov),
      total,
      pct: inv > 0 ? (total / inv) * 100 : null
    };
  });

  const topPositivos = contributors
    .filter(c => c.total > 0.005)
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
  const topNegativos = contributors
    .filter(c => c.total < -0.005)
    .sort((a, b) => a.total - b.total)
    .slice(0, 5);

  // =========================================================================
  // DIAGNÓSTICO DE SAÚDE E CONCENTRAÇÃO
  // =========================================================================
  const activeSortedByValue = activePos
    .map(p => ({
      ticker: p.ticker,
      valor: Number(p.patrimonioAtual) || 0,
      pct: patrimonioAtual > 0 ? ((Number(p.patrimonioAtual) || 0) / patrimonioAtual) * 100 : 0,
      cl: classifyTicker(p.ticker)
    }))
    .sort((a, b) => b.valor - a.valor);

  const top1 = activeSortedByValue[0] || null;
  const top1Ticker = top1 ? top1.ticker : '';
  const top1Pct = top1 ? top1.pct : 0;
  const top3Pct = activeSortedByValue.slice(0, 3).reduce((a, x) => a + x.pct, 0);

  // Setores (apenas posições abertas)
  const sectorMap = new Map();
  let pendingSectorsCount = 0;
  activeSortedByValue.forEach(item => {
    const nome = item.cl?.setor || 'Sem classificação';
    if (item.cl?.origem === 'pendente' || nome === 'Sem classificação') pendingSectorsCount++;
    const cur = sectorMap.get(nome) || { setor: nome, valor: 0, pct: 0, count: 0 };
    cur.valor += item.valor;
    cur.count += 1;
    sectorMap.set(nome, cur);
  });
  const sectors = Array.from(sectorMap.values())
    .map(s => ({ ...s, valor: round2(s.valor), pct: patrimonioAtual > 0 ? (s.valor / patrimonioAtual) * 100 : 0 }))
    .sort((a, b) => b.valor - a.valor);

  const topSetor = sectors[0] || null;
  const topSetorNome = topSetor ? topSetor.setor : '';
  const topSetorPct = topSetor ? topSetor.pct : 0;
  const classifiedPct = activeSortedByValue.length > 0
    ? ((activeSortedByValue.length - pendingSectorsCount) / activeSortedByValue.length) * 100
    : 100;

  // Idade das cotações
  let quoteAgeHours = null;
  if (lastQuoteSyncIso) {
    const parsed = Date.parse(lastQuoteSyncIso);
    if (Number.isFinite(parsed)) {
      quoteAgeHours = Math.max(0, (Date.now() - parsed) / 3600000);
    }
  }
  let quoteStatus = 'stale';
  let quoteLabel = 'Nunca sincronizado';
  if (quoteAgeHours !== null) {
    if (quoteAgeHours <= 24) {
      quoteStatus = 'ok';
      quoteLabel = quoteAgeHours < 1
        ? `há ${Math.max(1, Math.round(quoteAgeHours * 60))} min`
        : `há ${Math.round(quoteAgeHours)} h`;
    } else if (quoteAgeHours <= 72) {
      quoteStatus = 'warn';
      quoteLabel = `há ${Math.round(quoteAgeHours / 24)} dia(s)`;
    } else {
      quoteStatus = 'stale';
      quoteLabel = `há ${Math.round(quoteAgeHours / 24)} dias`;
    }
  }

  // Checagens acionáveis e pontuação de saúde (0..100)
  const checks = [];
  let score = 100;

  if (!activeSortedByValue.length) {
    score = 0;
  } else {
    // 1. Concentração do maior ativo
    if (activeSortedByValue.length === 1) {
      score -= 20;
      checks.push({
        id: 'top1',
        status: 'warn',
        title: `Carteira concentrada em 1 ativo (${top1Ticker})`,
        detail: '100% do patrimônio atual está alocado em um único papel.',
        actionLabel: 'Ver ativo',
        actionName: 'openAssetEvolution',
        actionArg: top1Ticker
      });
    } else if (top1Pct > 35) {
      score -= 22;
      checks.push({
        id: 'top1',
        status: 'alert',
        title: `Alta concentração em ${top1Ticker} (${top1Pct.toFixed(1)}%)`,
        detail: 'O maior ativo supera 35% da carteira (faixa recomendada: até 25%).',
        actionLabel: 'Ver ativo',
        actionName: 'openAssetEvolution',
        actionArg: top1Ticker
      });
    } else if (top1Pct > 25) {
      score -= 10;
      checks.push({
        id: 'top1',
        status: 'warn',
        title: `Atenção ao peso de ${top1Ticker} (${top1Pct.toFixed(1)}%)`,
        detail: 'O maior ativo está entre 25% e 35% do patrimônio atual.',
        actionLabel: 'Ver ativo',
        actionName: 'openAssetEvolution',
        actionArg: top1Ticker
      });
    } else {
      checks.push({
        id: 'top1',
        status: 'ok',
        title: `Maior ativo equilibrado (${top1Ticker}: ${top1Pct.toFixed(1)}%)`,
        detail: 'Nenhum ativo isolado passa de 25% da carteira.'
      });
    }

    // 2. Concentração dos 3 maiores ativos (apenas quando há 4+ ativos)
    if (activeSortedByValue.length >= 4) {
      if (top3Pct > 80) {
        score -= 15;
        checks.push({
          id: 'top3',
          status: 'alert',
          title: `Top 3 ativos concentram ${top3Pct.toFixed(1)}%`,
          detail: 'Os três maiores papéis somam mais de 80% do patrimônio atual.'
        });
      } else if (top3Pct > 65) {
        score -= 7;
        checks.push({
          id: 'top3',
          status: 'warn',
          title: `Top 3 ativos somam ${top3Pct.toFixed(1)}%`,
          detail: 'Concentração moderada nos três maiores papéis (ideal: até 65%).'
        });
      } else {
        checks.push({
          id: 'top3',
          status: 'ok',
          title: `Top 3 ativos distribuídos (${top3Pct.toFixed(1)}%)`,
          detail: 'Boa distribuição entre os maiores papéis da carteira.'
        });
      }
    }

    // 3. Concentração setorial
    if (sectors.length > 1) {
      if (topSetorPct > 50) {
        score -= 20;
        checks.push({
          id: 'sector_conc',
          status: 'alert',
          title: `Setor ${topSetorNome} em ${topSetorPct.toFixed(1)}%`,
          detail: 'Mais da metade da carteira está exposta a um único setor.',
          actionLabel: 'Filtrar setor',
          actionName: 'focusSetor',
          actionArg: topSetorNome
        });
      } else if (topSetorPct > 35) {
        score -= 10;
        checks.push({
          id: 'sector_conc',
          status: 'warn',
          title: `Setor ${topSetorNome} em ${topSetorPct.toFixed(1)}%`,
          detail: 'Exposição acima de 35% em um único setor.',
          actionLabel: 'Filtrar setor',
          actionName: 'focusSetor',
          actionArg: topSetorNome
        });
      } else {
        checks.push({
          id: 'sector_conc',
          status: 'ok',
          title: `Diversificação setorial saudável (${sectors.length} setores)`,
          detail: `Maior setor (${topSetorNome}) representa ${topSetorPct.toFixed(1)}%.`
        });
      }
    } else if (sectors.length === 1) {
      score -= 15;
      checks.push({
        id: 'sector_conc',
        status: 'warn',
        title: `Carteira em 1 único setor (${topSetorNome})`,
        detail: 'Todos os ativos abertos pertencem ao mesmo setor.'
      });
    }

    // 4. Classificação setorial
    if (pendingSectorsCount > 0) {
      score -= 10;
      checks.push({
        id: 'sector_pending',
        status: 'warn',
        title: `${pendingSectorsCount} ${pendingSectorsCount === 1 ? 'ativo sem setor' : 'ativos sem setor'}`,
        detail: 'Classifique os papéis pendentes para melhorar a análise por setor.',
        actionLabel: 'Classificar',
        actionName: 'classifyNextPending',
        actionArg: ''
      });
    } else {
      checks.push({
        id: 'sector_pending',
        status: 'ok',
        title: '100% dos ativos classificados por setor',
        detail: 'Todos os papéis em custódia possuem setor definido.'
      });
    }

    // 5. Cotações
    if (quoteStatus === 'stale') {
      score -= 12;
      checks.push({
        id: 'quotes',
        status: 'warn',
        title: `Cotações desatualizadas (${quoteLabel})`,
        detail: 'Atualize as cotações para refletir o patrimônio real de mercado.',
        actionLabel: 'Atualizar',
        actionName: 'syncAllQuotesFromBrapi',
        actionArg: ''
      });
    } else if (quoteStatus === 'warn') {
      score -= 5;
      checks.push({
        id: 'quotes',
        status: 'warn',
        title: `Cotações sincronizadas ${quoteLabel}`,
        detail: 'Considere atualizar para manter o valor de mercado em dia.',
        actionLabel: 'Atualizar',
        actionName: 'syncAllQuotesFromBrapi',
        actionArg: ''
      });
    } else {
      checks.push({
        id: 'quotes',
        status: 'ok',
        title: `Cotações atualizadas (${quoteLabel})`,
        detail: 'Preços de mercado recentes disponíveis para a carteira.'
      });
    }

    // 6. Integridade SQLite
    if (!dbOk || fkIssues > 0) {
      score -= 25;
      checks.push({
        id: 'sqlite',
        status: 'alert',
        title: 'Atenção à integridade do banco SQLite',
        detail: !dbOk
          ? 'Falha detectada na verificação de integridade estrutural.'
          : `${fkIssues} vínculo(s) de chave estrangeira inconsistente(s).`,
        actionLabel: 'Conferência',
        actionName: 'switchTab',
        actionArg: 'conferencia'
      });
    } else {
      checks.push({
        id: 'sqlite',
        status: 'ok',
        title: 'Banco SQLite íntegro',
        detail: 'Verificação estrutural e chaves estrangeiras sem inconsistências.',
        actionLabel: 'Conferência',
        actionName: 'switchTab',
        actionArg: 'conferencia'
      });
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const scoreTone = !activeSortedByValue.length
    ? 'empty'
    : score >= 80
      ? 'ok'
      : score >= 55
        ? 'warn'
        : 'alert';
  const scoreLabel = !activeSortedByValue.length
    ? 'Sem posições'
    : score >= 80
      ? 'Saudável'
      : score >= 55
        ? 'Atenção'
        : 'Concentrada / Crítico';

  const monthlyProventos = buildLast12MonthsProventos(proventos, todayIso);

  return {
    hasData: allPos.length > 0,
    hasActive: activePos.length > 0,
    performance: {
      totalInvestido,
      patrimonioAtual,
      ganhoAberto,
      rentabAbertoPct,
      resultadoRealizado,
      proventosTotal,
      proventos12m,
      proventosMesAtual,
      resultadoTotal,
      rentabTotalPct,
      yocTotalPct,
      yoc12mPct,
      totalCompradoHistorico: round2(totalCompradoHistorico),
      totalVendidoHistorico: round2(totalVendidoHistorico),
      taxasCblc: round2(taxasCblc),
      taxasBovespa: round2(taxasBovespa),
      taxasCorretagem: round2(taxasCorretagem),
      totalTaxas,
      totalIrrfVendas: round2(totalIrrfVendas),
      impactoTaxasPct,
      topPositivos,
      topNegativos,
      monthlyProventos,
      snapshotCount: Array.isArray(snapshots) ? snapshots.length : 0
    },
    health: {
      score,
      scoreTone,
      scoreLabel,
      activeCount: activePos.length,
      closedCount: closedPos.length,
      top1Ticker,
      top1Pct,
      top3Pct,
      topSetorNome,
      topSetorPct,
      sectorsCount: sectors.length,
      pendingSectorsCount,
      classifiedPct,
      sectors,
      quoteAgeHours,
      quoteStatus,
      quoteLabel,
      dbOk,
      fkIssues,
      checks
    },
    snapshots: Array.isArray(snapshots) ? snapshots : []
  };
}
