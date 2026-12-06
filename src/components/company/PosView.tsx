import {
  CheckCircle2,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  Wallet,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDateTime } from '../../lib/api';
import type { CashRegister, Company, Customer, Product, Sale } from '../../types/pos';

interface PosViewProps {
  company: Company;
  onNavigate: (tab: string) => void;
}

interface CartItem {
  product: Product;
  quantity: number;
  unit_price: number;
}

export const PosView: React.FC<PosViewProps> = ({ company, onNavigate }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [openRegister, setOpenRegister] = useState<CashRegister | null>(null);

  const basePaymentMethods = company.payment_methods.filter(
    (m) => m.toLowerCase() !== 'valor misto'
  );
  const availablePaymentOptions = [...basePaymentMethods, 'Valor Misto'];

  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [discount, setDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<string>(basePaymentMethods[0] || 'Dinheiro');
  const [mixedPayments, setMixedPayments] = useState<Array<{ method: string; amount: string }>>([
    { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
    { method: basePaymentMethods[1] || basePaymentMethods[0] || 'PIX', amount: '' },
  ]);
  const [receivedAmount, setReceivedAmount] = useState<string>('');
  const [tableReference, setTableReference] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, custs, regRes] = await Promise.all([
        apiFetch<Product[]>('/api/company/products'),
        apiFetch<Customer[]>('/api/company/customers'),
        apiFetch<{ register: CashRegister | null }>('/api/company/cash-register/current'),
      ]);
      setProducts(prods.filter((p) => p.active));
      setCustomers(custs);
      setOpenRegister(regRes.register);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar frente de caixa.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function addToCart(product: Product) {
    setError('');
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.product.id === product.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          quantity: Number((updated[idx].quantity + 1).toFixed(3)),
        };
        return updated;
      }
      return [...prev, { product, quantity: 1, unit_price: product.sale_price }];
    });
  }

  function updateItemQty(productId: string, newQty: number) {
    if (Number.isNaN(newQty) || newQty <= 0) {
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId
          ? { ...item, quantity: company.niche_settings.allow_decimal_qty ? Number(newQty.toFixed(3)) : Math.round(newQty) }
          : item
      )
    );
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && search.trim()) {
      const q = search.trim().toLowerCase();
      const exactMatch = products.find(
        (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
      );
      if (exactMatch) {
        e.preventDefault();
        addToCart(exactMatch);
        setSearch('');
      }
    }
  }

  const subtotal = Number(
    cart.reduce((sum, item) => sum + item.quantity * item.unit_price, 0).toFixed(2)
  );
  const finalDiscount = Math.min(subtotal, Math.max(0, Number(discount || 0)));
  const total = Number((subtotal - finalDiscount).toFixed(2));
  const receivedNum = Number(receivedAmount || 0);
  const isMixedPayment = paymentMethod === 'Valor Misto';

  const parsedMixedPayments = mixedPayments
    .map((p) => ({
      method: p.method,
      amount: Number(Number(p.amount || 0).toFixed(2)),
    }))
    .filter((p) => !Number.isNaN(p.amount) && p.amount > 0);

  const mixedPaidTotal = Number(
    parsedMixedPayments.reduce((sum, p) => sum + p.amount, 0).toFixed(2)
  );
  const mixedRemaining = Number((total - mixedPaidTotal).toFixed(2));
  const mixedValid = !isMixedPayment || (parsedMixedPayments.length > 0 && Math.abs(mixedRemaining) <= 0.02);

  const changeAmount =
    paymentMethod.toLowerCase().includes('dinheiro') && receivedNum > total
      ? Number((receivedNum - total).toFixed(2))
      : 0;

  async function handleFinalizeSale() {
    if (cart.length === 0) return;
    if (isMixedPayment && !mixedValid) {
      setError('Ajuste os valores do pagamento misto até completar o total da venda.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const sale = await apiFetch<Sale>('/api/company/sales', {
        method: 'POST',
        body: JSON.stringify({
          items: cart.map((item) => ({
            product_id: item.product.id,
            quantity: item.quantity,
            unit_price: item.unit_price,
          })),
          discount: finalDiscount,
          payment_method: paymentMethod,
          customer_id: selectedCustomerId || null,
          notes,
          payment_details: {
            received_amount: receivedNum || total,
            change_amount: changeAmount,
            table_reference: tableReference || undefined,
            ...(isMixedPayment ? { mixed_payments: parsedMixedPayments } : {}),
          },
        }),
      });
      setCompletedSale(sale);
      setCart([]);
      setDiscount(0);
      setReceivedAmount('');
      setTableReference('');
      setNotes('');
      setMixedPayments([
        { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
        { method: basePaymentMethods[1] || basePaymentMethods[0] || 'PIX', amount: '' },
      ]);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao finalizar venda.');
    } finally {
      setSubmitting(false);
    }
  }

  const filteredProducts = products.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q) ||
      (p.category_name || '').toLowerCase().includes(q)
    );
  });

  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Carregando Frente de Caixa...</div>;
  }

  return (
    <div className="space-y-4">
      {company.niche_settings.require_open_register && !openRegister && (
        <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-800 dark:text-amber-200">
            <strong>Caixa fechado:</strong> Esta empresa exige caixa aberto para registrar vendas.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cash_register')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold cursor-pointer self-start"
          >
            <Wallet className="w-3.5 h-3.5" />
            <span>Abrir Caixa Agora</span>
          </button>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="underline">
            Fechar
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Catalog Search & Grid */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar por nome, código SKU ou código de barras (Enter adiciona direto)..."
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
            {filteredProducts.length === 0 ? (
              <div className="col-span-full p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-xs text-slate-500">
                Nenhum produto ou serviço encontrado.
              </div>
            ) : (
              filteredProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addToCart(p)}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-400 dark:hover:border-slate-600 text-left transition-colors flex flex-col justify-between min-h-[116px] cursor-pointer"
                >
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {p.category_name || (p.item_type === 'service' ? 'Serviço' : 'Produto')} · {p.sku}
                    </div>
                    <div className="mt-1 font-semibold text-sm text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                      {p.name}
                    </div>
                  </div>
                  <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-baseline justify-between gap-2">
                    <span className="font-mono font-bold text-sm tabular-nums" style={{ color: company.theme_color }}>
                      {formatBRL(p.sale_price)}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {p.item_type === 'service' ? 'SRV' : `${p.stock_qty} ${p.unit}`}
                    </span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right: Checkout Cart */}
        <div className="lg:col-span-5 xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 lg:sticky lg:top-0 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <ShoppingCart className="w-4 h-4" />
              <span>Cupom Atual ({cart.length})</span>
            </h2>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs text-red-600 hover:underline cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>

          {/* Customer & Optional Table/Comanda */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-slate-400 shrink-0" />
              <select
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="">Consumidor Final (Sem vínculo)</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.document ? `· ${c.document}` : ''}
                  </option>
                ))}
              </select>
            </div>

            {company.niche_settings.enable_table_reference && (
              <input
                type="text"
                value={tableReference}
                onChange={(e) => setTableReference(e.target.value)}
                placeholder="Mesa / Comanda / Pedido (ex: Mesa 04)"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            )}
          </div>

          {/* Cart Items */}
          <div className="max-h-56 xl:max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {cart.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Clique nos itens ao lado ou bipe o código de barras para iniciar a venda.
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.product.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold truncate">{item.product.name}</div>
                    <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {formatBRL(item.unit_price)} / {item.product.unit}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateItemQty(item.product.id, item.quantity - 1)}
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      type="number"
                      step={company.niche_settings.allow_decimal_qty ? '0.05' : '1'}
                      value={item.quantity}
                      onChange={(e) => updateItemQty(item.product.id, Number(e.target.value))}
                      className="w-14 text-center py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() => updateItemQty(item.product.id, item.quantity + 1)}
                      className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateItemQty(item.product.id, 0)}
                      className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Payment Method */}
          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <div className="text-xs font-medium mb-1.5">Forma de Pagamento</div>
              <div className="grid grid-cols-2 gap-1.5">
                {availablePaymentOptions.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    className={`py-2 px-2.5 rounded-lg border text-xs font-medium truncate cursor-pointer transition-colors ${
                      paymentMethod === pm
                        ? 'text-white border-transparent'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                    style={paymentMethod === pm ? { backgroundColor: company.theme_color } : undefined}
                  >
                    {pm}
                  </button>
                ))}
              </div>
            </div>

            {isMixedPayment && (
              <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Dividir Valor Misto
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setMixedPayments((prev) => [
                        ...prev,
                        { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
                      ])
                    }
                    className="font-semibold hover:underline cursor-pointer"
                    style={{ color: company.theme_color }}
                  >
                    + Adicionar forma
                  </button>
                </div>

                <div className="space-y-2">
                  {mixedPayments.map((row, idx) => {
                    const otherSum = Number(
                      mixedPayments
                        .reduce((sum, item, i) => (i === idx ? sum : sum + Number(item.amount || 0)), 0)
                        .toFixed(2)
                    );
                    const rowFill = Math.max(0, Number((total - otherSum).toFixed(2)));

                    return (
                      <div key={idx} className="flex items-center gap-1.5">
                        <select
                          value={row.method}
                          onChange={(e) => {
                            const next = [...mixedPayments];
                            next[idx] = { ...next[idx], method: e.target.value };
                            setMixedPayments(next);
                          }}
                          className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {basePaymentMethods.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={row.amount}
                          onChange={(e) => {
                            const next = [...mixedPayments];
                            next[idx] = { ...next[idx], amount: e.target.value };
                            setMixedPayments(next);
                          }}
                          placeholder="0,00"
                          className="w-24 px-2 py-1.5 text-xs font-mono text-right rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        />
                        {total > 0 && rowFill > 0 && Math.abs(Number(row.amount || 0) - rowFill) > 0.01 && (
                          <button
                            type="button"
                            onClick={() => {
                              const next = [...mixedPayments];
                              next[idx] = { ...next[idx], amount: rowFill.toFixed(2) };
                              setMixedPayments(next);
                            }}
                            title="Preencher valor restante"
                            className="px-2 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                          >
                            Rest.
                          </button>
                        )}
                        {mixedPayments.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setMixedPayments((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer shrink-0"
                            title="Remover linha"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="pt-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]">
                  <span className="text-slate-500">
                    Informado: <strong className="font-mono tabular-nums">{formatBRL(mixedPaidTotal)}</strong>
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      Math.abs(mixedRemaining) <= 0.02
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : mixedRemaining > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {Math.abs(mixedRemaining) <= 0.02
                      ? 'Valor completo'
                      : mixedRemaining > 0
                        ? `Falta ${formatBRL(mixedRemaining)}`
                        : `Excedente ${formatBRL(Math.abs(mixedRemaining))}`}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Desconto (R$)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={discount || ''}
                  onChange={(e) => setDiscount(Number(e.target.value))}
                  placeholder="0,00"
                  className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              {paymentMethod.toLowerCase().includes('dinheiro') && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Valor Recebido (R$)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={receivedAmount}
                    onChange={(e) => setReceivedAmount(e.target.value)}
                    placeholder={total.toFixed(2)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              )}
            </div>

            <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatBRL(subtotal)}</span>
              </div>
              {finalDiscount > 0 && (
                <div className="flex justify-between text-amber-600">
                  <span>Desconto</span>
                  <span className="font-mono tabular-nums">- {formatBRL(finalDiscount)}</span>
                </div>
              )}
              {changeAmount > 0 && (
                <div className="flex justify-between text-emerald-600 font-semibold">
                  <span>Troco</span>
                  <span className="font-mono tabular-nums">{formatBRL(changeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline pt-1 text-base font-bold">
                <span>Total a Pagar</span>
                <span className="font-mono tabular-nums text-lg" style={{ color: company.theme_color }}>
                  {formatBRL(total)}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={cart.length === 0 || submitting || !mixedValid}
              onClick={handleFinalizeSale}
              style={{ backgroundColor: company.theme_color }}
              className="w-full py-3 px-4 rounded-xl text-white text-sm font-bold disabled:opacity-50 hover:opacity-90 transition-opacity cursor-pointer"
            >
              {submitting ? 'Registrando Venda...' : 'Finalizar Venda'}
            </button>
          </div>
        </div>
      </div>

      {/* Receipt Modal */}
      {completedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between no-print">
              <div className="flex items-center gap-2 text-emerald-600 font-bold text-sm">
                <CheckCircle2 className="w-5 h-5" />
                <span>Venda #{completedSale.sale_number} Concluída</span>
              </div>
              <button type="button" onClick={() => setCompletedSale(null)} className="p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs space-y-2">
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                <div className="font-bold text-sm">{company.trade_name}</div>
                {company.document && <div>CNPJ/CPF: {company.document}</div>}
                {company.address && <div>{company.address}</div>}
                <div className="mt-1">CUPOM #{completedSale.sale_number} · {formatDateTime(completedSale.created_at)}</div>
              </div>

              <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                {(completedSale.items || []).map((it) => (
                  <div key={it.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.quantity} {it.unit} x {it.product_name}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatBRL(it.total_price)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span>{formatBRL(completedSale.subtotal)}</span>
                </div>
                {completedSale.discount > 0 && (
                  <div className="flex justify-between">
                    <span>Desconto:</span>
                    <span>- {formatBRL(completedSale.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-sm pt-1">
                  <span>TOTAL ({completedSale.payment_method}):</span>
                  <span>{formatBRL(completedSale.total)}</span>
                </div>
                {completedSale.payment_details?.mixed_payments &&
                  completedSale.payment_details.mixed_payments.length > 0 && (
                    <div className="pt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                      {completedSale.payment_details.mixed_payments.map((mp, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>· {mp.method}:</span>
                          <span>{formatBRL(mp.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                {completedSale.payment_details?.change_amount ? (
                  <div className="flex justify-between">
                    <span>Troco:</span>
                    <span>{formatBRL(completedSale.payment_details.change_amount)}</span>
                  </div>
                ) : null}
              </div>

              <div className="text-center pt-2 border-t border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-slate-500">
                <div>{company.receipt_footer}</div>
                <div>{company.niche_settings.default_tax_note}</div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Cupom</span>
              </button>
              <button
                type="button"
                onClick={() => setCompletedSale(null)}
                style={{ backgroundColor: company.theme_color }}
                className="px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer"
              >
                Nova Venda
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
