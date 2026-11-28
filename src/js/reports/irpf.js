// Motor puro de IRPF: classificação fiscal RFB (Grupo/Código), discriminação pronta para copiar,
// separação das fichas de rendimentos e apuração mensal de vendas (isenção R$ 20 mil, prejuízo acumulado e DARF).

import { PROV_TIPOS, toISODate } from '../core/utils.js';
import { classifyTicker } from '../portfolio/sectors.js';

const KNOWN_ETFS = new Set([
  'BOVA11', 'BOVV11', 'BOVB11', 'IVVB11', 'SPXI11', 'SMAL11', 'SMAC11', 'DIVO11', 'NDIV11', 'NSDV11', 'DIVD11',
  'HASH11', 'QBTC11', 'ETHE11', 'SOLH11', 'DEFI11', 'GOLD11', 'XINA11', 'NASD11', 'WRLD11', 'ACWI11', 'EURP11',
  'TECK11', 'IMAB11', 'IRFM11', 'FIXA11', 'B5P211', 'IB5M11', 'LFTS11', 'LFTB11', 'NTNS11', 'DEBB11', 'FIND11',
  'MATB11', 'PIBB11', 'BRAX11', 'ECOO11', 'ISUS11', 'GOVE11', 'USDB11', 'CHIP11', 'ALUG11', 'URET11', 'USTK11',
  'JOGO11', 'FOOD11', 'DNAI11', 'MILL11', 'SHOT11', 'SVAL11', 'TRIG11', 'REVE11', 'SPYI11', 'QQQI11', 'BDIV11',
  'UTEC11', 'HIGH11', 'SPXR11', 'B5MB11', 'IMBB11', 'JPMC11', 'CRPT11', 'WEB311', 'META11', 'GENB11'
]);

const MONTH_LABELS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
];

const EXEMPTION_LIMIT_BRL = 20000;

const fmtBRL = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtQty = v => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 8 });
const round2 = v => Math.round(((Number(v) || 0) + Number.EPSILON) * 100) / 100;

function stripFractionalSuffix(ticker) {
  const clean = String(ticker || '').toUpperCase().trim();
  if (/^[A-Z]{4}\d{1,2}F$/.test(clean)) return clean.slice(0, -1);
  return clean;
}

