import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  Download,
  Handshake,
  Info,
  Instagram,
  KeyRound,
  Lock,
  Menu,
  MessageCircle,
  Moon,
  Play,
  Sun,
  User,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { ApiError, apiFetch } from '../lib/api';
import { type LegalPolicyId } from '../lib/legalPolicies';
import {
  type AuthSession,
  type MpReturnContext,
  type PlatformTeamMember,
  type PlatformTeamPermissions,
  SEGMENT_GROUPS,
  SEGMENT_LABELS,
  UNIFIED_PLAN_PRICES,
  formatUnifiedPlanPriceBRL,
} from '../types/pos';
import { REAL_TESTIMONIALS } from '../data/testimonials';
import { FullscreenButton } from './FullscreenButton';
import { LegalPoliciesModal } from './LegalPoliciesModal';
import { AboutPage } from './landing/AboutPage';
import { AppInstallModal } from './landing/AppInstallModal';
import { TrialSignupModal } from './landing/TrialSignupModal';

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

const HERO_MERCHANT_IMAGE = '/src/assets/images/upvendas_hero_merchant_1798342792669.jpg';
const COMMERCIAL_WHATSAPP_NUMBER = '5592995162483';
const COMMERCIAL_WHATSAPP_SUPPORT_URL =
  'https://wa.me/5592995162483?text=Ol%C3%A1!%20Tenho%20d%C3%BAvidas%20sobre%20o%20sistema%20UP%20Vendas';
const INSTAGRAM_URL = 'https://instagram.com/upvendas_pdv';

const PUBLIC_PLANS: PublicPlanCard[] = [
  {
    id: 'plan_essencial',
    name: 'Essencial',
    price: formatUnifiedPlanPriceBRL(UNIFIED_PLAN_PRICES.plan_essencial.price_monthly),
    period: `/ ${UNIFIED_PLAN_PRICES.plan_essencial.cycle_days} dias`,
    subtitle: 'Ideal para pequenos comércios, bancas e mercadinhos em início de operação.',
    limits: {
      users: '1 usuário',
      products: 'Até 200 produtos/serviços',
      sales: 'Até 500 vendas/mês',
    },
    features: [
      { label: 'Frente de Caixa (PDV) e cupom sem valor fiscal', included: true },
      { label: 'Controle de estoque e reposição', included: true },
      { label: 'Clientes e crediário (fiado)', included: true },
      { label: 'Relatórios gerenciais de vendas', included: true },
      { label: 'Leitor por câmera: a partir do Profissional', included: false },
      { label: 'Gestão de fornecedores', included: false },
      { label: 'Identidade visual própria (logo e cor)', included: false },
    ],
  },
  {
    id: 'plan_profissional',
    name: 'Profissional',
    price: formatUnifiedPlanPriceBRL(UNIFIED_PLAN_PRICES.plan_profissional.price_monthly),
    period: `/ ${UNIFIED_PLAN_PRICES.plan_profissional.cycle_days} dias`,
    subtitle: 'Operação completa com múltiplos caixas, serviços, relatórios e identidade própria.',
    recommended: true,
    limits: {
      users: 'Até 3 usuários com permissões por operador',
      products: 'Até 1.000 produtos/serviços',
      sales: 'Até 2.500 vendas/mês',
    },
    features: [
      { label: 'Frente de Caixa (PDV) e cupom sem valor fiscal', included: true },
      { label: 'Controle de estoque e reposição', included: true },
      { label: 'Leitor por câmera do celular', included: true },
      { label: 'Clientes e crediário (fiado)', included: true },
      { label: 'Relatórios completos e fechamento', included: true },
      { label: 'Gestão de fornecedores e serviços', included: true },
      { label: 'Identidade visual própria (logo e cor)', included: true },
    ],
  },
  {
    id: 'plan_enterprise',
    name: 'Master / Empresarial',
    price: formatUnifiedPlanPriceBRL(UNIFIED_PLAN_PRICES.plan_enterprise.price_monthly),
    period: `/ ${UNIFIED_PLAN_PRICES.plan_enterprise.cycle_days} dias`,
    subtitle: 'Escala ilimitada para redes, supermercados, farmácias e operações multi-turnos.',
    limits: {
      users: 'Usuários ilimitados',
      products: 'Produtos/serviços ilimitados',
      sales: 'Vendas mensais ilimitadas',
    },
    features: [
      { label: 'Frente de Caixa (PDV) multi-turnos', included: true },
      { label: 'Estoque completo com alertas de reposição', included: true },
      { label: 'Leitor por câmera do celular', included: true },
      { label: 'Clientes e crediário (fiado)', included: true },
      { label: 'Relatórios gerenciais e auditoria completa', included: true },
      { label: 'Fornecedores, serviços e permissões por cargo', included: true },
      { label: 'Identidade visual própria e suporte prioritário', included: true },
    ],
  },
];

const OFFER_HIGHLIGHTS = [
  {
    index: '01.',
    title: 'Implantação grátis',
    description: 'Empresa criada e configurada pela nossa equipe.',
  },
  {
    index: '02.',
    title: 'Cadastro inicial grátis',
    description: 'Produtos cadastrados a partir da sua lista/fotos.',
  },
  {
    index: '03.',
    title: 'Primeiro mês grátis',
    description: 'Após os 7 dias de teste, o primeiro mês é por nossa conta. Você só paga a partir do segundo mês.',
  },
];

