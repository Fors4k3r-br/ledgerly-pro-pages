// Gerador binário puro de PDF 1.4 em memória (sem window.open / window.print / bibliotecas externas).
// A4 paisagem, fonte vetorial Helvetica com métricas AFM oficiais e codificação WinAnsiEncoding para português.

import { isoToBR } from '../core/utils.js';

const PAGE_W = 841.89;
const PAGE_H = 595.28;
const MARGIN_X = 32;
const MARGIN_TOP = 34;
const MARGIN_BOTTOM = 38;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 777.89 pt

// Larguras AFM oficiais (1/1000 em) para WinAnsi 0x20..0xFF
const WIDTHS_REG = [
  278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,
  556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,
  556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,
  556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,
  333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,
  400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,
  667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,
  556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,
  611,556,556,556,556,500,556,500
];
const WIDTHS_BOLD = [
  278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,
  556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,
  611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,
  556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,
  333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,
  400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,
  667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,
  556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,
  611,611,611,611,611,556,611,556
];

const WIN_ANSI_EXT = {
  0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A,
  0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92,
  0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C,
  0x017E: 0x9E, 0x0178: 0x9F
};

function normalizePdfText(raw) {
  return String(raw ?? '')
    .replace(/\u00A0/g, ' ')
    .replace(/\u2212/g, '-')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2192/g, '->')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toWinAnsiBytes(raw) {
  const text = normalizePdfText(raw);
  const bytes = [];
  for (let i = 0; i < text.length; i++) {
    const cp = text.charCodeAt(i);
    if (cp >= 0x20 && cp <= 0x7E) {
      bytes.push(cp);
    } else if (cp >= 0xA0 && cp <= 0xFF) {
      bytes.push(cp);
    } else if (WIN_ANSI_EXT[cp] !== undefined) {
      bytes.push(WIN_ANSI_EXT[cp]);
    } else {
      // Fallback seguro: tenta remover diacríticos via NFD
      const folded = text[i].normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (folded && folded.charCodeAt(0) >= 0x20 && folded.charCodeAt(0) <= 0x7E) {
        bytes.push(folded.charCodeAt(0));
      } else {
        bytes.push(0x3F); // '?'
      }
    }
  }
  return bytes;
}

// Converte string em literal PDF 100% ASCII (bytes >= 0x80 em escape octal \ooo)
function pdfLiteral(raw) {
  const bytes = toWinAnsiBytes(raw);
  let out = '(';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x28 || b === 0x29 || b === 0x5C) {
      out += '\\' + String.fromCharCode(b);
    } else if (b >= 0x20 && b <= 0x7E) {
      out += String.fromCharCode(b);
    } else {
      out += '\\' + b.toString(8).padStart(3, '0');
    }
  }
  return out + ')';
}

function measureWidth(text, size, bold = false) {
  const bytes = toWinAnsiBytes(text);
  const table = bold ? WIDTHS_BOLD : WIDTHS_REG;
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    const idx = bytes[i] - 32;
    sum += (idx >= 0 && idx < table.length) ? table[idx] : 556;
  }
  return (sum * size) / 1000;
}

