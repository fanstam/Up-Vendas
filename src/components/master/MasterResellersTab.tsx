import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Edit3,
  Handshake,
  KeyRound,
  Link2,
  Package,
  Plus,
  RefreshCw,
  Store,
  Trash2,
  Wallet,
} from 'lucide-react';
import { apiFetch, ApiError, formatBRL, formatDate, formatDateTime } from '../../lib/api';
import {
  type Company,
  RESELLER_BILLING_MODE_LABELS,
  RESELLER_COMMISSION_STATUS_LABELS,
  RESELLER_CREDIT_TX_TYPE_LABELS,
  RESELLER_STATUS_LABELS,
  type Reseller,
  type ResellerBillingMode,
  type ResellerCommission,
  type ResellerCommissionStatus,
  type ResellerCreditPackage,
  type ResellerCreditTransaction,
  type ResellerCreditTxType,
  type ResellerStatus,
  SEGMENT_LABELS,
  resolveResellerCreditPlan,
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

const BILLING_MODE_BADGE: Record<ResellerBillingMode, string> = {
  commission:
    'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  credits:
    'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
};

const TX_TYPE_BADGE: Record<ResellerCreditTxType, string> = {
  recarga:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  consumo:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  ajuste:
    'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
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
  const [packages, setPackages] = useState<ResellerCreditPackage[]>([]);
  const [creditTxs, setCreditTxs] = useState<ResellerCreditTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [commissionStatusFilter, setCommissionStatusFilter] = useState<'all' | ResellerCommissionStatus>('all');
  const [commissionResellerFilter, setCommissionResellerFilter] = useState('all');

  const [txTypeFilter, setTxTypeFilter] = useState<'all' | ResellerCreditTxType>('all');
  const [txResellerFilter, setTxResellerFilter] = useState('all');

  // Reseller Modal
  const [resellerModalOpen, setResellerModalOpen] = useState(false);
  const [editingReseller, setEditingReseller] = useState<Reseller | null>(null);
  const [rName, setRName] = useState('');
  const [rEmail, setREmail] = useState('');
  const [rPhone, setRPhone] = useState('');
  const [rCode, setRCode] = useState('');
  const [rPercent, setRPercent] = useState('15');
  const [rBillingMode, setRBillingMode] = useState<ResellerBillingMode>('commission');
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

  // Credit Package Modal
  const [pkgModalOpen, setPkgModalOpen] = useState(false);
  const [editingPkg, setEditingPkg] = useState<ResellerCreditPackage | null>(null);
  const [pkgName, setPkgName] = useState('');
  const [pkgCredits, setPkgCredits] = useState('20');
  const [pkgPrice, setPkgPrice] = useState('9.90');
  const [pkgActive, setPkgActive] = useState(true);
  const [pkgSortOrder, setPkgSortOrder] = useState('10');
  const [savingPkg, setSavingPkg] = useState(false);
  const [pkgFormError, setPkgFormError] = useState('');

  // Recharge / Manual Adjustment Modal
  const [rechargeTarget, setRechargeTarget] = useState<Reseller | null>(null);
  const [rechargeMode, setRechargeMode] = useState<'package' | 'manual'>('package');
  const [selectedPkgId, setSelectedPkgId] = useState('');
  const [manualType, setManualType] = useState<'recarga' | 'ajuste'>('recarga');
  const [manualAmount, setManualAmount] = useState('20');
  const [rechargeAmountPaid, setRechargeAmountPaid] = useState('');
  const [rechargeDesc, setRechargeDesc] = useState('');
  const [savingRecharge, setSavingRecharge] = useState(false);
  const [rechargeError, setRechargeError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [resList, commList, pkgList, txList] = await Promise.all([
        apiFetch<Reseller[]>('/api/master/resellers'),
        apiFetch<ResellerCommission[]>('/api/master/resellers/commissions'),
        apiFetch<ResellerCreditPackage[]>('/api/master/resellers/packages'),
        apiFetch<ResellerCreditTransaction[]>('/api/master/resellers/credit-transactions'),
      ]);
      const safeRes = Array.isArray(resList) ? resList : [];
      const safeComm = Array.isArray(commList) ? commList : [];
      const safePkg = Array.isArray(pkgList) ? pkgList : [];
      const safeTx = Array.isArray(txList) ? txList : [];
      setResellers(safeRes);
      setCommissions(safeComm);
      setPackages(safePkg);
      setCreditTxs(safeTx);
      onResellersChanged(safeRes);
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : 'Erro ao carregar revendedores, pacotes e movimentações.'
      );
    } finally {
      setLoading(false);
    }
  }, [onResellersChanged]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activePackages = useMemo(() => packages.filter((p) => p.active), [packages]);

  const summary = useMemo(() => {
    const active = resellers.filter((r) => r.status === 'ativo').length;
    const totalCredits = resellers.reduce((acc, r) => acc + (r.credit_balance ?? 0), 0);
    const linkedStores = companies.filter((c) => Boolean(c.reseller_id)).length;
    const pendingTotal = commissions
      .filter((c) => c.status === 'pendente')
      .reduce((acc, c) => acc + c.valor_comissao, 0);
    const paidTotal = commissions
      .filter((c) => c.status === 'pago')
      .reduce((acc, c) => acc + c.valor_comissao, 0);
    return { total: resellers.length, active, totalCredits, linkedStores, pendingTotal, paidTotal };
  }, [resellers, companies, commissions]);

  const filteredCommissions = useMemo(() => {
    return commissions.filter((c) => {
      if (commissionStatusFilter !== 'all' && c.status !== commissionStatusFilter) return false;
      if (commissionResellerFilter !== 'all' && c.reseller_id !== commissionResellerFilter) return false;
      return true;
    });
  }, [commissions, commissionStatusFilter, commissionResellerFilter]);

  const filteredCreditTxs = useMemo(() => {
    return creditTxs.filter((tx) => {
      if (txTypeFilter !== 'all' && tx.type !== txTypeFilter) return false;
      if (txResellerFilter !== 'all' && tx.reseller_id !== txResellerFilter) return false;
      return true;
    });
  }, [creditTxs, txTypeFilter, txResellerFilter]);

  const linkedCompanies = useMemo(() => {
    return companies
      .filter((c) => Boolean(c.reseller_id))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  }, [companies]);

  function openCreateReseller() {
    setEditingReseller(null);
    setRName('');
    setREmail('');
    setRPhone('');
    setRCode('');
    setRPercent('15');
    setRBillingMode('credits');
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
    setRBillingMode(r.billing_mode || 'commission');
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
        billing_mode: rBillingMode,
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

  function openRechargeModal(r: Reseller) {
    const firstActive = activePackages[0];
    setRechargeTarget(r);
    setRechargeMode(firstActive ? 'package' : 'manual');
    setSelectedPkgId(firstActive?.id || '');
    setManualType('recarga');
    setManualAmount('20');
    setRechargeAmountPaid(firstActive ? firstActive.price_brl.toFixed(2) : '');
    setRechargeDesc('');
    setRechargeError('');
  }

  async function handleSubmitRecharge(e: React.FormEvent) {
    e.preventDefault();
    if (!rechargeTarget) return;
    setSavingRecharge(true);
    setRechargeError('');
    setNotice('');
    try {
      const paidVal = rechargeAmountPaid.trim()
        ? Number(rechargeAmountPaid.replace(',', '.'))
        : undefined;
      const body =
        rechargeMode === 'package'
          ? {
              package_id: selectedPkgId,
              ...(paidVal !== undefined && Number.isFinite(paidVal) ? { amount_paid: paidVal } : {}),
              description: rechargeDesc.trim(),
            }
          : {
              type: manualType,
              amount: Number(manualAmount),
              ...(paidVal !== undefined && Number.isFinite(paidVal) ? { amount_paid: paidVal } : {}),
              description: rechargeDesc.trim(),
            };

      const res = await apiFetch<{ reseller: Reseller; transaction: ResellerCreditTransaction }>(
        `/api/master/resellers/${rechargeTarget.id}/credits/recharge`,
        { method: 'POST', body: JSON.stringify(body) }
      );

      setRechargeTarget(null);
      setNotice(
        `Movimentação aplicada para "${res.reseller.name}": ${res.transaction.amount > 0 ? `+${res.transaction.amount}` : res.transaction.amount} créditos. Novo saldo: ${res.reseller.credit_balance}.`
      );
      await loadData();
    } catch (err) {
      setRechargeError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao movimentar créditos.'
      );
    } finally {
      setSavingRecharge(false);
    }
  }

  function openCreatePackage() {
    setEditingPkg(null);
    setPkgName('');
    setPkgCredits('20');
    setPkgPrice('9.90');
    setPkgActive(true);
    setPkgSortOrder(String(packages.length + 1));
    setPkgFormError('');
    setPkgModalOpen(true);
  }

  function openEditPackage(pkg: ResellerCreditPackage) {
    setEditingPkg(pkg);
    setPkgName(pkg.name);
    setPkgCredits(String(pkg.credits));
    setPkgPrice(pkg.price_brl.toFixed(2));
    setPkgActive(pkg.active);
    setPkgSortOrder(String(pkg.sort_order));
    setPkgFormError('');
    setPkgModalOpen(true);
  }

  async function handleSavePackage(e: React.FormEvent) {
    e.preventDefault();
    setSavingPkg(true);
    setPkgFormError('');
    setNotice('');
    try {
      const payload = {
        name: pkgName.trim(),
        credits: Number(pkgCredits),
        price_brl: Number(pkgPrice.replace(',', '.')),
        active: pkgActive,
        sort_order: Number(pkgSortOrder) || 0,
      };
      if (editingPkg) {
        const updated = await apiFetch<ResellerCreditPackage>(
          `/api/master/resellers/packages/${editingPkg.id}`,
          { method: 'PATCH', body: JSON.stringify(payload) }
        );
        setNotice(`Pacote "${updated.name}" atualizado.`);
      } else {
        const created = await apiFetch<ResellerCreditPackage>('/api/master/resellers/packages', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(`Pacote "${created.name}" criado.`);
      }
      setPkgModalOpen(false);
      await loadData();
    } catch (err) {
      setPkgFormError(
        err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao salvar pacote.'
      );
    } finally {
      setSavingPkg(false);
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
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        {loading && resellers.length === 0 ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-xs animate-pulse"
            >
              <div className="h-3 w-24 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="mt-2.5 h-7 w-16 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="mt-2 h-3 w-20 bg-slate-100 dark:bg-slate-800 rounded" />
            </div>
          ))
        ) : (
          <>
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
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800/80 shadow-xs">
              <div className="text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                Créditos em Carteira
              </div>
              <div className="mt-1 font-mono text-2xl font-extrabold text-teal-800 dark:text-teal-300">
                {summary.totalCredits}
              </div>
              <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
                {activePackages.length} pacote(s) ativo(s)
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
          </>
        )}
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
              Defina o modelo (comissão ou créditos pré-pagos), recarregue créditos e gerencie a carteira.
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
        <div className="sm:hidden px-4 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
          Arraste a tabela para o lado →
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">Revendedor</th>
                <th className="py-3 px-4">Modelo</th>
                <th className="py-3 px-4 text-right">Saldo Créditos</th>
                <th className="py-3 px-4 text-right">% Com.</th>
                <th className="py-3 px-4 text-center">Lojas</th>
                <th className="py-3 px-4 text-right">Pendente / Pago</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {loading && resellers.length === 0 ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={8} className="py-3.5 px-4">
                      <div className="h-4 w-full bg-slate-200 dark:bg-slate-700/70 rounded" />
                    </td>
                  </tr>
                ))
              ) : resellers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 px-4 text-center text-slate-700 dark:text-slate-300 font-medium">
                    Nenhum revendedor cadastrado ainda. Use &quot;Novo revendedor&quot; para cadastrar parceiros comerciais.
                  </td>
                </tr>
              ) : (
                resellers.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{r.name}</div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                        {r.email} · <span className="font-mono font-bold">{r.codigo_indicacao}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${BILLING_MODE_BADGE[r.billing_mode || 'commission']}`}
                      >
                        {RESELLER_BILLING_MODE_LABELS[r.billing_mode || 'commission']}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-extrabold text-teal-800 dark:text-teal-300 whitespace-nowrap">
                      {r.credit_balance ?? 0} cr
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                      {r.percentual_comissao.toFixed(1)}%
                    </td>
                    <td className="py-3 px-4 text-center font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      {r.active_companies_count ?? 0} / {r.companies_count ?? 0}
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
                              onClick={() => openRechargeModal(r)}
                              title="Recarregar ou ajustar créditos"
                              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                            >
                              <Coins className="w-3.5 h-3.5" />
                              <span className="hidden xl:inline">Recarga</span>
                            </button>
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

      {/* Linked Stores & Origin Tracking Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Store className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>Lojas Vinculadas e Origem</span>
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Rastreie quais estabelecimentos foram cadastrados pelo próprio revendedor ou vinculados pelo painel Master.
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-slate-700 dark:text-slate-300">
            {linkedCompanies.length} loja{linkedCompanies.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="sm:hidden px-4 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-700/80">
          Arraste a tabela para o lado →
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-100 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">Loja</th>
                <th className="py-3 px-4">Revendedor</th>
                <th className="py-3 px-4">Origem</th>
                <th className="py-3 px-4">Plano</th>
                <th className="py-3 px-4">Assinatura</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {loading && linkedCompanies.length === 0 ? (
                Array.from({ length: 2 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={5} className="py-3.5 px-4">
                      <div className="h-4 w-full bg-slate-200 dark:bg-slate-700/70 rounded" />
                    </td>
                  </tr>
                ))
              ) : linkedCompanies.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center font-medium text-slate-700 dark:text-slate-300">
                    Nenhuma loja vinculada a revendedores ainda. Vincule uma loja pela coluna Ações acima.
                  </td>
                </tr>
              ) : (
                linkedCompanies.map((comp) => {
                  const createdByReseller = Boolean(comp.created_by_reseller_id);
                  const hasCreditPlan = Boolean(comp.credit_plan);
                  const planDef = hasCreditPlan ? resolveResellerCreditPlan(comp.credit_plan) : null;
                  const planDisplayLabel = comp.plan_name
                    ? planDef
                      ? `${comp.plan_name} (${planDef.credit_cost} cr)`
                      : comp.plan_name
                    : planDef
                      ? `${planDef.label} (${planDef.credit_cost} cr)`
                      : 'Sem plano definido';
                  const subLabel =
                    comp.subscription_status === 'active'
                      ? 'Ativa'
                      : comp.subscription_status === 'pending'
                        ? 'Pendente'
                        : comp.subscription_status === 'trial'
                          ? 'Teste'
                          : comp.subscription_status === 'past_due'
                            ? 'Em atraso'
                            : comp.subscription_status === 'cancelled'
                              ? 'Cancelada'
                              : comp.subscription_status || 'Pendente';
                  return (
                    <tr key={comp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-bold text-slate-900 dark:text-slate-100">{comp.trade_name}</div>
                        <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          {SEGMENT_LABELS[comp.segment] || comp.segment}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                        {comp.reseller_name || resellers.find((r) => r.id === comp.reseller_id)?.name || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border ${
                            createdByReseller
                              ? 'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800'
                              : 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {createdByReseller ? 'Cadastrada pelo revendedor' : 'Vinculada pelo Master'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs font-bold text-slate-900 dark:text-slate-100">
                        {planDisplayLabel}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                        <span className="font-bold text-slate-900 dark:text-slate-100">{subLabel}</span>
                        {comp.subscription_expires_at ? ` · até ${formatDate(comp.subscription_expires_at)}` : ''}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Credit Packages Config Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Package className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>Pacotes de Recarga de Créditos</span>
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Planos de referência: Essencial (1 cr / 30d), Pro (2 cr / 30d) e Completo (3 cr / 30d).
            </p>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={openCreatePackage}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Novo pacote</span>
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">Pacote</th>
                <th className="py-3 px-4 text-right">Créditos</th>
                <th className="py-3 px-4 text-right">Valor (R$)</th>
                <th className="py-3 px-4 text-right">Custo Unitário</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {packages.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-4 text-center text-slate-700 dark:text-slate-300 font-medium">
                    Nenhum pacote de créditos cadastrado.
                  </td>
                </tr>
              ) : (
                packages.map((pkg) => {
                  const unitPrice = pkg.credits > 0 ? pkg.price_brl / pkg.credits : 0;
                  return (
                    <tr key={pkg.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                        {pkg.name}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-extrabold text-teal-800 dark:text-teal-300">
                        {pkg.credits}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 dark:text-slate-100">
                        {formatBRL(pkg.price_brl)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300">
                        {formatBRL(unitPrice)} / cr
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${
                            pkg.active
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {pkg.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => openEditPackage(pkg)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Editar</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Credit Transactions Ledger */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Coins className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <span>Extrato de Créditos</span>
            </h2>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mt-0.5">
              Todas as recargas, consumos de renovação e ajustes manuais dos revendedores.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={txTypeFilter}
              onChange={(e) => setTxTypeFilter(e.target.value as 'all' | ResellerCreditTxType)}
              className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-slate-100"
            >
              <option value="all">Todos os tipos</option>
              <option value="recarga">Recarga</option>
              <option value="consumo">Consumo</option>
              <option value="ajuste">Ajuste</option>
            </select>
            <select
              value={txResellerFilter}
              onChange={(e) => setTxResellerFilter(e.target.value)}
              className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-slate-100"
            >
              <option value="all">Todos os revendedores</option>
              {resellers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-4">Data</th>
                <th className="py-3 px-4">Revendedor</th>
                <th className="py-3 px-4">Tipo</th>
                <th className="py-3 px-4">Pacote / Loja</th>
                <th className="py-3 px-4 text-right">Créditos</th>
                <th className="py-3 px-4 text-right">Valor Pago</th>
                <th className="py-3 px-4">Descrição</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {filteredCreditTxs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-slate-700 dark:text-slate-300 font-medium">
                    Nenhuma movimentação de créditos encontrada.
                  </td>
                </tr>
              ) : (
                filteredCreditTxs.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatDateTime(tx.created_at)}
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-slate-100">
                      {tx.reseller_name || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold border ${TX_TYPE_BADGE[tx.type]}`}
                      >
                        {RESELLER_CREDIT_TX_TYPE_LABELS[tx.type]}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-700 dark:text-slate-300">
                      {tx.company_name || tx.package_name || '—'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-extrabold whitespace-nowrap ${
                        tx.amount >= 0
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {tx.amount_paid !== null ? formatBRL(tx.amount_paid) : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300">
                      {tx.description || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Commissions Table (V1 preserved) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-slate-900 dark:text-slate-100">
              Comissões e Repasses (V1)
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
        subtitle="Configure acesso, modelo de cobrança (comissão ou créditos), percentual e dados PIX."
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
                Modelo de Cobrança
              </label>
              <select
                value={rBillingMode}
                onChange={(e) => setRBillingMode(e.target.value as ResellerBillingMode)}
                className="w-full px-3 py-2 text-sm font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="commission">Comissão (V1)</option>
                <option value="credits">Créditos Pré-pagos</option>
              </select>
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
            <div className="sm:col-span-2">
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

      {/* Recharge / Manual Credit Adjustment Modal */}
      <ModalDialog
        open={Boolean(rechargeTarget)}
        onClose={() => {
          if (!savingRecharge) setRechargeTarget(null);
        }}
        title="Recarga / Ajuste de Créditos"
        subtitle={
          rechargeTarget
            ? `${rechargeTarget.name} · Saldo atual: ${rechargeTarget.credit_balance ?? 0} crédito(s)`
            : ''
        }
        size="md"
      >
        <form onSubmit={handleSubmitRecharge} className="space-y-4">
          {rechargeError && (
            <div
              role="alert"
              className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-800 dark:text-red-200"
            >
              {rechargeError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setRechargeMode('package');
                const pkg = activePackages.find((p) => p.id === selectedPkgId) || activePackages[0];
                if (pkg) {
                  setSelectedPkgId(pkg.id);
                  setRechargeAmountPaid(pkg.price_brl.toFixed(2));
                }
              }}
              className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                rechargeMode === 'package'
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              Aplicar pacote
            </button>
            <button
              type="button"
              onClick={() => setRechargeMode('manual')}
              className={`py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                rechargeMode === 'manual'
                  ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-xs'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              Recarga / Ajuste manual
            </button>
          </div>

          {rechargeMode === 'package' ? (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  Pacote de créditos *
                </label>
                {activePackages.length === 0 ? (
                  <p className="text-xs font-medium text-amber-800 dark:text-amber-200">
                    Nenhum pacote ativo. Use o modo manual ou ative um pacote acima.
                  </p>
                ) : (
                  <select
                    required
                    value={selectedPkgId}
                    onChange={(e) => {
                      setSelectedPkgId(e.target.value);
                      const found = activePackages.find((p) => p.id === e.target.value);
                      if (found) setRechargeAmountPaid(found.price_brl.toFixed(2));
                    }}
                    className="w-full px-3 py-2 text-sm font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {activePackages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        {pkg.name} — {pkg.credits} créditos ({formatBRL(pkg.price_brl)})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  Valor pago (R$) — opcional
                </label>
                <input
                  value={rechargeAmountPaid}
                  onChange={(e) => setRechargeAmountPaid(e.target.value)}
                  placeholder="Usa o preço do pacote se vazio"
                  className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Tipo</label>
                <select
                  value={manualType}
                  onChange={(e) => setManualType(e.target.value as 'recarga' | 'ajuste')}
                  className="w-full px-3 py-2 text-sm font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="recarga">Recarga avulsa</option>
                  <option value="ajuste">Ajuste manual (+/-)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  Créditos (inteiro) *
                </label>
                <input
                  required
                  type="number"
                  step="1"
                  value={manualAmount}
                  onChange={(e) => setManualAmount(e.target.value)}
                  placeholder="Ex.: 20 ou -5"
                  className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  Valor pago (R$) — opcional
                </label>
                <input
                  value={rechargeAmountPaid}
                  onChange={(e) => setRechargeAmountPaid(e.target.value)}
                  placeholder="Ex.: 19.90"
                  className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
              Descrição / Observação
            </label>
            <input
              value={rechargeDesc}
              onChange={(e) => setRechargeDesc(e.target.value)}
              placeholder="Ex.: Comprovante PIX #1234 ou bonificação"
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              disabled={savingRecharge}
              onClick={() => setRechargeTarget(null)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingRecharge || (rechargeMode === 'package' && activePackages.length === 0)}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {savingRecharge ? 'Aplicando...' : 'Confirmar movimentação'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Edit/Create Credit Package Modal */}
      <ModalDialog
        open={pkgModalOpen}
        onClose={() => {
          if (!savingPkg) setPkgModalOpen(false);
        }}
        title={editingPkg ? 'Editar Pacote de Créditos' : 'Novo Pacote de Créditos'}
        subtitle="Configure nome, quantidade de créditos, valor em R$ e disponibilidade."
        size="sm"
      >
        <form onSubmit={handleSavePackage} className="space-y-4">
          {pkgFormError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-800 dark:text-red-200">
              {pkgFormError}
            </div>
          )}
          <div>
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Nome do pacote *</label>
            <input
              required
              value={pkgName}
              onChange={(e) => setPkgName(e.target.value)}
              placeholder="Ex.: Pacote Parceiro"
              className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Créditos *</label>
              <input
                required
                type="number"
                min="1"
                step="1"
                value={pkgCredits}
                onChange={(e) => setPkgCredits(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Valor (R$) *</label>
              <input
                required
                value={pkgPrice}
                onChange={(e) => setPkgPrice(e.target.value)}
                placeholder="21.90"
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">Ordem</label>
              <input
                type="number"
                step="1"
                value={pkgSortOrder}
                onChange={(e) => setPkgSortOrder(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <label className="inline-flex items-center gap-2 pb-2 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={pkgActive}
                onChange={(e) => setPkgActive(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Pacote ativo</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-700/80">
            <button
              type="button"
              onClick={() => setPkgModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingPkg}
              className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {savingPkg ? 'Salvando...' : editingPkg ? 'Salvar pacote' : 'Criar pacote'}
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
