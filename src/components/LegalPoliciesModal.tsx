import {
  Ban,
  CalendarClock,
  Cookie,
  CreditCard,
  FileText,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { getLegalPolicyById, LEGAL_POLICIES, type LegalPolicyId } from '../lib/legalPolicies';

interface LegalPoliciesModalProps {
  open: boolean;
  initialTab?: LegalPolicyId;
  onClose: () => void;
}

const POLICY_ICONS: Record<LegalPolicyId, React.ReactNode> = {
  terms: <FileText className="w-3.5 h-3.5 shrink-0" />,
  cookies: <Cookie className="w-3.5 h-3.5 shrink-0" />,
  cancellation: <Ban className="w-3.5 h-3.5 shrink-0" />,
  billing: <CreditCard className="w-3.5 h-3.5 shrink-0" />,
  renewal: <CalendarClock className="w-3.5 h-3.5 shrink-0" />,
  deletion: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
};

export const LegalPoliciesModal: React.FC<LegalPoliciesModalProps> = ({
  open,
  initialTab = 'terms',
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<LegalPolicyId>(initialTab);

  useEffect(() => {
    if (open) {
      setActiveTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const currentDoc = getLegalPolicyById(activeTab);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
    >
      <div className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Transparência e Conformidade · Up Vendas
            </p>
            <h2 id="legal-modal-title" className="font-display text-lg font-bold text-[#0F172A] dark:text-white mt-0.5">
              {currentDoc.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar documentos legais"
            className="p-2 rounded-lg text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-950/60 flex flex-wrap gap-2 shrink-0">
          {LEGAL_POLICIES.map((doc) => {
            const active = doc.id === activeTab;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => setActiveTab(doc.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                }`}
              >
                {POLICY_ICONS[doc.id]}
                <span>{doc.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Document Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100/80 dark:bg-slate-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">{currentDoc.summary}</p>
            <span className="font-mono text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0">
              Atualizado em {currentDoc.updatedAt}
            </span>
          </div>

          <div className="space-y-5">
            {currentDoc.sections.map((section) => (
              <section key={section.heading} className="space-y-2">
                <h3 className="font-display text-base font-bold text-[#0F172A] dark:text-slate-100">
                  {section.heading}
                </h3>
                <ul className="space-y-2 text-sm text-[#334155] dark:text-slate-300 leading-relaxed list-disc pl-5">
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4 bg-slate-100 dark:bg-slate-950/60 text-xs sm:text-sm shrink-0">
          <span className="text-slate-700 dark:text-slate-300 font-medium">
            Dúvidas ou solicitações LGPD: suporte WhatsApp +55 (92) 99516-2483
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-[#0F172A] dark:bg-emerald-600 text-white font-bold hover:opacity-90 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
