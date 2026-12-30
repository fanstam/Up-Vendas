import { AlertTriangle, Check, Copy, Edit3, KeyRound, Plus, Sparkles, Trash2 } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatDateTime } from '../../lib/api';
import { getLimitStatus, isUnlimitedLimit } from '../../lib/planLimits';
import type {
  Company,
  CompanyUser,
  PlanLimitResource,
  PlanUsageSummary,
  UserPermissions,
  UserRole,
} from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';
import { EmptyState } from './EmptyState';

interface EmployeesViewProps {
  company: Company;
  currentUser: CompanyUser;
  planUsage?: PlanUsageSummary | null;
  onRefreshPlanUsage?: () => void;
  onOpenUpgrade?: (reason: PlanLimitResource, mode: 'near' | 'reached') => void;
}

const PERM_LABELS: Record<keyof UserPermissions, string> = {
  pos: 'Frente de Caixa (PDV)',
  products: 'Produtos e Serviços',
  inventory: 'Controle de Estoque',
  customers: 'Clientes',
  suppliers: 'Fornecedores',
  employees: 'Funcionários',
  cash_register: 'Caixa Financeiro',
  reports: 'Relatórios e Cancelamentos',
  settings: 'Personalização',
};

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'Proprietário',
  manager: 'Gerente',
  cashier: 'Operador de Caixa',
  stockist: 'Estoquista',
};

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  company,
  currentUser,
  planUsage,
  onRefreshPlanUsage,
  onOpenUpgrade,
}) => {
  const [employees, setEmployees] = useState<CompanyUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CompanyUser | null>(null);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('cashier');
  const [perms, setPerms] = useState<UserPermissions>({
    pos: true,
    products: false,
    inventory: false,
    customers: true,
    suppliers: false,
    employees: false,
    cash_register: true,
    reports: false,
    settings: false,
  });
  const [saving, setSaving] = useState(false);

  const [generatedCred, setGeneratedCred] = useState<{ username: string; password: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      setEmployees(await apiFetch<CompanyUser[]>('/api/company/employees'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar funcionários.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const usersLimitStatus = getLimitStatus(
    Math.max(employees.length, planUsage?.users_used ?? 0),
    planUsage?.max_users ?? company.max_users
  );

  function openNew() {
    if (usersLimitStatus.isReached && onOpenUpgrade) {
      onOpenUpgrade('users', 'reached');
      return;
    }
    setEditing(null);
    setName('');
    setUsername('');
    setPassword('');
    setRole('cashier');
    setPerms({
      pos: true,
      products: false,
      inventory: false,
      customers: true,
      suppliers: false,
      employees: false,
      cash_register: true,
      reports: false,
      settings: false,
    });
    setModalOpen(true);
  }

  function openEdit(u: CompanyUser) {
    setEditing(u);
    setName(u.name);
    setUsername(u.username);
    setPassword('');
    setRole(u.role);
    setPerms({ ...u.permissions });
    setModalOpen(true);
  }

  function applyRoleDefaults(newRole: UserRole) {
    setRole(newRole);
    if (newRole === 'owner' || newRole === 'manager') {
      setPerms({
        pos: true,
        products: true,
        inventory: true,
        customers: true,
        suppliers: true,
        employees: newRole === 'owner',
        cash_register: true,
        reports: true,
        settings: newRole === 'owner',
      });
    } else if (newRole === 'stockist') {
      setPerms({
        pos: false,
        products: true,
        inventory: true,
        customers: false,
        suppliers: true,
        employees: false,
        cash_register: false,
        reports: false,
        settings: false,
      });
    } else {
      setPerms({
        pos: true,
        products: false,
        inventory: false,
        customers: true,
        suppliers: false,
        employees: false,
        cash_register: true,
        reports: false,
        settings: false,
      });
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        const res = await apiFetch<{ user: CompanyUser; generatedPassword?: string }>(
          `/api/company/employees/${editing.id}`,
          {
            method: 'PATCH',
            body: JSON.stringify({
              name,
              role,
              permissions: perms,
              ...(password ? { password } : {}),
            }),
          }
        );
        setModalOpen(false);
        if (res.generatedPassword) {
          setGeneratedCred({ username: res.user.username, password: res.generatedPassword });
        }
      } else {
        const res = await apiFetch<{ user: CompanyUser; generatedPassword: string }>('/api/company/employees', {
          method: 'POST',
          body: JSON.stringify({
            name,
            username,
            password: password || undefined,
            role,
            permissions: perms,
          }),
        });
        setModalOpen(false);
        setGeneratedCred({ username: res.user.username, password: res.generatedPassword });
      }
      await loadData();
      onRefreshPlanUsage?.();
    } catch (err) {
      if (err instanceof ApiError && err.data?.code === 'PLAN_LIMIT_REACHED' && onOpenUpgrade) {
        setModalOpen(false);
        onRefreshPlanUsage?.();
        onOpenUpgrade('users', 'reached');
        return;
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar funcionário.');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetPassword(u: CompanyUser) {
    const res = await apiFetch<{ user: CompanyUser; generatedPassword?: string }>(`/api/company/employees/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ resetPassword: true }),
    });
    if (res.generatedPassword) {
      setGeneratedCred({ username: u.username, password: res.generatedPassword });
    }
  }

  async function handleToggleActive(u: CompanyUser) {
    await apiFetch(`/api/company/employees/${u.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ active: !u.active }),
    });
    await loadData();
  }

  async function handleDelete(u: CompanyUser) {
    try {
      await apiFetch(`/api/company/employees/${u.id}`, { method: 'DELETE' });
      await loadData();
      onRefreshPlanUsage?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover funcionário.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
            Funcionários e Permissões
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 tabular-nums">
            {employees.length} de{' '}
            {isUnlimitedLimit(company.max_users)
              ? 'ilimitados usuários'
              : `${company.max_users} ${company.max_users === 1 ? 'usuário disponível' : 'usuários disponíveis'}`}{' '}
            no plano {company.plan_name}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          style={{ backgroundColor: company.theme_color }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Funcionário</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-medium text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {!loading && (usersLimitStatus.isNear || usersLimitStatus.isReached) && (
        <div
          className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            usersLimitStatus.isReached
              ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-950 dark:text-red-100'
              : 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-100'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <div>
              <span className="font-bold">
                {usersLimitStatus.isReached
                  ? 'Limite de usuários do plano atingido'
                  : 'Sua equipe está perto do limite do plano'}
              </span>{' '}
              <span className="font-medium">
                ({usersLimitStatus.used} de {usersLimitStatus.max}{' '}
                {usersLimitStatus.max === 1 ? 'usuário' : 'usuários'} ativos).{' '}
                {usersLimitStatus.isReached
                  ? 'Faça upgrade para cadastrar mais operadores e gerentes.'
                  : 'Adicione mais acessos antes de expandir sua equipe.'}
              </span>
            </div>
          </div>
          {onOpenUpgrade && (
            <button
              type="button"
              onClick={() => onOpenUpgrade('users', usersLimitStatus.isReached ? 'reached' : 'near')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap self-start sm:self-center cursor-pointer shadow-xs"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Fazer upgrade</span>
            </button>
          )}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800/60 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                <th className="py-3 px-5">Nome / Login</th>
                <th className="py-3 px-4">Função</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Último Acesso</th>
                <th className="py-3 px-5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80 text-sm">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="py-3 px-5">
                      <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-700 mb-1.5" />
                      <div className="h-3 w-20 rounded bg-slate-200/70 dark:bg-slate-800" />
                    </td>
                    <td className="py-3 px-4"><div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-16 rounded bg-slate-200 dark:bg-slate-700" /></td>
                    <td className="py-3 px-4"><div className="h-4 w-28 rounded bg-slate-200/70 dark:bg-slate-800" /></td>
                    <td className="py-3 px-5 text-right"><div className="h-7 w-24 ml-auto rounded bg-slate-200 dark:bg-slate-700" /></td>
                  </tr>
                ))
              ) : employees.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-0">
                    <EmptyState
                      compact
                      icon={Plus}
                      title="Nenhum usuário cadastrado"
                      description="Adicione operadores de caixa, gerentes ou estoquistas com permissões específicas para sua loja."
                      actionLabel="Novo Funcionário"
                      onAction={openNew}
                      accentColor={company.theme_color}
                    />
                  </td>
                </tr>
              ) : (
                employees.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{u.name}</div>
                      <div className="text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                        @{u.username}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300">
                      {ROLE_LABELS[u.role]}
                    </td>
                    <td className="py-3 px-4 text-xs sm:text-sm font-bold">
                      <span className={u.active ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                        {u.active ? 'Ativo' : 'Desativado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono font-medium text-slate-700 dark:text-slate-300">
                      {formatDateTime(u.last_login_at)}
                    </td>
                    <td className="py-3 px-5 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        title="Editar permissões"
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetPassword(u)}
                        title="Gerar nova senha"
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      {u.id !== currentUser.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 cursor-pointer"
                          >
                            {u.active ? 'Desativar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(u)}
                            className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ModalDialog
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        disableClose={saving}
        size="lg"
        title={editing ? `Editar ${editing.name}` : 'Novo Funcionário'}
        subtitle="Defina login, função e permissões de acesso aos módulos."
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
              form="employee-form"
              disabled={saving}
              style={{ backgroundColor: company.theme_color }}
              className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Salvando...' : 'Salvar'}
            </button>
          </>
        }
      >
        <form id="employee-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Nome Completo *
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Função</label>
              <select
                value={role}
                onChange={(e) => applyRoleDefaults(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                <option value="cashier">Operador de Caixa</option>
                <option value="stockist">Estoquista</option>
                <option value="manager">Gerente</option>
                <option value="owner">Proprietário / Admin</option>
              </select>
            </div>
            {!editing && (
              <div>
                <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                  Usuário de Login *
                </label>
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ex: maria.caixa"
                  className="w-full px-3 py-2 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                {editing ? 'Nova Senha (opcional)' : 'Senha (auto se vazia)'}
              </label>
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-2">Permissões de Acesso</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(Object.keys(PERM_LABELS) as Array<keyof UserPermissions>).map((key) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-xs font-semibold text-[#0F172A] dark:text-slate-200 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={perms[key]}
                    onChange={(e) => setPerms({ ...perms, [key]: e.target.checked })}
                    className="accent-emerald-600"
                  />
                  <span>{PERM_LABELS[key]}</span>
                </label>
              ))}
            </div>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(generatedCred)}
        onClose={() => setGeneratedCred(null)}
        size="sm"
        title="Acesso do Funcionário"
        subtitle="Compartilhe estas credenciais com segurança."
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                if (!generatedCred) return;
                navigator.clipboard.writeText(`Usuário: ${generatedCred.username}\nSenha: ${generatedCred.password}`);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>
            <button
              type="button"
              onClick={() => setGeneratedCred(null)}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              Fechar
            </button>
          </>
        }
      >
        {generatedCred && (
          <div className="p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-sm text-[#0F172A] dark:text-slate-100 space-y-1">
            <div>Usuário: <strong>{generatedCred.username}</strong></div>
            <div>Senha: <strong>{generatedCred.password}</strong></div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