function wrapText(raw, maxWidth, size, bold = false) {
  const text = normalizePdfText(raw);
  if (!text) return [''];
  if (measureWidth(text, size, bold) <= maxWidth) return [text];

  const words = text.split(' ');
  const lines = [];
  let current = '';

  const pushOversizedWord = word => {
    let chunk = '';
    for (let i = 0; i < word.length; i++) {
      const next = chunk + word[i];
      if (chunk && measureWidth(next, size, bold) > maxWidth) {
        lines.push(chunk);
        chunk = word[i];
      } else {
        chunk = next;
      }
    }
    return chunk;
  };

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const candidate = current ? `${current} ${w}` : w;
    if (measureWidth(candidate, size, bold) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (measureWidth(w, size, bold) > maxWidth) {
        current = pushOversizedWord(w);
      } else {
        current = w;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function n(v) {
  return Number(v).toFixed(2);
}

class SimplePdfDocument {
  constructor({ title = 'Ledgerly Pro', footerLeft = '' } = {}) {
    this.title = title;
    this.footerLeft = footerLeft;
    this.pages = [];
    this.cmds = [];
    this.y = PAGE_H - MARGIN_TOP;
    this.newPage();
  }

  newPage() {
    if (this.cmds.length) this.pages.push(this.cmds);
    this.cmds = [];
    this.y = PAGE_H - MARGIN_TOP;
  }

  ensureSpace(heightNeeded) {
    if (this.y - heightNeeded < MARGIN_BOTTOM) {
      this.newPage();
      return true;
    }
    return false;
  }

  fillRect(x, yTop, w, h, rgb) {
    const [r, g, b] = rgb;
    this.cmds.push(`${r} ${g} ${b} rg ${n(x)} ${n(yTop - h)} ${n(w)} ${n(h)} re f`);
  }

  strokeRect(x, yTop, w, h, rgb, lineWidth = 0.5) {
    const [r, g, b] = rgb;
    this.cmds.push(`${n(lineWidth)} w ${r} ${g} ${b} RG ${n(x)} ${n(yTop - h)} ${n(w)} ${n(h)} re S`);
  }

  drawLine(x1, y1, x2, y2, rgb, lineWidth = 0.5) {
    const [r, g, b] = rgb;
    this.cmds.push(`${n(lineWidth)} w ${r} ${g} ${b} RG ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
  }

  drawText(text, x, yBaseline, { size = 8.5, bold = false, color = [0.09, 0.13, 0.20], align = 'left', maxWidth = 0 } = {}) {
    const str = normalizePdfText(text);
    if (!str) return;
    let drawX = x;
    if (align === 'right' && maxWidth > 0) {
      const w = measureWidth(str, size, bold);
      drawX = Math.max(x, x + maxWidth - w);
    } else if (align === 'center' && maxWidth > 0) {
      const w = measureWidth(str, size, bold);
      drawX = x + Math.max(0, (maxWidth - w) / 2);
    }
    const [r, g, b] = color;
    const fontKey = bold ? 'F2' : 'F1';
    this.cmds.push(`BT /${fontKey} ${n(size)} Tf ${r} ${g} ${b} rg 1 0 0 1 ${n(drawX)} ${n(yBaseline)} Tm ${pdfLiteral(str)} Tj ET`);
  }

  addDocumentHeader(title, subtitle, generatedText) {
    this.fillRect(MARGIN_X, this.y, 4, 34, [0.06, 0.73, 0.51]);
    this.drawText(title, MARGIN_X + 12, this.y - 14, { size: 15, bold: true, color: [0.09, 0.13, 0.20] });
    this.drawText(subtitle, MARGIN_X + 12, this.y - 29, { size: 9.5, bold: false, color: [0.35, 0.40, 0.48] });
    if (generatedText) {
      this.drawText(generatedText, MARGIN_X, this.y - 29, { size: 8, color: [0.42, 0.47, 0.54], align: 'right', maxWidth: CONTENT_W });
    }
    this.y -= 40;
    this.drawLine(MARGIN_X, this.y, MARGIN_X + CONTENT_W, this.y, [0.84, 0.86, 0.90], 0.7);
    this.y -= 14;
  }

  addSectionHeader(title, summaryLine) {
    const summaryLines = summaryLine ? wrapText(summaryLine, CONTENT_W, 8.5, false) : [];
    const blockH = 16 + (summaryLines.length ? summaryLines.length * 11 + 4 : 0);
    // Keep-with-next: garante espaço para título + resumo + cabeçalho da tabela + ao menos 1 linha
    this.ensureSpace(blockH + 46);
    this.drawText(title, MARGIN_X, this.y - 11, { size: 11.5, bold: true, color: [0.09, 0.13, 0.20] });
    this.y -= 16;
    summaryLines.forEach(line => {
      this.drawText(line, MARGIN_X, this.y - 8, { size: 8.5, color: [0.27, 0.33, 0.42] });
      this.y -= 11;
    });
    this.y -= 5;
  }

  addTable(columns, rows, emptyMessage = 'Nenhum registro encontrado.') {
    const padX = 4.5;
    const padY = 4;
    const headerFontSize = 7.6;
    const bodyFontSize = 7.6;
    const headerLineH = 9.5;
    const bodyLineH = 9.8;

    const totalConfigured = columns.reduce((acc, c) => acc + c.width, 0);
    const scale = totalConfigured > 0 ? CONTENT_W / totalConfigured : 1;
    const cols = columns.map(c => ({ ...c, w: c.width * scale }));

    const headerCells = cols.map(c => wrapText(c.label, Math.max(8, c.w - padX * 2), headerFontSize, true));
    const headerLinesMax = Math.max(1, ...headerCells.map(l => l.length));
    const headerH = headerLinesMax * headerLineH + padY * 2;

    const drawHeaderRow = () => {
      this.fillRect(MARGIN_X, this.y, CONTENT_W, headerH, [0.93, 0.95, 0.97]);
      let cx = MARGIN_X;
      cols.forEach((col, ci) => {
        const lines = headerCells[ci];
        let ly = this.y - padY - headerFontSize;
        lines.forEach(line => {
          this.drawText(line, cx + padX, ly, {
            size: headerFontSize,
            bold: true,
            color: [0.11, 0.15, 0.22],
            align: col.align || 'left',
            maxWidth: Math.max(8, col.w - padX * 2)
          });
          ly -= headerLineH;
        });
        this.strokeRect(cx, this.y, col.w, headerH, [0.82, 0.85, 0.89], 0.45);
        cx += col.w;
      });
      this.y -= headerH;
    };

    if (!rows.length) {
      this.ensureSpace(headerH + 22);
      drawHeaderRow();
      const emptyH = 20;
      this.fillRect(MARGIN_X, this.y, CONTENT_W, emptyH, [0.99, 0.99, 1.0]);
      this.strokeRect(MARGIN_X, this.y, CONTENT_W, emptyH, [0.84, 0.86, 0.90], 0.45);
      this.drawText(emptyMessage, MARGIN_X + 8, this.y - 13, { size: 8, color: [0.40, 0.45, 0.53] });
      this.y -= emptyH + 14;
      return;
    }

    // Mede primeira linha para garantir cabeçalho + 1ª linha juntos
    const prepareRow = row => {
      const cellLines = cols.map((col, ci) => {
        const raw = row[ci];
        const cell = (raw && typeof raw === 'object') ? raw : { text: raw };
        const bold = Boolean(cell.bold || col.bold);
        const lines = wrapText(cell.text ?? '', Math.max(8, col.w - padX * 2), bodyFontSize, bold);
        return { lines, bold, color: cell.color || null };
      });
      const maxLines = Math.max(1, ...cellLines.map(c => c.lines.length));
      const height = maxLines * bodyLineH + padY * 2;
      return { cellLines, height };
    };

    const preparedRows = rows.map(prepareRow);
    this.ensureSpace(headerH + preparedRows[0].height);
    drawHeaderRow();

    preparedRows.forEach((pr, rowIdx) => {
      if (this.y - pr.height < MARGIN_BOTTOM) {
        this.newPage();
        drawHeaderRow();
      }
      if (rowIdx % 2 === 1) {
        this.fillRect(MARGIN_X, this.y, CONTENT_W, pr.height, [0.98, 0.985, 0.995]);
      }
      let cx = MARGIN_X;
      cols.forEach((col, ci) => {
        const cell = pr.cellLines[ci];
        let ly = this.y - padY - bodyFontSize;
        cell.lines.forEach(line => {
          this.drawText(line, cx + padX, ly, {
            size: bodyFontSize,
            bold: cell.bold,
            color: cell.color || [0.10, 0.14, 0.21],
            align: col.align || 'left',
            maxWidth: Math.max(8, col.w - padX * 2)
          });
          ly -= bodyLineH;
        });
        this.strokeRect(cx, this.y, col.w, pr.height, [0.84, 0.86, 0.90], 0.4);
        cx += col.w;
      });
      this.y -= pr.height;
    });

    this.y -= 14;
  }

  addCallout(text, { fill = [0.96, 0.97, 0.98], accent = [0.83, 0.61, 0.20], textColor = [0.22, 0.27, 0.35], size = 8 } = {}) {
    const lines = wrapText(text, CONTENT_W - 22, size, false);
    const lineH = size + 3;
    const boxH = lines.length * lineH + 14;
    this.ensureSpace(boxH + 6);
    this.fillRect(MARGIN_X, this.y, CONTENT_W, boxH, fill);
    this.fillRect(MARGIN_X, this.y, 3.5, boxH, accent);
    let ly = this.y - 7 - size;
    lines.forEach(line => {
      this.drawText(line, MARGIN_X + 11, ly, { size, color: textColor });
      ly -= lineH;
    });
    this.y -= boxH + 10;
  }

  toBlob() {
    if (this.cmds.length) {
      this.pages.push(this.cmds);
      this.cmds = [];
    }
    const totalPages = this.pages.length;

    // Adiciona rodapé padronizado em todas as páginas
    const finalizedPages = this.pages.map((cmds, idx) => {
      const footerCmds = cmds.slice();
      const lineY = MARGIN_BOTTOM - 10;
      const textY = MARGIN_BOTTOM - 21;
      footerCmds.push(`0.4 w 0.84 0.86 0.90 RG ${n(MARGIN_X)} ${n(lineY)} m ${n(MARGIN_X + CONTENT_W)} ${n(lineY)} l S`);
      if (this.footerLeft) {
        footerCmds.push(`BT /F1 7.50 Tf 0.42 0.47 0.54 rg 1 0 0 1 ${n(MARGIN_X)} ${n(textY)} Tm ${pdfLiteral(this.footerLeft)} Tj ET`);
      }
      const pageLabel = `Página ${idx + 1} de ${totalPages}`;
      const lblW = measureWidth(pageLabel, 7.5, false);
      const rx = MARGIN_X + CONTENT_W - lblW;
      footerCmds.push(`BT /F1 7.50 Tf 0.42 0.47 0.54 rg 1 0 0 1 ${n(rx)} ${n(textY)} Tm ${pdfLiteral(pageLabel)} Tj ET`);
      return footerCmds.join('\n') + '\n';
    });

    // Monta objetos PDF 1.4:
    // 1: Catalog, 2: Pages, 3: Helvetica (WinAnsi), 4: Helvetica-Bold (WinAnsi), 5: Info
    // Para cada página i: (6 + 2*i) = Page, (7 + 2*i) = Content Stream
    const objects = [];
    const pageIds = [];
    for (let i = 0; i < totalPages; i++) pageIds.push(6 + i * 2);

    objects.push('<< /Type /Catalog /Pages 2 0 R >>');
    objects.push(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`);
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    objects.push(`<< /Title ${pdfLiteral(this.title)} /Creator ${pdfLiteral('Ledgerly Pro')} /Producer ${pdfLiteral('Ledgerly Pro PDF Engine')} >>`);

    for (let i = 0; i < totalPages; i++) {
      const contentObjId = 7 + i * 2;
      const streamStr = finalizedPages[i];
      objects.push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PAGE_W)} ${n(PAGE_H)}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`
      );
      objects.push(`<< /Length ${streamStr.length} >>\nstream\n${streamStr}endstream`);
    }

    // Serialização 100% ASCII -> bytes exatos para a tabela xref
    const encoder = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let byteOffset = 0;

    const pushAscii = str => {
      const u8 = encoder.encode(str);
      chunks.push(u8);
      byteOffset += u8.length;
    };

    pushAscii('%PDF-1.4\n%LedgerlyPro\n');

    for (let i = 0; i < objects.length; i++) {
      offsets.push(byteOffset);
      pushAscii(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`);
    }

    const xrefStart = byteOffset;
    pushAscii(`xref\n0 ${objects.length + 1}\n`);
    pushAscii('0000000000 65535 f \n');
    for (let i = 1; i <= objects.length; i++) {
      pushAscii(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }

    pushAscii(
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\n` +
      `startxref\n${xrefStart}\n%%EOF\n`
    );

    return new Blob(chunks, { type: 'application/pdf' });
  }
}

const fmtBRL = v => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtQty = v => (Number(v) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 8 });

export function buildIrpfPdfBlob(d) {
  const generatedAt = new Date().toLocaleString('pt-BR');
  const doc = new SimplePdfDocument({
    title: `Ledgerly Pro - Relatório IRPF ${d.year}`,
    footerLeft: `Ledgerly Pro · Relatório Auxiliar IRPF ${d.year} · Gerado em ${generatedAt}`
  });

  doc.addDocumentHeader(
    'Ledgerly Pro — Relatório Auxiliar para IRPF',
    `Ano-calendário ${d.year} · Exercício ${d.year + 1}`,
    `Gerado em ${generatedAt}`
  );

  // 1. Bens e Direitos
  doc.addSectionHeader(
    '1. Bens e Direitos — custo de aquisição e discriminação',
    `Custo total em 31/12/${d.prevYear}: ${fmtBRL(d.totals.custoAnterior)} · Custo total em 31/12/${d.year}: ${fmtBRL(d.totals.custoAtual)}`
  );
  doc.addTable(
    [
      { label: 'Ativo', width: 52, bold: true },
      { label: 'Grupo/Cód.', width: 74 },
      { label: `Qtd. ${d.prevYear}`, width: 50, align: 'right' },
      { label: `Custo 31/12/${d.prevYear}`, width: 80, align: 'right' },
      { label: `Qtd. ${d.year}`, width: 50, align: 'right' },
      { label: `Custo 31/12/${d.year}`, width: 80, align: 'right', bold: true },
      { label: 'Discriminação sugerida', width: 392 }
    ],
    (d.bensEDireitos || []).map(x => [
      x.ticker,
      `${x.fiscal.grupoCodigo} (${x.fiscal.categoria})`,
      fmtQty(x.prevQty),
      fmtBRL(x.prevCost),
      fmtQty(x.nowQty),
      fmtBRL(x.nowCost),
      x.discriminacao
    ]),
    'Nenhuma posição encontrada para os dois encerramentos.'
  );

  // 2. Rendimentos por ficha RFB
  doc.addSectionHeader(
    '2. Rendimentos — por ficha da Receita Federal',
    `Isentos (Div./Rend.): ${fmtBRL(d.totals.isentosProventos)} · Lucro isento ações (Cód. 20): ${fmtBRL(d.totals.lucroIsentoAcoes)} · Tributação Exclusiva (JCP líq.): ${fmtBRL(d.totals.jcpLiquido)} (IR retido: ${fmtBRL(d.totals.jcpIr)})`
  );
  doc.addTable(
    [
      { label: 'Ficha RFB', width: 242 },
      { label: 'Cód.', width: 36, align: 'center' },
      { label: 'Ativo', width: 60, bold: true },
      { label: 'Tipo', width: 96 },
      { label: 'Pagamento', width: 76 },
      { label: 'Bruto', width: 90, align: 'right' },
      { label: 'IR Retido', width: 88, align: 'right' },
      { label: 'Líquido', width: 90, align: 'right', bold: true }
    ],
    (d.rendimentos || []).map(x => [
      x.ficha.fichaLabel,
      x.ficha.codigoRFB,
      x.ticker,
      x.tipoLabel,
      isoToBR(x.data_pagamento),
      fmtBRL(x.valor_bruto),
      fmtBRL(x.imposto),
      fmtBRL(x.valor_liquido)
    ]),
    'Nenhum provento registrado no ano selecionado.'
  );

  // 3. Apuração Mensal de Vendas e DARF
  const irrfSummaryPart = d.totals.irrfVendasAno > 0
    ? ` · IRRF retido: ${fmtBRL(d.totals.irrfVendasAno)} (abatido: ${fmtBRL(d.totals.irrfCompensadoAno)} · saldo IRPF: ${fmtBRL(d.totals.irrfSaldoRestituirAno)})`
    : '';
  doc.addSectionHeader(
    '3. Apuração Mensal de Vendas e DARF (Swing Trade)',
    `DARF líquido estimado no ano: ${fmtBRL(d.totals.darfAno)} · Prejuízo acumulado ao fim de ${d.year}: Comuns ${fmtBRL(d.lossCarryEndOfYear.comuns)} · FIIs ${fmtBRL(d.lossCarryEndOfYear.fii)}${irrfSummaryPart}`
  );
  doc.addTable(
    [
      { label: 'Mês', width: 84, bold: true },
      { label: 'Vendas Ações', width: 80, align: 'right' },
      { label: 'Isenção 20k', width: 78 },
      { label: 'Result. Ações', width: 80, align: 'right' },
      { label: 'Result. ETF/BDR', width: 80, align: 'right' },
      { label: 'IRRF Mês', width: 66, align: 'right' },
      { label: 'DARF 15%', width: 76, align: 'right' },
      { label: 'Result. FIIs', width: 78, align: 'right' },
      { label: 'DARF 20%', width: 74, align: 'right' },
      { label: 'DARF Líq.', width: 82, align: 'right', bold: true }
    ],
    (d.monthlyApuracao || []).map(m => [
      m.monthLabel,
      fmtBRL(m.acoesVendasBrutas),
      m.isAcoesIsento ? 'Isento <= 20k' : (m.acimaLimite20k ? 'Tributável > 20k' : '—'),
      { text: fmtBRL(m.acoesResultado), color: m.acoesResultado < 0 ? [0.75, 0.14, 0.25] : null },
      { text: fmtBRL(m.etfBdrResultado), color: m.etfBdrResultado < 0 ? [0.75, 0.14, 0.25] : null },
      fmtBRL(m.irrfMes),
      fmtBRL(m.darfComuns),
      { text: fmtBRL(m.fiiResultado), color: m.fiiResultado < 0 ? [0.75, 0.14, 0.25] : null },
      fmtBRL(m.darfFii),
      { text: fmtBRL(m.darfTotal), bold: true, color: m.darfTotal >= 10 ? [0.75, 0.14, 0.25] : null }
    ]),
    'Nenhuma venda registrada no ano selecionado.'
  );

  const dtMonths = (d.monthlyApuracao || []).filter(m => m.dayTradeTickers && m.dayTradeTickers.length);
  if (dtMonths.length) {
    const dtList = dtMonths.map(m => `${m.monthLabel}: ${m.dayTradeTickers.join(', ')}`).join(' | ');
    doc.addCallout(
      `Atenção (possível Day Trade detectado): houve compra e venda no mesmo pregão em ${dtList}. Operações Day Trade têm alíquota de 20%, não entram na isenção de R$ 20 mil e exigem apuração separada.`,
      { fill: [1.0, 0.97, 0.90], accent: [0.85, 0.47, 0.02], textColor: [0.47, 0.24, 0.02] }
    );
  }

  // 4. Operações do ano
  doc.addSectionHeader(
    '4. Operações do ano',
    `Vendas líquidas registradas: ${fmtBRL(d.totals.vendas)} · Resultado estimado em vendas: ${fmtBRL(d.totals.resultado)}`
  );
  doc.addTable(
    [
      { label: 'Data', width: 60 },
      { label: 'Tipo', width: 50 },
      { label: 'Ativo', width: 54, bold: true },
      { label: 'Categoria', width: 64 },
      { label: 'Corretora', width: 168 },
      { label: 'Quantidade', width: 62, align: 'right' },
      { label: 'Valor bruto', width: 88, align: 'right' },
      { label: 'Taxas', width: 68, align: 'right' },
      { label: 'IRRF', width: 64, align: 'right' },
      { label: 'Resultado venda', width: 100, align: 'right', bold: true }
    ],
    (d.operations || []).map(x => [
      isoToBR(x.data),
      x.tipo,
      x.ticker,
      x.categoria,
      x.corretora || '—',
      fmtQty(x.quantidade),
      fmtBRL(x.valor),
      fmtBRL(x.taxas),
      (x.irrf || 0) > 0 ? fmtBRL(x.irrf) : '—',
      x.resultado === null
        ? '—'
        : { text: fmtBRL(x.resultado), bold: true, color: x.resultado < 0 ? [0.75, 0.14, 0.25] : [0.02, 0.47, 0.34] }
    ]),
    'Nenhuma operação registrada no ano selecionado.'
  );

  doc.addCallout(
    'Relatório auxiliar baseado nos lançamentos cadastrados no Ledgerly Pro. Não substitui a declaração oficial nem o informe de rendimentos das corretoras. O valor patrimonial informado em Bens e Direitos é o custo total de aquisição estimado, não a cotação em 31/12. Confira CNPJ, eventos societários, IRRF e eventuais operações de Day Trade antes de transmitir a declaração ou emitir DARF.'
  );

  return doc.toBlob();
}
