// Motor puro de evolução individual por ativo: série temporal (operações + snapshots diários),
// impacto no preço médio, indicadores consolidados e linha do tempo unificada.

import { PROV_TIPOS, isoToBR, toISODate } from '../core/utils.js';

function isoFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function diffDaysISO(fromIso, toIso) {
  if (!fromIso || !toIso) return 0;
  const a = Date.parse(`${fromIso}T12:00:00Z`);
  const b = Date.parse(`${toIso}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function rangeStartISO(range, firstIso, todayIso) {
  if (!firstIso) return '';
  if (range === 'tudo') return firstIso;
  const baseDate = todayIso ? new Date(`${todayIso}T12:00:00`) : new Date();
  const y = baseDate.getFullYear();
  const m = baseDate.getMonth();
  const dd = baseDate.getDate();
  const map = {
    '1s': new Date(y, m, dd - 7),
    '1m': new Date(y, m - 1, dd),
    '6m': new Date(y, m - 6, dd),
    '12m': new Date(y - 1, m, dd)
  };
  const d = map[range];
  if (!d) return firstIso;
  const iso = isoFromDate(d);
  return iso > firstIso ? iso : firstIso;
}

export function buildAssetEvolutionData({
  ticker = '',
  ops = [],
  proventos = [],
  snapshots = [],
  currentQuote = null,
  quoteUpdatedAt = null,
  todayIso = ''
} = {}) {
  const cleanTicker = String(ticker || '').toUpperCase().trim();
  const sortedOps = ops
    .filter(op => String(op.ticker || '').toUpperCase().trim() === cleanTicker)
    .map(op => ({ ...op, _iso: toISODate(op.data_operacao) }))
    .filter(op => Boolean(op._iso))
    .sort((a, b) => (a._iso !== b._iso ? a._iso.localeCompare(b._iso) : (Number(a.id) || 0) - (Number(b.id) || 0)));

  const sortedProvs = proventos
    .filter(p => String(p.ticker || '').toUpperCase().trim() === cleanTicker)
    .map(p => ({ ...p, _iso: toISODate(p.data_pagamento) }))
    .filter(p => Boolean(p._iso))
    .sort((a, b) => (a._iso !== b._iso ? a._iso.localeCompare(b._iso) : (Number(a.id) || 0) - (Number(b.id) || 0)));

  let especificacao = cleanTicker;
  let qtdAtual = 0;
  let qtdComprada = 0;
  let qtdVendida = 0;
  let custoTotal = 0;
  let precoMedio = 0;
  let totalComprado = 0;
  let totalVendido = 0;
  let resultadoRealizado = 0;
  let totalTaxasCblc = 0;
  let totalTaxasBovespa = 0;
  let totalTaxasCorretagem = 0;
  let ultimoPrecoNegociado = 0;

  const stateByOpDate = new Map();
  const timeline = [];

  sortedOps.forEach((op, idx) => {
    if (op.especificacao && String(op.especificacao).length > especificacao.length) {
      especificacao = String(op.especificacao);
    }
    const qtd = Number(op.quantidade) || 0;
    const precoUnit = Number(op.preco_unitario) || 0;
    const valorOp = Number(op.valor_operacao) || (qtd * precoUnit);
    const tCblc = Number(op.taxa_cblc) || 0;
    const tBov = Number(op.taxa_bovespa) || 0;
    const tCorr = Number(op.taxa_corretagem) || 0;
    const taxasOp = tCblc + tBov + tCorr;

    totalTaxasCblc += tCblc;
    totalTaxasBovespa += tBov;
    totalTaxasCorretagem += tCorr;
    if (precoUnit > 0) ultimoPrecoNegociado = precoUnit;

    const pmAntes = precoMedio;
    const qtdAntes = qtdAtual;
    let resultadoVenda = null;
    let valorEfetivo = valorOp;

    if (op.tipo_ordem === 'C') {
      const custoCompra = valorOp + taxasOp;
      valorEfetivo = custoCompra;
      qtdComprada += qtd;
      totalComprado += custoCompra;
      qtdAtual += qtd;
      custoTotal += custoCompra;
      precoMedio = qtdAtual > 0 ? (custoTotal / qtdAtual) : 0;
    } else if (op.tipo_ordem === 'V') {
      const qtdBaixada = Math.min(qtd, qtdAtual);
      const receitaLiquida = valorOp - taxasOp;
      valorEfetivo = receitaLiquida;
      const receitaProporcional = qtd > 0 ? receitaLiquida * (qtdBaixada / qtd) : 0;
      resultadoVenda = receitaProporcional - (qtdBaixada * precoMedio);
      resultadoRealizado += resultadoVenda;
      qtdVendida += qtd;
      totalVendido += receitaLiquida;
      qtdAtual = Math.max(0, qtdAtual - qtd);
      custoTotal = qtdAtual * precoMedio;
      if (qtdAtual <= 1e-6) {
        qtdAtual = 0;
        custoTotal = 0;
      }
    }

    stateByOpDate.set(op._iso, {
      qtd: Number(qtdAtual.toFixed(8)),
      custoTotal: Number(custoTotal.toFixed(2)),
      precoMedio: Number(precoMedio.toFixed(6))
    });

    timeline.push({
      kind: op.tipo_ordem === 'C' ? 'compra' : 'venda',
      id: Number(op.id) || 0,
      sortOrder: idx,
      dateIso: op._iso,
      dateBR: isoToBR(op._iso),
      quantidade: qtd,
      precoUnitario: precoUnit,
      valorOperacao: valorOp,
      valorEfetivo,
      taxas: taxasOp,
      irrf: Math.max(0, Number(op.irrf) || 0),
      pmAntes,
      pmDepois: precoMedio,
      qtdAntes,
      qtdDepois: qtdAtual,
      resultadoVenda,
      numeroNota: op.numero_nota || '',
      corretoraNome: op.corretora_nome || ''
    });
  });

  // Proventos do ativo
  const lim12m = todayIso ? rangeStartISO('12m', '1900-01-01', todayIso) : '';
  let proventosTotal = 0;
  let proventosBruto = 0;
  let proventosIr = 0;
  let proventos12m = 0;

  sortedProvs.forEach((p, idx) => {
    const liq = Number(p.valor_liquido) || 0;
    const bruto = Number(p.valor_bruto) || 0;
    const ir = Number(p.imposto) || 0;
    proventosTotal += liq;
    proventosBruto += bruto;
    proventosIr += ir;
    if (lim12m && p._iso >= lim12m) proventos12m += liq;

    timeline.push({
      kind: 'provento',
      id: Number(p.id) || 0,
      sortOrder: 100000 + idx,
      dateIso: p._iso,
      dateBR: isoToBR(p._iso),
      tipo: p.tipo || 'OUTRO',
      tipoLabel: PROV_TIPOS[p.tipo] || p.tipo || 'Provento',
      quantidade: Number(p.quantidade) || 0,
      valorBruto: bruto,
      imposto: ir,
      valorLiquido: liq,
      observacao: p.observacao || '',
      corretoraNome: p.corretora_nome || ''
    });
  });

  // Linha do tempo em ordem mais recente primeiro
  timeline.sort((a, b) => {
    if (a.dateIso !== b.dateIso) return b.dateIso.localeCompare(a.dateIso);
    return b.sortOrder - a.sortOrder;
  });

  // Cotação atual (da tabela cotacoes_atuais ou último preço negociado)
  const hasSavedQuote = Number.isFinite(Number(currentQuote)) && Number(currentQuote) > 0;
  const cotacaoAtual = hasSavedQuote ? Number(currentQuote) : ultimoPrecoNegociado;
  const hasPosition = qtdAtual > 1e-6;
  const valorInvestido = hasPosition ? Number((qtdAtual * precoMedio).toFixed(2)) : 0;
  const patrimonioAtual = hasPosition ? Number((qtdAtual * cotacaoAtual).toFixed(2)) : 0;
  const lucroAberto = hasPosition ? Number((patrimonioAtual - valorInvestido).toFixed(2)) : 0;
  const rentabAberto = valorInvestido > 0 ? (lucroAberto / valorInvestido) * 100 : 0;
  const totalTaxas = totalTaxasCblc + totalTaxasBovespa + totalTaxasCorretagem;
  const resultadoTotal = Number((lucroAberto + resultadoRealizado + proventosTotal).toFixed(2));
  const baseRentabTotal = valorInvestido > 0 ? valorInvestido : totalComprado;
  const rentabTotal = baseRentabTotal > 0
    ? ((valorInvestido > 0 ? (lucroAberto + proventosTotal) : resultadoTotal) / baseRentabTotal) * 100
    : 0;
  const yocBase = valorInvestido > 0 ? valorInvestido : totalComprado;
  const yocTotal = yocBase > 0 ? (proventosTotal / yocBase) * 100 : 0;
  const yoc12m = valorInvestido > 0 ? (proventos12m / valorInvestido) * 100 : 0;

  // Snapshots diários reais vindos do daily.db
  const snapByDate = new Map();
  snapshots.forEach(s => {
    const iso = toISODate(s.data_referencia);
    if (!iso) return;
    snapByDate.set(iso, {
      dateIso: iso,
      quantidade: Number(s.quantidade) || 0,
      precoMedio: Number(s.preco_medio) || 0,
      custoTotal: Number(s.custo_total) || 0,
      cotacao: Number(s.cotacao) || 0,
      valorMercado: Number(s.valor_mercado) || 0,
      resultado: Number(s.resultado) || 0
    });
  });

  // Constrói série unificada (datas de operação + datas de snapshot diário)
  const opDates = Array.from(stateByOpDate.keys()).sort();
  const firstOpIso = opDates[0] || '';
  const allDatesSet = new Set(opDates);
  snapByDate.forEach((_, iso) => {
    if (!firstOpIso || iso >= firstOpIso) allDatesSet.add(iso);
  });
  const sortedDates = Array.from(allDatesSet).sort();

  const series = [];
  let running = { qtd: 0, custoTotal: 0, precoMedio: 0 };

  sortedDates.forEach(iso => {
    if (stateByOpDate.has(iso)) {
      running = stateByOpDate.get(iso);
    }
    const snap = snapByDate.get(iso) || null;
    const hasRealMarket = Boolean(snap && snap.cotacao > 0);
    series.push({
      dateIso: iso,
      dateBR: isoToBR(iso),
      qtd: running.qtd,
      custoTotal: running.custoTotal,
      precoMedio: running.precoMedio,
      cotacao: hasRealMarket ? snap.cotacao : null,
      valorMercado: hasRealMarket ? snap.valorMercado : null,
      isSnapshot: hasRealMarket,
      isCurrent: false
    });
  });

  // Garante ponto atual de hoje para posições abertas com cotação conhecida
  if (hasPosition && cotacaoAtual > 0 && todayIso) {
    const lastPoint = series[series.length - 1];
    if (lastPoint && lastPoint.dateIso === todayIso) {
      lastPoint.qtd = Number(qtdAtual.toFixed(8));
      lastPoint.custoTotal = valorInvestido;
      lastPoint.precoMedio = Number(precoMedio.toFixed(6));
      lastPoint.cotacao = cotacaoAtual;
      lastPoint.valorMercado = patrimonioAtual;
      lastPoint.isCurrent = true;
    } else if (!lastPoint || todayIso > lastPoint.dateIso) {
      series.push({
        dateIso: todayIso,
        dateBR: isoToBR(todayIso),
        qtd: Number(qtdAtual.toFixed(8)),
        custoTotal: valorInvestido,
        precoMedio: Number(precoMedio.toFixed(6)),
        cotacao: cotacaoAtual,
        valorMercado: patrimonioAtual,
        isSnapshot: false,
        isCurrent: true
      });
    }
  }

  const firstBuyOp = sortedOps.find(op => op.tipo_ordem === 'C');
  const primeiraCompraIso = firstBuyOp ? firstBuyOp._iso : firstOpIso;

  return {
    ticker: cleanTicker,
    especificacao,
    summary: {
      hasPosition,
      hasSavedQuote,
      quoteUpdatedAt,
      qtdAtual,
      qtdComprada,
      qtdVendida,
      precoMedio,
      cotacaoAtual,
      valorInvestido,
      patrimonioAtual,
      lucroAberto,
      rentabAberto,
      resultadoRealizado: Number(resultadoRealizado.toFixed(2)),
      proventosTotal: Number(proventosTotal.toFixed(2)),
      proventosBruto: Number(proventosBruto.toFixed(2)),
      proventosIr: Number(proventosIr.toFixed(2)),
      proventos12m: Number(proventos12m.toFixed(2)),
      yocTotal,
      yoc12m,
      resultadoTotal,
      rentabTotal,
      totalComprado: Number(totalComprado.toFixed(2)),
      totalVendido: Number(totalVendido.toFixed(2)),
      totalTaxas: Number(totalTaxas.toFixed(2)),
      totalTaxasCblc: Number(totalTaxasCblc.toFixed(2)),
      totalTaxasBovespa: Number(totalTaxasBovespa.toFixed(2)),
      totalTaxasCorretagem: Number(totalTaxasCorretagem.toFixed(2)),
      primeiraCompraIso,
      primeiraCompraBR: primeiraCompraIso ? isoToBR(primeiraCompraIso) : '—',
      diasEmCarteira: (primeiraCompraIso && todayIso) ? diffDaysISO(primeiraCompraIso, todayIso) : 0,
      snapshotCount: snapByDate.size,
      opsCount: sortedOps.length,
      provCount: sortedProvs.length
    },
    series,
    timeline
  };
}

export function filterAssetSeriesByRange(series, range, todayIso) {
  if (!Array.isArray(series) || !series.length) return [];
  const firstIso = series[0].dateIso;
  const startIso = rangeStartISO(range, firstIso, todayIso);
  if (!startIso || startIso <= firstIso) return series.slice();

  let carry = null;
  const out = [];
  for (const pt of series) {
    if (pt.dateIso < startIso) {
      carry = pt;
    } else {
      out.push(pt);
    }
  }
  if (carry && (!out.length || out[0].dateIso > startIso)) {
    out.unshift({
      ...carry,
      dateIso: startIso,
      dateBR: isoToBR(startIso),
      cotacao: null,
      valorMercado: null,
      isSnapshot: false,
      isCurrent: false
    });
  }
  return out;
}
