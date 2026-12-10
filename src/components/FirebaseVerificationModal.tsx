import {
  CheckCircle2,
  Database,
  LogIn,
  LogOut,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  type ConnectionCheckResult,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  testConnection,
} from '../firebase';
import {
  type E2ECleanupSummary,
  type E2EFixtureSummary,
  cleanupFirebaseE2EData,
  runFirebaseE2ESeedAndFlow,
  runFirebaseSaleCancellationCheck,
} from '../services/firebase/e2eTestService';

interface FirebaseVerificationModalProps {
  open: boolean;
  onClose: () => void;
}

export const FirebaseVerificationModal: React.FC<FirebaseVerificationModalProps> = ({ open, onClose }) => {
  const { firebaseUser, tenantSession, signInWithGoogle, signOut, refreshSession } = useFirebase();
  const [connection, setConnection] = useState<ConnectionCheckResult | null>(null);
  const [summary, setSummary] = useState<E2EFixtureSummary | null>(null);
  const [cleanupSummary, setCleanupSummary] = useState<E2ECleanupSummary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    void testConnection().then(setConnection);
  }, [open]);

  if (!open) return null;

  async function handleGoogleLogin() {
    setError('');
    setBusy('auth');
    try {
      await signInWithGoogle();
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao autenticar com Google.');
    } finally {
      setBusy(null);
    }
  }

  async function handleRunE2E() {
    if (!firebaseUser) return;
    setError('');
    setCleanupSummary(null);
    setBusy('e2e');
    try {
      const result = await runFirebaseE2ESeedAndFlow(firebaseUser);
      setSummary(result);
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar fluxo ponta a ponta no Firestore.');
    } finally {
      setBusy(null);
    }
  }

  async function handleCancelSaleTest() {
    if (!summary || !firebaseUser) return;
    setError('');
    setBusy('cancel');
    try {
      const updated = await runFirebaseSaleCancellationCheck(
        summary,
        firebaseUser.displayName || 'Master E2E'
      );
      setSummary(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao validar cancelamento de venda.');
    } finally {
      setBusy(null);
    }
  }

  async function handleCleanup() {
    setError('');
    setBusy('cleanup');
    try {
      const removed = await cleanupFirebaseE2EData();
      setCleanupSummary(removed);
      setSummary(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover dados de teste.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Database className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-base truncate">
                Validação Firebase (Auth + Firestore)
              </h2>
              <p className="text-xs text-[#334155] dark:text-slate-300 truncate">
                {FIREBASE_PROJECT_ID} · {FIRESTORE_DATABASE_ID}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {error && (
            <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-sm font-medium text-red-700 dark:text-red-300 flex items-start gap-2">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-all">{error}</span>
            </div>
          )}

          {/* Conexão & Sessão Auth */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 space-y-1">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Banco Nomeado</span>
                {connection?.connected ? (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Conectado
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">Verificando</span>
                )}
              </div>
              <p className="text-xs font-mono text-[#334155] dark:text-slate-300 break-all">
                {FIRESTORE_DATABASE_ID}
              </p>
              {connection && (
                <p className="text-xs text-[#334155] dark:text-slate-400">{connection.message}</p>
              )}
            </div>

            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>Sessão Firebase Auth</span>
                {tenantSession?.isMaster && (
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                    <ShieldCheck className="w-3.5 h-3.5" /> Master
                  </span>
                )}
              </div>
              {firebaseUser ? (
                <div className="space-y-2">
                  <div className="text-xs font-medium text-[#334155] dark:text-slate-300 truncate">
                    {firebaseUser.email}
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sair do Google</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleGoogleLogin}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>{busy === 'auth' ? 'Conectando...' : 'Entrar com Google (Master)'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Ações E2E */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={!firebaseUser || busy !== null}
              onClick={handleRunE2E}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F172A] dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{busy === 'e2e' ? 'Executando fluxo E2E...' : '1. Executar Fluxo E2E Completo'}</span>
            </button>

            <button
              type="button"
              disabled={!summary || summary.vendaStatus === 'cancelled' || busy !== null}
              onClick={handleCancelSaleTest}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 disabled:opacity-50 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{busy === 'cancel' ? 'Cancelando...' : '2. Validar Cancelamento & Estorno'}</span>
            </button>

            <button
              type="button"
              disabled={!firebaseUser || busy !== null}
              onClick={handleCleanup}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{busy === 'cleanup' ? 'Limpando...' : '3. Limpar Dados de Teste'}</span>
            </button>
          </div>

          {summary && (
            <div className="space-y-3">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <div className="text-[#334155] dark:text-slate-400 font-medium">Estoque Inicial</div>
                  <div className="font-mono font-bold text-sm text-[#0F172A] dark:text-white">{summary.estoqueInicial} UN</div>
                </div>
                <div>
                  <div className="text-[#334155] dark:text-slate-400 font-medium">Após Entrada (+15)</div>
                  <div className="font-mono font-bold text-sm text-[#0F172A] dark:text-white">{summary.estoqueAposEntrada} UN</div>
                </div>
                <div>
                  <div className="text-[#334155] dark:text-slate-400 font-medium">Após Venda (-3)</div>
                  <div className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                    {summary.estoqueAposVenda} UN
                  </div>
                </div>
                <div>
                  <div className="text-[#334155] dark:text-slate-400 font-medium">Após Cancelamento</div>
                  <div className="font-mono font-bold text-sm text-[#0F172A] dark:text-white">
                    {summary.estoqueAposCancelamento !== null ? `${summary.estoqueAposCancelamento} UN` : '—'}
                  </div>
                </div>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {summary.steps.map((step) => (
                  <div key={step.id} className="p-3 flex items-start gap-2.5 text-xs">
                    {step.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div className="font-bold text-[#0F172A] dark:text-slate-200">{step.label}</div>
                      <div className="text-[#334155] dark:text-slate-400 font-mono text-xs break-all">
                        {step.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {cleanupSummary && (
            <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-sm font-medium text-emerald-800 dark:text-emerald-300">
              Limpeza concluída: {cleanupSummary.removedEmpresa ? '1 empresa' : '0 empresas'},{' '}
              {cleanupSummary.removedUsers} usuários, {cleanupSummary.removedProducts} produtos,{' '}
              {cleanupSummary.removedMovements} movimentações, {cleanupSummary.removedSales} vendas e{' '}
              {cleanupSummary.removedSaleItems} itens removidos.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
