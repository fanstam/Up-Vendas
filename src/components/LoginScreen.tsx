import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Database,
  KeyRound,
  Lock,
  MessageCircle,
  Moon,
  Play,
  Sun,
  User,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../lib/api';
import type { AuthSession, MpReturnContext } from '../types/pos';
import { FirebaseVerificationModal } from './FirebaseVerificationModal';
import { FullscreenButton } from './FullscreenButton';

interface LoginScreenProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (session: AuthSession) => void;
  onOpenDemo: () => void;
  mpReturn?: MpReturnContext | null;
}

interface MasterStatus {
  envConfigured: boolean;
  requireEmail?: boolean;
  claimed: boolean;
  masterEmail: string;
}

interface PublicPlanCard {
  id: string;
  name: string;
  price: string;
  period: string;
  subtitle: string;
  recommended?: boolean;
  limits: {
    users: string;
    products: string;
    sales: string;
  };
  features: Array<{ label: string; included: boolean }>;
}

const COMMERCIAL_WHATSAPP_NUMBER = '5592995162483';
const COMMERCIAL_WHATSAPP_SUPPORT_URL =
  'https://wa.me/5592995162483?text=Ol%C3%A1!%20Tenho%20d%C3%BAvidas%20sobre%20o%20sistema%20Up%20Vendas';

const PUBLIC_PLANS: PublicPlanCard[] = [
  {
    id: 'plan_essencial',
    name: 'Essencial',
    price: 'R$ 99,90',
    period: '/mês',
    subtitle: 'Ideal para pequenos comércios, bancas e mercadinhos em início de operação.',
    limits: {
      users: 'Até 3 usuários',
      products: 'Até 300 produtos',
      sales: 'Até 1.500 vendas/mês',
    },
    features: [
      { label: 'Frente de Caixa (PDV) e cupom', included: true },
      { label: 'Controle de estoque e reposição', included: true },
      { label: 'Clientes e crediário (fiado)', included: true },
      { label: 'Relatórios gerenciais de vendas', included: true },
      { label: 'Gestão de fornecedores', included: false },
      { label: 'Logo e cores próprias da loja', included: false },
    ],
  },
  {
    id: 'plan_profissional',
    name: 'Profissional',
    price: 'R$ 199,90',
    period: '/mês',
    subtitle: 'Operação completa com múltiplos caixas, serviços, relatórios e identidade própria.',
    recommended: true,
    limits: {
      users: 'Até 12 usuários',
      products: 'Até 3.000 produtos',
      sales: 'Até 10.000 vendas/mês',
    },
    features: [
      { label: 'Frente de Caixa (PDV) e cupom', included: true },
      { label: 'Controle de estoque e leitor por câmera', included: true },
      { label: 'Clientes e crediário (fiado)', included: true },
      { label: 'Relatórios completos e fechamento', included: true },
      { label: 'Gestão de fornecedores e serviços', included: true },
      { label: 'Identidade visual própria (logo e cor)', included: true },
    ],
  },
  {
    id: 'plan_enterprise',
    name: 'Enterprise',
    price: 'R$ 399,90',
    period: '/mês',
    subtitle: 'Escala para redes, supermercados, farmácias e operações multi-turnos.',
    limits: {
      users: 'Até 50 usuários',
      products: 'Até 25.000 produtos',
      sales: 'Até 100.000 vendas/mês',
    },
    features: [
      { label: 'Frente de Caixa (PDV) multi-turnos', included: true },
      { label: 'Estoque completo com alertas de reposição', included: true },
      { label: 'Clientes e crediário (fiado)', included: true },
      { label: 'Relatórios gerenciais e auditoria completa', included: true },
      { label: 'Fornecedores, serviços e permissões por cargo', included: true },
      { label: 'Identidade visual própria e suporte prioritário', included: true },
    ],
  },
];

const FAQ_ITEMS = [
  {
    q: 'Funciona tanto no celular quanto no computador?',
    a: 'Sim. O Up Vendas funciona direto no navegador do computador, notebook, tablet ou celular. No celular ou tablet, você ainda usa a câmera traseira para ler códigos de barras ao cadastrar e repor produtos.',
  },
  {
    q: 'É compatível com impressora térmica de cupom (58mm/80mm) e leitor USB?',
    a: 'Sim. Ao finalizar cada venda no PDV, o sistema gera o comprovante formatado para impressão direta em impressoras térmicas USB/Bluetooth ou folhas A4, além de aceitar qualquer leitor de código de barras USB ou Bluetooth.',
  },
  {
    q: 'Como funciona o teste de 7 dias grátis e o cancelamento?',
    a: 'Você pode testar por 7 dias sem multa ou fidelidade. Caso decida não seguir após o período de avaliação ou em qualquer mês futuro, o cancelamento é feito sem burocracia diretamente pelo suporte ou painel de assinatura.',
  },
  {
    q: 'Consigo controlar vendas no crediário (fiado) e limites por funcionário?',
    a: 'Sim. Os planos incluem cadastro de clientes com histórico de compras, controle de saldo para recebimentos futuros e permissões individuais para cada operador de caixa, estoquista ou gerente.',
  },
];

