import { ArrowLeft, ArrowRight, Clock, Info, Instagram, Mail, MessageCircle, Play, Sun, Moon } from 'lucide-react';
import React from 'react';
import type { LegalPolicyId } from '../../lib/legalPolicies';

interface AboutPageProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onBack: () => void;
  onOpenTrial: () => void;
  onOpenDemo: () => void;
  onOpenLegalPolicy: (policyId: LegalPolicyId) => void;
  whatsappSupportUrl: string;
  instagramUrl: string;
}

export const AboutPage: React.FC<AboutPageProps> = ({
  darkMode,
  onToggleTheme,
  onBack,
  onOpenTrial,
  onOpenDemo,
  onOpenLegalPolicy,
  whatsappSupportUrl,
  instagramUrl,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#03173C]/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-sm font-semibold text-blue-100 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Voltar ao site</span>
          </button>

          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <img
              src="/logo.jpg"
              alt="UP Vendas"
              className="w-8 h-8 rounded-lg object-cover border border-white/15 shrink-0"
            />
            <span className="font-display font-extrabold text-base tracking-normal text-white">
              UP <span className="text-[#60A5FA]">Vendas</span>
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
            className="p-2 rounded-lg border border-white/15 bg-white/5 text-blue-100 hover:bg-white/10 transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="bg-[#03173C] text-white py-12 sm:py-16 border-b border-white/10">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
            <p className="text-xs sm:text-sm font-bold uppercase tracking-wider text-teal-300">
              Quem somos
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-normal leading-tight text-white [text-wrap:balance]">
              Tecnologia simples para o pequeno comércio vender e organizar o caixa.
            </h1>
            <p className="text-base sm:text-lg text-blue-100/90 leading-relaxed max-w-2xl">
              O UP Vendas nasceu para ajudar lojistas que ainda dependem de caderninho ou planilha a controlar vendas, estoque, fiado e fechamento de caixa direto no computador ou no celular — sem burocracia e sem equipamentos caros.
            </p>
          </div>
        </section>

        {/* O que fazemos + Transparência */}
        <section className="py-12 sm:py-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60 space-y-2.5">
                <h2 className="font-display text-lg font-bold text-[#0B1F4D] dark:text-white">
                  Nosso foco
                </h2>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Entregar um PDV rápido, fácil de aprender e acessível, com atendimento direto pelo WhatsApp. Na implantação gratuita, nossa equipe ajuda a configurar a loja e cadastrar os produtos iniciais a partir da lista ou fotos enviadas pelo lojista.
                </p>
              </div>

              <div className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60 space-y-2.5">
                <h2 className="font-display text-lg font-bold text-[#0B1F4D] dark:text-white">
                  Transparência desde o primeiro dia
                </h2>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Não inventamos avaliações, números de clientes ou fidelidade escondida. Você testa por 7 dias sem cartão e, se decidir continuar, o primeiro mês também é grátis. Sem multa para cancelar.
                </p>
              </div>
            </div>

            <div className="p-4 sm:p-5 rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-950 dark:text-amber-100 flex items-start gap-3">
              <Info className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Aviso fiscal:</strong> o UP Vendas emite cupom/comprovante de venda sem valor fiscal e não emite NFC-e, NF-e, SAT ou CF-e. Lojas que precisam emitir nota fiscal podem continuar usando seu emissor atual em paralelo ao UP Vendas.
              </p>
            </div>
          </div>
        </section>

        {/* Suporte e Contato */}
        <section className="py-12 sm:py-16 border-b border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="max-w-xl">
              <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                Suporte e contato
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold text-[#0B1F4D] dark:text-white">
                Fale direto com a nossa equipe
              </h2>
              <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300">
                Dúvidas sobre o sistema, implantação gratuita, planos ou suporte no dia a dia:
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <a
                href={whatsappSupportUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-teal-500/60 transition-colors flex items-start gap-3.5"
              >
                <span className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 inline-flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    WhatsApp oficial
                  </div>
                  <div className="mt-0.5 font-display text-base font-bold text-[#0B1F4D] dark:text-white">
                    (92) 99516-2483
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Atendimento comercial e suporte técnico
                  </div>
                </div>
              </a>

              <a
                href="mailto:contato.upvendasapp@gmail.com"
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#2563EB]/60 transition-colors flex items-start gap-3.5"
              >
                <span className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-blue-300 inline-flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    E-mail
                  </div>
                  <div className="mt-0.5 font-display text-sm sm:text-base font-bold text-[#0B1F4D] dark:text-white break-all">
                    contato.upvendasapp@gmail.com
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Suporte, dúvidas e solicitações LGPD
                  </div>
                </div>
              </a>

              <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-3.5">
                <span className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B1F4D] dark:text-slate-200 inline-flex items-center justify-center shrink-0">
                  <Clock className="w-5 h-5" />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Horário de atendimento
                  </div>
                  <div className="mt-0.5 font-display text-base font-bold text-[#0B1F4D] dark:text-white">
                    24 horas
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Canal direto pelo WhatsApp e e-mail
                  </div>
                </div>
              </div>

              <a
                href={instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#2563EB]/60 transition-colors flex items-start gap-3.5"
              >
                <span className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0B1F4D] dark:text-slate-200 inline-flex items-center justify-center shrink-0">
                  <Instagram className="w-5 h-5" />
                </span>
                <div>
                  <div className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Instagram
                  </div>
                  <div className="mt-0.5 font-display text-base font-bold text-[#0B1F4D] dark:text-white">
                    @upvendas_pdv
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Novidades e atualizações do sistema
                  </div>
                </div>
              </a>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={onOpenTrial}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-extrabold transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
              >
                <span>Começar teste grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onOpenDemo}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[#0B1F4D] dark:text-white text-sm font-bold transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
              >
                <Play className="w-4 h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
                <span>Simular PDV sem cadastro</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 bg-[#03122E] text-blue-100/85 py-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-medium">
            <button
              type="button"
              onClick={() => onOpenLegalPolicy('terms')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Termos de Uso
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalPolicy('deletion')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Política de Privacidade
            </button>
            <button
              type="button"
              onClick={() => onOpenLegalPolicy('cancellation')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Cancelamento e Reembolso
            </button>
          </div>
          <span className="text-blue-200/75">UP Vendas · PDV e gestão para o pequeno comércio</span>
        </div>
      </footer>
    </div>
  );
};
