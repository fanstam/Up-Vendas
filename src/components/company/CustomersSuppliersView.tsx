import { DollarSign, Edit3, FileSpreadsheet, MessageCircle, Plus, Search, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDateTime } from '../../lib/api';
import { buildWhatsAppUrl, formatCrediarioChargeWhatsAppText } from '../../lib/whatsappReceipt';
import type { Company, Customer, CustomerCreditPayment, Supplier } from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';
import { CsvImportModal } from './CsvImportModal';
import { EmptyState } from './EmptyState';

interface CustomersViewProps {
  company: Company;
  mode: 'customers' | 'suppliers';
}

export const CustomersSuppliersView: React.FC<CustomersViewProps> = ({ company, mode }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [search, setSearch] = useState('');
  const [onlyDebtors, setOnlyDebtors] = useState(false);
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
  const [creditLimit, setCreditLimit] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Crediário / Fiado Payment Modal
  const [creditCustomer, setCreditCustomer] = useState<Customer | null>(null);
  const [creditPayments, setCreditPayments] = useState<CustomerCreditPayment[]>([]);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditMethod, setCreditMethod] = useState('Dinheiro');
  const [creditNotes, setCreditNotes] = useState('');
  const [creditLoading, setCreditLoading] = useState(false);
  const [csvModalOpen, setCsvModalOpen] = useState(false);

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
    setCreditLimit('0');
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
    setCreditLimit(String(c.credit_limit ?? 0));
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

  async function openCreditModal(c: Customer) {
    setCreditCustomer(c);
    setCreditAmount(Number(c.credit_balance || 0).toFixed(2));
    setCreditMethod('Dinheiro');
    setCreditNotes('');
    setCreditPayments([]);
    try {
      const history = await apiFetch<CustomerCreditPayment[]>(`/api/company/customers/${c.id}/credit-payments`);
      setCreditPayments(history);
    } catch {
      // Non-blocking
    }
  }

  async function handleSaveCreditPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!creditCustomer) return;
    setCreditLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ customer: Customer; payment: CustomerCreditPayment }>(
        `/api/company/customers/${creditCustomer.id}/credit-payments`,
        {
          method: 'POST',
          body: JSON.stringify({
            amount: Number(creditAmount || 0),
            payment_method: creditMethod,
            notes: creditNotes,
          }),
        }
      );
      setCreditCustomer(res.customer);
      setCreditPayments((prev) => [res.payment, ...prev]);
      setCreditAmount(Number(res.customer.credit_balance || 0).toFixed(2));
      setCreditNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao registrar recebimento do crediário.');
    } finally {
      setCreditLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const endpoint = isCustomers ? '/api/company/customers' : '/api/company/suppliers';
      const body = isCustomers
        ? {
            name,
            document,
            phone,
            email,
            address: extraField,
            credit_limit: Number(creditLimit || 0),
            notes,
          }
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
  const filteredCustomers = customers.filter((c) => {
    const matchesQuery =
      !q || c.name.toLowerCase().includes(q) || c.document.toLowerCase().includes(q) || c.phone.includes(q);
    const matchesDebt = !onlyDebtors || Number(c.credit_balance || 0) > 0;
    return matchesQuery && matchesDebt;
  });
  const filteredSuppliers = suppliers.filter(
    (s) => !q || s.name.toLowerCase().includes(q) || s.document.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
  );

  const totalReceivable = customers.reduce((sum, c) => sum + Number(c.credit_balance || 0), 0);
  const debtorsCount = customers.filter((c) => Number(c.credit_balance || 0) > 0).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
            {isCustomers ? 'Clientes e Crediário' : 'Fornecedores'}
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
            {isCustomers
              ? 'Cadastro de clientes, controle de saldo devedor no crediário/fiado e cobrança via WhatsApp.'
              : 'Parceiros, distribuidores e contatos para reposição de estoque.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-center">
          {isCustomers && (
            <button
              type="button"
              onClick={() => setCsvModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
              <span>Importar planilha</span>
            </button>
          )}
          <button
            type="button"
            onClick={openNew}
            style={{ backgroundColor: company.theme_color }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{isCustomers ? 'Novo Cliente' : 'Novo Fornecedor'}</span>
          </button>
        </div>
      </div>

      {isCustomers && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-400">
              Total a Receber (Crediário / Fiado)
            </div>
            <div
              className={`mt-1.5 font-display text-2xl sm:text-3xl font-extrabold tabular-nums ${
                totalReceivable > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {formatBRL(totalReceivable)}
            </div>
          </div>
          <div className="p-4 sm:p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
            <div className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-400">
              Clientes com Saldo em Aberto
            </div>
            <div className="mt-1.5 font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] dark:text-slate-100 tabular-nums">
              {debtorsCount}{' '}
              <span className="text-xs sm:text-sm font-semibold text-[#334155] dark:text-slate-400">
                de {customers.length} clientes
              </span>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar ${isCustomers ? 'cliente' : 'fornecedor'}...`}
            className="w-full pl-9 pr-3 py-2.5 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        {isCustomers && (
          <div className="flex items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setOnlyDebtors(false)}
              className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold cursor-pointer ${
                !onlyDebtors
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                  : 'text-[#334155] dark:text-slate-400'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setOnlyDebtors(true)}
              className={`px-3 py-1.5 rounded-md text-xs sm:text-sm font-semibold cursor-pointer ${
                onlyDebtors
                  ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xs'
                  : 'text-[#334155] dark:text-slate-400'
              }`}
            >
              Com saldo devedor ({debtorsCount})
            </button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-5">Nome / Documento</th>
                <th className="py-3 px-4">Contato</th>
                <th className="py-3 px-4">{isCustomers ? 'Visitas' : 'Categoria'}</th>
                {isCustomers && <th className="py-3 px-4 text-right">Saldo Devedor (Fiado)</th>}
                {isCustomers && <th className="py-3 px-4 text-right">Total Gasto</th>}
                <th className="py-3 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-3 px-5">
                      <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-700 mb-1.5" />
                      <div className="h-3 w-24 rounded bg-slate-200/70 dark:bg-slate-800" />
                    </td>
                    <td className="py-3 px-4"><div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-16 rounded bg-slate-200/70 dark:bg-slate-800" /></td>
                    {isCustomers && (
                      <>
                        <td className="py-3 px-4 text-right"><div className="h-4 w-20 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                        <td className="py-3 px-4 text-right"><div className="h-4 w-20 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                      </>
                    )}
                    <td className="py-3 px-5 text-right"><div className="h-7 w-20 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                  </tr>
                ))
              ) : isCustomers ? (
                filteredCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-0">
                      {customers.length === 0 ? (
                        <EmptyState
                          icon={Plus}
                          title="Nenhum cliente cadastrado"
                          description="Cadastre seus clientes para agilizar vendas no fiado, emitir recibos no WhatsApp e acompanhar histórico."
                          actionLabel="Novo Cliente"
                          onAction={openNew}
                          accentColor={company.theme_color}
                        />
                      ) : (
                        <EmptyState
                          compact
                          icon={Search}
                          title="Nenhum cliente encontrado"
                          description="Nenhum cadastro corresponde à busca ou ao filtro selecionado."
                          actionLabel="Limpar filtros"
                          onAction={() => {
                            setSearch('');
                            setOnlyDebtors(false);
                          }}
                          accentColor={company.theme_color}
                        />
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredCustomers.map((c) => {
                    const balance = Number(c.credit_balance || 0);
                    const limit = Number(c.credit_limit || 0);
                    const chargeUrl = buildWhatsAppUrl(
                      c.phone,
                      formatCrediarioChargeWhatsAppText(company, c.name, balance)
                    );

                    return (
                      <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-5">
                          <div className="font-bold text-slate-900 dark:text-slate-100">{c.name}</div>
                          <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                            {c.document || 'Sem CPF/CNPJ'}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                          <div>{c.phone || '—'}</div>
                          <div className="text-xs text-slate-700 dark:text-slate-300">{c.email}</div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                          {c.visits_count} compras
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">
                          <div
                            className={`font-extrabold ${
                              balance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {formatBRL(balance)}
                          </div>
                          {limit > 0 && (
                            <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                              Limite {formatBRL(limit)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-extrabold text-slate-900 dark:text-slate-100">
                          {formatBRL(c.total_spent)}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {balance > 0 && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openCreditModal(c)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                                >
                                  <DollarSign className="w-3.5 h-3.5" />
                                  <span>Receber</span>
                                </button>
                                <a
                                  href={chargeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Enviar cobrança no WhatsApp"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>Cobrar</span>
                                </a>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditCustomer(c)}
                              className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 cursor-pointer"
                              title="Editar"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(c.id)}
                              className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 cursor-pointer"
                              title="Excluir"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )
              ) : filteredSuppliers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-0">
                    {suppliers.length === 0 ? (
                      <EmptyState
                        icon={Plus}
                        title="Nenhum fornecedor cadastrado"
                        description="Organize contatos, categorias e CNPJ dos seus fornecedores para facilitar reposições de estoque."
                        actionLabel="Novo Fornecedor"
                        onAction={openNew}
                        accentColor={company.theme_color}
                      />
                    ) : (
                      <EmptyState
                        compact
                        icon={Search}
                        title="Nenhum fornecedor encontrado"
                        description="Ajuste os termos da pesquisa para localizar o fornecedor desejado."
                        actionLabel="Limpar busca"
                        onAction={() => setSearch('')}
                        accentColor={company.theme_color}
                      />
                    )}
                  </td>
                </tr>
              ) : (
                filteredSuppliers.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{s.name}</div>
                      <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                        {s.document || 'Sem CNPJ'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                      <div>
                        {s.contact_name ? `${s.contact_name} · ` : ''}
                        {s.phone || '—'}
                      </div>
                      <div className="text-xs text-slate-700 dark:text-slate-300">{s.email}</div>
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                      {s.category || 'Geral'}
                    </td>
                    <td className="py-3 px-5 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEditSupplier(s)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(s.id)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 cursor-pointer"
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

      {/* Create / Edit Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        disableClose={saving}
        size="md"
        title={editingId ? 'Editar Registro' : isCustomers ? 'Novo Cliente' : 'Novo Fornecedor'}
        subtitle={
          isCustomers
            ? 'Dados de contato, documento e limite de crediário.'
            : 'Informações do fornecedor ou distribuidor.'
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="customer-supplier-form"
              disabled={saving}
              style={{ backgroundColor: company.theme_color }}
              className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </>
        }
      >
        <form id="customer-supplier-form" onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              Nome / Razão Social *
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">CPF / CNPJ</label>
              <input
                value={document}
                onChange={(e) => setDocument(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Telefone / WhatsApp
              </label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>
          <div className={isCustomers ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">E-mail</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            {isCustomers && (
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                  Limite Crediário (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={creditLimit}
                  onChange={(e) => setCreditLimit(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              {isCustomers ? 'Endereço' : 'Nome do Representante / Contato'}
            </label>
            <input
              value={extraField}
              onChange={(e) => setExtraField(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          {!isCustomers && (
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Segmento / Categoria Fornecida
              </label>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Observações</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </form>
      </ModalDialog>

      {/* Crediário / Fiado Receive Payment Modal */}
      <ModalDialog
        open={Boolean(creditCustomer)}
        onClose={() => !creditLoading && setCreditCustomer(null)}
        disableClose={creditLoading}
        size="md"
        title="Receber Crediário / Fiado"
        subtitle={creditCustomer?.name}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCreditCustomer(null)}
              disabled={creditLoading}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Fechar
            </button>
            {creditCustomer && (creditCustomer.credit_balance || 0) > 0 && (
              <button
                type="submit"
                form="credit-payment-form"
                disabled={creditLoading}
                style={{ backgroundColor: company.theme_color }}
                className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {creditLoading ? 'Registrando...' : 'Confirmar Recebimento'}
              </button>
            )}
          </>
        }
      >
        {creditCustomer && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs sm:text-sm">
              <span className="font-semibold text-[#334155] dark:text-slate-400">Saldo devedor atual:</span>
              <span className="font-mono font-extrabold text-base text-amber-700 dark:text-amber-400">
                {formatBRL(creditCustomer.credit_balance || 0)}
              </span>
            </div>

            {(creditCustomer.credit_balance || 0) > 0 && (
              <form id="credit-payment-form" onSubmit={handleSaveCreditPayment} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                        Valor Recebido (R$)
                      </label>
                      <button
                        type="button"
                        onClick={() => setCreditAmount(Number(creditCustomer.credit_balance || 0).toFixed(2))}
                        className="text-xs font-bold hover:underline cursor-pointer"
                        style={{ color: company.theme_color }}
                      >
                        Quitar total
                      </button>
                    </div>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min={0.01}
                      max={Number(creditCustomer.credit_balance || 0)}
                      value={creditAmount}
                      onChange={(e) => setCreditAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                      Forma de Recebimento
                    </label>
                    <select
                      value={creditMethod}
                      onChange={(e) => setCreditMethod(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    >
                      <option value="Dinheiro">Dinheiro</option>
                      <option value="PIX">PIX</option>
                      <option value="Cartão de Débito">Cartão de Débito</option>
                      <option value="Cartão de Crédito">Cartão de Crédito</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                    Observação (Opcional)
                  </label>
                  <input
                    value={creditNotes}
                    onChange={(e) => setCreditNotes(e.target.value)}
                    placeholder="Ex: Pagamento parcial referente à compra do mês"
                    className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </form>
            )}

            {creditPayments.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                  Histórico de Recebimentos
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {creditPayments.map((p) => (
                    <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-[#0F172A] dark:text-slate-100">
                          {p.payment_method} · {p.user_name}
                        </div>
                        <div className="text-xs font-medium text-[#334155] dark:text-slate-400">
                          {formatDateTime(p.created_at)} {p.notes ? `· ${p.notes}` : ''}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                        - {formatBRL(p.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </ModalDialog>

      {isCustomers && (
        <CsvImportModal
          open={csvModalOpen}
          onClose={() => setCsvModalOpen(false)}
          entity="customers"
          existingPhones={customers.map((c) => c.phone || '')}
          existingDocuments={customers.map((c) => c.document || '')}
          onImported={loadData}
        />
      )}
    </div>
  );
};