function buildWhatsAppHref(text: string): string {
  return `https://wa.me/${COMMERCIAL_WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  darkMode,
  onToggleTheme,
  onAuthenticated,
  onOpenDemo,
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

  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [trialPlanName, setTrialPlanName] = useState<string | null>(null);
  const [trialStoreName, setTrialStoreName] = useState('');
  const [trialOwnerName, setTrialOwnerName] = useState('');
  const [trialPhone, setTrialPhone] = useState('');
  const [trialSegment, setTrialSegment] = useState('Supermercado / Mercadinho');
  const [trialSubmitted, setTrialSubmitted] = useState(false);
  const [trialError, setTrialError] = useState('');

  useEffect(() => {
    apiFetch<MasterStatus>('/api/auth/master-status')
      .then((status) => {
        setMasterStatus(status);
        if (status.masterEmail) {
          setMasterEmail(status.masterEmail);
        }
      })
      .catch(() => {
        setMasterStatus({ envConfigured: false, requireEmail: false, claimed: false, masterEmail: '' });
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

  function openTrialModal(planName: string) {
    setTrialPlanName(planName);
    setTrialSubmitted(false);
    setTrialError('');
  }

  function handleTrialSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTrialError('');
    if (!trialStoreName.trim() || !trialOwnerName.trim()) {
      setTrialError('Informe o nome da loja e o seu nome.');
      return;
    }
    const digits = trialPhone.replace(/\D/g, '');
    if (digits.length < 10) {
      setTrialError('Informe um WhatsApp válido com DDD (ex: 11 99999-9999).');
      return;
    }
    setTrialSubmitted(true);
  }

  const needsMasterClaim = masterStatus && !masterStatus.claimed && !masterStatus.envConfigured;

  const trialWhatsAppUrl = buildWhatsAppHref(
    `Olá! Quero testar o Up Vendas por 7 dias grátis no plano ${trialPlanName || 'Profissional'}. Loja: ${trialStoreName || '-'} | Responsável: ${trialOwnerName || '-'} | Segmento: ${trialSegment} | WhatsApp: ${trialPhone || '-'}`
  );

  const floatingWhatsAppUrl = COMMERCIAL_WHATSAPP_SUPPORT_URL;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          <a href="#topo" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <div className="w-8 h-8 rounded-lg bg-teal-700 text-white flex items-center justify-center font-display font-bold text-sm">
              UP
            </div>
            <span className="font-display font-bold text-lg tracking-tight">Up Vendas</span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#recursos" className="hover:text-teal-700 dark:hover:text-teal-400 transition-colors whitespace-nowrap">
              Recursos
            </a>
            <a href="#planos" className="hover:text-teal-700 dark:hover:text-teal-400 transition-colors whitespace-nowrap">
              Planos
            </a>
            <a href="#faq" className="hover:text-teal-700 dark:hover:text-teal-400 transition-colors whitespace-nowrap">
              Dúvidas
            </a>
            <a href="#acesso" className="hover:text-teal-700 dark:hover:text-teal-400 transition-colors whitespace-nowrap">
              Entrar
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <FullscreenButton className="hidden sm:inline-flex dark:border-slate-800" />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Tema Claro' : 'Tema Escuro'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenDemo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Testar PDV</span>
            </button>
          </div>
        </div>
      </header>

      <FirebaseVerificationModal
        open={firebaseModalOpen}
        onClose={() => setFirebaseModalOpen(false)}
      />

      {/* Trial Request Modal */}
      {trialPlanName && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55">
          <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">
                  Teste grátis de 7 dias
                </p>
                <h3 className="font-display text-xl font-bold mt-1">
                  Plano {trialPlanName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTrialPlanName(null)}
                aria-label="Fechar"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {trialSubmitted ? (
              <div className="space-y-4">
                <div className="p-4 rounded-lg border border-teal-200 dark:border-teal-900/60 bg-teal-50 dark:bg-teal-950/30 text-sm text-teal-950 dark:text-teal-100 space-y-1">
                  <p className="font-semibold">Dados prontos para liberação da loja {trialStoreName}.</p>
                  <p className="text-xs text-teal-800 dark:text-teal-300">
                    Envie sua solicitação no WhatsApp para ativarmos seu acesso de 7 dias grátis ou explore o PDV agora mesmo em demonstração.
                  </p>
                </div>

                <div className="flex flex-col gap-2.5">
                  <a
                    href={trialWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Ativar 7 dias grátis no WhatsApp</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setTrialPlanName(null);
                      onOpenDemo();
                    }}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>Abrir PDV em Modo Demonstração</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleTrialSubmit} className="space-y-3.5">
                {trialError && (
                  <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                    {trialError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nome da Loja / Empresa
                  </label>
                  <input
                    type="text"
                    required
                    value={trialStoreName}
                    onChange={(e) => setTrialStoreName(e.target.value)}
                    placeholder="Ex: Mercado Bom Preço"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Seu Nome
                    </label>
                    <input
                      type="text"
                      required
                      value={trialOwnerName}
                      onChange={(e) => setTrialOwnerName(e.target.value)}
                      placeholder="Ex: João Silva"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      WhatsApp com DDD
                    </label>
                    <input
                      type="tel"
                      required
                      value={trialPhone}
                      onChange={(e) => setTrialPhone(e.target.value)}
                      placeholder="(11) 99999-9999"
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Segmento do Comércio
                  </label>
                  <select
                    value={trialSegment}
                    onChange={(e) => setTrialSegment(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  >
                    <option value="Supermercado / Mercadinho">Supermercado / Mercadinho</option>
                    <option value="Loja de Variedades">Loja de Variedades</option>
                    <option value="Açougue e Casa de Carnes">Açougue e Casa de Carnes</option>
                    <option value="Farmácia e Drogaria">Farmácia e Drogaria</option>
                    <option value="Roupas e Calçados">Roupas e Calçados</option>
                    <option value="Restaurante e Lanchonete">Restaurante e Lanchonete</option>
                    <option value="Eletrônicos e Assistência">Eletrônicos e Assistência</option>
                    <option value="Prestação de Serviços">Prestação de Serviços</option>
                  </select>
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  Solicitar Teste de 7 Dias Grátis
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      <main id="topo" className="flex-1">
        {/* Hero + Login Split */}
        <section id="acesso" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-16 lg:pt-14 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
            {/* Value Proposition & Instant Demo CTA */}
            <div className="lg:col-span-7 flex flex-col justify-between p-7 sm:p-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                  Sistema PDV e Gestão Comercial
                </p>
                <h1 className="mt-3 font-display text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-900 dark:text-slate-50 leading-[1.1] [text-wrap:balance]">
                  Frente de caixa rápida, estoque organizado e cupom em segundos.
                </h1>
                <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
                  Atenda no balcão pelo computador ou celular, leia códigos de barras com leitor USB ou câmera traseira,
                  controle vendas no crediário e acompanhe o caixa da loja em tempo real.
                </p>

                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={onOpenDemo}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Testar Agora sem Cadastro</span>
                  </button>
                  <a
                    href="#planos"
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    <span>Ver Planos e Preços</span>
                    <ArrowRight className="w-4 h-4" />
                  </a>
                </div>
              </div>

              <div className="mt-10 pt-7 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-5">
                <div>
                  <div className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">01.</div>
                  <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Simulador Aberto
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Teste vendas, desconto, pagamento misto e comprovante sem criar conta.
                  </p>
                </div>
                <div>
                  <div className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">02.</div>
                  <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Leitor USB e Câmera
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Cadastro contínuo de produtos direto pelo código de barras com bip.
                  </p>
                </div>
                <div>
                  <div className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">03.</div>
                  <h2 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Multiusuário Isolado
                  </h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Permissões por operador, abertura e fechamento de caixa diário.
                  </p>
                </div>
              </div>
            </div>

            {/* Login Panel */}
            <div className="lg:col-span-5 p-7 sm:p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-center">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setTab('company');
                    setError('');
                  }}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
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
                      Informe o usuário e senha fornecidos para sua loja.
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

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Ainda não tem acesso?</span>
                    <button
                      type="button"
                      onClick={() => openTrialModal('Profissional')}
                      className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      Testar 7 dias grátis
                    </button>
                  </div>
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

                  {(!masterStatus?.envConfigured || masterStatus?.requireEmail) && (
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
            </div>
          </div>
        </section>

        {/* Capabilities Bento Section */}
        <section id="recursos" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-16 lg:py-20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                Operação no dia a dia
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight">
                Tudo que o balcão precisa para vender sem fila e sem planilhas.
              </h2>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">01</span>
                <h3 className="mt-2 font-display text-lg font-bold">
                  Frente de Caixa Ágil com Pagamento Misto e Desconto
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Combine PIX, dinheiro com troco automático e cartões na mesma venda, aplique descontos em reais e emita o
                  comprovante pronto para impressora térmica ou folha A4.
                </p>
              </div>

              <div className="lg:col-span-5 p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">02</span>
                <h3 className="mt-2 font-display text-lg font-bold">
                  Cadastro Contínuo por Código de Barras
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Use leitor físico ou a câmera traseira do celular com bip sonoro, checagem instantânea de item já
                  cadastrado e reposição em segundos.
                </p>
              </div>

              <div className="lg:col-span-5 p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">03</span>
                <h3 className="mt-2 font-display text-lg font-bold">
                  Clientes e Crediário (Fiado) Organizado
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Vincule compras ao cliente no ato da venda, consulte histórico de visitas e acompanhe contas em aberto
                  sem caderninhos perdidos.
                </p>
              </div>

              <div className="lg:col-span-7 p-6 sm:p-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">04</span>
                <h3 className="mt-2 font-display text-lg font-bold">
                  Controle de Caixa, Sangria e Relatórios
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Acompanhe abertura de turno, suprimentos, sangrias e faturamento líquido por forma de pagamento em
                  painel único, com histórico completo de vendas.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Plans Comparison */}
        <section id="planos" className="py-16 lg:py-20 border-t border-slate-200 dark:border-slate-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                  Comparativo de Planos
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight">
                  Escolha o plano ideal para o momento da sua loja.
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  Todos os planos contam com 7 dias grátis para teste, sem taxa de implantação ou fidelidade.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenDemo}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors self-start sm:self-auto whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span>Simular PDV antes de assinar</span>
              </button>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
              {PUBLIC_PLANS.map((plan) => (
                <div
                  key={plan.id}
                  className={`relative flex flex-col justify-between p-7 rounded-xl bg-white dark:bg-slate-900 ${
                    plan.recommended
                      ? 'border-2 border-teal-700 dark:border-teal-500'
                      : 'border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="font-display text-xl font-bold">{plan.name}</h3>
                      {plan.recommended && (
                        <span className="px-2.5 py-1 rounded-md bg-teal-700 text-white text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap">
                          Mais escolhido
                        </span>
                      )}
                    </div>

                    <div className="mt-4 flex items-baseline gap-1">
                      <span className="font-display text-3xl font-bold tabular-nums">{plan.price}</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">{plan.period}</span>
                    </div>

                    <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed min-h-[2.5rem]">
                      {plan.subtitle}
                    </p>

                    <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Operadores</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{plan.limits.users}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Catálogo</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{plan.limits.products}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 dark:text-slate-400">Volume mensal</span>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{plan.limits.sales}</span>
                      </div>
                    </div>

                    <ul className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-xs">
                      {plan.features.map((feat) => (
                        <li
                          key={feat.label}
                          className={`flex items-start gap-2.5 ${
                            feat.included
                              ? 'text-slate-700 dark:text-slate-200'
                              : 'text-slate-400 dark:text-slate-600 line-through'
                          }`}
                        >
                          {feat.included ? (
                            <Check className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                          ) : (
                            <X className="w-4 h-4 text-slate-300 dark:text-slate-700 shrink-0 mt-0.5" />
                          )}
                          <span>{feat.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-7 pt-4">
                    <button
                      type="button"
                      onClick={() => openTrialModal(plan.name)}
                      className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${
                        plan.recommended
                          ? 'bg-teal-700 hover:bg-teal-800 text-white'
                          : 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      Testar 7 dias grátis
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-16 lg:py-20">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto">
              <p className="text-xs font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">
                Dúvidas Frequentes
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-bold tracking-tight">
                Respostas rápidas antes de começar
              </h2>
            </div>

            <div className="mt-10 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-900">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      className="w-full px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-2.5">
            <span className="font-display font-bold text-slate-900 dark:text-slate-100">Up Vendas</span>
            <span>· Sistema PDV e Gestão Comercial</span>
          </div>

          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={onOpenDemo}
              className="hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
            >
              Demonstração
            </button>
            <a href="#planos" className="hover:text-teal-700 dark:hover:text-teal-400">
              Planos
            </a>
            <a href="#faq" className="hover:text-teal-700 dark:hover:text-teal-400">
              Dúvidas
            </a>
            <button
              type="button"
              onClick={() => setFirebaseModalOpen(true)}
              className="inline-flex items-center gap-1.5 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              <span>Validar Firebase</span>
            </button>
          </div>
        </div>
      </footer>

      {/* Discrete Floating Commercial WhatsApp Button */}
      <a
        href={floatingWhatsAppUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Falar com comercial no WhatsApp"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm transition-colors whitespace-nowrap print:hidden"
      >
        <MessageCircle className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">Dúvidas no WhatsApp</span>
      </a>
    </div>
  );
};