export function classifyFiscalAsset(ticker, especificacao = '') {
  const baseTicker = stripFractionalSuffix(ticker);
  const specUp = String(especificacao || '').toUpperCase();

  // 1. BDRs (sufixos 32, 33, 34, 35, 39)
  if (/(32|33|34|35|39)$/.test(baseTicker) || specUp.includes('BDR')) {
    return {
      categoria: 'BDR',
      grupo: '04',
      codigo: '04',
      grupoCodigo: '04/04',
      grupoLabel: 'Grupo 04 · Código 04 — BDRs',
      descricaoRFB: 'Ativos negociados em bolsa no Brasil (BDRs e outros)',
      bucket: 'etf_bdr',
      exempt20k: false,
      aliquota: 0.15,
      unitLabel: 'BDRs'
    };
  }

  // 2. ETFs
  if (
    KNOWN_ETFS.has(baseTicker) ||
    specUp.includes('ETF') ||
    specUp.includes('ISHARES') ||
    specUp.includes('IT NOW') ||
    specUp.includes('TREND ')
  ) {
    return {
      categoria: 'ETF',
      grupo: '07',
      codigo: '09',
      grupoCodigo: '07/09',
      grupoLabel: 'Grupo 07 · Código 09 — ETFs',
      descricaoRFB: 'Demais Fundos de Índice de Mercado (ETFs)',
      bucket: 'etf_bdr',
      exempt20k: false,
      aliquota: 0.15,
      unitLabel: 'cotas'
    };
  }

  // 3. Final 11: Units de ações listadas na B3 vs. FIAGRO vs. FII
  if (/11$/.test(baseTicker)) {
    const isExplicitFund = specUp.includes('FII') || specUp.includes('IMOB') || specUp.includes('FIAGRO') || specUp.includes('FDO INV');
    const secInfo = classifyTicker(baseTicker);
    if (!isExplicitFund && secInfo && secInfo.origem === 'b3') {
      return {
        categoria: 'Ações (Unit)',
        grupo: '03',
        codigo: '01',
        grupoCodigo: '03/01',
        grupoLabel: 'Grupo 03 · Código 01 — Ações',
        descricaoRFB: 'Ações (inclusive as listadas em bolsa)',
        bucket: 'acao',
        exempt20k: true,
        aliquota: 0.15,
        unitLabel: 'units'
      };
    }
    if (specUp.includes('FIAGRO')) {
      return {
        categoria: 'FIAGRO',
        grupo: '07',
        codigo: '02',
        grupoCodigo: '07/02',
        grupoLabel: 'Grupo 07 · Código 02 — FIAGRO',
        descricaoRFB: 'Fundos de Investimento nas Cadeias Produtivas Agroindustriais (FIAGRO)',
        bucket: 'fii',
        exempt20k: false,
        aliquota: 0.20,
        unitLabel: 'cotas'
      };
    }
    return {
      categoria: 'FII',
      grupo: '07',
      codigo: '03',
      grupoCodigo: '07/03',
      grupoLabel: 'Grupo 07 · Código 03 — FIIs',
      descricaoRFB: 'Fundos de Investimento Imobiliário (FII)',
      bucket: 'fii',
      exempt20k: false,
      aliquota: 0.20,
      unitLabel: 'cotas'
    };
  }

  // 4. Ações (ON/PN e demais listadas)
  return {
    categoria: 'Ações',
    grupo: '03',
    codigo: '01',
    grupoCodigo: '03/01',
    grupoLabel: 'Grupo 03 · Código 01 — Ações',
    descricaoRFB: 'Ações (inclusive as listadas em bolsa)',
    bucket: 'acao',
    exempt20k: true,
    aliquota: 0.15,
    unitLabel: 'ações'
  };
}

export function classifyIncomeFicha(tipoCode) {
  const code = String(tipoCode || 'OUTRO').toUpperCase().trim();
  if (code === 'DIV') {
    return {
      fichaKey: 'isentos',
      fichaLabel: 'Rendimentos Isentos e Não Tributáveis',
      codigoRFB: '09',
      codigoLabel: 'Código 09 — Lucros e dividendos recebidos',
      valorDeclaravelKey: 'valor_liquido'
    };
  }
  if (code === 'REND') {
    return {
      fichaKey: 'isentos',
      fichaLabel: 'Rendimentos Isentos e Não Tributáveis',
      codigoRFB: '26',
      codigoLabel: 'Código 26 — Outros (Rendimentos de FII/FIAGRO)',
      valorDeclaravelKey: 'valor_liquido'
    };
  }
  if (code === 'JCP') {
    return {
      fichaKey: 'exclusiva',
      fichaLabel: 'Rendimentos Sujeitos à Tributação Exclusiva/Definitiva',
      codigoRFB: '10',
      codigoLabel: 'Código 10 — Juros sobre capital próprio (valor líquido)',
      valorDeclaravelKey: 'valor_liquido'
    };
  }
  if (code === 'AMORT') {
    return {
      fichaKey: 'outros',
      fichaLabel: 'Amortizações (ajuste de custo de aquisição)',
      codigoRFB: '—',
      codigoLabel: 'Reduz o custo médio do ativo em Bens e Direitos',
      valorDeclaravelKey: 'valor_liquido'
    };
  }
  return {
    fichaKey: 'outros',
    fichaLabel: 'Outros rendimentos cadastrados',
    codigoRFB: '—',
    codigoLabel: 'Conferir ficha no informe de rendimentos da corretora',
    valorDeclaravelKey: 'valor_liquido'
  };
}

