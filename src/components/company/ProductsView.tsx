import { Edit3, FolderPlus, Plus, Search, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import type { Category, Company, Product, ProductAttributes } from '../../types/pos';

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
  const [minStock, setMinStock] = useState(5);
  const [attrs, setAttrs] = useState<ProductAttributes>({});
  const [saving, setSaving] = useState(false);

  // Category Form
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'product' | 'service'>('product');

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

  function openNewModal() {
    setEditing(null);
    setName('');
    setSku('');
    setBarcode('');
    setCategoryId(categories[0]?.id || '');
    setItemType('product');
    setUnit(company.segment === 'acougue' ? 'KG' : 'UN');
    setCostPrice(0);
    setSalePrice(0);
    setStockQty(0);
    setMinStock(5);
    setAttrs({});
    setModalOpen(true);
  }

  function openEditModal(p: Product) {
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
    setMinStock(p.min_stock);
    setAttrs(p.attributes || {});
    setModalOpen(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name,
        sku,
        barcode,
        category_id: categoryId || null,
        item_type: itemType,
        unit,
        cost_price: Number(costPrice),
        sale_price: Number(salePrice),
        stock_qty: Number(stockQty),
        min_stock: Number(minStock),
        attributes: attrs,
      };
      if (editing) {
        await apiFetch(`/api/company/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/company/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar item.');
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
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium mb-1">Nome *</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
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
                  <label className="block text-xs font-medium mb-1">Código de Barras (EAN)</label>
                  <input
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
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
                  <label className="block text-xs font-medium mb-1">Preço de Venda (R$) *</label>
                  <input
                    required
                    type="number"
                    step="0.01"
                    min={0}
                    value={salePrice}
                    onChange={(e) => setSalePrice(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                {itemType === 'product' && (
                  <>
                    {!editing && (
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

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  style={{ backgroundColor: company.theme_color }}
                  className="px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Item'}
                </button>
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
              <button type="button" onClick={() => setCatModalOpen(false)}>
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
