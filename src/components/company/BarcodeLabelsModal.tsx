import {
  Barcode,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  Printer,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import { generateInternalEan13 } from '../../lib/barcodeGenerator';
import type { Company, Product } from '../../types/pos';
import { BarcodeSvg } from './BarcodeSvg';

export type LabelLayoutMode = 'a4_3col' | 'a4_2col' | 'thermal_40x25' | 'tag_50x35';

interface BarcodeLabelsModalProps {
  open: boolean;
  company: Company;
  products: Product[];
  initialProductId?: string | null;
  onClose: () => void;
  onProductsUpdated: () => Promise<void> | void;
}

const LAYOUT_OPTIONS: Array<{
  id: LabelLayoutMode;
  label: string;
  subtitle: string;
}> = [
  { id: 'a4_3col', label: 'Folha A4 · 3 colunas', subtitle: '63,5 × 25,4 mm (30/pág)' },
  { id: 'a4_2col', label: 'Folha A4 · 2 colunas', subtitle: '99 × 38 mm (Roupas/Caixas)' },
  { id: 'tag_50x35', label: 'Tag Cabide / Gôndola', subtitle: '50 × 35 mm (Peças/Variedades)' },
  { id: 'thermal_40x25', label: 'Bobina Térmica', subtitle: '40 × 25 mm (1 por linha)' },
];

export const BarcodeLabelsModal: React.FC<BarcodeLabelsModalProps> = ({
  open,
  company,
  products,
  initialProductId,
  onClose,
  onProductsUpdated,
}) => {
  const [search, setSearch] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [layout, setLayout] = useState<LabelLayoutMode>('a4_3col');
  const [showStoreName, setShowStoreName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showVariantOrSku, setShowVariantOrSku] = useState(true);
  const [generatingCodes, setGeneratingCodes] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!open) return;
    setStatusMessage('');
    setErrorMessage('');
    if (initialProductId) {
      setQuantities({ [initialProductId]: 1 });
    } else {
      setQuantities({});
    }
  }, [open, initialProductId]);

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeProducts.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.category_name || '').toLowerCase().includes(q)
    );
  }, [activeProducts, search]);

  const selectedItems = useMemo(() => {
    return activeProducts
      .map((p) => ({ product: p, qty: quantities[p.id] || 0 }))
      .filter((entry) => entry.qty > 0);
  }, [activeProducts, quantities]);

  const totalLabels = useMemo(
    () => selectedItems.reduce((sum, entry) => sum + entry.qty, 0),
    [selectedItems]
  );

  const selectedMissingBarcode = useMemo(
    () => selectedItems.filter((entry) => !entry.product.barcode.trim()),
    [selectedItems]
  );

  const catalogMissingBarcodeCount = useMemo(
    () => activeProducts.filter((p) => !p.barcode.trim()).length,
    [activeProducts]
  );

  const printableLabels = useMemo(() => {
    const list: Array<{ key: string; product: Product; code: string }> = [];
    for (const entry of selectedItems) {
      const code = entry.product.barcode.trim() || entry.product.sku.trim();
      if (!code) continue;
      for (let i = 0; i < entry.qty; i += 1) {
        list.push({
          key: `${entry.product.id}-${i}`,
          product: entry.product,
          code,
        });
      }
    }
    return list;
  }, [selectedItems]);

  function setItemQty(productId: string, nextQty: number) {
    const clamped = Math.max(0, Math.min(200, Math.round(nextQty || 0)));
    setQuantities((prev) => {
      if (clamped <= 0) {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      }
      return { ...prev, [productId]: clamped };
    });
  }

  function selectAllWithoutBarcode() {
    const next: Record<string, number> = { ...quantities };
    for (const p of activeProducts) {
      if (!p.barcode.trim() && !next[p.id]) {
        next[p.id] = Math.max(1, Math.min(20, Math.round(p.stock_qty || 1)));
      }
    }
    setQuantities(next);
  }

  async function persistGeneratedCodes(targets: Product[]): Promise<boolean> {
    if (targets.length === 0) return true;
    setGeneratingCodes(true);
    setErrorMessage('');
    setStatusMessage('');

    try {
      const usedCodes = new Set(
        products.map((p) => p.barcode.trim()).filter(Boolean)
      );

      for (const prod of targets) {
        const newCode = generateInternalEan13(usedCodes);
        usedCodes.add(newCode);
        await apiFetch(`/api/company/products/${prod.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ barcode: newCode }),
        });
      }

      await onProductsUpdated();
      setStatusMessage(
        `${targets.length} ${targets.length === 1 ? 'código EAN-13 interno gerado e salvo' : 'códigos EAN-13 internos gerados e salvos'} no catálogo.`
      );
      return true;
    } catch (err) {
      setErrorMessage(
        err instanceof ApiError ? err.message : 'Erro ao salvar códigos de barras gerados.'
      );
      return false;
    } finally {
      setGeneratingCodes(false);
    }
  }

  async function handlePrint() {
    setErrorMessage('');
    if (selectedItems.length === 0) {
      setErrorMessage('Selecione pelo menos um produto e defina a quantidade de etiquetas.');
      return;
    }
    if (selectedMissingBarcode.length > 0) {
      const ok = await persistGeneratedCodes(selectedMissingBarcode.map((e) => e.product));
      if (!ok) return;
      // Wait briefly for React + JsBarcode SVG effects to render the new codes before print
      await new Promise((resolve) => setTimeout(resolve, 160));
    }
    window.print();
  }

  if (!open) return null;

  const gridClass =
    layout === 'a4_3col'
      ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3 gap-2.5 print:gap-2'
      : layout === 'a4_2col'
        ? 'grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 print:gap-3'
        : layout === 'tag_50x35'
          ? 'grid-cols-1 sm:grid-cols-2 md:grid-cols-3 print:grid-cols-3 gap-3 print:gap-2.5'
          : 'grid-cols-1 max-w-[58mm] mx-auto gap-2 print:max-w-[54mm] print:gap-1.5';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/55 print:static print:inset-auto print:block print:p-0 print:bg-transparent">
      <div className="w-full max-w-6xl max-h-[92vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden print:max-w-none print:max-h-none print:overflow-visible print:border-none print:rounded-none print:shadow-none print:bg-white">
        {/* Modal Header (hidden on print) */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 no-print">
          <div className="min-w-0">
            <h3 className="font-display text-lg font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
              <Tag className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Gerador e Impressão de Etiquetas de Código de Barras</span>
            </h3>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
              Crie códigos EAN-13 internos para peças, roupas e variedades sem código de fábrica e imprima em A4 ou bobina térmica.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#334155] hover:text-[#0F172A] dark:text-slate-400 dark:hover:text-slate-100 cursor-pointer shrink-0"
            aria-label="Fechar gerador de etiquetas"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden print:block">
          {/* Left Panel: Selection & Settings (hidden on print) */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col min-h-0 max-h-[46vh] lg:max-h-none no-print">
            <div className="p-4 space-y-3 border-b border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60">
              <div className="relative">
                <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar produto, SKU, tamanho ou código..."
                  className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {catalogMissingBarcodeCount > 0 && (
                  <button
                    type="button"
                    onClick={selectAllWithoutBarcode}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 text-xs font-bold hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Selecionar sem código ({catalogMissingBarcodeCount})</span>
                  </button>
                )}
                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQuantities({})}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Limpar fila</span>
                  </button>
                )}
              </div>
            </div>

            {/* Product List */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {filteredProducts.length === 0 ? (
                <div className="p-6 text-center text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                  Nenhum item encontrado.
                </div>
              ) : (
                filteredProducts.map((p) => {
                  const qty = quantities[p.id] || 0;
                  const hasBarcode = Boolean(p.barcode.trim());
                  const variantText = [p.attributes?.size, p.attributes?.color].filter(Boolean).join(' · ');

                  return (
                    <div
                      key={p.id}
                      className={`px-4 py-3 flex items-center justify-between gap-3 ${
                        qty > 0 ? 'bg-emerald-50/70 dark:bg-emerald-950/20' : ''
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-xs sm:text-sm text-[#0F172A] dark:text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-[#334155] dark:text-slate-400">
                          <span className="font-bold text-[#0F172A] dark:text-slate-200">
                            {formatBRL(p.sale_price)}
                          </span>
                          <span>·</span>
                          {hasBarcode ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                              EAN {p.barcode}
                            </span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400 font-bold">
                              Sem código (gera auto)
                            </span>
                          )}
                          {variantText && (
                            <>
                              <span>·</span>
                              <span className="font-sans font-semibold">{variantText}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!hasBarcode && (
                          <button
                            type="button"
                            disabled={generatingCodes}
                            onClick={() => void persistGeneratedCodes([p])}
                            title="Gerar e salvar EAN-13 interno agora"
                            className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer disabled:opacity-50"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setItemQty(p.id, qty - 1)}
                          className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={200}
                          value={qty}
                          onChange={(e) => setItemQty(p.id, Number(e.target.value))}
                          className="w-12 py-1 text-center font-mono text-xs font-bold text-[#0F172A] dark:text-slate-100 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => setItemQty(p.id, qty + 1)}
                          className="p-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Panel: Layout Controls + Live Print Preview */}
          <div className="lg:col-span-7 flex flex-col min-h-0 bg-[#F8FAFC] dark:bg-slate-950 print:bg-white">
            {/* Options Bar (hidden on print) */}
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 no-print">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {LAYOUT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLayout(opt.id)}
                    className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                      layout === opt.id
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-[#0F172A] dark:text-slate-100'
                        : 'border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div className="text-xs font-bold truncate">{opt.label}</div>
                    <div className="text-[11px] font-medium opacity-80 truncate">{opt.subtitle}</div>
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-[#0F172A] dark:text-slate-200">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showStoreName}
                      onChange={(e) => setShowStoreName(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>Nome da loja</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showPrice}
                      onChange={(e) => setShowPrice(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>Preço (R$)</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={showVariantOrSku}
                      onChange={(e) => setShowVariantOrSku(e.target.checked)}
                      className="accent-emerald-600"
                    />
                    <span>Tamanho / Cor / SKU</span>
                  </label>
                </div>

                {selectedMissingBarcode.length > 0 && (
                  <button
                    type="button"
                    disabled={generatingCodes}
                    onClick={() => void persistGeneratedCodes(selectedMissingBarcode.map((e) => e.product))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-600 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {generatingCodes ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>Gerar EAN-13 ({selectedMissingBarcode.length} sem código)</span>
                  </button>
                )}
              </div>

              {statusMessage && (
                <div className="p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{statusMessage}</span>
                </div>
              )}

              {errorMessage && (
                <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-800 dark:text-red-300">
                  {errorMessage}
                </div>
              )}
            </div>

            {/* Printable Preview Canvas */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 print:overflow-visible print:p-0">
              {selectedItems.length === 0 ? (
                <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 no-print">
                  <Barcode className="w-9 h-9 text-[#334155] dark:text-slate-400 mb-2" />
                  <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100">
                    Nenhuma etiqueta na fila de impressão
                  </div>
                  <p className="text-xs font-medium text-[#334155] dark:text-slate-400 max-w-sm mt-1">
                    Escolha a quantidade ao lado para gerar a folha ou bobina de etiquetas prontas para colar nas peças e variedades.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {selectedMissingBarcode.length > 0 && (
                    <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-950 dark:text-amber-200 no-print">
                      {selectedMissingBarcode.length}{' '}
                      {selectedMissingBarcode.length === 1 ? 'item selecionado ainda não tem' : 'itens selecionados ainda não têm'}{' '}
                      código de barras salvo. Ao clicar em <strong>Imprimir Etiquetas</strong>, o sistema gera e grava um EAN-13 interno único para que você possa bipar no PDV normalmente.
                    </div>
                  )}

                  <div className={`grid ${gridClass}`}>
                    {printableLabels.map(({ key, product, code }) => {
                      const variantParts = [
                        product.attributes?.size ? `Tam: ${product.attributes.size}` : '',
                        product.attributes?.color ? product.attributes.color : '',
                        !product.attributes?.size && !product.attributes?.color && product.sku
                          ? `SKU: ${product.sku}`
                          : '',
                      ].filter(Boolean);

                      const isCompact = layout === 'thermal_40x25' || layout === 'a4_3col';

                      return (
                        <div
                          key={key}
                          className={`rounded-lg border border-dashed border-slate-300 print:border-slate-400 bg-white text-black flex flex-col items-center justify-between text-center break-inside-avoid ${
                            layout === 'a4_2col'
                              ? 'p-3 min-h-[36mm]'
                              : layout === 'tag_50x35'
                                ? 'p-2.5 min-h-[33mm]'
                                : layout === 'thermal_40x25'
                                  ? 'p-1.5 min-h-[24mm]'
                                  : 'p-2 min-h-[25mm]'
                          }`}
                        >
                          <div className="w-full space-y-0.5">
                            {showStoreName && (
                              <div className="text-[9px] font-bold uppercase tracking-wider text-slate-700 truncate">
                                {company.trade_name}
                              </div>
                            )}
                            <div
                              className={`font-extrabold text-black leading-tight line-clamp-1 ${
                                isCompact ? 'text-[10px]' : 'text-xs'
                              }`}
                            >
                              {product.name}
                            </div>
                            {showVariantOrSku && variantParts.length > 0 && (
                              <div className="text-[9px] font-semibold text-slate-700 truncate">
                                {variantParts.join(' · ')}
                              </div>
                            )}
                          </div>

                          <div className="my-1 flex justify-center w-full overflow-hidden">
                            <BarcodeSvg
                              value={code}
                              height={layout === 'a4_2col' ? 36 : layout === 'tag_50x35' ? 30 : 24}
                              width={layout === 'thermal_40x25' ? 1.15 : 1.3}
                              fontSize={layout === 'thermal_40x25' ? 9 : 10}
                              className="max-w-full h-auto"
                            />
                          </div>

                          {showPrice && (
                            <div
                              className={`font-mono font-extrabold text-black tabular-nums ${
                                layout === 'a4_2col' ? 'text-sm' : 'text-xs'
                              }`}
                            >
                              {formatBRL(product.sale_price)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Actions (hidden on print) */}
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-3 no-print">
              <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-300 tabular-nums">
                {totalLabels === 0
                  ? 'Selecione itens para imprimir'
                  : `${totalLabels} ${totalLabels === 1 ? 'etiqueta pronta' : 'etiquetas prontas'} (${selectedItems.length} ${selectedItems.length === 1 ? 'produto' : 'produtos'})`}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={totalLabels === 0 || generatingCodes}
                  onClick={() => void handlePrint()}
                  style={{ backgroundColor: company.theme_color }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {generatingCodes ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Printer className="w-4 h-4" />
                  )}
                  <span>{generatingCodes ? 'Gerando códigos...' : 'Imprimir Etiquetas'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
