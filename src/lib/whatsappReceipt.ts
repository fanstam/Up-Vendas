import type { Company, Sale } from '../types/pos';
import { formatBRL, formatDateTime } from './api';

export function buildWhatsAppUrl(rawPhone: string | null | undefined, message: string): string {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  let target = '';
  if (digits.length === 10 || digits.length === 11) {
    target = `55${digits}`;
  } else if (digits.length >= 12) {
    target = digits;
  }
  const encoded = encodeURIComponent(message);
  return target ? `https://wa.me/${target}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function formatSaleWhatsAppText(company: Company, sale: Sale): string {
  const lines: string[] = [
    `*${company.trade_name}*`,
    `Comprovante #${sale.sale_number} · ${formatDateTime(sale.created_at)}`,
  ];

  if (sale.customer_name) {
    lines.push(`Cliente: ${sale.customer_name}`);
  }
  if (sale.notes && sale.notes.trim()) {
    lines.push(`Obs.: ${sale.notes.trim()}`);
  }

  lines.push('');
  lines.push('*Itens:*');
  for (const item of sale.items || []) {
    lines.push(`• ${item.quantity} ${item.unit} x ${item.product_name} — ${formatBRL(item.total_price)}`);
  }

  lines.push('');
  lines.push(`Subtotal: ${formatBRL(sale.subtotal)}`);
  if (sale.discount > 0) {
    lines.push(`Desconto: - ${formatBRL(sale.discount)}`);
  }
  if (sale.payment_details?.card_fee_amount && sale.payment_details.card_fee_amount > 0) {
    lines.push(
      `Taxa cartão (${sale.payment_details.card_fee_percent ?? 0}%): + ${formatBRL(sale.payment_details.card_fee_amount)}`
    );
  }
  lines.push(`*Total: ${formatBRL(sale.total)}*`);
  lines.push(`Pagamento: ${sale.payment_method}`);

  if (sale.payment_details?.mixed_payments && sale.payment_details.mixed_payments.length > 0) {
    for (const part of sale.payment_details.mixed_payments) {
      lines.push(`  - ${part.method}: ${formatBRL(part.amount)}`);
    }
  }

  if (sale.payment_details?.change_amount && sale.payment_details.change_amount > 0) {
    lines.push(`Troco: ${formatBRL(sale.payment_details.change_amount)}`);
  }

  if (company.receipt_footer) {
    lines.push('');
    lines.push(company.receipt_footer);
  }

  return lines.join('\n');
}

export function formatCrediarioChargeWhatsAppText(
  company: Company,
  customerName: string,
  balance: number
): string {
  const lines = [
    `Olá ${customerName}, tudo bem?`,
    `Passando para lembrar do seu saldo em aberto no crediário da *${company.trade_name}*:`,
    `*Valor em aberto: ${formatBRL(balance)}*`,
    '',
    'Se preferir, podemos enviar a chave PIX ou combinar o pagamento por aqui. Obrigado!',
  ];
  return lines.join('\n');
}
