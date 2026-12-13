import { ArrowLeft, Moon, Sparkles, Sun } from 'lucide-react';
import React from 'react';
import type { Company } from '../types/pos';
import { DEFAULT_SIDEBAR_ORDER } from '../types/pos';
import { PosView } from './company/PosView';

interface DemoPosScreenProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onExitDemo: () => void;
  onStartFreeTrial: () => void;
}

const DEMO_COMPANY: Company = {
  id: 'demo-company',
  name: 'Loja Demonstração Up Vendas',
  trade_name: 'Empório Modelo (Modo Demo)',
  document: '00.000.000/0001-00',
  segment: 'variedades',
  email: 'demo@upvendas.com.br',
  phone: '(11) 99999-9999',
  address: 'Av. Comercial, 450 — Centro',
  status: 'active',
  plan_id: 'plan_profissional',
  plan_name: 'Profissional',
  subscription_status: 'trial',
  max_users: 3,
  max_products: 1000,
  features: {
    pos: true,
    products: true,
    services: true,
    inventory: true,
    customers: true,
    suppliers: true,
    employees: true,
    cash_register: true,
    reports: true,
    custom_branding: true,
  },
  theme_color: '#059669',
  logo_initials: 'UP',
  payment_methods: ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito'],
  receipt_footer: 'Obrigado pela preferência! Teste grátis por 7 dias no Up Vendas.',
  sidebar_order: DEFAULT_SIDEBAR_ORDER,
  niche_settings: {
    allow_decimal_qty: true,
    require_open_register: false,
    track_expiry_batch: false,
    track_size_color: false,
    track_warranty_serial: false,
    enable_table_reference: true,
    default_tax_note: 'Documento sem valor fiscal — Simulação PDV',
  },
  last_access_at: null,
  created_at: '2026-01-01T10:00:00.000Z',
};

export const DemoPosScreen: React.FC<DemoPosScreenProps> = ({
  darkMode,
  onToggleTheme,
  onExitDemo,
  onStartFreeTrial,
}) => {
  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100">
      {/* Discrete Demo Invitation Banner */}
      <div className="no-print border-b border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/60 px-4 sm:px-6 lg:px-8 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/logo.jpg"
              alt="Up Vendas"
              className="w-8 h-8 rounded-lg object-cover border border-emerald-200 dark:border-emerald-800 shadow-xs shrink-0"
            />
            <button
              type="button"
              onClick={onExitDemo}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Voltar ao Início</span>
            </button>
            <div className="text-xs sm:text-sm text-[#0F172A] dark:text-emerald-100 truncate">
              <strong className="font-bold">Modo Demonstração:</strong>{' '}
              <span className="text-[#334155] dark:text-emerald-300 font-medium">
                simule vendas, descontos e cupom com dados fictícios (nada é gravado no banco).
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Ativar tema claro' : 'Ativar tema escuro'}
              className="p-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 text-[#334155] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onStartFreeTrial}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>Criar Conta Grátis (7 dias)</span>
            </button>
          </div>
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <PosView
          company={DEMO_COMPANY}
          onNavigate={() => {}}
          demoConfig={{
            onExitDemo,
            onStartFreeTrial,
          }}
        />
      </main>
    </div>
  );
};