function buildDiscriminacaoText({ ticker, especificacao, fiscal, nowQty, nowCost, prevQty, year, brokers }) {
  const specPart = especificacao && especificacao.toUpperCase() !== ticker.toUpperCase()
    ? ` (${especificacao})`
    : '';
  if (nowQty > 1e-10) {
    const pm = nowCost / nowQty;
    const brokerList = (brokers || [])
      .filter(b => b.qty > 1e-10 && b.nome)
      .sort((a, b) => b.qty - a.qty)
      .map(b => (b.cnpj ? `${b.nome} (CNPJ ${b.cnpj})` : b.nome));
    const brokerSentence = brokerList.length === 1
      ? `, sob custódia da corretora ${brokerList[0]}`
      : brokerList.length > 1
        ? `, sob custódia das corretoras ${brokerList.join(' e ')}`
        : '';
    return `${fmtQty(nowQty)} ${fiscal.unitLabel} de ${ticker}${specPart}, ao preço médio de ${fmtBRL(pm)} e custo total de aquisição de ${fmtBRL(nowCost)}${brokerSentence}. Posição em 31/12/${year}.`;
  }
  if (prevQty > 1e-10) {
    return `Posição em ${ticker}${specPart} encerrada integralmente durante o ano-calendário de ${year}. Saldo em 31/12/${year}: R$ 0,00.`;
  }
  return `Posição em ${ticker}${specPart} zerada em 31/12/${year}.`;
}

