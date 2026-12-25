import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  Handshake,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
} from 'lucide-react';
import { apiFetch, ApiError, formatBRL, formatDate } from '../../lib/api';
import {
  type Company,
  RESELLER_COMMISSION_STATUS_LABELS,
  RESELLER_STATUS_LABELS,
  type Reseller,
  type ResellerCommission,
  type ResellerCommissionStatus,
  type ResellerStatus,
} from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';

interface MasterResellersTabProps {
  companies: Company[];
  canWrite: boolean;
  canDelete: boolean;
  onRefreshCompanies: () => void;
  onResellersChanged: (resellers: Reseller[]) => void;
}

function currentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function todayDateInput(): string {
  return new Date().toISOString().slice(0, 10);
}

const STATUS_BADGE: Record<ResellerStatus, string> = {
  ativo:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  pendente:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  bloqueado:
    'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
};

export const MasterResellersTab: React.FC<MasterResellersTabProps> = ({
  companies,
  canWrite,
  canDelete,
  onRefreshCompanies,
  onResellersChanged,
}) => {
  const [resellers, setResellers] = useState<Reseller[]>([]);
  const [commissions, setCommissions] = useState<ResellerCommission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [commissionStatusFilter, setCommissionStatusFilter] = useState<'all' | ResellerCommissionStatus>('all');
  const [commissionResellerFilter, setCommissionResellerFilter] = useState('all');

  // Reseller Modal
  const [resellerModalOpen, setResellerModalOpen] = useState(false);
  const [editingReseller, setEditingReseller] = useState<Reseller | null>(null);
  const [rName, setRName] = useState('');
  const [rEmail, setREmail] = useState('');
  const [rPhone, setRPhone] = useState('');
  const [rCode, setRCode] = useState('');
  const [rPercent, setRPercent] = useState('15');
  const [rStatus, setRStatus] = useState<ResellerStatus>('ativo');
  const [rPixKey, setRPixKey] = useState('');
  const [rPixHolder, setRPixHolder] = useState('');
  const [rNotes, setRNotes] = useState('');
  const [rPassword, setRPassword] = useState('');
  const [rResetPwd, setRResetPwd] = useState(false);
  const [savingReseller, setSavingReseller] = useState(false);
  const [resellerFormError, setResellerFormError] = useState('');

  // Credentials modal (shown once on create or password reset)
  const [credsBanner, setCredsBanner] = useState<{
    name: string;
    email: string;
    code: string;
    password: string;
  } | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  // Commission Create Modal
  const [commModalOpen, setCommModalOpen] = useState(false);
  const [cResellerId, setCResellerId] = useState('');
  const [cCompanyId, setCCompanyId] = useState('');
  const [cCompetencia, setCCompetencia] = useState(currentMonthKey);
  const [cValorBase, setCValorBase] = useState('79.90');
  const [cPercent, setCPercent] = useState('');
  const [cObs, setCObs] = useState('');
  const [savingComm, setSavingComm] = useState(false);
  const [commFormError, setCommFormError] = useState('');

  // Mark Paid Modal
  const [payTarget, setPayTarget] = useState<ResellerCommission | null>(null);
  const [payDate, setPayDate] = useState(todayDateInput);
  const [payObs, setPayObs] = useState('');
  const [savingPay, setSavingPay] = useState(false);

  // Quick Link Company Modal
  const [linkCompanyId, setLinkCompanyId] = useState('');
  const [linkResellerTarget, setLinkResellerTarget] = useState<Reseller | null>(null);
  const [savingLink, setSavingLink] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [resList, commList] = await Promise.all([
        apiFetch<Reseller[]>('/api/master/resellers'),
        apiFetch<ResellerCommission[]>('/api/master/resellers/commissions'),
      ]);
      const safeRes = Array.isArray(resList) ? resList : [];
      const safeComm = Array.isArray(commList) ? commList : [];
      setResellers(safeRes);
      setCommissions(safeComm);
      onResellersChanged(safeRes);
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Erro ao carregar revendedores e comissões.'
      );
    } finally {
      setLoading(false);
    }
  }, [onResellersChanged]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const summary = useMemo(() => {
    const active = resellers.filter((r) => r.status === 'ativo').length;
    const linkedStores = companies.filter((c) => Boolean(c.reseller_id)).length;
    const pendingTotal = commissions
      .filter((c) => c.status === 'pendente')
      .reduce((acc, c) => acc + c.valor_comissao, 0);
    const paidTotal = commissions
      .filter((c) => c.status === 'pago')
      .reduce((acc, c) => acc + c.valor_comissao, 0);
    return { total: resellers.length, active, linkedStores, pendingTotal, paidTotal };
  }, [resellers, companies, commissions]);

  const filteredCommissions = useMemo(() => {
    return commissions.filter((c) => {
      if (commissionStatusFilter !== 'all' && c.status !== commissionStatusFilter) return false;
      if (commissionResellerFilter !== 'all' && c.reseller_id !== commissionResellerFilter) return false;
      return true;
    });
  }, [commissions, commissionStatusFilter, commissionResellerFilter]);

  function openCreateReseller() {
    setEditingReseller(null);
    setRName('');
    setREmail('');
    setRPhone('');
    setRCode('');
    setRPercent('15');
    setRStatus('ativo');
    setRPixKey('');
    setRPixHolder('');
    setRNotes('');
    setRPassword('');
    setRResetPwd(false);
    setResellerFormError('');
    setResellerModalOpen(true);
  }

  function openEditReseller(r: Reseller) {
    setEditingReseller(r);
    setRName(r.name);
    setREmail(r.email);
    setRPhone(r.phone);
    setRCode(r.codigo_indicacao);
    setRPercent(String(r.percentual_comissao));
    setRStatus(r.status);
    setRPixKey(r.pix_key);
    setRPixHolder(r.pix_holder_name);
    setRNotes(r.notes);
    setRPassword('');
    setRResetPwd(false);
    setResellerFormError('');
    setResellerModalOpen(true);
  }

  async function handleSaveReseller(e: React.FormEvent) {
    e.preventDefault();
    setSavingReseller(true);
    setResellerFormError('');
    setNotice('');
    try {
      const payload = {
        name: rName.trim(),
        email: rEmail.trim(),
        phone: rPhone.trim(),
        codigo_indicacao: rCode.trim(),
        percentual_comissao: Number(rPercent.replace(',', '.')) || 0,
        status: rStatus,
        pix_key: rPixKey.trim(),
        pix_holder_name: rPixHolder.trim(),
        notes: rNotes.trim(),
        ...(rPassword.trim() ? { password: rPassword.trim() } : {}),
        ...(editingReseller && rResetPwd ? { resetPassword: true } : {}),
      };

      if (editingReseller) {
        const res = await apiFetch<{ reseller: Reseller; generatedPassword?: string }>(
          `/api/master/resellers/${editingReseller.id}`,
          { method: 'PATCH', body: JSON.stringify(payload) }
        );
        setResellerModalOpen(false);
        if (res.generatedPassword) {
          setCredsBanner({
            name: res.reseller.name,
            email: res.reseller.email,
            code: res.reseller.codigo_indicacao,
            password: res.generatedPassword,
          });
        }
        setNotice(`Revendedor "${res.reseller.name}" atualizado.`);
      } else {
        const res = await apiFetch<{ reseller: Reseller; generatedPassword: string }>(
          '/api/master/resellers',
          { method: 'POST', body: JSON.stringify(payload) }
        );
        setResellerModalOpen(false);
        setCredsBanner({
          name: res.reseller.name,
          email: res.reseller.email,
          code: res.reseller.codigo_indicacao,
          password: res.generatedPassword,
        });
        setNotice(`Revendedor "${res.reseller.name}" cadastrado.`);
      }
      await loadData();
    } catch (err) {
      setResellerFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao salvar revendedor.'
      );
    } finally {
      setSavingReseller(false);
    }
  }

  async function handleDeleteReseller(r: Reseller) {
    setError('');
    setNotice('');
    try {
      await apiFetch(`/api/master/resellers/${r.id}`, { method: 'DELETE' });
      setNotice(`Revendedor "${r.name}" removido. As lojas vinculadas foram liberadas.`);
      await loadData();
      onRefreshCompanies();
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao remover revendedor.'
      );
    }
  }

  function openNewCommissionModal(defaultReseller?: Reseller) {
    const chosen = defaultReseller || resellers[0] || null;
    setCResellerId(chosen?.id || '');
    setCPercent(chosen ? String(chosen.percentual_comissao) : '15');
    const linked = chosen
      ? companies.find((c) => c.reseller_id === chosen.id) || companies[0]
      : companies[0];
    setCCompanyId(linked?.id || '');
    setCCompetencia(currentMonthKey());
    setCValorBase('79.90');
    setCObs('');
    setCommFormError('');
    setCommModalOpen(true);
  }

  async function handleCreateCommission(e: React.FormEvent) {
    e.preventDefault();
    setSavingComm(true);
    setCommFormError('');
    try {
      const baseNum = Number(cValorBase.replace(',', '.'));
      const pctNum = cPercent.trim() ? Number(cPercent.replace(',', '.')) : undefined;
      await apiFetch('/api/master/resellers/commissions', {
        method: 'POST',
        body: JSON.stringify({
          reseller_id: cResellerId,
          company_id: cCompanyId,
          competencia: cCompetencia.trim(),
          valor_base: baseNum,
          percentual: pctNum,
          obs: cObs.trim(),
        }),
      });
      setCommModalOpen(false);
      setNotice('Comissão registrada com sucesso.');
      await loadData();
    } catch (err) {
      setCommFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao lançar comissão.'
      );
    } finally {
      setSavingComm(false);
    }
  }

  async function handleMarkPaid(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setSavingPay(true);
    try {
      await apiFetch(`/api/master/resellers/commissions/${payTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'pago',
          paid_at: payDate ? new Date(`${payDate}T12:00:00Z`).toISOString() : new Date().toISOString(),
          obs: payObs.trim(),
        }),
      });
      setPayTarget(null);
      setNotice('Repasse marcado como Pago.');
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao confirmar pagamento.'
      );
    } finally {
      setSavingPay(false);
    }
  }

  async function handleReopenCommission(comm: ResellerCommission) {
    try {
      await apiFetch(`/api/master/resellers/commissions/${comm.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'pendente', obs: comm.obs }),
      });
      setNotice('Comissão retornada para Pendente.');
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao atualizar comissão.'
      );
    }
  }

  async function handleLinkCompany(e: React.FormEvent) {
    e.preventDefault();
    if (!linkResellerTarget || !linkCompanyId) return;
    setSavingLink(true);
    try {
      await apiFetch(`/api/master/companies/${linkCompanyId}`, {
        method: 'PATCH',
        body: JSON.stringify({ reseller_id: linkResellerTarget.id }),
      });
      setLinkResellerTarget(null);
      setLinkCompanyId('');
      setNotice(`Loja vinculada ao revendedor "${linkResellerTarget.name}".`);
      await loadData();
      onRefreshCompanies();
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao vincular loja.'
      );
    } finally {
      setSavingLink(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm font-medium text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-sm font-bold text-emerald-800 dark:text-emerald-200">
          {notice}
        </div>
      )}

      {credsBanner && (
        <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-slate-900 dark:text-emerald-100 space-y-1">
            <div className="font-extrabold flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Credenciais de acesso do revendedor {credsBanner.name}</span>
            </div>
            <div className="text-xs font-medium text-slate-800 dark:text-emerald-200">
              E-mail: <span className="font-mono font-bold">{credsBanner.email}</span> · Código:{' '}
              <span className="font-mono font-bold">{credsBanner.code}</span> · Senha:{' '}
              <span className="font-mono font-bold">{credsBanner.password}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    `Acesso Revendedor Up Vendas\nE-mail: ${credsBanner.email}\nSenha: ${credsBanner.password}\nCódigo: ${credsBanner.code}`
                  );
                  setCopiedPwd(true);
                  setTimeout(() => setCopiedPwd(false), 1800);
                } catch {
                  // Ignore clipboard restrictions
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 cursor-pointer"
            >
              {copiedPwd ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPwd ? 'Copiado!' : 'Copiar'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCredsBanner(null)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Revendedores
          </div>
          <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {summary.total}
          </div>
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
            {summary.active} ativo(s)
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Lojas Vinculadas
          </div>
          <div className="mt-1 font-mono text-2xl font-extrabold text-slate-900 dark:text-slate-100">
            {summary.linkedStores}
          </div>
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
            de {companies.length} no total
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Comissões Pendentes
          </div>
          <div className="mt-1 font-mono text-2xl font-extrabold text-amber-700 dark:text-amber-300">
            {formatBRL(summary.pendingTotal)}
          </div>
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
            Aguardando pagamento PIX
          </div>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
            Comissões Pagas
          </div>
          <div className="mt-1 font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
            {formatBRL(summary.paidTotal)}
          </div>
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
            Repasses concluídos
          </div>
        </div>
      </div>

      {/* Resellers Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Handshake className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Revendedores Parceiros</span>
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Cadastre parceiros, códigos de indicação, percentual de comissão e chave PIX.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={openCreateReseller}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Novo revendedor</span>
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">Revendedor</th>
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4 text-right">%</th>
                <th className="py-3 px-4 text-center">Lojas</th>
                <th className="py-3 px-4">PIX</th>
                <th className="py-3 px-4 text-right">Pendente / Pago</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {loading && resellers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-700 dark:text-slate-300 font-medium">
                    Carregando revendedores...
                  </td>
                </tr>
              ) : resellers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-700 dark:text-slate-300 font-medium">
                    Nenhum revendedor cadastrado ainda.
                  </td>
                </tr>
              ) : (
                resellers.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{r.name}</div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-300">{r.email}</div>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      {r.codigo_indicacao}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                      {r.percentual_comissao.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      {r.active_companies_count ?? 0} / {r.companies_count ?? 0}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {r.pix_key ? (
                        <>
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {r.pix_key}
                          </div>
                          {r.pix_holder_name && <div>{r.pix_holder_name}</div>}
                        </>
                      ) : (
                        <span>Não informada</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs whitespace-nowrap">
                      <div className="font-bold text-amber-700 dark:text-amber-300">
                        {formatBRL(r.pending_commission_total ?? 0)}
                      </div>
                      <div className="font-medium text-emerald-700 dark:text-emerald-300">
                        {formatBRL(r.paid_commission_total ?? 0)}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${STATUS_BADGE[r.status]}`}
                      >
                        {RESELLER_STATUS_LABELS[r.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        {canWrite && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setLinkResellerTarget(r);
                                setLinkCompanyId(companies.find((c) => c.reseller_id !== r.id)?.id || '');
                              }}
                              title="Vincular loja a este revendedor"
                              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openNewCommissionModal(r)}
                              title="Lançar comissão"
                              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            >
                              <Wallet className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditReseller(r)}
                              title="Editar revendedor"
                              className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteReseller(r)}
                            title="Remover revendedor"
                            className="p-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Commissions Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-slate-100">
              Comissões e Repasses
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Controle mensal de valores pendentes e baixas manuais com data e observação.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={commissionStatusFilter}
              onChange={(e) => setCommissionStatusFilter(e.target.value as 'all' | ResellerCommissionStatus)}
              className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-slate-100"
            >
              <option value="all">Todos os status</option>
              <option value="pendente">Pendentes</option>
              <option value="pago">Pagas</option>
            </select>
            <select
              value={commissionResellerFilter}
              onChange={(e) => setCommissionResellerFilter(e.target.value)}
              className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-slate-100"
            >
              <option value="all">Todos os revendedores</option>
              {resellers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            {canWrite && resellers.length > 0 && companies.length > 0 && (
              <button
                type="button"
                onClick={() => openNewCommissionModal()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Lançar comissão</span>
              </button>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">Competência</th>
                <th className="py-3 px-4">Revendedor</th>
                <th className="py-3 px-4">Loja</th>
                <th className="py-3 px-4 text-right">Base</th>
                <th className="py-3 px-4 text-right">%</th>
                <th className="py-3 px-4 text-right">Comissão</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Pagamento / Obs.</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {filteredCommissions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 px-4 text-center text-slate-700 dark:text-slate-300 font-medium">
                    Nenhuma comissão encontrada para os filtros selecionados.
                  </td>
                </tr>
              ) : (
                filteredCommissions.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {c.competencia}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                      {c.reseller_name || '—'}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-300">
                      {c.company_name || '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatBRL(c.valor_base)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {c.percentual.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-extrabold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatBRL(c.valor_comissao)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${
                          c.status === 'pago'
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                            : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {RESELLER_COMMISSION_STATUS_LABELS[c.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {c.paid_at ? <div>Pago em {formatDate(c.paid_at)}</div> : <div>Pendente</div>}
                      {c.obs && <div className="mt-0.5">{c.obs}</div>}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {canWrite && c.status === 'pendente' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPayTarget(c);
                            setPayDate(todayDateInput());
                            setPayObs(c.obs || '');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Marcar Pago</span>
                        </button>
                      )}
                      {canWrite && c.status === 'pago' && (
                        <button
                          type="button"
                          onClick={() => void handleReopenCommission(c)}
                          className="inline-flex items-center px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Reabrir
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create/Edit Reseller Modal */}
      <ModalDialog
        open={resellerModalOpen}
        onClose={() => setResellerModalOpen(false)}
        title={editingReseller ? 'Editar Revendedor' : 'Novo Revendedor'}
        subtitle="Configure acesso, código de indicação, percentual de comissão e dados PIX."
        size="lg"
      >
        <form onSubmit={handleSaveReseller} className="space-y-4">
          {resellerFormError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-800 dark:text-red-200">
              {resellerFormError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Nome *</label>
              <input
                required
                value={rName}
                onChange={(e) => setRName(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">E-mail de Acesso *</label>
              <input
                required
                type="email"
                value={rEmail}
                onChange={(e) => setREmail(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Telefone / WhatsApp</label>
              <input
                value={rPhone}
                onChange={(e) => setRPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                Código de Indicação
              </label>
              <input
                value={rCode}
                onChange={(e) => setRCode(e.target.value.toUpperCase())}
                placeholder="Ex.: JOAO2026 (auto se vazio)"
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                Comissão (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={rPercent}
                onChange={(e) => setRPercent(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Status</label>
              <select
                value={rStatus}
                onChange={(e) => setRStatus(e.target.value as ResellerStatus)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="ativo">Ativo</option>
                <option value="pendente">Pendente</option>
                <option value="bloqueado">Bloqueado</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Chave PIX</label>
              <input
                value={rPixKey}
                onChange={(e) => setRPixKey(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Titular do PIX</label>
              <input
                value={rPixHolder}
                onChange={(e) => setRPixHolder(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                {editingReseller ? 'Nova senha (opcional)' : 'Senha inicial (opcional — gerada automaticamente)'}
              </label>
              <input
                type="text"
                value={rPassword}
                onChange={(e) => setRPassword(e.target.value)}
                placeholder="Mínimo 6 caracteres"
                className="w-full px-3 py-2 text-sm font-mono font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {editingReseller && (
                <label className="mt-2 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rResetPwd}
                    onChange={(e) => setRResetPwd(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>Gerar nova senha aleatória ao salvar</span>
                </label>
              )}
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Observações internas</label>
              <textarea
                rows={2}
                value={rNotes}
                onChange={(e) => setRNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setResellerModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingReseller}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {savingReseller ? 'Salvando...' : editingReseller ? 'Salvar alterações' : 'Cadastrar revendedor'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Commission Modal */}
      <ModalDialog
        open={commModalOpen}
        onClose={() => setCommModalOpen(false)}
        title="Lançar Comissão"
        subtitle="O valor da comissão é calculado automaticamente no servidor."
        size="md"
      >
        <form onSubmit={handleCreateCommission} className="space-y-4">
          {commFormError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-800 dark:text-red-200">
              {commFormError}
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Revendedor *</label>
            <select
              required
              value={cResellerId}
              onChange={(e) => {
                setCResellerId(e.target.value);
                const found = resellers.find((r) => r.id === e.target.value);
                if (found) setCPercent(String(found.percentual_comissao));
              }}
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Selecione...</option>
              {resellers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.percentual_comissao.toFixed(1)}%)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Loja *</label>
            <select
              required
              value={cCompanyId}
              onChange={(e) => setCCompanyId(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Selecione...</option>
              {companies.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.trade_name}
                  {comp.reseller_id === cResellerId ? ' (vinculada)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Competência *</label>
              <input
                required
                placeholder="AAAA-MM"
                value={cCompetencia}
                onChange={(e) => setCCompetencia(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Valor Base (R$) *</label>
              <input
                required
                value={cValorBase}
                onChange={(e) => setCValorBase(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">% Comissão</label>
              <input
                value={cPercent}
                onChange={(e) => setCPercent(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Observação</label>
            <input
              value={cObs}
              onChange={(e) => setCObs(e.target.value)}
              placeholder="Ex.: Mensalidade plano Profissional"
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setCommModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingComm}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {savingComm ? 'Lançando...' : 'Registrar comissão'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Mark Paid Modal */}
      <ModalDialog
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title="Confirmar Repasse Pago"
        subtitle={
          payTarget
            ? `${payTarget.reseller_name || 'Revendedor'} · ${payTarget.competencia} · ${formatBRL(payTarget.valor_comissao)}`
            : ''
        }
        size="sm"
      >
        <form onSubmit={handleMarkPaid} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Data do pagamento</label>
            <input
              type="date"
              required
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Observação / Comprovante</label>
            <textarea
              rows={2}
              value={payObs}
              onChange={(e) => setPayObs(e.target.value)}
              placeholder="Ex.: PIX enviado para chave cadastrada"
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setPayTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingPay}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {savingPay ? 'Confirmando...' : 'Marcar como Pago'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Link Company Modal */}
      <ModalDialog
        open={Boolean(linkResellerTarget)}
        onClose={() => setLinkResellerTarget(null)}
        title="Vincular Loja ao Revendedor"
        subtitle={linkResellerTarget ? `Revendedor: ${linkResellerTarget.name}` : ''}
        size="sm"
      >
        <form onSubmit={handleLinkCompany} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Selecione a loja</label>
            <select
              required
              value={linkCompanyId}
              onChange={(e) => setLinkCompanyId(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Selecione...</option>
              {companies.map((comp) => (
                <option key={comp.id} value={comp.id}>
                  {comp.trade_name}
                  {comp.reseller_name ? ` (atual: ${comp.reseller_name})` : ' (venda direta)'}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setLinkResellerTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingLink || !linkCompanyId}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {savingLink ? 'Vinculando...' : 'Vincular loja'}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
