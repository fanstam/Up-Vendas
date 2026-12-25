import { AlertCircle, Check, CheckCircle2, Clock, Copy, RefreshCw } from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, apiFetch, formatBRL, formatDate } from '../../lib/api';
import {
  COMPANY_PLAN_ORDER_STATUS_LABELS,
  type CompanyPlanOrder,
  type FeatureFlags,
  type SubscriptionStatus,
} from '../../types/pos';
import { ModalDialog } from '../ui/ModalDialog';

export interface CompanySubscriptionUpdatePayload {
  id: string;
  plan_id: string;
  plan_name: string;
  subscription_status: SubscriptionStatus;
  subscription_expires_at: string | null;
  max_users: number;
  max_products: number;
  max_monthly_sales?: number;
  features?: FeatureFlags;
  subscription_synced_at: string | null;
}

interface CompanyPlanPixModalProps {
  open: boolean;
  loading: boolean;
  error: string;
  order: CompanyPlanOrder | null;
  onClose: () => void;
  onOrderUpdated: (order: CompanyPlanOrder) => void;
  onApproved: (payload: {
    order: CompanyPlanOrder;
    company?: CompanySubscriptionUpdatePayload;
    newlyApproved: boolean;
  }) => void;
}

function formatExpirationTime(raw?: string | null): string {
  if (!raw) return '';
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export const CompanyPlanPixModal: React.FC<CompanyPlanPixModalProps> = ({
  open,
  loading,
  error,
  order,
  onClose,
  onOrderUpdated,
  onApproved,
}) => {
  const [copiedPayload, setCopiedPayload] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [approvedCompanySnap, setApprovedCompanySnap] = useState<CompanySubscriptionUpdatePayload | null>(null);
  const approvedHandledRef = useRef<string | null>(null);
  const onOrderUpdatedRef = useRef(onOrderUpdated);
  onOrderUpdatedRef.current = onOrderUpdated;
  const onApprovedRef = useRef(onApproved);
  onApprovedRef.current = onApproved;

  useEffect(() => {
    if (!open) {
      setCopiedPayload(false);
      setApprovedCompanySnap(null);
      approvedHandledRef.current = null;
    }
  }, [open]);

  const checkOrderStatus = useCallback(async (orderId: string, silent: boolean) => {
    if (!silent) setCheckingStatus(true);
    try {
      const res = await apiFetch<{
        order: CompanyPlanOrder;
        company?: CompanySubscriptionUpdatePayload;
        newly_approved?: boolean;
      }>(`/api/company/plan/orders/${encodeURIComponent(orderId)}`);

      onOrderUpdatedRef.current(res.order);

      if (res.order.status === 'approved' && approvedHandledRef.current !== res.order.id) {
        approvedHandledRef.current = res.order.id;
        if (res.company) {
          setApprovedCompanySnap(res.company);
        }
        onApprovedRef.current({
          order: res.order,
          company: res.company,
          newlyApproved: Boolean(res.newly_approved),
        });
      }
    } catch (err) {
      if (!silent) {
        console.warn('Erro ao consultar status PIX do plano:', err instanceof ApiError ? err.message : err);
      }
    } finally {
      if (!silent) setCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !order || order.status !== 'pending') return;
    const timer = window.setInterval(() => {
      void checkOrderStatus(order.id, true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [open, order?.id, order?.status, checkOrderStatus]);

  async function handleCopyPixPayload(code: string) {
    if (!code) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const el = document.createElement('textarea');
        el.value = code;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        copied = document.execCommand('copy');
        document.body.removeChild(el);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedPayload(true);
      window.setTimeout(() => setCopiedPayload(false), 2200);
    }
  }

  const actionLabel = order?.action === 'renew' ? 'Renovação' : 'Assinatura';
  const expiresLabel = formatExpirationTime(order?.expires_at);

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={order ? `${actionLabel} via PIX · Plano ${order.plan_name || ''}`.trim() : 'Pagamento via PIX'}
      subtitle={
        order
          ? `${formatBRL(order.amount_brl)} · Liberação automática (+30 dias)`
          : 'Gerando cobrança segura via PIX no Mercado Pago'
      }
      size="md"
    >
      <div className="space-y-4">
        {loading && !order && !error && (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-700 dark:text-slate-300">
            <RefreshCw className="w-7 h-7 animate-spin text-emerald-600 dark:text-emerald-400" />
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              Gerando QR Code PIX...
            </p>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Aguarde alguns instantes enquanto criamos sua cobrança.
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm font-medium text-red-800 dark:text-red-200 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {order && order.status === 'approved' && (
          <div className="py-5 px-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-center space-y-2.5">
            <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-base font-extrabold text-emerald-900 dark:text-emerald-200">
              Pagamento aprovado!
            </h3>
            <p className="text-sm font-medium text-slate-800 dark:text-emerald-100">
              Seu plano <strong>{order.plan_name || ''}</strong> está ativo e com +30 dias adicionados automaticamente.
            </p>
            {approvedCompanySnap?.subscription_expires_at && (
              <div className="pt-1 font-mono text-xs font-bold text-slate-800 dark:text-slate-200">
                Nova validade: {formatDate(approvedCompanySnap.subscription_expires_at)}
              </div>
            )}
          </div>
        )}

        {order && order.status !== 'pending' && order.status !== 'approved' && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-center space-y-1.5">
            <AlertCircle className="w-6 h-6 text-amber-700 dark:text-amber-400 mx-auto" />
            <div className="text-sm font-extrabold text-amber-900 dark:text-amber-200">
              Pedido {COMPANY_PLAN_ORDER_STATUS_LABELS[order.status].toLowerCase()}
            </div>
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Feche esta janela e gere um novo PIX para tentar novamente.
            </p>
          </div>
        )}

        {order && order.status === 'pending' && (
          <>
            <div className="flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-xs font-bold text-amber-900 dark:text-amber-200">
              <Clock className="w-3.5 h-3.5 animate-pulse shrink-0" />
              <span>Aguardando pagamento PIX...</span>
              {expiresLabel ? <span className="font-mono font-semibold opacity-90">· Expira às {expiresLabel}</span> : null}
            </div>

            {order.qr_code_base64 && (
              <div className="flex justify-center">
                <div className="p-3 rounded-xl bg-white border border-slate-300 shadow-xs">
                  <img
                    src={`data:image/png;base64,${order.qr_code_base64}`}
                    alt="QR Code PIX para assinatura do plano"
                    className="w-52 h-52 object-contain"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Código PIX Copia e Cola
              </label>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={order.qr_code}
                  className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-950 font-mono text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyPixPayload(order.qr_code)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {copiedPayload ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedPayload ? 'Copiado!' : 'Copiar código PIX'}</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] font-medium text-slate-700 dark:text-slate-300 pt-1">
              <span>
                Pedido: <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{order.id}</span>
              </span>
              <button
                type="button"
                disabled={checkingStatus}
                onClick={() => void checkOrderStatus(order.id, false)}
                className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${checkingStatus ? 'animate-spin' : ''}`} />
                <span>{checkingStatus ? 'Verificando...' : 'Verificar agora'}</span>
              </button>
            </div>
          </>
        )}

        <div className="flex justify-end pt-3 border-t border-slate-200 dark:border-slate-700/80">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {order?.status === 'approved' ? 'Concluir' : 'Fechar'}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
};
