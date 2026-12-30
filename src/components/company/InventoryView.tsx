import { ArrowDownCircle, ArrowUpCircle, PackageCheck, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatDateTime } from '../../lib/api';
import type { Company, Product, StockMovement } from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';
import { EmptyState } from './EmptyState';
import { TableRowsSkeleton } from './TableSkeleton';

interface InventoryViewProps {
  company: Company;
  onNavigate?: (tab: string) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({ company, onNavigate }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [filterLowOnly, setFilterLowOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [movType, setMovType] = useState<'entry' | 'exit' | 'adjustment'>('entry');
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, movs] = await Promise.all([
        apiFetch<Product[]>('/api/company/products'),
        apiFetch<StockMovement[]>('/api/company/inventory/movements'),
      ]);
      const physical = prods.filter((p) => p.item_type === 'product');
      setProducts(physical);
      setMovements(movs);
      if (!selectedProductId && physical.length > 0) {
        setSelectedProductId(physical[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar estoque.');
    } finally {
      setLoading(false);
    }
  }, [selectedProductId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleSubmitMovement(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await apiFetch('/api/company/inventory/movements', {
        method: 'POST',
        body: JSON.stringify({
          product_id: selectedProductId,
          type: movType,
          quantity: Number(quantity),
          reason,
        }),
      });
      setModalOpen(false);
      setReason('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao registrar movimentação.');
    } finally {
      setSaving(false);
    }
  }

  const displayedProducts = filterLowOnly
    ? products.filter((p) => p.stock_qty <= p.min_stock)
    : products;

  const lowCount = products.filter((p) => p.stock_qty <= p.min_stock).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
            Controle de Estoque e Movimentações
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
            {products.length} produtos monitorados · {lowCount} em nível mínimo ou zerado
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setFilterLowOnly(!filterLowOnly)}
            className={`px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer ${
              filterLowOnly
                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {filterLowOnly ? 'Mostrando Estoque Baixo' : `Ver Estoque Baixo (${lowCount})`}
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            disabled={products.length === 0}
            style={{ backgroundColor: company.theme_color }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold disabled:opacity-50 cursor-pointer shadow-xs"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Nova Movimentação</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
            <PackageCheck className="w-4 h-4" />
            <span>Saldos Atuais</span>
          </div>
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  <th className="py-2.5 px-5">Produto</th>
                  <th className="py-2.5 px-3 text-right">Atual</th>
                  <th className="py-2.5 px-3 text-right">Mínimo</th>
                  <th className="py-2.5 px-5 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                {loading ? (
                  Array.from({ length: 5 }).map((_, idx) => (
                    <tr key={idx} className="animate-pulse">
                      <td className="py-3 px-5">
                        <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-700 mb-1.5" />
                        <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800" />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="h-4 w-14 ml-auto rounded bg-slate-200 dark:bg-slate-700" />
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="h-4 w-12 ml-auto rounded bg-slate-200/70 dark:bg-slate-800" />
                      </td>
                      <td className="py-3 px-5 text-right">
                        <div className="h-4 w-14 ml-auto rounded bg-slate-200 dark:bg-slate-700" />
                      </td>
                    </tr>
                  ))
                ) : displayedProducts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-0">
                      {filterLowOnly ? (
                        <EmptyState
                          compact
                          icon={PackageCheck}
                          title="Nenhum item abaixo do mínimo"
                          description="Todos os produtos monitorados estão com saldo acima do limite mínimo."
                          actionLabel="Mostrar todos"
                          onAction={() => setFilterLowOnly(false)}
                          accentColor={company.theme_color}
                        />
                      ) : (
                        <EmptyState
                          compact
                          icon={PackageCheck}
                          title="Nenhum produto para monitorar"
                          description="Cadastre produtos físicos para acompanhar saldos, entradas, saídas e alertas de reposição."
                          actionLabel={onNavigate && company.features.products ? 'Ir para Produtos' : undefined}
                          onAction={onNavigate && company.features.products ? () => onNavigate('products') : undefined}
                          accentColor={company.theme_color}
                        />
                      )}
                    </td>
                  </tr>
                ) : (
                  displayedProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5">
                        <div className="font-bold text-sm text-slate-900 dark:text-slate-100">{p.name}</div>
                        <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">{p.sku}</div>
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-bold ${
                          p.stock_qty <= p.min_stock
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {p.stock_qty} {p.unit}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                        {p.min_stock} {p.unit}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProductId(p.id);
                            setMovType('entry');
                            setQuantity(1);
                            setModalOpen(true);
                          }}
                          className="text-xs sm:text-sm font-bold hover:underline cursor-pointer"
                          style={{ color: company.theme_color }}
                        >
                          Ajustar
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 font-display text-sm sm:text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Histórico de Movimentações
          </div>
          <div className="overflow-x-auto max-h-[460px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                  <th className="py-2.5 px-4">Data</th>
                  <th className="py-2.5 px-3">Produto / Motivo</th>
                  <th className="py-2.5 px-4 text-right">Qtd / Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-xs sm:text-sm">
                {loading ? (
                  <TableRowsSkeleton rows={5} columns={3} />
                ) : movements.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="p-0">
                      <EmptyState
                        compact
                        icon={RefreshCw}
                        title="Sem movimentações registradas"
                        description="Registre entradas de compra, perdas ou ajustes de balanço para acompanhar o histórico."
                        actionLabel={products.length > 0 ? 'Nova Movimentação' : undefined}
                        onAction={products.length > 0 ? () => setModalOpen(true) : undefined}
                        accentColor={company.theme_color}
                      />
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {formatDateTime(m.created_at)}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                          {m.type === 'entry' ? (
                            <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          ) : (
                            <ArrowDownCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          )}
                          <span>{m.product_name}</span>
                        </div>
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {m.reason} · {m.user_name}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {m.type === 'entry' ? '+' : m.type === 'adjustment' ? '=' : '-'}
                          {m.quantity} {m.product_unit}
                        </div>
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {m.previous_qty} → {m.new_qty}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ModalDialog
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        disableClose={saving}
        size="md"
        title="Registrar Movimentação"
        subtitle="Atualize o saldo físico com registro no histórico."
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="inventory-movement-form"
              disabled={saving}
              style={{ backgroundColor: company.theme_color }}
              className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Registrando...' : 'Confirmar'}
            </button>
          </>
        }
      >
        <form id="inventory-movement-form" onSubmit={handleSubmitMovement} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Produto</label>
            <select
              required
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Atual: {p.stock_qty} {p.unit})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Tipo</label>
              <select
                value={movType}
                onChange={(e) => setMovType(e.target.value as 'entry' | 'exit' | 'adjustment')}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="entry">Entrada (+)</option>
                <option value="exit">Saída / Perda (-)</option>
                <option value="adjustment">Balanço / Definir (=)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Quantidade</label>
              <input
                required
                type="number"
                step="0.001"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              Motivo / Observação
            </label>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex: Compra nota fiscal #412, perda, inventário..."
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
