import { Check, Copy, Edit3, KeyRound, Plus, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { ApiError, apiFetch, formatDateTime } from '../../lib/api';
import type { Company, CompanyUser, UserPermissions, UserRole } from '../../types/pos';

interface EmployeesViewProps {
  company: Company;
  currentUser: CompanyUser;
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

export const EmployeesView: React.FC<EmployeesViewProps> = ({ company, currentUser }) => {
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

  function openNew() {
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
    } catch (err) {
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
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao remover funcionário.');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Funcionários e Permissões</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {employees.length} de {company.max_users} usuários disponíveis no plano {company.plan_name}
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          style={{ backgroundColor: company.theme_color }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer self-start"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Funcionário</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="py-3 px-5 font-medium">Nome / Login</th>
                <th className="py-3 px-4 font-medium">Função</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Último Acesso</th>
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
              ) : (
                employees.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-5">
                      <div className="font-semibold">{u.name}</div>
                      <div className="text-xs font-mono text-slate-500">@{u.username}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">{ROLE_LABELS[u.role]}</td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span className={u.active ? 'text-emerald-600' : 'text-red-600'}>
                        {u.active ? 'Ativo' : 'Desativado'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-slate-500">{formatDateTime(u.last_login_at)}</td>
                    <td className="py-3 px-5 text-right space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        title="Editar permissões"
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResetPassword(u)}
                        title="Gerar nova senha"
                        className="p-1.5 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                      </button>
                      {u.id !== currentUser.id && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                          >
                            {u.active ? 'Desativar' : 'Ativar'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(u)}
                            className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 cursor-pointer"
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

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="font-display text-lg font-bold">
                {editing ? `Editar ${editing.name}` : 'Novo Funcionário'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Nome Completo *</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Função</label>
                  <select
                    value={role}
                    onChange={(e) => applyRoleDefaults(e.target.value as UserRole)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    <option value="cashier">Operador de Caixa</option>
                    <option value="stockist">Estoquista</option>
                    <option value="manager">Gerente</option>
                    <option value="owner">Proprietário / Admin</option>
                  </select>
                </div>
                {!editing && (
                  <div>
                    <label className="block text-xs font-medium mb-1">Usuário de Login *</label>
                    <input
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: maria.caixa"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {editing ? 'Nova Senha (opcional)' : 'Senha (auto se vazia)'}
                  </label>
                  <input
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold mb-2">Permissões de Acesso</div>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(PERM_LABELS) as Array<keyof UserPermissions>).map((key) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 text-xs p-2 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={perms[key]}
                        onChange={(e) => setPerms({ ...perms, [key]: e.target.checked })}
                        className="accent-teal-700"
                      />
                      <span>{PERM_LABELS[key]}</span>
                    </label>
                  ))}
                </div>
              </div>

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
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {generatedCred && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-lg font-bold">Acesso do Funcionário</h3>
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-sm space-y-1">
              <div>Usuário: <strong>{generatedCred.username}</strong></div>
              <div>Senha: <strong>{generatedCred.password}</strong></div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(`Usuário: ${generatedCred.username}\nSenha: ${generatedCred.password}`);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-700 text-white text-xs font-semibold cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
              <button
                type="button"
                onClick={() => setGeneratedCred(null)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
