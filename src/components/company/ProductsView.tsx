import {
  AlertTriangle,
  Barcode,
  Calculator,
  Camera,
  CheckCircle2,
  Edit3,
  FolderPlus,
  Loader2,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import { playScannerBeep } from '../../lib/scannerAudio';
import type { Category, Company, Product, ProductAttributes } from '../../types/pos';
import { BarcodeCameraScanner } from './BarcodeCameraScanner';

interface ProductsViewProps {
  company: Company;
}

export const ProductsView: React.FC<ProductsViewProps> = ({ company }) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'product' | 'service'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [catModalOpen, setCatModalOpen] = useState(false);

  // Product Form
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemType, setItemType] = useState<'product' | 'service'>('product');
  const [unit, setUnit] = useState('UN');
  const [costPrice, setCostPrice] = useState(0);
  const [salePrice, setSalePrice] = useState(0);
  const [stockQty, setStockQty] = useState(0);
  const [restockQty, setRestockQty] = useState(0);
  const [minStock, setMinStock] = useState(5);
  const [attrs, setAttrs] = useState<ProductAttributes>({});
  const [saving, setSaving] = useState(false);

  // Fast Barcode Flow & Continuous Mode
  const [cameraOpen, setCameraOpen] = useState(false);
  const [checkingBarcode, setCheckingBarcode] = useState(false);
  const [duplicateMatch, setDuplicateMatch] = useState<Product | null>(null);
  const [barcodeStatus, setBarcodeStatus] = useState('');
  const [continuousMode, setContinuousMode] = useState(false);
  const [modalError, setModalError] = useState('');
  const [modalNotice, setModalNotice] = useState('');
  const [feeHelperOpen, setFeeHelperOpen] = useState(false);
  const [feeHelperPercent, setFeeHelperPercent] = useState('3.49');

  // Category Form
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'product' | 'service'>('product');

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const restockInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, cats] = await Promise.all([
        apiFetch<Product[]>('/api/company/products'),
        apiFetch<Category[]>('/api/company/categories'),
      ]);
      setProducts(prods);
      setCategories(cats);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar produtos.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function resetNewFormFields(preserveDefaults?: { keepCategoryId?: string; keepItemType?: 'product' | 'service'; keepUnit?: string; keepMinStock?: number }) {
    setEditing(null);
    setName('');
    setSku('');
    setBarcode('');
    setCategoryId(preserveDefaults?.keepCategoryId ?? categories[0]?.id ?? '');
    setItemType(preserveDefaults?.keepItemType ?? 'product');
    setUnit(preserveDefaults?.keepUnit ?? (company.segment === 'acougue' ? 'KG' : 'UN'));
    setCostPrice(0);
    setSalePrice(0);
    setStockQty(0);
    setRestockQty(0);
    setMinStock(preserveDefaults?.keepMinStock ?? 5);
    setAttrs({});
    setDuplicateMatch(null);
    setBarcodeStatus('');
    setModalError('');
  }

  function closeProductModal() {
    setCameraOpen(false);
    setModalOpen(false);
  }

  function openNewModal() {
    resetNewFormFields();
    setContinuousMode(false);
    setModalNotice('');
    setFeeHelperOpen(false);
    setCameraOpen(false);
    setModalOpen(true);
    requestAnimationFrame(() => {
      setTimeout(() => barcodeInputRef.current?.focus(), 40);
    });
  }

  function openEditModal(p: Product, options?: { focusRestock?: boolean }) {
    setEditing(p);
    setName(p.name);
    setSku(p.sku);
    setBarcode(p.barcode);
    setCategoryId(p.category_id || '');
    setItemType(p.item_type);
    setUnit(p.unit);
    setCostPrice(p.cost_price);
    setSalePrice(p.sale_price);
    setStockQty(p.stock_qty);
    setRestockQty(0);
    setMinStock(p.min_stock);
    setAttrs(p.attributes || {});
    setDuplicateMatch(null);
    setBarcodeStatus('');
    setModalError('');
    setModalNotice('');
    setCameraOpen(false);
    setModalOpen(true);
    if (options?.focusRestock && p.item_type === 'product') {
      requestAnimationFrame(() => {
        setTimeout(() => {
          restockInputRef.current?.focus();
          restockInputRef.current?.select();
        }, 50);
      });
    }
  }

  const lookupExistingBarcode = useCallback(
    async (rawCode: string): Promise<Product | null> => {
      const code = rawCode.trim();
      if (!code) return null;

      const localMatch = products.find(
        (p) => p.barcode.trim().toLowerCase() === code.toLowerCase() && p.id !== editing?.id
      );
      if (localMatch) return localMatch;

      try {
        const res = await apiFetch<{ found: boolean; product: Product | null }>(
          `/api/company/products/by-barcode?code=${encodeURIComponent(code)}`
        );
        if (res.found && res.product && res.product.id !== editing?.id) {
          return res.product;
        }
      } catch {
        // Keep local match fallback if lookup request fails transiently
      }
      return null;
    },
    [products, editing?.id]
  );

  const handleBarcodeResolved = useCallback(
    async (rawCode: string, options: { moveFocus: boolean; playSound: boolean; keepCameraState?: boolean }) => {
      const code = rawCode.trim();
      setBarcode(code);
      setModalError('');
      setModalNotice('');

      if (!code) {
        setDuplicateMatch(null);
        setBarcodeStatus('');
        return;
      }

      setCheckingBarcode(true);
      try {
        const existing = await lookupExistingBarcode(code);
        if (existing) {
          if (options.playSound) playScannerBeep('duplicate');
          if (!options.keepCameraState) setCameraOpen(false);
          setDuplicateMatch(existing);
          setBarcodeStatus('');
          return;
        }

        if (options.playSound) playScannerBeep('success');
        if (!options.keepCameraState) setCameraOpen(false);
        setDuplicateMatch(null);
        setBarcodeStatus(`Código ${code} pronto! Preencha o nome, preço e estoque.`);
        if (options.moveFocus && !editing) {
          requestAnimationFrame(() => {
            nameInputRef.current?.focus();
          });
        }
      } finally {
        setCheckingBarcode(false);
      }
    },
    [editing, lookupExistingBarcode]
  );

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setModalError('');
    setModalNotice('');
    try {
      const payload = {
        name,
        sku,
        barcode: barcode.trim(),
        category_id: categoryId || null,
        item_type: itemType,
        unit,
        cost_price: Number(costPrice),
        sale_price: Number(salePrice),
        stock_qty: Number(stockQty),
        restock_qty: editing && itemType === 'product' ? Number(restockQty || 0) : 0,
        min_stock: Number(minStock),
        attributes: attrs,
      };
      if (editing) {
        await apiFetch(`/api/company/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        closeProductModal();
        await loadData();
      } else {
        const created = await apiFetch<Product>('/api/company/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await loadData();

        if (continuousMode) {
          resetNewFormFields({
            keepCategoryId: categoryId,
            keepItemType: itemType,
            keepUnit: unit,
            keepMinStock: minStock,
          });
          setModalNotice(`"${created.name}" salvo com sucesso! Bipe o próximo código de barras.`);
          requestAnimationFrame(() => {
            setTimeout(() => barcodeInputRef.current?.focus(), 40);
          });
        } else {
          closeProductModal();
        }
      }
    } catch (err) {
      if (err instanceof ApiError) {
        const existingProd = err.data?.existingProduct as Product | undefined;
        if (err.status === 409 && existingProd) {
          const full = products.find((p) => p.id === existingProd.id) || existingProd;
          setDuplicateMatch(full);
        }
        setModalError(err.message);
      } else {
        setModalError('Erro ao salvar item.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProduct(id: string) {
    try {
      await apiFetch(`/api/company/products/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover item.');
    }
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!catName.trim()) return;
    try {
      await apiFetch('/api/company/categories', {
        method: 'POST',
        body: JSON.stringify({ name: catName, type: catType, color: company.theme_color }),
      });
      setCatName('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar categoria.');
    }
  }

  async function handleDeleteCategory(id: string) {
    await apiFetch(`/api/company/categories/${id}`, { method: 'DELETE' });
    await loadData();
  }

  const filtered = products.filter((p) => {
    const matchesType = typeFilter === 'all' || p.item_type === typeFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q) ||
      (p.category_name || '').toLowerCase().includes(q);
    return matchesType && matchesSearch;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Produtos e Serviços</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {products.length} de {company.max_products.toLocaleString('pt-BR')} itens utilizados no plano {company.plan_name}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setCatModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
            <span>Categorias</span>
          </button>
          <button
            type="button"
            onClick={openNewModal}
            style={{ backgroundColor: company.theme_color }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold hover:opacity-90 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo Item</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por nome, SKU, código de barras ou categoria..."
            className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/60 dark:bg-slate-800 rounded-lg self-start">
          {(['all', 'product', 'service'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer ${
                typeFilter === t ? 'bg-white dark:bg-slate-900 shadow-xs' : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t === 'all' ? 'Todos' : t === 'product' ? 'Produtos' : 'Serviços'}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Item / Código</th>
                <th className="py-3 px-4 font-medium">Categoria</th>
                <th className="py-3 px-4 font-medium">Tipo</th>
                <th className="py-3 px-4 font-medium text-right">Custo</th>
                <th className="py-3 px-4 font-medium text-right">Preço Venda</th>
                <th className="py-3 px-4 font-medium text-right">Estoque</th>
                <th className="py-3 px-5 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    Carregando catálogo...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-xs text-slate-500">
                    Nenhum produto ou serviço cadastrado.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="font-semibold">{p.name}</div>
                      <div className="text-xs font-mono text-slate-500">
                        {p.sku} {p.barcode ? `· EAN ${p.barcode}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs">{p.category_name || 'Sem categoria'}</td>
                    <td className="py-3 px-4 text-xs">
                      {p.item_type === 'service' ? 'Serviço' : `Produto (${p.unit})`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-500">
                      {formatBRL(p.cost_price)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatBRL(p.sale_price)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                      {p.item_type === 'service' ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span className={p.stock_qty <= p.min_stock ? 'text-amber-600 font-semibold' : ''}>
                          {p.stock_qty} {p.unit}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(p.id)}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">
                {editing ? `Editar ${editing.name}` : 'Novo Produto ou Serviço'}
              </h3>
              <button type="button" onClick={closeProductModal} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-4">
              {modalNotice && (
                <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{modalNotice}</span>
                </div>
              )}

              {modalError && (
                <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {modalError}
                </div>
              )}

              {/* Quick Barcode Scanner Section */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="product-barcode-input" className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <Barcode className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <span>Código de Barras (EAN) · Leitor USB/Bluetooth ou Câmera</span>
                  </label>
                  {checkingBarcode && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      <span>Verificando...</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="product-barcode-input"
                    ref={barcodeInputRef}
                    value={barcode}
                    onChange={(e) => {
                      const val = e.target.value;
                      setBarcode(val);
                      setBarcodeStatus('');
                      if (duplicateMatch && val.trim().toLowerCase() !== duplicateMatch.barcode.trim().toLowerCase()) {
                        setDuplicateMatch(null);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        void handleBarcodeResolved(barcode, { moveFocus: true, playSound: true });
                      }
                    }}
                    onBlur={() => {
                      if (!editing && barcode.trim() && !cameraOpen) {
                        void handleBarcodeResolved(barcode, {
                          moveFocus: false,
                          playSound: false,
                          keepCameraState: true,
                        });
                      }
                    }}
                    placeholder="Bipe o produto aqui ou digite e tecle Enter"
                    className="flex-1 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setCameraOpen((prev) => !prev)}
                    className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      cameraOpen
                        ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Camera className="w-4 h-4" />
                    <span>{cameraOpen ? 'Fechar Câmera' : 'Ler com Câmera'}</span>
                  </button>
                </div>

                {cameraOpen && (
                  <BarcodeCameraScanner
                    onDetected={(code) => {
                      void handleBarcodeResolved(code, { moveFocus: true, playSound: true });
                    }}
                    onClose={() => setCameraOpen(false)}
                  />
                )}

                {duplicateMatch && (
                  <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <div>
                        <div className="font-semibold">
                          Produto já cadastrado com o código {duplicateMatch.barcode}:
                        </div>
                        <div className="mt-0.5">
                          <strong>{duplicateMatch.name}</strong> · Preço: {formatBRL(duplicateMatch.sale_price)} ·
                          Estoque atual:{' '}
                          <span className="font-mono font-semibold">
                            {duplicateMatch.stock_qty} {duplicateMatch.unit}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(duplicateMatch, { focusRestock: true })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-semibold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Abrir para Editar / Repor Estoque</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBarcode('');
                          setDuplicateMatch(null);
                          setBarcodeStatus('');
                          barcodeInputRef.current?.focus();
                        }}
                        className="px-3 py-1.5 rounded-md border border-amber-300 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-medium cursor-pointer"
                      >
                        Ler Outro Código
                      </button>
                    </div>
                  </div>
                )}

                {barcodeStatus && !duplicateMatch && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-teal-700 dark:text-teal-400">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{barcodeStatus}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Nome do Produto *</label>
                  <input
                    ref={nameInputRef}
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Café Torrado 500g"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Tipo</label>
                  <select
                    value={itemType}
                    onChange={(e) => {
                      const val = e.target.value as 'product' | 'service';
                      setItemType(val);
                      if (val === 'service') setUnit('SRV');
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="product">Produto Físico</option>
                    {company.features.services && <option value="service">Serviço / Taxa</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Categoria</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="">Sem categoria</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Código SKU</label>
                  <input
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="Auto se vazio"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Unidade (UN, KG, CX, L, SRV)</label>
                  <input
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Preço de Custo (R$)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={costPrice}
                    onChange={(e) => setCostPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium">Preço de Venda (R$) *</label>
                    <button
                      type="button"
                      onClick={() => setFeeHelperOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline cursor-pointer"
                      style={{ color: company.theme_color }}
                    >
                      <Calculator className="w-3 h-3" />
                      <span>Repassar taxa</span>
                    </button>
                  </div>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min={0}
                    value={salePrice}
                    onChange={(e) => setSalePrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                  {feeHelperOpen && (
                    <div className="mt-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300">Taxa da maquininha (%):</span>
                        <input
                          type="number"
                          min={0.1}
                          max={30}
                          step="0.01"
                          value={feeHelperPercent}
                          onChange={(e) => setFeeHelperPercent(e.target.value)}
                          className="w-20 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-right"
                        />
                      </div>
                      {(() => {
                        const pct = Math.min(30, Math.max(0, Number(feeHelperPercent || 0)));
                        const base = Number(salePrice || 0);
                        const suggested = pct > 0 && pct < 100 && base > 0 ? Number((base / (1 - pct / 100)).toFixed(2)) : 0;
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-500">
                              Para receber {formatBRL(base)} líquido:{' '}
                              <strong className="font-mono text-slate-900 dark:text-slate-100">
                                {formatBRL(suggested)}
                              </strong>
                            </span>
                            {suggested > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSalePrice(suggested);
                                  setFeeHelperOpen(false);
                                }}
                                className="px-2 py-1 rounded bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Aplicar
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
                {itemType === 'product' && (
                  <>
                    {!editing ? (
                      <div>
                        <label className="block text-xs font-medium mb-1">Estoque Inicial</label>
                        <input
                          type="number"
                          step="0.001"
                          min={0}
                          value={stockQty}
                          onChange={(e) => setStockQty(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-medium mb-1">
                          Repor Estoque (+) · Atual: <span className="font-mono">{stockQty} {unit}</span>
                        </label>
                        <input
                          ref={restockInputRef}
                          type="number"
                          step="0.001"
                          min={0}
                          value={restockQty}
                          onChange={(e) => setRestockQty(Number(e.target.value))}
                          placeholder="0"
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-medium mb-1">Estoque Mínimo (Alerta)</label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={minStock}
                        onChange={(e) => setMinStock(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Adaptive Niche Attributes */}
              {(company.niche_settings.track_expiry_batch ||
                company.niche_settings.track_size_color ||
                company.niche_settings.track_warranty_serial) && (
                <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-semibold">Campos Específicos do Segmento</div>
                  <div className="grid grid-cols-2 gap-3">
                    {company.niche_settings.track_expiry_batch && (
                      <>
                        <div>
                          <label className="block text-[11px] mb-1">Lote</label>
                          <input
                            value={attrs.batch || ''}
                            onChange={(e) => setAttrs({ ...attrs, batch: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] mb-1">Validade</label>
                          <input
                            type="date"
                            value={attrs.expiry || ''}
                            onChange={(e) => setAttrs({ ...attrs, expiry: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </>
                    )}
                    {company.niche_settings.track_size_color && (
                      <>
                        <div>
                          <label className="block text-[11px] mb-1">Tamanho (P, M, G, 40)</label>
                          <input
                            value={attrs.size || ''}
                            onChange={(e) => setAttrs({ ...attrs, size: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] mb-1">Cor / Estampa</label>
                          <input
                            value={attrs.color || ''}
                            onChange={(e) => setAttrs({ ...attrs, color: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </>
                    )}
                    {company.niche_settings.track_warranty_serial && (
                      <>
                        <div>
                          <label className="block text-[11px] mb-1">Marca / Modelo</label>
                          <input
                            value={attrs.brand || ''}
                            onChange={(e) => setAttrs({ ...attrs, brand: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] mb-1">Garantia (meses)</label>
                          <input
                            value={attrs.warranty_months || ''}
                            onChange={(e) => setAttrs({ ...attrs, warranty_months: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                {!editing ? (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={continuousMode}
                      onChange={(e) => setContinuousMode(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-500"
                    />
                    <Repeat className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                    <span>Cadastrar próximo em seguida</span>
                  </label>
                ) : (
                  <div />
                )}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={closeProductModal}
                    className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                  >
                    {continuousMode && !editing ? 'Fechar' : 'Cancelar'}
                  </button>
                  <button
                    type="submit"
                    disabled={saving || Boolean(duplicateMatch)}
                    style={{ backgroundColor: company.theme_color }}
                    className="px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {saving
                      ? 'Salvando...'
                      : editing
                        ? restockQty > 0
                          ? 'Salvar e Repor Estoque'
                          : 'Salvar Alterações'
                        : continuousMode
                          ? 'Salvar e Próximo'
                          : 'Salvar Item'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Categories Modal */}
      {catModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">Categorias do Negócio</h3>
              <button type="button" onClick={() => setCatModalOpen(false)} className="cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateCategory} className="flex gap-2">
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Nome da categoria..."
                className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <select
                value={catType}
                onChange={(e) => setCatType(e.target.value as 'product' | 'service')}
                className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value="product">Produto</option>
                <option value="service">Serviço</option>
              </select>
              <button
                type="submit"
                style={{ backgroundColor: company.theme_color }}
                className="px-3 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer"
              >
                Adicionar
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {categories.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                  <span>
                    <strong>{c.name}</strong> · {c.type === 'service' ? 'Serviço' : 'Produto'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(c.id)}
                    className="text-red-600 hover:underline cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
