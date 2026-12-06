import { Building2, Database, KeyRound, Lock, Moon, ShieldCheck, Store, Sun, User } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../lib/api';
import type { AuthSession, MpReturnContext } from '../types/pos';
import { FirebaseVerificationModal } from './FirebaseVerificationModal';
import { FullscreenButton } from './FullscreenButton';

interface LoginScreenProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (session: AuthSession) => void;
  mpReturn?: MpReturnContext | null;
}

interface MasterStatus {
  envConfigured: boolean;
  claimed: boolean;
  masterEmail: string;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  darkMode,
  onToggleTheme,
  onAuthenticated,
  mpReturn,
}) => {
  const [tab, setTab] = useState<'company' | 'master'>('company');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [masterEmail, setMasterEmail] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [masterConfirm, setMasterConfirm] = useState('');
  const [masterStatus, setMasterStatus] = useState<MasterStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [firebaseModalOpen, setFirebaseModalOpen] = useState(false);

  useEffect(() => {
    apiFetch<MasterStatus>('/api/auth/master-status')
      .then((status) => {
        setMasterStatus(status);
        if (status.masterEmail) {
          setMasterEmail(status.masterEmail);
        }
      })
      .catch(() => {
        setMasterStatus({ envConfigured: false, claimed: false, masterEmail: '' });
      });
  }, []);

  async function handleCompanySubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{
        mode: 'company';
        token: string;
        user: AuthSession['user'];
        company: AuthSession['company'];
      }>('/api/auth/company-login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      if (!res || typeof res.token !== 'string' || !res.token || !res.user || !res.company) {
        throw new ApiError('Resposta de autenticação inválida do servidor.', 502);
      }
      onAuthenticated({
        mode: 'company',
        token: res.token,
        user: res.user,
        company: res.company,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar. Verifique seus dados.');
    } finally {
      setLoading(false);
    }
  }

  async function handleMasterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const needsClaim = masterStatus && !masterStatus.claimed && !masterStatus.envConfigured;

    if (needsClaim && masterPassword !== masterConfirm) {
      setError('As senhas digitadas não conferem.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = needsClaim ? '/api/auth/master-claim' : '/api/auth/master-login';
      const res = await apiFetch<{
        mode: 'master';
        token: string;
        masterEmail: string;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          email: masterEmail,
          password: masterPassword,
        }),
      });
      if (!res || typeof res.token !== 'string' || !res.token) {
        throw new ApiError('Resposta de autenticação Master inválida do servidor.', 502);
      }
      onAuthenticated({
        mode: 'master',
        token: res.token,
        masterEmail: res.masterEmail,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao autenticar como Master Admin.');
    } finally {
      setLoading(false);
    }
  }

  const needsMasterClaim = masterStatus && !masterStatus.claimed && !masterStatus.envConfigured;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <header className="flex items-center justify-between gap-8 px-6 lg:px-10 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center font-display font-bold text-sm">
            UP
          </div>
          <span className="font-display font-bold text-lg tracking-tight">Up Vendas</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setFirebaseModalOpen(true)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Database className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Validar Firebase</span>
          </button>
          <FullscreenButton className="dark:border-slate-800" />
          <button
            type="button"
            onClick={onToggleTheme}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            <span>{darkMode ? 'Tema Claro' : 'Tema Escuro'}</span>
          </button>
        </div>
      </header>

      <FirebaseVerificationModal
        open={firebaseModalOpen}
        onClose={() => setFirebaseModalOpen(false)}
      />

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          <section className="lg:col-span-6 flex flex-col justify-between p-8 lg:p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div>
              <p className="text-xs font-medium text-teal-700 dark:text-teal-400 mb-3">
                Plataforma SaaS Multiempresa
              </p>
              <h1 className="font-display text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-tight [text-wrap:balance]">
                Gestão de vendas e estoque para qualquer segmento comercial.
              </h1>
              <p className="mt-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Cada estabelecimento opera em seu próprio ambiente isolado com frente de caixa ágil, controle financeiro,
                catálogo adaptável e identidade visual personalizada.
              </p>
            </div>

            <div className="mt-10 pt-8 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <Store className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Operação por Nicho</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Supermercados, açougues, farmácias, restaurantes, vestuário, eletrônicos e prestação de serviços.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                  <span>Governança Master</span>
                </div>
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Administração central de empresas, planos, limites, permissões e acesso de suporte em um clique.
                </p>
              </div>
            </div>
          </section>

          <section className="lg:col-span-6 p-8 lg:p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-center">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setTab('company');
                  setError('');
                }}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'company'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Building2 className="w-4 h-4" />
                <span>Acesso Empresa (PDV)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('master');
                  setError('');
                }}
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'master'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <KeyRound className="w-4 h-4" />
                <span>Painel Master</span>
              </button>
            </div>

            {mpReturn && (
              <div className="mb-5 p-3.5 rounded-lg border border-teal-200 dark:border-teal-900/60 bg-teal-50 dark:bg-teal-950/30 text-xs text-teal-800 dark:text-teal-200">
                Retorno do Mercado Pago detectado
                {mpReturn.invoiceId ? ` (fatura ${mpReturn.invoiceId})` : ''}. Entre com a conta da empresa para verificar o status e concluir a atualização da assinatura.
              </div>
            )}

            {error && (
              <div className="mb-5 p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {tab === 'company' ? (
              <form onSubmit={handleCompanySubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                    Entrar na Empresa
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Informe o usuário e senha gerados pelo administrador da plataforma ou gestor da loja.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Usuário de acesso
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: mercado.admin"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  {loading ? 'Autenticando...' : 'Acessar Painel da Empresa'}
                </button>

                <p className="text-xs text-slate-500 dark:text-slate-400 pt-2">
                  Dica: acesse o <strong>Painel Master</strong> para criar empresas, gerar senhas de acesso ou entrar no
                  painel de qualquer cliente cadastrado.
                </p>
              </form>
            ) : (
              <form onSubmit={handleMasterSubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                    {needsMasterClaim ? 'Configuração Inicial Master' : 'Painel Administrativo Master'}
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {needsMasterClaim
                      ? 'Primeiro acesso detectado. Defina o e-mail e a senha do proprietário da plataforma para proteger o controle geral.'
                      : 'Autenticação exclusiva para administração de todas as empresas, planos e acessos.'}
                  </p>
                </div>

                {!masterStatus?.envConfigured && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      E-mail do Administrador Master
                    </label>
                    <input
                      type="email"
                      required
                      value={masterEmail}
                      onChange={(e) => setMasterEmail(e.target.value)}
                      placeholder="proprietario@suaplataforma.com"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    {needsMasterClaim ? 'Defina a Senha Master (mín. 6 caracteres)' : 'Senha Master'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={needsMasterClaim ? 6 : 1}
                    value={masterPassword}
                    onChange={(e) => setMasterPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {needsMasterClaim && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                      Confirme a Senha Master
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={masterConfirm}
                      onChange={(e) => setMasterConfirm(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-teal-700 hover:bg-slate-800 dark:hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  {loading
                    ? 'Processando...'
                    : needsMasterClaim
                      ? 'Registrar Acesso Master e Entrar'
                      : 'Entrar no Painel Master'}
                </button>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
