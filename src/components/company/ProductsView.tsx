import {
  AlertTriangle,
  Barcode,
  Calculator,
  Camera,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  FolderPlus,
  Loader2,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Wand2,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import { generateInternalEan13 } from '../../lib/barcodeGenerator';
import { getLimitStatus, isUnlimitedLimit } from '../../lib/planLimits';
import { playScannerBeep } from '../../lib/scannerAudio';
import type {
  Category,
  Company,
  PlanLimitResource,
  PlanUsageSummary,
  Product,
  ProductAttributes,
} from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';
import { BarcodeCameraScanner } from './BarcodeCameraScanner';
import { BarcodeLabelsModal } from './BarcodeLabelsModal';
import { CsvImportModal } from './CsvImportModal';
import { EmptyState } from './EmptyState';

interface ProductsViewProps {
  company: Company;
  planUsage?: PlanUsageSummary | null;
  onRefreshPlanUsage?: () => void;
  onOpenUpgrade?: (reason: PlanLimitResource, mode: 'near' | 'reached') => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({
  company,
  planUsage,
  onRefreshPlanUsage,
  onOpenUpgrade,
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'product' | 'service'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [labelsModalOpen, setLabelsModalOpen] = useState(false);
  const [labelsInitialProductId, setLabelsInitialProductId] = useState<string | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);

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
    setUnit(
      preserveDefaults?.keepUnit ??
        (company.segment === 'acougue' || company.segment === 'casa_de_carnes' ? 'KG' : 'UN')
    );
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

  const productsLimitStatus = getLimitStatus(
    Math.max(products.length, planUsage?.products_used ?? 0),
    planUsage?.max_products ?? company.max_products
  );

  function openNewModal() {
    if (productsLimitStatus.isReached && onOpenUpgrade) {
      onOpenUpgrade('products', 'reached');
      return;
    }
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
        onRefreshPlanUsage?.();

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
        if (err.data?.code === 'PLAN_LIMIT_REACHED' && onOpenUpgrade) {
          closeProductModal();
          onRefreshPlanUsage?.();
          onOpenUpgrade('products', 'reached');
          return;
        }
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
      onRefreshPlanUsage?.();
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

  function openLabelsModal(productId: string | null) {
    setLabelsInitialProductId(productId);
    setLabelsModalOpen(true);
  }

  function handleGenerateInternalBarcode() {
    const used = new Set(
      products
        .filter((p) => p.id !== editing?.id)
        .map((p) => p.barcode.trim())
        .filter(Boolean)
    );
    const code = generateInternalEan13(used);
    setBarcode(code);
    setDuplicateMatch(null);
    setModalError('');
    setBarcodeStatus(`EAN-13 interno ${code} gerado! Ao salvar, ficará pronto para imprimir e bipar.`);
    if (!editing) {
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }

  return (
    <>
      <div className={labelsModalOpen ? 'space-y-4 no-print' : 'space-y-4'}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
              Produtos e Serviços
            </h1>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 tabular-nums mt-0.5">
              {products.length} de{' '}
              {isUnlimitedLimit(company.max_products) ? 'ilimitados' : company.max_products.toLocaleString('pt-BR')} itens
              utilizados no plano {company.plan_name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
              <span>Importar planilha</span>
            </button>
            <button
              type="button"
              onClick={() => openLabelsModal(null)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Tag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Etiquetas</span>
            </button>
            <button
              type="button"
              onClick={() => setCatModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              <span>Categorias</span>
            </button>
            <button
              type="button"
              onClick={openNewModal}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold hover:opacity-90 cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Item</span>
            </button>
          </div>
        </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {!loading && (productsLimitStatus.isNear || productsLimitStatus.isReached) && (
        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            productsLimitStatus.isReached
              ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-950 dark:text-red-100'
              : 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-100'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-bold">
                {productsLimitStatus.isReached
                  ? 'Limite de produtos e serviços atingido'
                  : 'Catálogo chegando ao limite do plano'}
              </span>{' '}
              <span className="font-medium">
                ({productsLimitStatus.used.toLocaleString('pt-BR')} de{' '}
                {productsLimitStatus.max.toLocaleString('pt-BR')} itens usados · {productsLimitStatus.percent}%).{' '}
                {productsLimitStatus.isReached
                  ? 'Faça upgrade para liberar novos cadastros imediatamente.'
                  : 'Amplie seu catálogo antes de atingir o teto.'}
              </span>
            </div>
          </div>
          {onOpenUpgrade && (
            <button
              type="button"
              onClick={() => onOpenUpgrade('products', productsLimitStatus.isReached ? 'reached' : 'near')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap self-start sm:self-center cursor-pointer shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Fazer upgrade</span>
            </button>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filtrar por nome, SKU, código de barras ou categoria..."
            className="w-full pl-9 pr-3 py-2.5 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg self-start">
          {(['all', 'product', 'service'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold cursor-pointer ${
                typeFilter === t
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                  : 'text-[#334155] dark:text-slate-400'
              }`}
            >
              {t === 'all' ? 'Todos' : t === 'product' ? 'Produtos' : 'Serviços'}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-5">Item / Código</th>
                <th className="py-3 px-4">Categoria</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4 text-right">Custo</th>
                <th className="py-3 px-4 text-right">Preço Venda</th>
                <th className="py-3 px-4 text-right">Estoque</th>
                <th className="py-3 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {loading ? (
                Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-3 px-5">
                      <div className="h-4 w-44 rounded bg-slate-200 dark:bg-slate-700 mb-1.5" />
                      <div className="h-3 w-28 rounded bg-slate-200/70 dark:bg-slate-800" />
                    </td>
                    <td className="py-3 px-4"><div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-20 rounded bg-slate-200/70 dark:bg-slate-800" /></td>
                    <td className="py-3 px-4 text-right"><div className="h-4 w-16 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-4 text-right"><div className="h-4 w-16 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-4 text-right"><div className="h-4 w-14 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-5 text-right"><div className="h-7 w-24 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-0">
                    {products.length === 0 ? (
                      <EmptyState
                        icon={Tag}
                        title="Seu catálogo ainda está vazio"
                        description="Cadastre seu primeiro produto ou serviço — ou importe uma planilha — para começar a vender no PDV."
                        actionLabel="Cadastrar item"
                        onAction={openNewModal}
                        secondaryLabel="Importar planilha"
                        onSecondaryAction={() => setCsvModalOpen(true)}
                        accentColor={company.theme_color}
                      />
                    ) : (
                      <EmptyState
                        compact
                        icon={Search}
                        title="Nenhum item encontrado"
                        description="Ajuste a busca ou limpe o filtro de tipo para ver outros itens do catálogo."
                        actionLabel="Limpar filtros"
                        onAction={() => {
                          setSearch('');
                          setTypeFilter('all');
                        }}
                        accentColor={company.theme_color}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{p.name}</div>
                      <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                        {p.sku} {p.barcode ? `· EAN ${p.barcode}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                      {p.category_name || 'Sem categoria'}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                      {p.item_type === 'service' ? 'Serviço' : `Produto (${p.unit})`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                      {formatBRL(p.cost_price)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                      {formatBRL(p.sale_price)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs sm:text-sm font-semibold">
                      {p.item_type === 'service' ? (
                        <span className="text-slate-700 dark:text-slate-300">—</span>
                      ) : (
                        <span
                          className={
                            p.stock_qty <= p.min_stock
                              ? 'text-amber-700 dark:text-amber-400 font-bold'
                              : 'text-slate-900 dark:text-slate-100'
                          }
                        >
                          {p.stock_qty} {p.unit}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openLabelsModal(p.id)}
                        title="Gerar e imprimir etiqueta de código de barras"
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                      >
                        <Tag className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(p)}
                        title="Editar item"
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(p.id)}
                        title="Excluir item"
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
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
      <ModalDialog
        open={modalOpen}
        onClose={() => !saving && closeProductModal()}
        disableClose={saving}
        size="xl"
        title={editing ? `Editar ${editing.name}` : 'Novo Produto ou Serviço'}
        subtitle="Use leitor de código de barras ou câmera para preencher rapidamente."
        footer={
          <div className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {!editing ? (
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={continuousMode}
                  onChange={(e) => setContinuousMode(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-600 accent-emerald-600"
                />
                <Repeat className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Cadastrar próximo em seguida</span>
              </label>
            ) : (
              <div />
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={closeProductModal}
                disabled={saving}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              >
                {continuousMode && !editing ? 'Fechar' : 'Cancelar'}
              </button>
              <button
                type="submit"
                form="product-crud-form"
                disabled={saving || Boolean(duplicateMatch)}
                style={{ backgroundColor: company.theme_color }}
                className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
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
        }
      >
        <form id="product-crud-form" onSubmit={handleSaveProduct} className="space-y-4">
              {modalNotice && (
                <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs sm:text-sm font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{modalNotice}</span>
                </div>
              )}

              {modalError && (
                <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
                  {modalError}
                </div>
              )}

              {/* Quick Barcode Scanner Section */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="product-barcode-input"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A] dark:text-slate-100"
                  >
                    <Barcode className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Código de Barras (EAN) · Leitor USB/Bluetooth ou Câmera</span>
                  </label>
                  {checkingBarcode && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#334155] dark:text-slate-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Verificando...</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-stretch gap-2">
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
                    className="flex-1 min-w-[180px] px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={handleGenerateInternalBarcode}
                    title="Gerar código EAN-13 interno para peças sem código de fábrica"
                    className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Wand2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Gerar EAN-13</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraOpen((prev) => !prev)}
                    className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      cameraOpen
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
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
                  <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-950 dark:text-amber-200 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                      <div>
                        <div className="font-bold">
                          Produto já cadastrado com o código {duplicateMatch.barcode}:
                        </div>
                        <div className="mt-0.5 font-medium">
                          <strong>{duplicateMatch.name}</strong> · Preço: {formatBRL(duplicateMatch.sale_price)} ·
                          Estoque atual:{' '}
                          <span className="font-mono font-bold">
                            {duplicateMatch.stock_qty} {duplicateMatch.unit}
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(duplicateMatch, { focusRestock: true })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer"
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
                        className="px-3 py-1.5 rounded-md border border-amber-400 dark:border-amber-700 hover:bg-amber-100 dark:hover:bg-amber-900/40 font-semibold cursor-pointer"
                      >
                        Ler Outro Código
                      </button>
                    </div>
                  </div>
                )}

                {barcodeStatus && !duplicateMatch && (
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{barcodeStatus}</span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Nome do Produto *
                  </label>
                  <input
                    ref={nameInputRef}
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Café Torrado 500g"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Tipo</label>
                  <select
                    value={itemType}
                    onChange={(e) => {
                      const val = e.target.value as 'product' | 'service';
                      setItemType(val);
                      if (val === 'service') setUnit('SRV');
                    }}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="product">Produto Físico</option>
                    {company.features.services && <option value="service">Serviço / Taxa</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Categoria</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Código SKU</label>
                  <input
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="Auto se vazio"
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Unidade (UN, KG, CX, L, SRV)
                  </label>
                  <input
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Preço de Custo (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={costPrice}
                    onChange={(e) => setCostPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200">
                      Preço de Venda (R$) *
                    </label>
                    <button
                      type="button"
                      onClick={() => setFeeHelperOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1 text-xs font-bold hover:underline cursor-pointer"
                      style={{ color: company.theme_color }}
                    >
                      <Calculator className="w-3.5 h-3.5" />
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
                    className="w-full px-3 py-2 text-sm font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  {feeHelperOpen && (
                    <div className="mt-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-[#334155] dark:text-slate-300">
                          Taxa da maquininha (%):
                        </span>
                        <input
                          type="number"
                          min={0.1}
                          max={30}
                          step="0.01"
                          value={feeHelperPercent}
                          onChange={(e) => setFeeHelperPercent(e.target.value)}
                          className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono font-bold text-[#0F172A] dark:text-slate-100 text-right"
                        />
                      </div>
                      {(() => {
                        const pct = Math.min(30, Math.max(0, Number(feeHelperPercent || 0)));
                        const base = Number(salePrice || 0);
                        const suggested = pct > 0 && pct < 100 && base > 0 ? Number((base / (1 - pct / 100)).toFixed(2)) : 0;
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[#334155] dark:text-slate-300 font-medium">
                              Para receber {formatBRL(base)} líquido:{' '}
                              <strong className="font-mono text-[#0F172A] dark:text-slate-100">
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
                                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer whitespace-nowrap"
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
                        <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                          Estoque Inicial
                        </label>
                        <input
                          type="number"
                          step="0.001"
                          min={0}
                          value={stockQty}
                          onChange={(e) => setStockQty(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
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
                          className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                        Estoque Mínimo (Alerta)
                      </label>
                      <input
                        type="number"
                        step="0.001"
                        min={0}
                        value={minStock}
                        onChange={(e) => setMinStock(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Variable Price Option (All Segments) */}
              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(attrs.allow_variable_price)}
                  onChange={(e) => setAttrs({ ...attrs, allow_variable_price: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 dark:border-slate-600 accent-emerald-600"
                />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100">
                    Permitir preço variável no PDV (lançar valor R$ na venda)
                  </div>
                  <div className="text-[11px] sm:text-xs font-medium text-[#334155] dark:text-slate-400">
                    Ideal para itens vendidos sem balança integrada ou código de barras. O preço de venda acima serve apenas como referência visual.
                  </div>
                </div>
              </label>

              {/* Adaptive Niche Attributes */}
              {(company.niche_settings.track_expiry_batch ||
                company.niche_settings.track_size_color ||
                company.niche_settings.track_warranty_serial) && (
                <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="text-xs font-bold text-[#0F172A] dark:text-slate-100">
                    Campos Específicos do Segmento
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {company.niche_settings.track_expiry_batch && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] dark:text-slate-300 mb-1">
                            Lote
                          </label>
                          <input
                            value={attrs.batch || ''}
                            onChange={(e) => setAttrs({ ...attrs, batch: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] dark:text-slate-300 mb-1">
                            Validade
                          </label>
                          <input
                            type="date"
                            value={attrs.expiry || ''}
                            onChange={(e) => setAttrs({ ...attrs, expiry: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </>
                    )}
                    {company.niche_settings.track_size_color && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] dark:text-slate-300 mb-1">
                            Tamanho (P, M, G, 40)
                          </label>
                          <input
                            value={attrs.size || ''}
                            onChange={(e) => setAttrs({ ...attrs, size: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] dark:text-slate-300 mb-1">
                            Cor / Estampa
                          </label>
                          <input
                            value={attrs.color || ''}
                            onChange={(e) => setAttrs({ ...attrs, color: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </>
                    )}
                    {company.niche_settings.track_warranty_serial && (
                      <>
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] dark:text-slate-300 mb-1">
                            Marca / Modelo
                          </label>
                          <input
                            value={attrs.brand || ''}
                            onChange={(e) => setAttrs({ ...attrs, brand: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-[#334155] dark:text-slate-300 mb-1">
                            Garantia (meses)
                          </label>
                          <input
                            value={attrs.warranty_months || ''}
                            onChange={(e) => setAttrs({ ...attrs, warranty_months: e.target.value })}
                            className="w-full px-2.5 py-1.5 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}

        </form>
      </ModalDialog>

      {/* Categories Modal */}
      <ModalDialog
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        size="md"
        title="Categorias do Negócio"
        subtitle="Organize seus produtos e serviços para agilizar a busca no PDV."
        footer={
          <button
            type="button"
            onClick={() => setCatModalOpen(false)}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            Fechar
          </button>
        }
      >
        <div className="space-y-4">
          <form onSubmit={handleCreateCategory} className="flex flex-col sm:flex-row gap-2">
            <input
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Nome da categoria..."
              className="flex-1 px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <div className="flex gap-2">
              <select
                value={catType}
                onChange={(e) => setCatType(e.target.value as 'product' | 'service')}
                className="flex-1 sm:flex-none px-2.5 py-2 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950"
              >
                <option value="product">Produto</option>
                <option value="service">Serviço</option>
              </select>
              <button
                type="submit"
                style={{ backgroundColor: company.theme_color }}
                className="px-3.5 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer shrink-0"
              >
                Adicionar
              </button>
            </div>
          </form>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
            {categories.length === 0 ? (
              <EmptyState
                compact
                icon={FolderPlus}
                title="Nenhuma categoria ainda"
                description="Crie categorias no campo acima para organizar seus produtos e relatórios por grupo."
                accentColor={company.theme_color}
              />
            ) : (
              categories.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between text-xs sm:text-sm">
                  <span className="text-[#0F172A] dark:text-slate-100">
                    <strong>{c.name}</strong> ·{' '}
                    <span className="text-[#334155] dark:text-slate-400">
                      {c.type === 'service' ? 'Serviço' : 'Produto'}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCategory(c.id)}
                    className="font-semibold text-red-600 hover:underline cursor-pointer"
                  >
                    Remover
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </ModalDialog>
      </div>

      <BarcodeLabelsModal
        open={labelsModalOpen}
        company={company}
        products={products}
        initialProductId={labelsInitialProductId}
        onClose={() => setLabelsModalOpen(false)}
        onProductsUpdated={loadData}
      />

      <CsvImportModal
        open={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        entity="products"
        existingBarcodes={products.map((p) => p.barcode || '')}
        onImported={async () => {
          await loadData();
          onRefreshPlanUsage?.();
        }}
      />
    </>
  );
};
