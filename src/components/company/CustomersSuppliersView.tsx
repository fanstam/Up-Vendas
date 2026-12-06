import { Edit3, Plus, Search, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL } from '../../lib/api';
import type { Company, Customer, Supplier } from '../../types/pos';

interface CustomersViewProps {
  company: Company;
  mode: 'customers' | 'suppliers';
}

export const CustomersSuppliersView: React.FC<CustomersViewProps> = ({ company, mode }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [document, setDocument] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [extraField, setExtraField] = useState(''); // address for customer, contact_name for supplier
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const isCustomers = mode === 'customers';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (isCustomers) {
        setCustomers(await apiFetch<Customer[]>('/api/company/customers'));
      } else {
        setSuppliers(await apiFetch<Supplier[]>('/api/company/suppliers'));
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar registros.');
    } finally {
      setLoading(false);
    }
  }, [isCustomers]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  function openNew() {
    setEditingId(null);
    setName('');
    setDocument('');
    setPhone('');
    setEmail('');
    setExtraField('');
    setCategory('');
    setNotes('');
    setModalOpen(true);
  }

  function openEditCustomer(c: Customer) {
    setEditingId(c.id);
    setName(c.name);
    setDocument(c.document);
    setPhone(c.phone);
    setEmail(c.email);
    setExtraField(c.address);
    setNotes(c.notes);
    setModalOpen(true);
  }

  function openEditSupplier(s: Supplier) {
    setEditingId(s.id);
    setName(s.name);
    setDocument(s.document);
    setPhone(s.phone);
    setEmail(s.email);
    setExtraField(s.contact_name);
    setCategory(s.category);
    setNotes(s.notes);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const endpoint = isCustomers ? '/api/company/customers' : '/api/company/suppliers';
      const body = isCustomers
        ? { name, document, phone, email, address: extraField, notes }
        : { name, document, phone, email, contact_name: extraField, category, notes };

      if (editingId) {
        await apiFetch(`${endpoint}/${editingId}`, { method: 'PATCH', body: JSON.stringify(body) });
      } else {
        await apiFetch(endpoint, { method: 'POST', body: JSON.stringify(body) });
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar registro.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const endpoint = isCustomers ? `/api/company/customers/${id}` : `/api/company/suppliers/${id}`;
    await apiFetch(endpoint, { method: 'DELETE' });
    await loadData();
  }

  const q = search.trim().toLowerCase();
  const filteredCustomers = customers.filter(
    (c) => !q || c.name.toLowerCase().includes(q) || c.document.toLowerCase().includes(q) || c.phone.includes(q)
  );
  const filteredSuppliers = suppliers.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.document.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">{isCustomers ? 'Clientes' : 'Fornecedores'}</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isCustomers
              ? 'Cadastro de clientes para identificação no PDV e acompanhamento de consumo.'
              : 'Parceiros, distribuidores e contatos para reposição de estoque.'}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          style={{ backgroundColor: company.theme_color }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer self-start"
        >
          <Plus className="w-4 h-4" />
          <span>{isCustomers ? 'Novo Cliente' : 'Novo Fornecedor'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={`Buscar ${isCustomers ? 'cliente' : 'fornecedor'}...`}
          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        />
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Nome / Documento</th>
                <th className="py-3 px-4 font-medium">Contato</th>
                <th className="py-3 px-4 font-medium">{isCustomers ? 'Visitas' : 'Categoria'}</th>
                {isCustomers && <th className="py-3 px-4 font-medium text-right">Total Gasto</th>}
                <th className="py-3 px-5 font-medium text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                    Carregando...
                  </td>
                </tr>
              ) : isCustomers ? (
                filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                      Nenhum cliente cadastrado.
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-5">
                        <div className="font-semibold">{c.name}</div>
                        <div className="text-xs font-mono text-slate-500">{c.document || 'Sem CPF/CNPJ'}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div>{c.phone || '—'}</div>
                        <div className="text-slate-500">{c.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums">{c.visits_count} compras</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatBRL(c.total_spent)}
                      </td>
                      <td className="py-3 px-5 text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openEditCustomer(c)}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(c.id)}
                          className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )
              ) : filteredSuppliers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                    Nenhum fornecedor cadastrado.
                  </td>
                </tr>
              ) : (
                filteredSuppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="font-semibold">{s.name}</div>
                      <div className="text-xs font-mono text-slate-500">{s.document || 'Sem CNPJ'}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div>{s.contact_name ? `${s.contact_name} · ` : ''}{s.phone || '—'}</div>
                      <div className="text-slate-500">{s.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">{s.category || 'Geral'}</td>
                    <td className="py-3 px-5 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEditSupplier(s)}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(s.id)}
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 cursor-pointer"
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">
                {editingId ? 'Editar Registro' : isCustomers ? 'Novo Cliente' : 'Novo Fornecedor'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium mb-1">Nome / Razão Social *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">CPF / CNPJ</label>
                  <input
                    value={document}
                    onChange={(e) => setDocument(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Telefone / WhatsApp</label>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">E-mail</label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  {isCustomers ? 'Endereço' : 'Nome do Representante / Contato'}
                </label>
                <input
                  value={extraField}
                  onChange={(e) => setExtraField(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              {!isCustomers && (
                <div>
                  <label className="block text-xs font-medium mb-1">Segmento / Categoria Fornecida</label>
                  <input
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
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
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
