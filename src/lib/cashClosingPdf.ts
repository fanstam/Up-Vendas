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
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(company.trade_name || 'Empresa', margin, y);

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
    const metaLines = doc.splitTextToSize(companyMeta, contentWidth);
    doc.text(metaLines, margin, y);
    y += metaLines.length * 4;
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
  y += 7;

  // Financial Summary Box
  const closingVal = register.closing_amount ?? register.expected_amount;
  const diff = Number((closingVal - register.expected_amount).toFixed(2));
  const diffLabel =
    Math.abs(diff) < 0.01
      ? 'Caixa exato (R$ 0,00)'
      : diff > 0
        ? `Sobra de ${formatBRL(diff)}`
        : `Falta de ${formatBRL(Math.abs(diff))}`;

  const summaryRows: Array<[string, string, boolean?]> = [
    ['Fundo de Troco (Abertura)', formatBRL(register.opening_amount)],
    ['Vendas em Dinheiro', formatBRL(register.total_sales_cash)],
    ['Vendas em PIX', formatBRL(register.total_sales_pix)],
    ['Vendas em Cartao (Credito/Debito)', formatBRL(register.total_sales_card)],
    ['Suprimentos (+)', `+ ${formatBRL(register.total_supplies)}`],
    ['Sangrias (-)', `- ${formatBRL(register.total_bleeds)}`],
  ];

  if (salesSummary) {
    summaryRows.push([
      `Total de Vendas no Turno (${salesSummary.count} concluidas)`,
      formatBRL(salesSummary.total_amount),
    ]);
  }

  summaryRows.push(['Saldo Esperado na Gaveta (Dinheiro)', formatBRL(register.expected_amount), true]);
  summaryRows.push(['Valor Conferido no Fechamento', formatBRL(closingVal), true]);
  summaryRows.push(['Diferenca / Conferencia', diffLabel, true]);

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