const FAQ_ITEMS = [
  {
    q: 'O UP Vendas emite nota fiscal?',
    a: 'Não. O sistema emite cupom/comprovante de venda sem valor fiscal e não emite NFC-e, NF-e, SAT ou CF-e. Se a sua loja precisa emitir nota, você pode continuar emitindo pelo meio que já usa e usar o UP Vendas para caixa, estoque, fiado e relatórios.',
  },
  {
    q: 'Preciso de cartão para testar?',
    a: 'Não. Você testa por 7 dias sem cartão e sem compromisso.',
  },
  {
    q: 'O que acontece depois do teste?',
    a: 'Se continuar, o primeiro mês também é grátis. Você só paga a partir do segundo mês, no plano escolhido, sem fidelidade. Se não quiser continuar, é só não seguir — sem multa.',
  },
  {
    q: 'Vocês cadastram meus produtos?',
    a: 'Sim. Na implantação gratuita, cadastramos seus produtos iniciais a partir da lista ou das fotos que você enviar, e aplicamos sua logo e cores.',
  },
  {
    q: 'Funciona no celular?',
    a: 'Sim, no computador, notebook, tablet e celular, direto no navegador. No plano Profissional, a câmera do celular vira leitor de código de barras.',
  },
  {
    q: 'Quais equipamentos preciso?',
    a: 'Nenhum equipamento caro: um computador ou celular já resolve. Se quiser, o sistema funciona com impressora térmica 58mm/80mm e leitor USB.',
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
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  const [showLoginView, setShowLoginView] = useState<boolean>(() => {
    if (mpReturn) return true;
    if (typeof window !== 'undefined' && window.location.hash === '#entrar') return true;
    return false;
  });
  const [showAboutView, setShowAboutView] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#quem-somos') return true;
    return false;
  });

  const [tab, setTab] = useState<'company' | 'reseller' | 'master'>('company');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [resellerEmail, setResellerEmail] = useState('');
  const [resellerPassword, setResellerPassword] = useState('');
  const [masterEmail, setMasterEmail] = useState('');
  const [masterPassword, setMasterPassword] = useState('');
  const [masterConfirm, setMasterConfirm] = useState('');
  const [masterStatus, setMasterStatus] = useState<MasterStatus | null>(null);
  const [masterStatusLoading, setMasterStatusLoading] = useState(true);
  const [masterStatusError, setMasterStatusError] = useState<{
    message: string;
    code?: string;
    hint?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorMeta, setErrorMeta] = useState<{ code?: string; hint?: string } | null>(null);
  const [publicPlans, setPublicPlans] = useState<PublicPlanCard[]>(PUBLIC_PLANS);
  const [totpChallengeToken, setTotpChallengeToken] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [totpEmail, setTotpEmail] = useState('');
  const [totpIsRootMaster, setTotpIsRootMaster] = useState(false);

  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalInitialTab, setLegalInitialTab] = useState<LegalPolicyId>('terms');
  const [trialModalOpen, setTrialModalOpen] = useState(false);
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [activeSegmentGroup, setActiveSegmentGroup] = useState<string>('all');
  const [whatsappWidgetDismissed, setWhatsappWidgetDismissed] = useState(false);

  const [cookieNoticeDismissed, setCookieNoticeDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.localStorage.getItem('upvendas_cookie_notice_ack') === '1';
    } catch {
      return false;
    }
  });

  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  function openLegalPolicy(policyId: LegalPolicyId) {
    setLegalInitialTab(policyId);
    setLegalModalOpen(true);
  }

  function dismissCookieNotice() {
    setCookieNoticeDismissed(true);
    try {
      window.localStorage.setItem('upvendas_cookie_notice_ack', '1');
    } catch {
      // Ignore storage failure
    }
  }

  function openLoginScreen() {
    setMobileMenuOpen(false);
    setShowAboutView(false);
    setError('');
    setErrorMeta(null);
    setShowLoginView(true);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#entrar`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function openAboutScreen() {
    setMobileMenuOpen(false);
    setShowLoginView(false);
    setShowAboutView(true);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}#quem-somos`);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function closeLoginScreen() {
    setError('');
    setErrorMeta(null);
    setShowLoginView(false);
    setShowAboutView(false);
    if (
      typeof window !== 'undefined' &&
      (window.location.hash === '#entrar' || window.location.hash === '#quem-somos')
    ) {
      window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
    }
  }

  function handleDownloadClick() {
    if (isInstallable) {
      void install().then((accepted) => {
        if (!accepted) {
          setInstallModalOpen(true);
        }
      });
      return;
    }
    setInstallModalOpen(true);
  }

  function scrollToSection(id: string) {
    setMobileMenuOpen(false);
    if (showLoginView || showAboutView) {
      closeLoginScreen();
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  }

  async function loadMasterStatus() {
    setMasterStatusLoading(true);
    setMasterStatusError(null);
    try {
      const status = await apiFetch<MasterStatus>('/api/auth/master-status');
      setMasterStatus(status);
    } catch (err) {
      if (err instanceof ApiError) {
        setMasterStatusError({
          message: err.message,
          code: err.code,
          hint: err.hint,
        });
      } else {
        setMasterStatusError({
          message: 'Não foi possível verificar o status do acesso Master no servidor.',
          code: 'MASTER_STATUS_UNREACHABLE',
          hint: 'Verifique sua conexão com a internet ou os logs da função /api na Vercel.',
        });
      }
    } finally {
      setMasterStatusLoading(false);
    }
  }

  useEffect(() => {
    if (showLoginView && !masterStatus) {
      void loadMasterStatus();
    }
  }, [showLoginView, masterStatus]);

  useEffect(() => {
    if (mpReturn) {
      setShowLoginView(true);
    }
  }, [mpReturn]);

  useEffect(() => {
    const onHashChange = () => {
      if (window.location.hash === '#entrar') {
        setShowLoginView(true);
        setShowAboutView(false);
      } else if (window.location.hash === '#quem-somos') {
        setShowAboutView(true);
        setShowLoginView(false);
      } else if (window.location.hash === '') {
        setShowLoginView(false);
        setShowAboutView(false);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiFetch<
      Array<{
        id: string;
        name: string;
        price_monthly: number;
        cycle_days: number;
      }>
    >('/api/auth/public-plans')
      .then((res) => {
        if (cancelled || !Array.isArray(res) || res.length === 0) return;
        const byId = new Map(res.map((p) => [p.id, p]));
        setPublicPlans(
          PUBLIC_PLANS.map((card) => {
            const live = byId.get(card.id);
            if (!live || typeof live.price_monthly !== 'number' || !Number.isFinite(live.price_monthly)) {
              return card;
            }
            return {
              ...card,
              price: formatUnifiedPlanPriceBRL(live.price_monthly),
              period: live.cycle_days ? `/ ${live.cycle_days} dias` : card.period,
            };
          })
        );
      })
      .catch(() => {
        // Keep unified defaults if API is temporarily unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCompanySubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setErrorMeta(null);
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
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorMeta(err.code || err.hint ? { code: err.code, hint: err.hint } : null);
      } else {
        setError('Não foi possível entrar. Verifique seus dados e conexão.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleResellerSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setErrorMeta(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        mode: 'reseller';
        token: string;
        reseller: AuthSession['reseller'];
      }>('/api/auth/reseller-login', {
        method: 'POST',
        body: JSON.stringify({ email: resellerEmail, password: resellerPassword }),
      });
      if (!res || typeof res.token !== 'string' || !res.token || !res.reseller) {
        throw new ApiError('Resposta de autenticação inválida do servidor.', 502);
      }
      onAuthenticated({
        mode: 'reseller',
        token: res.token,
        reseller: res.reseller,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorMeta(err.code || err.hint ? { code: err.code, hint: err.hint } : null);
      } else {
        setError('Não foi possível entrar como revendedor. Verifique seus dados e conexão.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleMasterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setErrorMeta(null);
    const needsClaim = masterStatus && !masterStatus.claimed && !masterStatus.envConfigured;

    if (needsClaim && masterPassword.length < 6) {
      setError('A senha Master deve ter pelo menos 6 caracteres.');
      return;
    }

    if (needsClaim && masterPassword !== masterConfirm) {
      setError('As senhas digitadas não conferem.');
      return;
    }

    setLoading(true);
    try {
      const endpoint = needsClaim ? '/api/auth/master-claim' : '/api/auth/master-login';
      const payload = needsClaim
        ? {
            email: masterEmail,
            password: masterPassword,
            confirmPassword: masterConfirm,
          }
        : {
            email: masterEmail,
            password: masterPassword,
          };
      const res = await apiFetch<{
        mode?: 'master';
        token?: string;
        masterEmail?: string;
        isRootMaster?: boolean;
        teamMember?: PlatformTeamMember | null;
        masterPermissions?: PlatformTeamPermissions;
        requires2FA?: boolean;
        challengeToken?: string;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res?.requires2FA && res.challengeToken) {
        setTotpChallengeToken(res.challengeToken);
        setTotpEmail(res.masterEmail || masterEmail);
        setTotpIsRootMaster(Boolean(res.isRootMaster));
        setTotpCode('');
        return;
      }
      if (!res || typeof res.token !== 'string' || !res.token) {
        throw new ApiError('Resposta de autenticação Master inválida do servidor.', 502);
      }
      onAuthenticated({
        mode: 'master',
        token: res.token,
        masterEmail: res.masterEmail || masterEmail,
        isRootMaster: res.isRootMaster,
        teamMember: res.teamMember ?? null,
        masterPermissions: res.masterPermissions,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorMeta(err.code || err.hint ? { code: err.code, hint: err.hint } : null);
        if (err.status === 409) {
          void loadMasterStatus();
        }
      } else {
        setError('Não foi possível comunicar com o servidor para concluir a autenticação Master.');
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleMaster2FASubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setErrorMeta(null);
    const cleaned = totpCode.trim();
    if (!cleaned) {
      setError('Informe o código de 6 dígitos do aplicativo autenticador ou um código de recuperação.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{
        mode: 'master';
        token: string;
        masterEmail: string;
        isRootMaster?: boolean;
        teamMember?: PlatformTeamMember | null;
        masterPermissions?: PlatformTeamPermissions;
      }>('/api/auth/master-login-2fa', {
        method: 'POST',
        body: JSON.stringify({
          challengeToken: totpChallengeToken,
          code: cleaned,
        }),
      });
      if (!res || typeof res.token !== 'string' || !res.token) {
        throw new ApiError('Resposta de validação 2FA inválida do servidor.', 502);
      }
      setTotpChallengeToken('');
      setTotpCode('');
      onAuthenticated({
        mode: 'master',
        token: res.token,
        masterEmail: res.masterEmail,
        isRootMaster: res.isRootMaster,
        teamMember: res.teamMember ?? null,
        masterPermissions: res.masterPermissions,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorMeta(err.code || err.hint ? { code: err.code, hint: err.hint } : null);
      } else {
        setError('Não foi possível validar o código 2FA.');
      }
    } finally {
      setLoading(false);
    }
  }

  const needsMasterClaim = masterStatus && !masterStatus.claimed && !masterStatus.envConfigured;

  const visibleSegmentGroups =
    activeSegmentGroup === 'all'
      ? SEGMENT_GROUPS
      : SEGMENT_GROUPS.filter((g) => g.label === activeSegmentGroup);

  // Dedicated About Page ("Quem somos")
  if (showAboutView) {
    return (
      <>
        <LegalPoliciesModal
          open={legalModalOpen}
          initialTab={legalInitialTab}
          onClose={() => setLegalModalOpen(false)}
        />
        <TrialSignupModal
          open={trialModalOpen}
          onClose={() => setTrialModalOpen(false)}
          onOpenLegalPolicy={openLegalPolicy}
          onOpenDemo={onOpenDemo}
          whatsappNumber={COMMERCIAL_WHATSAPP_NUMBER}
          heroThumbSrc={HERO_MERCHANT_IMAGE}
        />
        <AboutPage
          darkMode={darkMode}
          onToggleTheme={onToggleTheme}
          onBack={closeLoginScreen}
          onOpenTrial={() => setTrialModalOpen(true)}
          onOpenDemo={onOpenDemo}
          onOpenLegalPolicy={openLegalPolicy}
          whatsappSupportUrl={COMMERCIAL_WHATSAPP_SUPPORT_URL}
          instagramUrl={INSTAGRAM_URL}
        />
      </>
    );
  }

  // Dedicated Login Screen (Empresa / Revendedor / Master)
  if (showLoginView) {
    return (
      <div className="min-h-screen flex flex-col bg-[#03173C] text-white transition-colors">
        <header className="border-b border-white/10 bg-[#03173C]/95 backdrop-blur-sm">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={closeLoginScreen}
              className="inline-flex items-center gap-2 text-sm font-semibold text-blue-100 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Voltar ao site</span>
            </button>

            <a
              href="#topo"
              onClick={(e) => {
                e.preventDefault();
                closeLoginScreen();
              }}
              className="flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <img
                src="/logo.jpg"
                alt="UP Vendas"
                className="w-8 h-8 rounded-lg object-cover border border-white/15 shrink-0"
              />
              <span className="font-display font-extrabold text-base tracking-normal text-white">
                UP <span className="text-[#60A5FA]">Vendas</span>
              </span>
            </a>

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

        <LegalPoliciesModal
          open={legalModalOpen}
          initialTab={legalInitialTab}
          onClose={() => setLegalModalOpen(false)}
        />

        <TrialSignupModal
          open={trialModalOpen}
          onClose={() => setTrialModalOpen(false)}
          onOpenLegalPolicy={openLegalPolicy}
          onOpenDemo={onOpenDemo}
          whatsappNumber={COMMERCIAL_WHATSAPP_NUMBER}
          heroThumbSrc={HERO_MERCHANT_IMAGE}
        />

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-10">
          <div className="w-full max-w-md p-6 sm:p-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl">
            <div className="flex items-center gap-3 mb-5 pb-4 border-b border-slate-200 dark:border-slate-800">
              <img
                src="/logo.jpg"
                alt="UP Vendas"
                className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
              <div className="min-w-0">
                <h1 className="font-display font-extrabold text-base tracking-normal text-[#0B1F4D] dark:text-white truncate">
                  Entrar no UP Vendas
                </h1>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400 truncate">
                  Acesso ao Sistema PDV &amp; Gestão
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setTab('company');
                  setError('');
                  setErrorMeta(null);
                }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'company'
                    ? 'bg-white dark:bg-slate-900 text-[#0B1F4D] dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Building2 className="w-4 h-4 shrink-0" />
                <span>Empresa</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('reseller');
                  setError('');
                  setErrorMeta(null);
                }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'reseller'
                    ? 'bg-white dark:bg-slate-900 text-[#0B1F4D] dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Handshake className="w-4 h-4 shrink-0" />
                <span>Revendedor</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('master');
                  setError('');
                  setErrorMeta(null);
                }}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-md text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  tab === 'master'
                    ? 'bg-white dark:bg-slate-900 text-[#0B1F4D] dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <KeyRound className="w-4 h-4 shrink-0" />
                <span>Master</span>
              </button>
            </div>

            {mpReturn && (
              <div className="mb-5 p-3.5 rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 text-sm text-[#0B1F4D] dark:text-blue-200">
                Retorno do Mercado Pago detectado
                {mpReturn.invoiceId ? ` (fatura ${mpReturn.invoiceId})` : ''}. Entre com a conta da empresa para verificar o status e concluir a atualização da assinatura.
              </div>
            )}

            {error && errorMeta?.code === 'SUBSCRIPTION_SUSPENDED' ? (
              <div
                role="alert"
                className="mb-5 p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-sm text-amber-950 dark:text-amber-100 space-y-2.5"
              >
                <p className="font-extrabold">Assinatura suspensa para regularização</p>
                <p className="text-xs sm:text-sm leading-relaxed">{error}</p>
                <p className="text-xs text-amber-900/90 dark:text-amber-200/90 leading-relaxed">
                  Todos os produtos, clientes, vendas e relatórios da sua loja permanecem preservados. Assim que o pagamento for confirmado, o acesso é reativado automaticamente.
                </p>
                <a
                  href={buildWhatsAppHref(
                    `Olá! Preciso regularizar minha assinatura do UP Vendas para reativar a conta ${username ? `(${username})` : ''}.`
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-bold transition-colors"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>Solicitar link PIX no WhatsApp</span>
                </a>
              </div>
            ) : error ? (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-sm font-medium text-red-700 dark:text-red-300 space-y-1.5"
              >
                <p className="font-semibold">{error}</p>
                {errorMeta?.hint && (
                  <p className="text-xs text-red-600 dark:text-red-300/90 leading-relaxed">{errorMeta.hint}</p>
                )}
                {errorMeta?.code && (
                  <p className="text-[11px] font-mono uppercase tracking-wide text-red-600/90 dark:text-red-400">
                    Código: {errorMeta.code}
                  </p>
                )}
              </div>
            ) : null}

            {tab === 'company' ? (
              <form onSubmit={handleCompanySubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-50">
                    Entrar na Empresa
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Informe o usuário e senha fornecidos para sua loja.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Usuário de acesso
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="ex: mercado.admin"
                      className="w-full pl-9 pr-3 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-9 pr-3 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm sm:text-base font-bold transition-colors cursor-pointer"
                >
                  {loading ? 'Autenticando...' : 'Acessar Painel da Empresa'}
                </button>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <span>Ainda não tem acesso?</span>
                  <button
                    type="button"
                    onClick={() => setTrialModalOpen(true)}
                    className="font-bold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Começar teste grátis
                  </button>
                </div>
              </form>
            ) : tab === 'reseller' ? (
              <form onSubmit={handleResellerSubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-50">
                    Portal do Revendedor
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Acompanhe sua carteira de lojas vinculadas, código de indicação e comissões.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    E-mail do revendedor
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={resellerEmail}
                      onChange={(e) => setResellerEmail(e.target.value)}
                      placeholder="voce@empresa.com"
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      value={resellerPassword}
                      onChange={(e) => setResellerPassword(e.target.value)}
                      placeholder="Sua senha de revendedor"
                      className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-lg bg-[#0B1F4D] dark:bg-[#2563EB] hover:bg-[#102A66] dark:hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  {loading ? 'Autenticando...' : 'Acessar Painel do Revendedor'}
                </button>
              </form>
            ) : masterStatusLoading && !masterStatus ? (
              <div role="status" aria-label="Verificando acesso Master" className="space-y-4 py-2 animate-pulse">
                <div className="space-y-2">
                  <div className="h-6 w-52 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-4 w-full rounded bg-slate-200/70 dark:bg-slate-800" />
                </div>
                <div className="space-y-2">
                  <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-10 w-full rounded-lg bg-slate-200/80 dark:bg-slate-800" />
                </div>
                <div className="space-y-2">
                  <div className="h-4 w-24 rounded bg-slate-200 dark:bg-slate-700" />
                  <div className="h-10 w-full rounded-lg bg-slate-200/80 dark:bg-slate-800" />
                </div>
                <div className="h-11 w-full rounded-lg bg-slate-300/80 dark:bg-slate-700" />
              </div>
            ) : masterStatusError && !masterStatus ? (
              <div className="space-y-4">
                <div
                  role="alert"
                  className="p-4 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-sm text-slate-900 dark:text-amber-100 space-y-2"
                >
                  <p className="font-bold">Não foi possível consultar a Configuração Inicial Master</p>
                  <p className="text-sm text-slate-700 dark:text-amber-200">{masterStatusError.message}</p>
                  {masterStatusError.hint && (
                    <p className="text-xs text-slate-700 dark:text-amber-300/90 leading-relaxed">
                      {masterStatusError.hint}
                    </p>
                  )}
                  {masterStatusError.code && (
                    <p className="text-[11px] font-mono uppercase tracking-wide text-amber-800 dark:text-amber-300">
                      Código: {masterStatusError.code}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void loadMasterStatus()}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#0B1F4D] dark:bg-[#2563EB] hover:bg-[#102A66] dark:hover:bg-[#1D4ED8] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  Verificar conexão novamente
                </button>
              </div>
            ) : totpChallengeToken ? (
              <form onSubmit={handleMaster2FASubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-50">
                    Verificação em 2 Etapas (2FA)
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Conta {totpIsRootMaster ? 'Master' : 'Equipe'}: <strong>{totpEmail}</strong>. Digite o código de 6 dígitos do seu aplicativo autenticador ou um código de recuperação.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Código 2FA ou recuperação
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="one-time-code"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                    placeholder="000000 ou XXXX-XXXX"
                    className="w-full px-3 py-2.5 text-center font-mono text-lg font-bold tracking-widest rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 px-4 rounded-lg bg-[#0B1F4D] dark:bg-[#2563EB] hover:bg-[#102A66] dark:hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm sm:text-base font-bold transition-colors cursor-pointer"
                  >
                    {loading ? 'Validando...' : 'Validar código e entrar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTotpChallengeToken('');
                      setTotpCode('');
                      setError('');
                      setErrorMeta(null);
                    }}
                    className="w-full py-2 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Voltar ao login
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleMasterSubmit} className="space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-50">
                    {needsMasterClaim ? 'Configuração Inicial Master' : 'Painel Administrativo Master'}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    {needsMasterClaim
                      ? 'Primeiro acesso detectado. Defina o e-mail e a senha do proprietário da plataforma para proteger o controle geral.'
                      : 'Acesso exclusivo para o Administrador Master e equipe interna autorizada da UP Vendas.'}
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    {needsMasterClaim
                      ? 'E-mail do Administrador Master'
                      : masterStatus?.envConfigured && !masterStatus?.requireEmail
                        ? 'E-mail de acesso (obrigatório para equipe interna)'
                        : 'E-mail de acesso'}
                  </label>
                  <input
                    type="email"
                    required={Boolean(needsMasterClaim || !masterStatus?.envConfigured || masterStatus?.requireEmail)}
                    value={masterEmail}
                    onChange={(e) => setMasterEmail(e.target.value)}
                    placeholder={
                      masterStatus?.envConfigured && !masterStatus?.requireEmail && !needsMasterClaim
                        ? 'equipe@upvendas.com (ou deixe vazio para Master)'
                        : 'equipe@upvendas.com'
                    }
                    className="w-full px-3 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                  />
                </div>

                <div>
                  <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    {needsMasterClaim ? 'Defina a Senha Master (mín. 6 caracteres)' : 'Senha de acesso'}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={needsMasterClaim ? 6 : 1}
                    value={masterPassword}
                    onChange={(e) => setMasterPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                  />
                </div>

                {needsMasterClaim && (
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                      Confirme a Senha Master
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={masterConfirm}
                      onChange={(e) => setMasterConfirm(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3 py-2.5 text-base sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]/30 focus:border-[#2563EB]"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-lg bg-[#0B1F4D] dark:bg-[#2563EB] hover:bg-[#102A66] dark:hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm sm:text-base font-bold transition-colors cursor-pointer"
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
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FB] dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* 3-Zone Top Bar (Deep Navy) */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#03173C]/95 backdrop-blur-sm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
          {/* Zone 1: Brand wordmark */}
          <a
            href="#topo"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('topo');
            }}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0"
          >
            <img
              src="/logo.jpg"
              alt="UP Vendas"
              className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
            />
            <span className="font-display font-extrabold text-lg tracking-normal text-white">
              UP <span className="text-[#60A5FA]">Vendas</span>
            </span>
          </a>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-blue-100/90">
            <a href="#recursos" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Recursos
            </a>
            <a href="#segmentos" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Segmentos
            </a>
            <a href="#planos" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Planos
            </a>
            <button
              type="button"
              onClick={openAboutScreen}
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Quem somos
            </button>
            <a href="#faq" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Dúvidas
            </a>
          </nav>

          {/* Zone 3: Single primary action ("Entrar") + mobile menu */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openLoginScreen}
              className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
              className="hidden md:inline-flex p-2 rounded-lg border border-white/15 bg-white/5 text-blue-100 hover:bg-white/10 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 rounded-lg border border-white/15 bg-white/5 text-white hover:bg-white/10 transition-colors cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/10 bg-[#041B47] px-4 py-4 space-y-3">
            <nav className="flex flex-col space-y-1 text-sm font-semibold text-blue-50">
              <a
                href="#oferta"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('oferta');
                }}
                className="px-3 py-2.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                Implantação grátis
              </a>
              <a
                href="#recursos"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('recursos');
                }}
                className="px-3 py-2.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                Recursos
              </a>
              <a
                href="#segmentos"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('segmentos');
                }}
                className="px-3 py-2.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                Segmentos
              </a>
              <a
                href="#planos"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('planos');
                }}
                className="px-3 py-2.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                Planos
              </a>
              <button
                type="button"
                onClick={openAboutScreen}
                className="text-left px-3 py-2.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
              >
                Quem somos
              </button>
              <a
                href="#faq"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('faq');
                }}
                className="px-3 py-2.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                Dúvidas
              </a>
            </nav>

            <div className="pt-3 border-t border-white/10 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setTrialModalOpen(true);
                }}
                className="w-full py-3 px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold cursor-pointer"
              >
                Começar teste grátis
              </button>
              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-white/15 bg-white/5 text-blue-100 text-xs font-semibold cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  <span>{darkMode ? 'Tema claro' : 'Tema escuro'}</span>
                </button>
                <FullscreenButton className="border-white/15 bg-white/5 text-blue-100 hover:bg-white/10" />
              </div>
            </div>
          </div>
        )}
      </header>

      <LegalPoliciesModal
        open={legalModalOpen}
        initialTab={legalInitialTab}
        onClose={() => setLegalModalOpen(false)}
      />

      <TrialSignupModal
        open={trialModalOpen}
        onClose={() => setTrialModalOpen(false)}
        onOpenLegalPolicy={openLegalPolicy}
        onOpenDemo={onOpenDemo}
        whatsappNumber={COMMERCIAL_WHATSAPP_NUMBER}
        heroThumbSrc={HERO_MERCHANT_IMAGE}
      />

      <AppInstallModal
        open={installModalOpen}
        onClose={() => setInstallModalOpen(false)}
        isInstallable={isInstallable}
        isInstalled={isInstalled}
        isIOS={isIOS}
        onInstall={install}
        whatsappSupportUrl={COMMERCIAL_WHATSAPP_SUPPORT_URL}
      />

      <main id="topo" className="flex-1">
        {/* 1. HERO SECTION */}
        <section className="relative overflow-hidden bg-[#03173C] text-white">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(37,99,235,0.28),transparent_58%),radial-gradient(ellipse_at_bottom_left,rgba(20,184,166,0.14),transparent_55%)]"
          />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-12 sm:pt-14 sm:pb-16 lg:pt-16 lg:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <div className="lg:col-span-6 text-center lg:text-left">
                <p className="text-xs sm:text-sm font-bold tracking-wider uppercase text-teal-300">
                  PDV E GESTÃO PARA O PEQUENO COMÉRCIO
                </p>

                <h1 className="mt-3 font-display text-[clamp(2rem,4vw,3.15rem)] font-extrabold tracking-normal leading-[1.12] text-white [text-wrap:balance]">
                  PDV simples para sua loja vender, controlar estoque e fiado — sem planilha
                </h1>

                <p className="mt-4 text-base sm:text-lg text-blue-100/90 leading-relaxed max-w-xl mx-auto lg:mx-0">
                  Frente de caixa no computador ou no celular, com pagamento misto (Pix, dinheiro e cartão), leitor por câmera, impressora térmica e relatórios. A partir de R$ 39,90/mês, sem fidelidade.
                </p>

                {/* Primary & Secondary CTAs only */}
                <div className="mt-7 flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3">
                  <button
                    type="button"
                    onClick={() => setTrialModalOpen(true)}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm sm:text-base font-extrabold shadow-md transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
                  >
                    <span>Começar teste grátis</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenDemo}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full border border-white/35 bg-white/10 hover:bg-white/15 text-white text-sm sm:text-base font-bold transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
                  >
                    <Play className="w-4 h-4 fill-current text-teal-300 shrink-0" />
                    <span>Simular PDV sem cadastro</span>
                  </button>
                </div>

                <p className="mt-5 text-xs sm:text-sm text-blue-100/85 font-medium leading-relaxed max-w-xl mx-auto lg:mx-0">
                  7 dias de teste + implantação e cadastro inicial grátis + primeiro mês grátis após o teste. Sem cartão para testar e sem fidelidade.
                </p>
              </div>

              {/* Hero Commercial Showcase Image */}
              <div className="lg:col-span-6 flex items-center justify-center">
                {!heroImgFailed ? (
                  <div className="relative w-full max-w-[520px] rounded-2xl overflow-hidden bg-[#03173C]">
                    <img
                      src={HERO_MERCHANT_IMAGE}
                      alt="Empreendedora utilizando o UP Vendas PDV em notebook com leitor de código de barras e impressora térmica"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-auto object-cover"
                    />
                  </div>
                ) : (
                  <div className="w-full max-w-[440px] aspect-[4/3] rounded-2xl border border-white/15 bg-[#071F4D] flex flex-col items-center justify-center gap-4 p-8 text-center">
                    <img
                      src="/logo.jpg"
                      alt="UP Vendas"
                      className="w-20 h-20 rounded-2xl object-cover border-2 border-[#2563EB]"
                    />
                    <div>
                      <p className="font-display text-xl font-extrabold text-white">UP Vendas PDV</p>
                      <p className="mt-1 text-sm text-blue-200">
                        Frente de caixa, estoque, fiado e relatórios no mesmo lugar.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 2. OFFER SECTION — "A gente deixa sua loja pronta para você" */}
        <section
          id="oferta"
          className="bg-[#0B1F4D] text-white border-b border-white/10 py-14 lg:py-16"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-wider text-teal-300">
                Comece sem trabalho inicial
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-white [text-wrap:balance]">
                A gente deixa sua loja pronta para você
              </h2>
              <p className="mt-3 text-base text-blue-100/90 leading-relaxed">
                Na implantação, nossa equipe cria sua empresa no sistema, aplica sua logo e cores e cadastra seus produtos iniciais a partir da lista ou das fotos que você enviar. Você só começa a vender.
              </p>
            </div>

            <div className="mt-9 grid grid-cols-1 md:grid-cols-3 gap-5">
              {OFFER_HIGHLIGHTS.map((item) => (
                <div
                  key={item.title}
                  className="p-6 rounded-2xl border border-white/15 bg-white/5"
                >
                  <span className="font-mono text-sm font-bold text-teal-300">{item.index}</span>
                  <h3 className="mt-2 font-display text-lg font-bold tracking-normal text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm text-blue-100/85 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CAPABILITIES / RECURSOS */}
        <section
          id="recursos"
          className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 py-16 lg:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                Funcionalidades do dia a dia
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white [text-wrap:balance]">
                Tudo que o balcão precisa para vender sem fila e sem planilhas.
              </h2>
              <p className="mt-3 text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                Atenda no balcão pelo computador ou celular, leia códigos de barras com leitor USB ou câmera traseira, controle vendas no crediário e acompanhe o caixa da loja em tempo real.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 p-6 sm:p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60">
                <span className="font-mono text-sm font-bold text-teal-600 dark:text-teal-400">01.</span>
                <h3 className="mt-2 font-display text-lg sm:text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-100">
                  Frente de Caixa Ágil com Pagamento Misto e Desconto
                </h3>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Combine PIX, dinheiro com troco automático e cartões na mesma venda, aplique descontos em reais e emita o comprovante sem valor fiscal pronto para impressora térmica ou folha A4.
                </p>
              </div>

              <div className="lg:col-span-5 p-6 sm:p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60">
                <span className="font-mono text-sm font-bold text-teal-600 dark:text-teal-400">02.</span>
                <h3 className="mt-2 font-display text-lg sm:text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-100">
                  Cadastro Contínuo por Código de Barras
                </h3>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Use leitor físico USB ou, a partir do plano Profissional, a câmera traseira do celular com bip sonoro para checagem instantânea e reposição rápida.
                </p>
              </div>

              <div className="lg:col-span-5 p-6 sm:p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60">
                <span className="font-mono text-sm font-bold text-teal-600 dark:text-teal-400">03.</span>
                <h3 className="mt-2 font-display text-lg sm:text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-100">
                  Clientes e Crediário (Fiado) Organizado
                </h3>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Vincule compras ao cliente no ato da venda, consulte histórico de visitas e acompanhe contas em aberto sem caderninhos perdidos.
                </p>
              </div>

              <div className="lg:col-span-7 p-6 sm:p-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60">
                <span className="font-mono text-sm font-bold text-teal-600 dark:text-teal-400">04.</span>
                <h3 className="mt-2 font-display text-lg sm:text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-slate-100">
                  Controle de Caixa, Sangria e Relatórios
                </h3>
                <p className="mt-2 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Acompanhe abertura de turno, suprimentos, sangrias e faturamento líquido por forma de pagamento em painel único, com histórico completo de vendas.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* BUSINESS SEGMENTS SECTION (without example counts) */}
        <section
          id="segmentos"
          className="bg-[#F4F7FB] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 py-16 lg:py-20"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                  Segmentos Empresariais
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white [text-wrap:balance]">
                  Feito para diferentes ramos de comércio e serviços.
                </h2>
                <p className="mt-2 text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  De mercadinhos e restaurantes a oficinas, salões de beleza e assistência técnica — cada loja opera em ambiente isolado com configurações ajustadas ao seu ramo.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setTrialModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-bold transition-colors self-start lg:self-auto whitespace-nowrap cursor-pointer"
              >
                <span>Começar teste grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>

            {/* Interactive Group Filter Tabs */}
            <div className="mt-8 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveSegmentGroup('all')}
                className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                  activeSegmentGroup === 'all'
                    ? 'bg-[#0B1F4D] dark:bg-[#2563EB] text-white'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#2563EB]/50'
                }`}
              >
                Todos os grupos
              </button>
              {SEGMENT_GROUPS.map((group) => (
                <button
                  key={group.label}
                  type="button"
                  onClick={() => setActiveSegmentGroup(group.label)}
                  className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer ${
                    activeSegmentGroup === group.label
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-[#2563EB]/50'
                  }`}
                >
                  {group.label}
                </button>
              ))}
            </div>

            {/* Clean Spaced Segment Lists */}
            <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleSegmentGroups.map((group) => (
                <div
                  key={group.label}
                  className="p-5 sm:p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                >
                  <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
                    <h3 className="font-display text-base font-bold tracking-normal text-[#0B1F4D] dark:text-white leading-snug">
                      {group.label}
                    </h3>
                  </div>
                  <ul className="mt-3.5 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-sm leading-snug">
                    {group.segments.map((segKey) => (
                      <li
                        key={segKey}
                        className="text-slate-700 dark:text-slate-200 font-medium tracking-normal break-words"
                      >
                        {SEGMENT_LABELS[segKey]}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* QUEM JÁ USA — Ready for real authorized merchant testimonials */}
        <section
          id="quem-usa"
          className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 py-14 lg:py-16"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                Quem já usa
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white [text-wrap:balance]">
                Relatos reais de lojistas
              </h2>
            </div>

            {REAL_TESTIMONIALS.length > 0 ? (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {REAL_TESTIMONIALS.map((item) => (
                  <blockquote
                    key={item.id}
                    className="p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-[#F4F7FB] dark:bg-slate-950/60 flex flex-col justify-between gap-4"
                  >
                    <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed">
                      &ldquo;{item.quote}&rdquo;
                    </p>
                    <footer className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs sm:text-sm">
                      <div className="font-bold text-[#0B1F4D] dark:text-white">{item.authorName}</div>
                      <div className="text-slate-600 dark:text-slate-400">
                        {item.businessName} · {item.segment}
                        {item.city ? ` · ${item.city}` : ''}
                      </div>
                    </footer>
                  </blockquote>
                ))}
              </div>
            ) : (
              <div className="mt-7 p-6 sm:p-8 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-[#F4F7FB] dark:bg-slate-950/60 flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="max-w-2xl space-y-1.5">
                  <h3 className="font-display text-base sm:text-lg font-bold text-[#0B1F4D] dark:text-white">
                    Espaço reservado para depoimentos reais
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Não publicamos avaliações ou depoimentos fictícios. Assim que nossos clientes autorizarem a divulgação de suas experiências, elas aparecerão aqui com nome e segmento reais.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <a
                    href={buildWhatsAppHref('Olá! Já uso o UP Vendas e gostaria de enviar um depoimento real sobre o sistema.')}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold text-[#0B1F4D] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
                    <span>Enviar meu relato</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 3. PLANS COMPARISON */}
        <section
          id="planos"
          className="py-16 lg:py-20 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                  Comparativo de Planos
                </p>
                <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white [text-wrap:balance]">
                  Escolha o plano ideal para o momento da sua loja.
                </h2>
                <p className="mt-2 text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Todos os planos têm ciclo de 30 dias, sem taxa de implantação ou fidelidade.
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenDemo}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-bold text-[#0B1F4D] dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors self-start sm:self-auto whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                <span>Simular PDV sem cadastro</span>
              </button>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
              {publicPlans.map((plan) => (
                <div
                  key={plan.id}
                  className={`relative flex flex-col justify-between p-7 rounded-2xl bg-[#F8FAFC] dark:bg-slate-950 ${
                    plan.recommended
                      ? 'border-2 border-[#2563EB] dark:border-blue-500 shadow-sm'
                      : 'border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-baseline justify-between gap-3">
                      <h3 className="font-display text-xl font-bold tracking-normal text-[#0B1F4D] dark:text-white">
                        {plan.name}
                      </h3>
                      {plan.recommended && (
                        <span className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400 whitespace-nowrap">
                          Recomendado
                        </span>
                      )}
                    </div>

                    <div className="mt-4 flex items-baseline gap-1.5">
                      <span className="font-display text-3xl sm:text-4xl font-extrabold tabular-nums text-[#0B1F4D] dark:text-white">
                        {plan.price}
                      </span>
                      <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">{plan.period}</span>
                    </div>

                    <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed min-h-[2.75rem]">
                      {plan.subtitle}
                    </p>

                    <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">Limite de usuários</span>
                        <span className="font-bold text-[#0B1F4D] dark:text-slate-100 text-right tabular-nums">
                          {plan.limits.users}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">Produtos/serviços</span>
                        <span className="font-bold text-[#0B1F4D] dark:text-slate-100 text-right tabular-nums">
                          {plan.limits.products}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-300 font-medium">Vendas mensais</span>
                        <span className="font-bold text-[#0B1F4D] dark:text-slate-100 text-right tabular-nums">
                          {plan.limits.sales}
                        </span>
                      </div>
                    </div>

                    <ul className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-sm">
                      {plan.features.map((feat) => (
                        <li
                          key={feat.label}
                          className={`flex items-start gap-2.5 ${
                            feat.included
                              ? 'text-slate-800 dark:text-slate-100 font-medium'
                              : 'text-slate-500 dark:text-slate-500 line-through'
                          }`}
                        >
                          {feat.included ? (
                            <Check className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                          ) : (
                            <X className="w-4 h-4 text-slate-400 dark:text-slate-600 shrink-0 mt-0.5" />
                          )}
                          <span>{feat.label}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-7 pt-4">
                    <a
                      href={buildWhatsAppHref(
                        `Olá! Quero começar o teste grátis no plano ${plan.name} (${plan.price}/30 dias) do UP Vendas.`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`w-full py-3 px-4 rounded-xl text-sm font-bold transition-colors inline-flex items-center justify-center gap-2 ${
                        plan.recommended
                          ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                          : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-[#0B1F4D] dark:text-slate-100'
                      }`}
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" />
                      <span>Escolher plano</span>
                    </a>
                  </div>
                </div>
              ))}
            </div>

            {/* Offer repetition below plans */}
            <p className="mt-7 text-center text-sm sm:text-base font-semibold text-[#0B1F4D] dark:text-slate-100 max-w-3xl mx-auto leading-relaxed">
              Todos os planos com implantação e cadastro inicial grátis, 7 dias de teste e primeiro mês grátis após o teste. Sem taxa de implantação e sem fidelidade.
            </p>

            {/* Visible Fiscal Notice */}
            <div className="mt-5 p-4 sm:p-5 rounded-xl border border-amber-300 dark:border-amber-800/80 bg-amber-50 dark:bg-amber-950/30 text-sm text-amber-950 dark:text-amber-100 flex items-start gap-3 max-w-4xl mx-auto">
              <Info className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Importante:</strong> o UP Vendas emite cupom/comprovante de venda sem valor fiscal e não emite NFC-e/NF-e. É ideal para quem vende com cupom não fiscal ou emite a nota por outro meio.
              </p>
            </div>
          </div>
        </section>

        {/* 4. FAQ SECTION */}
        <section
          id="faq"
          className="bg-[#F4F7FB] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 py-16 lg:py-20"
        >
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center max-w-2xl mx-auto">
              <p className="text-xs font-bold uppercase tracking-wider text-[#2563EB] dark:text-blue-400">
                Dúvidas Frequentes
              </p>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-[#0B1F4D] dark:text-white [text-wrap:balance]">
                Respostas rápidas antes de começar
              </h2>
            </div>

            <div className="mt-10 divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 overflow-hidden">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openFaqIdx === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                      className="w-full px-6 py-4.5 flex items-center justify-between gap-4 text-left hover:bg-[#F8FAFC] dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                    >
                      <span className="text-base font-bold text-[#0B1F4D] dark:text-slate-100">
                        {item.q}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform ${
                          isOpen ? 'rotate-180 text-[#2563EB] dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-6 pb-5 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* INSTALL SECTION (Renamed "Instalar no celular ou computador", no app store) */}
        <section
          id="instalar"
          className="bg-[#061A42] text-white py-14 lg:py-16 border-t border-white/10"
        >
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col lg:flex-row items-center justify-between gap-6 text-center lg:text-left">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-normal text-white [text-wrap:balance]">
                Use direto na tela inicial, sem loja de aplicativos
              </h2>
              <p className="mt-2 text-base text-blue-100/90 leading-relaxed">
                O UP Vendas pode ser instalado direto pelo navegador no celular, tablet ou computador — leve, rápido e com atualização automática.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setTrialModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-extrabold transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
              >
                <span>Começar teste grátis</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={handleDownloadClick}
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full border border-white/30 bg-white/10 hover:bg-white/15 text-white text-sm font-bold transition-colors whitespace-nowrap cursor-pointer min-h-[48px]"
              >
                <Download className="w-4 h-4 shrink-0 text-teal-300" />
                <span>{isInstalled ? 'App já instalado' : 'Instalar no celular ou computador'}</span>
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* 6. FOOTER — Company Identification & Links (extra bottom padding so floating WhatsApp never covers footer text) */}
      <footer className="border-t border-white/10 bg-[#03122E] text-blue-100/85 py-10 pb-24 sm:pb-24">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
            <div className="space-y-2 text-xs sm:text-sm">
              <div className="flex items-center gap-2.5">
                <img
                  src="/logo.jpg"
                  alt="UP Vendas"
                  className="w-7 h-7 rounded-md object-cover border border-white/15 shrink-0"
                />
                <span className="font-display font-bold text-white text-base">UP Vendas</span>
              </div>
              <p className="text-blue-100/90 leading-relaxed">
                UP Vendas — Sistema de PDV e gestão para o pequeno comércio
              </p>
              <p className="text-blue-200/80 leading-relaxed">
                WhatsApp:{' '}
                <a
                  href={COMMERCIAL_WHATSAPP_SUPPORT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:text-white underline underline-offset-2"
                >
                  (92) 99516-2483
                </a>{' '}
                · E-mail:{' '}
                <a
                  href="mailto:contato.upvendasapp@gmail.com"
                  className="hover:text-white underline underline-offset-2"
                >
                  contato.upvendasapp@gmail.com
                </a>{' '}
                · Suporte: 24 horas
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm font-medium">
              <button
                type="button"
                onClick={openAboutScreen}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Quem somos
              </button>
              <button
                type="button"
                onClick={openLoginScreen}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Entrar
              </button>
              <button
                type="button"
                onClick={onOpenDemo}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Simulador PDV
              </button>
              <button
                type="button"
                onClick={handleDownloadClick}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Instalar no celular ou computador
              </button>
              <a
                href={INSTAGRAM_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-teal-300 hover:text-white transition-colors"
              >
                <Instagram className="w-4 h-4 shrink-0" />
                <span>@upvendas_pdv</span>
              </a>
            </div>
          </div>

          <div className="pt-5 border-t border-white/10 flex flex-wrap items-center justify-center sm:justify-between gap-3 text-xs text-blue-200/80">
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 font-medium">
              <button
                type="button"
                onClick={() => openLegalPolicy('terms')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Termos de Uso
              </button>
              <button
                type="button"
                onClick={() => openLegalPolicy('deletion')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Política de Privacidade
              </button>
              <button
                type="button"
                onClick={() => openLegalPolicy('cancellation')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Cancelamento e Reembolso
              </button>
              <button
                type="button"
                onClick={() => openLegalPolicy('cookies')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Política de Cookies
              </button>
              <button
                type="button"
                onClick={() => openLegalPolicy('billing')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Cobrança (Boleto e Cartão)
              </button>
              <button
                type="button"
                onClick={() => openLegalPolicy('renewal')}
                className="hover:text-white transition-colors cursor-pointer"
              >
                Renovação e Inadimplência
              </button>
            </div>
            <span className="font-medium text-blue-200/75">Transparência LGPD e Cobrança</span>
          </div>
        </div>
      </footer>

      {/* Essential Cookies Notice */}
      {!cookieNoticeDismissed && (
        <div
          role="region"
          aria-label="Aviso de Cookies"
          className="fixed bottom-16 sm:bottom-5 left-4 right-4 sm:right-auto sm:max-w-md z-40 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs shadow-lg text-xs sm:text-sm text-slate-700 dark:text-slate-300 flex flex-col sm:flex-row sm:items-center gap-3 print:hidden"
        >
          <p className="leading-relaxed">
            Usamos apenas cookies essenciais de sessão e cache offline do PDV.{' '}
            <button
              type="button"
              onClick={() => openLegalPolicy('cookies')}
              className="font-bold text-[#2563EB] dark:text-blue-400 underline cursor-pointer"
            >
              Política de Cookies
            </button>
            .
          </p>
          <button
            type="button"
            onClick={dismissCookieNotice}
            className="px-3.5 py-2 rounded-lg bg-[#0B1F4D] dark:bg-[#2563EB] text-white text-xs font-bold hover:opacity-90 whitespace-nowrap self-end sm:self-center cursor-pointer"
          >
            Entendi
          </button>
        </div>
      )}

      {/* Floating Commercial WhatsApp Helper (compact, dismissible, never overlaps modals/cookie banner/footer) */}
      {!whatsappWidgetDismissed &&
        !trialModalOpen &&
        !installModalOpen &&
        !legalModalOpen &&
        !mobileMenuOpen &&
        cookieNoticeDismissed && (
          <div className="fixed bottom-4 right-4 z-30 flex items-center rounded-full sm:rounded-xl bg-teal-600 text-white shadow-lg print:hidden">
            <a
              href={COMMERCIAL_WHATSAPP_SUPPORT_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Falar com suporte no WhatsApp (92) 99516-2483"
              className="inline-flex items-center justify-center gap-2 w-11 h-11 sm:w-auto sm:h-auto sm:pl-3.5 sm:pr-2 sm:py-2 hover:bg-teal-700 rounded-full sm:rounded-l-xl transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-5 h-5 shrink-0" />
              <span className="hidden sm:inline text-xs font-extrabold">WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={() => setWhatsappWidgetDismissed(true)}
              aria-label="Ocultar botão do WhatsApp"
              className="hidden sm:inline-flex pr-2.5 pl-1 py-2 text-teal-50 hover:text-white rounded-r-xl transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
    </div>
  );
};