export function buildIrpfReportDataset({ year, ops = [], proventos = [] } = {}) {
  const prevYear = year - 1;
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const prevEnd = `${prevYear}-12-31`;

  const sortedOps = (ops || [])
    .map(op => ({ ...op, _iso: toISODate(op.data_operacao) }))
    .filter(op => Boolean(op._iso) && op._iso <= end)
    .sort((a, b) => a._iso.localeCompare(b._iso) || (Number(a.id) || 0) - (Number(b.id) || 0));

  const state = Object.create(null);
  const ensure = t => state[t] || (state[t] = {
    ticker: t,
    especificacao: t,
    qty: 0,
    cost: 0,
    realized: 0,
    brokers: new Map()
  });

  const snapshotState = () => Object.values(state)
    .filter(x => x.qty > 1e-10)
    .map(x => ({
      ticker: x.ticker,
      especificacao: x.especificacao,
      quantidade: x.qty,
      custo: x.cost,
      precoMedio: x.qty ? x.cost / x.qty : 0,
      brokers: Array.from(x.brokers.values()).filter(b => b.qty > 1e-10)
    }))
    .sort((a, b) => a.ticker.localeCompare(b.ticker));

  const sales = [];
  const operations = [];
  const annualByTicker = Object.create(null);
  const monthlyRaw = Object.create(null);
  const dayOrdersByDateTicker = new Map();

  const ensureMonth = ym => monthlyRaw[ym] || (monthlyRaw[ym] = {
    ym,
    acoesVendasBrutas: 0,
    acoesVendasLiquidas: 0,
    acoesResultado: 0,
    etfBdrVendasBrutas: 0,
    etfBdrVendasLiquidas: 0,
    etfBdrResultado: 0,
    fiiVendasBrutas: 0,
    fiiVendasLiquidas: 0,
    fiiResultado: 0,
    irrfComuns: 0,
    irrfFii: 0,
    salesCount: 0,
    dayTradeTickers: new Set()
  });

  let prevSnapshot = null;

  for (const op of sortedOps) {
    const d = op._iso;
    if (prevSnapshot === null && d > prevEnd) {
      prevSnapshot = snapshotState();
    }

    const ticker = String(op.ticker || '').toUpperCase().trim();
    if (!ticker) continue;
    const item = ensure(ticker);
    if (op.especificacao && String(op.especificacao).length > item.especificacao.length) {
      item.especificacao = String(op.especificacao);
    }

    const fiscal = classifyFiscalAsset(ticker, item.especificacao);
    const qty = Math.max(0, Number(op.quantidade) || 0);
    const val = Number(op.valor_operacao) || (qty * (Number(op.preco_unitario) || 0));
    const fees = (Number(op.taxa_cblc) || 0) + (Number(op.taxa_bovespa) || 0) + (Number(op.taxa_corretagem) || 0);
    const opIrrf = Math.max(0, Number(op.irrf) || 0);
    const brokerKey = op.corretora_id != null ? String(op.corretora_id) : (op.corretora_nome ? `name:${op.corretora_nome}` : 'none');
    const brokerEntry = item.brokers.get(brokerKey) || {
      nome: op.corretora_nome || '',
      cnpj: op.corretora_cnpj || '',
      qty: 0
    };

    // Controle de detecção de day trade (compra e venda do mesmo ativo no mesmo pregão)
    const dtKey = `${d}|${ticker}`;
    const dtFlags = dayOrdersByDateTicker.get(dtKey) || { c: false, v: false };
    if (op.tipo_ordem === 'C') dtFlags.c = true;
    else if (op.tipo_ordem === 'V') dtFlags.v = true;
    dayOrdersByDateTicker.set(dtKey, dtFlags);

    let result = 0;

    if (op.tipo_ordem === 'C') {
      item.qty += qty;
      item.cost += val + fees;
      brokerEntry.qty += qty;
      if (op.corretora_nome) brokerEntry.nome = op.corretora_nome;
      if (op.corretora_cnpj) brokerEntry.cnpj = op.corretora_cnpj;
      item.brokers.set(brokerKey, brokerEntry);
    } else if (op.tipo_ordem === 'V') {
      const sold = Math.min(qty, item.qty);
      const costSold = item.qty > 0 ? item.cost * (sold / item.qty) : 0;
      const grossSale = qty > 0 ? val * (sold / qty) : 0;
      const net = Math.max(0, val - fees);
      const revenue = qty > 0 ? net * (sold / qty) : 0;
      result = revenue - costSold;
      item.qty = Math.max(0, item.qty - sold);
      item.cost = Math.max(0, item.cost - costSold);
      item.realized += result;
      brokerEntry.qty = Math.max(0, brokerEntry.qty - sold);
      item.brokers.set(brokerKey, brokerEntry);

      const ym = d.slice(0, 7);
      const m = ensureMonth(ym);
      m.salesCount++;
      if (fiscal.bucket === 'fii') {
        m.fiiVendasBrutas += grossSale;
        m.fiiVendasLiquidas += revenue;
        m.fiiResultado += result;
        m.irrfFii += opIrrf;
      } else if (fiscal.bucket === 'etf_bdr') {
        m.etfBdrVendasBrutas += grossSale;
        m.etfBdrVendasLiquidas += revenue;
        m.etfBdrResultado += result;
        m.irrfComuns += opIrrf;
      } else {
        m.acoesVendasBrutas += grossSale;
        m.acoesVendasLiquidas += revenue;
        m.acoesResultado += result;
        m.irrfComuns += opIrrf;
      }

      if (d >= start) {
        const row = annualByTicker[ticker] || (annualByTicker[ticker] = {
          ticker,
          categoria: fiscal.categoria,
          compras: 0,
          vendas: 0,
          taxas: 0,
          irrf: 0,
          resultado: 0,
          quantidadeVendida: 0,
          operacoes: 0
        });
        row.vendas += revenue;
        row.irrf += opIrrf;
        row.resultado += result;
        row.quantidadeVendida += sold;
        row.operacoes++;
        sales.push({
          data: d,
          ticker,
          categoria: fiscal.categoria,
          quantidade: sold,
          vendaBruta: grossSale,
          vendaLiquida: revenue,
          custoBaixado: costSold,
          irrf: opIrrf,
          resultado: result
        });
      }
    }

    if (d >= start && d <= end) {
      operations.push({
        data: d,
        ticker,
        categoria: fiscal.categoria,
        corretora: op.corretora_nome || '',
        tipo: op.tipo_ordem === 'C' ? 'Compra' : 'Venda',
        quantidade: qty,
        valor: val,
        taxas: fees,
        irrf: opIrrf,
        resultado: op.tipo_ordem === 'V' ? result : null
      });
      const row = annualByTicker[ticker] || (annualByTicker[ticker] = {
        ticker,
        categoria: fiscal.categoria,
        compras: 0,
        vendas: 0,
        taxas: 0,
        irrf: 0,
        resultado: 0,
        quantidadeVendida: 0,
        operacoes: 0
      });
      if (op.tipo_ordem === 'C') {
        row.compras += val + fees;
        row.taxas += fees;
        row.irrf += opIrrf;
        row.operacoes++;
      } else if (op.tipo_ordem === 'V') {
        row.taxas += fees;
      }
    }
  }

  if (prevSnapshot === null) {
    prevSnapshot = snapshotState();
  }
  const currentSnapshot = snapshotState();

  // Anota avisos de day trade detectados
  for (const [dtKey, flags] of dayOrdersByDateTicker.entries()) {
    if (flags.c && flags.v) {
      const [dateIso, ticker] = dtKey.split('|');
      const ym = dateIso.slice(0, 7);
      if (monthlyRaw[ym]) monthlyRaw[ym].dayTradeTickers.add(ticker);
    }
  }

  // Bens e Direitos: união de posições em 31/12/prevYear e 31/12/year com Grupo/Código e Discriminação
  const prevMap = new Map(prevSnapshot.map(x => [x.ticker, x]));
  const currMap = new Map(currentSnapshot.map(x => [x.ticker, x]));
  const allHoldingTickers = Array.from(new Set([...prevMap.keys(), ...currMap.keys()])).sort();

  const bensEDireitos = allHoldingTickers.map(ticker => {
    const a = prevMap.get(ticker) || null;
    const b = currMap.get(ticker) || null;
    const especificacao = (b && b.especificacao) || (a && a.especificacao) || ticker;
    const fiscal = classifyFiscalAsset(ticker, especificacao);
    const prevQty = a ? a.quantidade : 0;
    const prevCost = a ? a.custo : 0;
    const nowQty = b ? b.quantidade : 0;
    const nowCost = b ? b.custo : 0;
    const brokers = b ? b.brokers : (a ? a.brokers : []);
    const corretorasNomes = brokers.filter(x => x.nome).map(x => x.nome);
    const discriminacao = buildDiscriminacaoText({
      ticker,
      especificacao,
      fiscal,
      nowQty,
      nowCost,
      prevQty,
      year,
      brokers
    });

    return {
      ticker,
      especificacao,
      fiscal,
      prevQty,
      prevCost,
      prevPm: prevQty > 0 ? prevCost / prevQty : 0,
      nowQty,
      nowCost,
      nowPm: nowQty > 0 ? nowCost / nowQty : 0,
      corretorasNomes,
      discriminacao
    };
  });

  // Agrupamento de Bens e Direitos por Grupo/Código RFB
  const groupTotalsMap = new Map();
  bensEDireitos.forEach(item => {
    const k = item.fiscal.grupoCodigo;
    const g = groupTotalsMap.get(k) || {
      grupoCodigo: k,
      grupo: item.fiscal.grupo,
      codigo: item.fiscal.codigo,
      label: item.fiscal.grupoLabel,
      count: 0,
      prevCost: 0,
      nowCost: 0
    };
    g.count++;
    g.prevCost += item.prevCost;
    g.nowCost += item.nowCost;
    groupTotalsMap.set(k, g);
  });
  const bensPorGrupo = Array.from(groupTotalsMap.values()).sort((a, b) => a.grupoCodigo.localeCompare(b.grupoCodigo));

  // Apuração mensal histórica (carregando prejuízo acumulado desde anos anteriores e IRRF dentro do mesmo ano-calendário)
  const allMonthKeys = Object.keys(monthlyRaw).sort();
  let lossCarryComuns = 0;
  let lossCarryFii = 0;
  let lossCarryStartOfYear = null;
  let irrfCarryYear = '';
  let irrfPoolComuns = 0;
  let irrfPoolFii = 0;

  const yearMonthMap = new Map();
  const yearStartYm = `${year}-01`;

  for (const ym of allMonthKeys) {
    const ymYear = ym.slice(0, 4);
    if (ymYear !== irrfCarryYear) {
      // Pela regra da Receita Federal, o IRRF ("dedo-duro") compensa DARF apenas dentro do mesmo ano-calendário.
      irrfCarryYear = ymYear;
      irrfPoolComuns = 0;
      irrfPoolFii = 0;
    }

    if (lossCarryStartOfYear === null && ym >= yearStartYm) {
      lossCarryStartOfYear = {
        comuns: round2(lossCarryComuns),
        fii: round2(lossCarryFii)
      };
    }

    const m = monthlyRaw[ym];
    // Regra de isenção de R$ 20.000/mês: somente vendas de ações no mercado à vista com lucro
    const isAcoesIsento = m.acoesVendasBrutas > 0 && m.acoesVendasBrutas <= EXEMPTION_LIMIT_BRL && m.acoesResultado > 0;
    const lucroIsentoAcoes = isAcoesIsento ? m.acoesResultado : 0;

    // Resultado tributável de Operações Comuns (Ações > 20k ou prejuízo em ações + ETFs/BDRs)
    const resultadoPoolComuns = (isAcoesIsento ? 0 : m.acoesResultado) + m.etfBdrResultado;
    const prejuizoAnteriorComuns = lossCarryComuns;
    let prejuizoCompensadoComuns = 0;
    let baseComuns = 0;
    let darfComunsBruto = 0;

    if (resultadoPoolComuns < 0) {
      lossCarryComuns += Math.abs(resultadoPoolComuns);
    } else if (resultadoPoolComuns > 0) {
      prejuizoCompensadoComuns = Math.min(lossCarryComuns, resultadoPoolComuns);
      lossCarryComuns -= prejuizoCompensadoComuns;
      baseComuns = resultadoPoolComuns - prejuizoCompensadoComuns;
      darfComunsBruto = baseComuns * 0.15;
    }

    irrfPoolComuns += m.irrfComuns;
    const irrfCompensadoComuns = Math.min(irrfPoolComuns, darfComunsBruto);
    irrfPoolComuns -= irrfCompensadoComuns;
    const darfComuns = Math.max(0, darfComunsBruto - irrfCompensadoComuns);

    // FIIs (20%, sem isenção, balde próprio de prejuízo e IRRF)
    const prejuizoAnteriorFii = lossCarryFii;
    let prejuizoCompensadoFii = 0;
    let baseFii = 0;
    let darfFiiBruto = 0;

    if (m.fiiResultado < 0) {
      lossCarryFii += Math.abs(m.fiiResultado);
    } else if (m.fiiResultado > 0) {
      prejuizoCompensadoFii = Math.min(lossCarryFii, m.fiiResultado);
      lossCarryFii -= prejuizoCompensadoFii;
      baseFii = m.fiiResultado - prejuizoCompensadoFii;
      darfFiiBruto = baseFii * 0.20;
    }

    irrfPoolFii += m.irrfFii;
    const irrfCompensadoFii = Math.min(irrfPoolFii, darfFiiBruto);
    irrfPoolFii -= irrfCompensadoFii;
    const darfFii = Math.max(0, darfFiiBruto - irrfCompensadoFii);

    const darfTotal = round2(darfComuns + darfFii);
    const irrfMes = round2(m.irrfComuns + m.irrfFii);
    const irrfCompensadoMes = round2(irrfCompensadoComuns + irrfCompensadoFii);

    if (ym.startsWith(`${year}-`)) {
      const monthIdx = Math.max(0, Math.min(11, Number(ym.slice(5, 7)) - 1));
      yearMonthMap.set(ym, {
        ym,
        monthIndex: monthIdx,
        monthLabel: `${MONTH_LABELS[monthIdx]}/${year}`,
        salesCount: m.salesCount,
        acoesVendasBrutas: round2(m.acoesVendasBrutas),
        acoesVendasLiquidas: round2(m.acoesVendasLiquidas),
        acoesResultado: round2(m.acoesResultado),
        isAcoesIsento,
        acimaLimite20k: m.acoesVendasBrutas > EXEMPTION_LIMIT_BRL,
        lucroIsentoAcoes: round2(lucroIsentoAcoes),
        etfBdrVendasBrutas: round2(m.etfBdrVendasBrutas),
        etfBdrVendasLiquidas: round2(m.etfBdrVendasLiquidas),
        etfBdrResultado: round2(m.etfBdrResultado),
        prejuizoAnteriorComuns: round2(prejuizoAnteriorComuns),
        prejuizoCompensadoComuns: round2(prejuizoCompensadoComuns),
        prejuizoRestanteComuns: round2(lossCarryComuns),
        baseComuns: round2(baseComuns),
        darfComunsBruto: round2(darfComunsBruto),
        irrfComuns: round2(m.irrfComuns),
        irrfCompensadoComuns: round2(irrfCompensadoComuns),
        irrfSaldoComuns: round2(irrfPoolComuns),
        darfComuns: round2(darfComuns),
        fiiVendasBrutas: round2(m.fiiVendasBrutas),
        fiiVendasLiquidas: round2(m.fiiVendasLiquidas),
        fiiResultado: round2(m.fiiResultado),
        prejuizoAnteriorFii: round2(prejuizoAnteriorFii),
        prejuizoCompensadoFii: round2(prejuizoCompensadoFii),
        prejuizoRestanteFii: round2(lossCarryFii),
        baseFii: round2(baseFii),
        darfFiiBruto: round2(darfFiiBruto),
        irrfFii: round2(m.irrfFii),
        irrfCompensadoFii: round2(irrfCompensadoFii),
        irrfSaldoFii: round2(irrfPoolFii),
        darfFii: round2(darfFii),
        irrfMes,
        irrfCompensadoMes,
        darfTotal,
        darfAbaixoMinimo: darfTotal > 0.005 && darfTotal < 10,
        dayTradeTickers: Array.from(m.dayTradeTickers).sort()
      });
    }
  }

  if (lossCarryStartOfYear === null) {
    lossCarryStartOfYear = {
      comuns: round2(lossCarryComuns),
      fii: round2(lossCarryFii)
    };
  }
  const lossCarryEndOfYear = {
    comuns: round2(lossCarryComuns),
    fii: round2(lossCarryFii)
  };

  const monthlyApuracao = Array.from(yearMonthMap.values()).sort((a, b) => a.ym.localeCompare(b.ym));

  // Rendimentos (proventos) do ano separados por ficha da Receita Federal
  const ownedTickers = new Set(sortedOps.map(o => String(o.ticker || '').toUpperCase().trim()));
  const rendimentos = (proventos || [])
    .filter(p => {
      const iso = toISODate(p.data_pagamento);
      const t = String(p.ticker || '').toUpperCase().trim();
      return Boolean(iso) && iso >= start && iso <= end && ownedTickers.has(t);
    })
    .map(p => {
      const ficha = classifyIncomeFicha(p.tipo);
      return {
        ...p,
        ticker: String(p.ticker || '').toUpperCase().trim(),
        tipo: String(p.tipo || 'OUTRO').toUpperCase().trim(),
        tipoLabel: PROV_TIPOS[p.tipo] || p.tipo || 'Outros',
        ficha
      };
    });

  const buildFichaByTicker = list => {
    const map = Object.create(null);
    list.forEach(p => {
      const key = `${p.ticker}|${p.ficha.codigoRFB}`;
      const row = map[key] || (map[key] = {
        ticker: p.ticker,
        codigoRFB: p.ficha.codigoRFB,
        codigoLabel: p.ficha.codigoLabel,
        fichaLabel: p.ficha.fichaLabel,
        bruto: 0,
        imposto: 0,
        liquido: 0,
        count: 0,
        tipos: Object.create(null)
      });
      row.bruto += Number(p.valor_bruto) || 0;
      row.imposto += Number(p.imposto) || 0;
      row.liquido += Number(p.valor_liquido) || 0;
      row.count++;
      row.tipos[p.tipo] = (row.tipos[p.tipo] || 0) + (Number(p.valor_liquido) || 0);
    });
    return Object.values(map).sort((a, b) => a.ticker.localeCompare(b.ticker) || a.codigoRFB.localeCompare(b.codigoRFB));
  };

  const rendIsentosRaw = rendimentos.filter(p => p.ficha.fichaKey === 'isentos');
  const rendExclusivaRaw = rendimentos.filter(p => p.ficha.fichaKey === 'exclusiva');
  const rendOutrosRaw = rendimentos.filter(p => p.ficha.fichaKey === 'outros');

  const incomeFichas = {
    isentos: buildFichaByTicker(rendIsentosRaw),
    exclusiva: buildFichaByTicker(rendExclusivaRaw),
    outros: buildFichaByTicker(rendOutrosRaw)
  };

  const totalIsentosProventos = round2(rendIsentosRaw.reduce((a, x) => a + (Number(x.valor_liquido) || 0), 0));
  const totalJcpBruto = round2(rendExclusivaRaw.reduce((a, x) => a + (Number(x.valor_bruto) || 0), 0));
  const totalJcpIr = round2(rendExclusivaRaw.reduce((a, x) => a + (Number(x.imposto) || 0), 0));
  const totalJcpLiquido = round2(rendExclusivaRaw.reduce((a, x) => a + (Number(x.valor_liquido) || 0), 0));
  const totalOutrosProventos = round2(rendOutrosRaw.reduce((a, x) => a + (Number(x.valor_liquido) || 0), 0));

  const totalLucroIsentoAcoes = round2(monthlyApuracao.reduce((a, m) => a + m.lucroIsentoAcoes, 0));
  const totalDarfComuns = round2(monthlyApuracao.reduce((a, m) => a + m.darfComuns, 0));
  const totalDarfFii = round2(monthlyApuracao.reduce((a, m) => a + m.darfFii, 0));
  const totalDarfAno = round2(monthlyApuracao.reduce((a, m) => a + m.darfTotal, 0));
  const totalIrrfVendasAno = round2(monthlyApuracao.reduce((a, m) => a + m.irrfMes, 0));
  const totalIrrfCompensadoAno = round2(monthlyApuracao.reduce((a, m) => a + m.irrfCompensadoMes, 0));
  const totalIrrfSaldoRestituirAno = round2(Math.max(0, totalIrrfVendasAno - totalIrrfCompensadoAno));

  return {
    year,
    prevYear,
    prev: prevSnapshot,
    current: currentSnapshot,
    bensEDireitos,
    bensPorGrupo,
    sales,
    operations,
    annualByTicker: Object.values(annualByTicker).sort((a, b) => a.ticker.localeCompare(b.ticker)),
    monthlyApuracao,
    lossCarryStartOfYear,
    lossCarryEndOfYear,
    rendimentos,
    incomeFichas,
    totals: {
      custoAnterior: round2(prevSnapshot.reduce((a, x) => a + x.custo, 0)),
      custoAtual: round2(currentSnapshot.reduce((a, x) => a + x.custo, 0)),
      proventosBrutos: round2(rendimentos.reduce((a, x) => a + (Number(x.valor_bruto) || 0), 0)),
      impostoRetido: round2(rendimentos.reduce((a, x) => a + (Number(x.imposto) || 0), 0)),
      proventosLiquidos: round2(rendimentos.reduce((a, x) => a + (Number(x.valor_liquido) || 0), 0)),
      isentosProventos: totalIsentosProventos,
      jcpBruto: totalJcpBruto,
      jcpIr: totalJcpIr,
      jcpLiquido: totalJcpLiquido,
      outrosProventos: totalOutrosProventos,
      lucroIsentoAcoes: totalLucroIsentoAcoes,
      vendas: round2(sales.reduce((a, x) => a + x.vendaLiquida, 0)),
      vendasBrutas: round2(sales.reduce((a, x) => a + x.vendaBruta, 0)),
      resultado: round2(sales.reduce((a, x) => a + x.resultado, 0)),
      darfComuns: totalDarfComuns,
      darfFii: totalDarfFii,
      darfAno: totalDarfAno,
      irrfVendasAno: totalIrrfVendasAno,
      irrfCompensadoAno: totalIrrfCompensadoAno,
      irrfSaldoRestituirAno: totalIrrfSaldoRestituirAno
    }
  };
}
