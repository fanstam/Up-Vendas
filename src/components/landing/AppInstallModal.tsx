import {
  CheckCircle2,
  Download,
  MessageCircle,
  Monitor,
  Smartphone,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface AppInstallModalProps {
  open: boolean;
  onClose: () => void;
  isInstallable: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
  whatsappSupportUrl: string;
}

type PlatformGuide = 'android' | 'ios' | 'desktop';

export const AppInstallModal: React.FC<AppInstallModalProps> = ({
  open,
  onClose,
  isInstallable,
  isInstalled,
  isIOS,
  onInstall,
  whatsappSupportUrl,
}) => {
  const [guide, setGuide] = useState<PlatformGuide>(() => {
    if (isIOS) return 'ios';
    if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) {
      return 'android';
    }
    return 'desktop';
  });
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleDirectInstall() {
    setInstalling(true);
    try {
      const accepted = await onInstall();
      if (accepted) {
        onClose();
      }
    } finally {
      setInstalling(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#03122E]/85 backdrop-blur-xs overflow-y-auto animate-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative w-full max-w-lg my-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 shadow-2xl p-6 sm:p-8 text-slate-900 dark:text-slate-100 animate-modal-panel">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar instruções de instalação"
          className="absolute top-4 right-4 p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 pr-8">
          <img
            src="/logo.jpg"
            alt="Up Vendas"
            className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
          />
          <div>
            <h2
              id="install-modal-title"
              className="font-display text-xl font-extrabold text-[#0B1F4D] dark:text-white leading-tight"
            >
              Instalar no celular ou computador
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Direto pelo navegador, sem loja de aplicativos (PWA)
            </p>
          </div>
        </div>

        <div className="mt-5 space-y-4">
          {isInstalled ? (
            <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#2563EB] dark:text-blue-400 shrink-0 mt-0.5" />
              <div className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                <strong className="block font-bold text-[#0B1F4D] dark:text-white">
                  O Up Vendas já está instalado neste dispositivo.
                </strong>
                Você pode abri-lo direto pelo ícone na tela inicial ou na área de trabalho.
              </div>
            </div>
          ) : isInstallable ? (
            <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 space-y-3">
              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                Seu navegador permite instalar o aplicativo oficial <strong>Up Vendas (PWA)</strong> agora mesmo, com ícone próprio e cache para agilidade no caixa.
              </p>
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleDirectInstall()}
                className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{installing ? 'Abrindo instalador...' : 'Instalar Up Vendas agora'}</span>
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              O Up Vendas utiliza instalação oficial em modo aplicativo (<strong>PWA</strong>), leve e com atualização automática. Não há arquivo APK separado para download — siga o passo a passo do seu dispositivo abaixo:
            </p>
          )}

          {/* Honest Platform Selector */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setGuide('android')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                guide === 'android'
                  ? 'bg-white dark:bg-slate-900 text-[#0B1F4D] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>Android</span>
            </button>
            <button
              type="button"
              onClick={() => setGuide('ios')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                guide === 'ios'
                  ? 'bg-white dark:bg-slate-900 text-[#0B1F4D] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>iPhone / iPad</span>
            </button>
            <button
              type="button"
              onClick={() => setGuide('desktop')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                guide === 'desktop'
                  ? 'bg-white dark:bg-slate-900 text-[#0B1F4D] dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Monitor className="w-3.5 h-3.5 shrink-0" />
              <span>Computador</span>
            </button>
          </div>

          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-950 text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2">
            {guide === 'android' && (
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>Abra o site do Up Vendas no <strong>Google Chrome</strong> do celular.</li>
                <li>Toque no menu de <strong>três pontos</strong> no canto superior direito.</li>
                <li>Escolha <strong>Instalar app</strong> ou <strong>Adicionar à tela inicial</strong>.</li>
                <li>Confirme e abra pelo ícone criado na sua tela inicial.</li>
              </ol>
            )}
            {guide === 'ios' && (
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>Abra o site do Up Vendas no <strong>Safari</strong>.</li>
                <li>Toque no botão <strong>Compartilhar</strong> na barra inferior.</li>
                <li>Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.</li>
                <li>Confirme em <strong>Adicionar</strong> para abrir em tela cheia.</li>
              </ol>
            )}
            {guide === 'desktop' && (
              <ol className="list-decimal pl-5 space-y-1.5">
                <li>Acesse o Up Vendas pelo <strong>Google Chrome</strong> ou <strong>Microsoft Edge</strong>.</li>
                <li>Na barra de endereço, clique no ícone de <strong>Instalar Up Vendas</strong>.</li>
                <li>Confirme em <strong>Instalar</strong> para criar o atalho na área de trabalho.</li>
              </ol>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <a
              href={whatsappSupportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-[#2563EB] dark:text-blue-400 hover:underline"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>Precisa de ajuda para instalar?</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#0B1F4D] dark:bg-[#2563EB] hover:bg-[#102A66] dark:hover:bg-[#1D4ED8] text-white font-bold cursor-pointer self-end sm:self-auto"
            >
              Fechar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
