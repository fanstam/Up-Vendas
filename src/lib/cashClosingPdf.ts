import { jsPDF } from 'jspdf';
import type { CashMovement, CashRegister, Company } from '../types/pos';
import { formatBRL, formatDateTime } from './api';

export interface CashClosingReport {
  register: CashRegister;
  movements: CashMovement[];
  salesSummary?: {
    count: number;
    total_amount: number;
    cancelled_count: number;
  };
}

const MOVEMENT_TYPE_LABELS: Record<CashMovement['type'], string> = {
  opening: 'Abertura',
  sale: 'Venda',
  supply: 'Suprimento (+)',
  bleed: 'Sangria (-)',
  closing: 'Fechamento',
};

function formatPdfDiff(diff: number): string {
  const rounded = Number(diff.toFixed(2));
  if (Math.abs(rounded) < 0.01) return 'Exato (R$ 0,00)';
  return rounded > 0 ? `Sobra (+ ${formatBRL(rounded)})` : `Quebra (- ${formatBRL(Math.abs(rounded))})`;
}

export function downloadCashClosingPdf(company: Company, report: CashClosingReport): void {
  const { register, movements, salesSummary } = report;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (needed: number) => {
    if (y + needed > 278) {
      doc.addPage();
      y = 18;
    }
  };

  // Header
  let headerTextX = margin;
  const rawLogo = (company.logo_url || '').trim();
  const dataMatch = /^data:image\/(png|jpe?g);base64,/i.exec(rawLogo);
  if (dataMatch) {
    try {
      const imgType = dataMatch[1].toLowerCase() === 'png' ? 'PNG' : 'JPEG';
      doc.addImage(rawLogo, imgType, margin, y - 4, 12, 12);
      headerTextX = margin + 15;
    } catch {
      headerTextX = margin;
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(company.trade_name || 'Empresa', headerTextX, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  y += 5;
  const companyMeta = [
    company.document ? `CNPJ/CPF: ${company.document}` : '',
    company.phone ? `Tel: ${company.phone}` : '',
    company.address || '',
  ]
    .filter(Boolean)
    .join(' | ');
  if (companyMeta) {
    const metaLines = doc.splitTextToSize(companyMeta, pageWidth - margin - headerTextX);
    doc.text(metaLines, headerTextX, y);
    y += metaLines.length * 4;
  }
  if (headerTextX > margin && y < 28) {
    y = 28;
  }

  y += 2;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  // Document title
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(15, 23, 42);
  doc.text('COMPROVANTE DE FECHAMENTO DE CAIXA', margin, y);
  y += 6;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Operador: ${register.user_name}`, margin, y);
  doc.text(`Status: ${register.status === 'closed' ? 'Fechado' : 'Aberto'}`, pageWidth - margin, y, {
    align: 'right',
  });
  y += 4.5;
  doc.text(`Abertura: ${formatDateTime(register.opened_at)}`, margin, y);
  doc.text(`Fechamento: ${formatDateTime(register.closed_at)}`, pageWidth - margin, y, {
    align: 'right',
  });
  y += 4.5;
  doc.text(`Emitido em: ${formatDateTime(new Date().toISOString())}`, margin, y);
  if (register.closing_breakdown?.blind_count) {
    doc.text('Modo: Conferencia Cega', pageWidth - margin, y, { align: 'right' });
  }
  y += 7;

  const closingVal = register.closing_amount ?? register.expected_amount;
  const diff = Number((closingVal - register.expected_amount).toFixed(2));
  const debitTotal = Number(register.total_sales_debit ?? 0);
  const creditTotal = Number(register.total_sales_credit ?? register.total_sales_card ?? 0);
  const crediarioTotal = Number(register.total_sales_crediario ?? 0);

  const summaryRows: Array<[string, string, boolean?]> = [
    ['Fundo de Troco (Abertura)', formatBRL(register.opening_amount)],
    ['Vendas em Dinheiro', formatBRL(register.total_sales_cash)],
    ['Vendas em PIX', formatBRL(register.total_sales_pix)],
    ['Vendas em Cartao de Debito', formatBRL(debitTotal)],
    ['Vendas em Cartao de Credito', formatBRL(creditTotal)],
  ];

  if (crediarioTotal > 0) {
    summaryRows.push(['Vendas Crediario / Fiado (A prazo)', formatBRL(crediarioTotal)]);
  }

  summaryRows.push(['Suprimentos (+)', `+ ${formatBRL(register.total_supplies)}`]);
  summaryRows.push(['Sangrias (-)', `- ${formatBRL(register.total_bleeds)}`]);

  if (salesSummary) {
    summaryRows.push([
      `Total de Vendas no Turno (${salesSummary.count} concluidas)`,
      formatBRL(salesSummary.total_amount),
    ]);
  }

  if (!register.closing_breakdown) {
    summaryRows.push(['Saldo Esperado na Gaveta (Dinheiro)', formatBRL(register.expected_amount), true]);
    summaryRows.push(['Valor Conferido no Fechamento', formatBRL(closingVal), true]);
    summaryRows.push(['Diferenca / Conferencia', formatPdfDiff(diff), true]);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Resumo Financeiro do Turno', margin, y);
  y += 5;

  for (const [label, value, bold] of summaryRows) {
    ensureSpace(7);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, y + 4.5, pageWidth - margin, y + 4.5);

    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(bold ? 15 : 51, bold ? 23 : 65, bold ? 42 : 85);
    doc.text(label, margin, y + 3);
    doc.text(value, pageWidth - margin, y + 3, { align: 'right' });
    y += 6.5;
  }

  if (register.closing_breakdown) {
    const bd = register.closing_breakdown;
    y += 5;
    ensureSpace(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Conferencia por Forma de Pagamento', margin, y);
    y += 5;

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Forma', margin, y);
    doc.text('Esperado', margin + 64, y, { align: 'right' });
    doc.text('Conferido', margin + 105, y, { align: 'right' });
    doc.text('Diferenca', pageWidth - margin, y, { align: 'right' });
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 4.5;

    const methodRows: Array<[string, { expected: number; counted: number; diff: number }, boolean?]> = [
      ['Dinheiro (Gaveta)', bd.cash],
      ['PIX', bd.pix],
      ['Cartao Debito', bd.debit],
      ['Cartao Credito', bd.credit],
      [
        'TOTAL GERAL',
        { expected: bd.total_expected, counted: bd.total_counted, diff: bd.total_diff },
        true,
      ],
    ];

    for (const [label, item, bold] of methodRows) {
      ensureSpace(7);
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(9);
      doc.setTextColor(bold ? 15 : 51, bold ? 23 : 65, bold ? 42 : 85);
      doc.text(label, margin, y);
      doc.text(formatBRL(item.expected), margin + 64, y, { align: 'right' });
      doc.text(formatBRL(item.counted), margin + 105, y, { align: 'right' });
      doc.text(formatPdfDiff(item.diff), pageWidth - margin, y, { align: 'right' });
      y += 5.5;
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y - 1.5, pageWidth - margin, y - 1.5);
    }
  }

  if (register.notes) {
    y += 4;
    ensureSpace(14);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Observacoes:', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    const notesLines = doc.splitTextToSize(register.notes, contentWidth);
    doc.text(notesLines, margin, y);
    y += notesLines.length * 4.2 + 2;
  }

  // Movements list
  if (movements.length > 0) {
    y += 6;
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Lancamentos do Turno', margin, y);
    y += 5;

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Data/Hora', margin, y);
    doc.text('Tipo', margin + 36, y);
    doc.text('Descricao', margin + 64, y);
    doc.text('Valor', pageWidth - margin, y, { align: 'right' });
    y += 2;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 4.5;

    for (const mov of movements) {
      ensureSpace(8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);

      const dateStr = formatDateTime(mov.created_at);
      const typeLabel = MOVEMENT_TYPE_LABELS[mov.type] || mov.type;
      const descLines = doc.splitTextToSize(mov.description || '-', contentWidth - 95);
      const rowHeight = Math.max(5.5, descLines.length * 4);

      doc.text(dateStr, margin, y);
      doc.text(typeLabel, margin + 36, y);
      doc.text(descLines, margin + 64, y);
      const valPrefix = mov.type === 'bleed' ? '- ' : mov.type === 'supply' ? '+ ' : '';
      doc.text(`${valPrefix}${formatBRL(mov.amount)}`, pageWidth - margin, y, { align: 'right' });

      y += rowHeight;
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y - 1.5, pageWidth - margin, y - 1.5);
    }
  }

  // Signature & Footer
  y += 14;
  ensureSpace(24);
  doc.setDrawColor(148, 163, 184);
  doc.line(margin, y, margin + 75, y);
  doc.line(pageWidth - margin - 75, y, pageWidth - margin, y);
  y += 4;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Operador (${register.user_name})`, margin, y);
  doc.text('Conferencia / Gerencia', pageWidth - margin, y, { align: 'right' });

  if (company.receipt_footer) {
    y += 10;
    ensureSpace(8);
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(company.receipt_footer, pageWidth / 2, y, { align: 'center' });
  }

  const datePart = (register.closed_at || register.opened_at || new Date().toISOString()).slice(0, 10);
  const safeCompany = (company.trade_name || 'caixa')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
  doc.save(`fechamento-caixa-${safeCompany}-${datePart}.pdf`);
}
