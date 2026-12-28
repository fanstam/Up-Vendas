import {
  CheckCircle2,
  MessageCircle,
  Play,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import type { LegalPolicyId } from '../../lib/legalPolicies';
import { type BusinessSegment, SEGMENT_GROUPS, SEGMENT_LABELS } from '../../types/pos';

interface TrialSignupModalProps {
  open: boolean;
  onClose: () => void;
  onOpenLegalPolicy: (policyId: LegalPolicyId) => void;
  onOpenDemo: () => void;
  whatsappNumber: string;
  heroThumbSrc?: string;
}

function formatBrazilPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export const TrialSignupModal: React.FC<TrialSignupModalProps> = ({
  open,
  onClose,
  onOpenLegalPolicy,
  onOpenDemo,
  whatsappNumber,
  heroThumbSrc,
}) => {
  const [ownerName, setOwnerName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [segment, setSegment] = useState<BusinessSegment | ''>('');
  const [whatsapp, setWhatsapp] = useState('');
  const [formError, setFormError] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const selectedSegmentLabel = segment ? SEGMENT_LABELS[segment] : '';
  const phoneDigits = whatsapp.replace(/\D/g, '');

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');

    if (ownerName.trim().length < 2) {
      setFormError('Informe o nome do responsável para continuar.');
      return;
    }
    if (storeName.trim().length < 2) {
      setFormError('Informe o nome da sua loja.');
      return;
    }
    if (!segment) {
      setFormError('Selecione o segmento da sua loja.');
      return;
    }
    if (phoneDigits.length < 10) {
      setFormError('Informe um WhatsApp válido com DDD.');
      return;
    }

    setSubmitted(true);
  }

  function buildTrialWhatsAppUrl(): string {
    const lines = [
      'Olá! Quero começar meu teste grátis de 7 dias no UP Vendas (com implantação e cadastro inicial grátis + 1º mês grátis).',
      `Responsável: ${ownerName.trim()}`,
      `Loja: ${storeName.trim()}`,
      `Segmento: ${selectedSegmentLabel}`,
      `WhatsApp: ${whatsapp.trim()}`,
    ];
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#03122E]/85 backdrop-blur-xs overflow-y-auto animate-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trial-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-md my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl p-6 sm:p-8 text-slate-900 dark:text-slate-100 animate-modal-panel">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar cadastro de teste grátis"
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Compact Header Visual */}
        <div className="flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-[#2563EB]/30 bg-[#03173C] shadow-sm flex items-center justify-center mb-3.5">
            {heroThumbSrc && !thumbFailed ? (
              <img
                src={heroThumbSrc}
                alt="UP Vendas PDV"
                referrerPolicy="no-referrer"
                onError={() => setThumbFailed(true)}
                className="w-full h-full object-cover scale-125"
              />
            ) : (
              <img
                src="/logo.jpg"
                alt="UP Vendas"
                className="w-full h-full object-cover"
              />
            )}
          </div>

          {!submitted ? (
            <>
              <h2
                id="trial-modal-title"
                className="font-display text-2xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white leading-tight [text-wrap:balance]"
              >
                Comece seu teste grátis
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-sm">
                7 dias de teste + implantação e cadastro inicial grátis + primeiro mês grátis. Sem cartão.
              </p>
            </>
          ) : (
            <>
              <div className="w-11 h-11 rounded-full bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 flex items-center justify-center mb-2">
                <CheckCircle2 className="w-6 h-6 text-teal-600 dark:text-teal-400" />
              </div>
              <h2
                id="trial-modal-title"
                className="font-display text-2xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white leading-tight"
              >
                Pedido pronto!
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-sm">
                Envie seus dados para nossa equipe liberar seu usuário e senha pelo WhatsApp com atendimento 24 horas.
              </p>
            </>
          )}
        </div>

        {!submitted ? (
          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            {formError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-sm font-medium text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            <div>
              <label
                htmlFor="trial-owner-name"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                Nome do responsável
              </label>
              <input
                id="trial-owner-name"
                type="text"
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Digite seu nome"
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="trial-store-name"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                Nome da loja
              </label>
              <input
                id="trial-store-name"
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="Ex: Mercadinho Bom Preço"
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="trial-segment"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                Segmento
              </label>
              <select
                id="trial-segment"
                required
                value={segment}
                onChange={(e) => setSegment(e.target.value as BusinessSegment | '')}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
              >
                <option value="">Selecione o segmento da loja...</option>
                {SEGMENT_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.segments.map((segKey) => (
                      <option key={segKey} value={segKey}>
                        {SEGMENT_LABELS[segKey]}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="trial-whatsapp"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                WhatsApp
              </label>
              <input
                id="trial-whatsapp"
                type="tel"
                required
                value={whatsapp}
                onChange={(e) => setWhatsapp(formatBrazilPhone(e.target.value))}
                placeholder="(00) 00000-0000"
                className="w-full px-3.5 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB] tabular-nums"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3.5 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm sm:text-base font-bold transition-colors cursor-pointer shadow-sm"
            >
              Quero testar grátis
            </button>

            <div className="text-center text-xs text-slate-600 dark:text-slate-400 leading-relaxed space-y-1 pt-0.5">
              <p>Liberamos seu acesso pelo WhatsApp com atendimento 24 horas. Sem compromisso e sem fidelidade.</p>
              <p>
                Ao continuar, você concorda com nossos{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegalPolicy('terms')}
                  className="font-semibold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Termos de Uso
                </button>{' '}
                e{' '}
                <button
                  type="button"
                  onClick={() => onOpenLegalPolicy('deletion')}
                  className="font-semibold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Política de Privacidade
                </button>
                .
              </p>
            </div>
          </form>
        ) : (
          <div className="mt-6 space-y-4">
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950 text-sm space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">Responsável</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 text-right">{ownerName.trim()}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">Loja</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 text-right">{storeName.trim()}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">Segmento</span>
                <span className="font-semibold text-[#2563EB] dark:text-blue-400 text-right">
                  {selectedSegmentLabel}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600 dark:text-slate-400">WhatsApp</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100 tabular-nums text-right">
                  {whatsapp.trim()}
                </span>
              </div>
            </div>

            <div className="space-y-2.5">
              <a
                href={buildTrialWhatsAppUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Enviar no WhatsApp e liberar acesso</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDemo();
                }}
                className="w-full py-3 px-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current text-[#2563EB] dark:text-blue-400" />
                <span>Simular PDV sem cadastro</span>
              </button>
            </div>

            <div className="pt-2 flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-400">
              <button
                type="button"
                onClick={() => setSubmitted(false)}
                className="hover:text-[#2563EB] dark:hover:text-blue-400 underline cursor-pointer"
              >
                Editar dados
              </button>
              <button
                type="button"
                onClick={onClose}
                className="hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
