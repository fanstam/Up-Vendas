import { AlertTriangle, ArrowDown, ArrowUp, Check, Eye, EyeOff, FileText, Plus, Printer, Save, Shield, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { ApiError, apiFetch } from '../../lib/api';
import { LEGAL_POLICIES, type LegalPolicyId } from '../../lib/legalPolicies';
import {
  type BusinessSegment,
  type Company,
  type CompanyUser,
  type NicheSettings,
  SEGMENT_GROUPS,
  SEGMENT_LABELS,
  type SidebarConfigItem,
} from '../../types/pos';
import { CompanyReceiptLogo } from '../CompanyLogo';
import { CompanyLogoField } from '../CompanyLogoField';
import { LegalPoliciesModal } from '../LegalPoliciesModal';
import { ModalDialog } from '../ui/ModalDialog';

interface SettingsViewProps {
  company: Company;
  currentUser?: CompanyUser;
  isImpersonating?: boolean;
  onCompanyUpdated: (updated: Company) => void;
  onAccountDeleted?: () => void;
}

const ACCENT_PRESETS = [
  { name: 'Esmeralda', hex: '#0f766e' },
  { name: 'Azul Safira', hex: '#2563eb' },
  { name: 'Âmbar Bistrô', hex: '#d97706' },
  { name: 'Carmesim', hex: '#dc2626' },
  { name: 'Índigo', hex: '#4f46e5' },
  { name: 'Grafite', hex: '#334155' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  company,
  currentUser,
  isImpersonating = false,
  onCompanyUpdated,
  onAccountDeleted,
}) => {
  const [tradeName, setTradeName] = useState(company.trade_name);
  const [legalName, setLegalName] = useState(company.name);
  const [document, setDocument] = useState(company.document);
  const [phone, setPhone] = useState(company.phone);
  const [email, setEmail] = useState(company.email);
  const [address, setAddress] = useState(company.address);
  const [segment, setSegment] = useState<BusinessSegment>(company.segment);
  const [themeColor, setThemeColor] = useState(company.theme_color);
  const [logoInitials, setLogoInitials] = useState(company.logo_initials);
  const [logoUrl, setLogoUrl] = useState(company.logo_url || '');
  const [receiptFooter, setReceiptFooter] = useState(company.receipt_footer);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(company.payment_methods);
  const [newPayment, setNewPayment] = useState('');
  const [sidebarOrder, setSidebarOrder] = useState<SidebarConfigItem[]>(company.sidebar_order);
  const [niche, setNiche] = useState<NicheSettings>(company.niche_settings);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');

  const [legalModalOpen, setLegalModalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalPolicyId>('terms');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [testPrintOpen, setTestPrintOpen] = useState(false);

  const paperWidth: '58' | '80' =
    niche.printer_paper_width === '58' || niche.printer_paper_width === '80'
      ? niche.printer_paper_width
      : typeof window !== 'undefined' && window.localStorage.getItem('upvendas_thermal_width') === '58'
        ? '58'
        : '80';

  function openLegalPolicy(tab: LegalPolicyId) {
    setLegalTab(tab);
    setLegalModalOpen(true);
  }

  async function handleDeleteAccount(e: React.FormEvent) {
    e.preventDefault();
    setDeleteError('');
    setDeletingAccount(true);
    try {
      await apiFetch<{ deleted: boolean; message: string }>('/api/company/delete-account', {
        method: 'POST',
        body: JSON.stringify({
          confirmation: deleteConfirmText.trim(),
          password: deletePassword,
        }),
      });
      try {
        window.localStorage.removeItem(`upvendas_pos_cache_${company.id}`);
        window.localStorage.removeItem(`upvendas_pos_queue_${company.id}`);
      } catch {
        // Ignore storage cleanup error
      }
      setDeleteModalOpen(false);
      onAccountDeleted?.();
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'Não foi possível excluir a conta.');
    } finally {
      setDeletingAccount(false);
    }
  }

  function moveSidebarItem(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= sidebarOrder.length) return;
    const copy = [...sidebarOrder];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    setSidebarOrder(copy);
  }

  function applySegmentPreset(seg: BusinessSegment) {
    setSegment(seg);
    setNiche({
      ...niche,
      allow_decimal_qty:
        seg === 'acougue' ||
        seg === 'casa_de_carnes' ||
        seg === 'supermercado' ||
        seg === 'mercadinho' ||
        seg === 'hortifruti' ||
        seg === 'peixaria' ||
        seg === 'padaria' ||
        seg === 'confeitaria' ||
        seg === 'doceria' ||
        seg === 'acaiteria' ||
        seg === 'sorveteria' ||
        seg === 'restaurante' ||
        seg === 'lanchonete' ||
        seg === 'marmitaria',
      track_expiry_batch:
        seg === 'farmacia' ||
        seg === 'drogaria' ||
        seg === 'supermercado' ||
        seg === 'mercadinho' ||
        seg === 'suplementos' ||
        seg === 'pet_shop' ||
        seg === 'agropecuaria',
      track_size_color: seg === 'vestuario' || seg === 'calcados',
      track_warranty_serial:
        seg === 'eletronicos' ||
        seg === 'loja_celulares' ||
        seg === 'informatica' ||
        seg === 'assistencia_tecnica',
      enable_table_reference:
        seg === 'restaurante' ||
        seg === 'lanchonete' ||
        seg === 'acaiteria' ||
        seg === 'sorveteria' ||
        seg === 'cafeteria' ||
        seg === 'hamburgueria' ||
        seg === 'pizzaria' ||
        seg === 'bar',
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    setSavedNotice(false);
    try {
      const updated = await apiFetch<Company>('/api/company/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          trade_name: tradeName,
          name: legalName,
          document,
          phone,
          email,
          address,
          segment,
          theme_color: themeColor,
          logo_initials: logoInitials,
          logo_url: logoUrl.trim(),
          receipt_footer: receiptFooter,
          payment_methods: paymentMethods,
          sidebar_order: sidebarOrder,
          niche_settings: niche,
        }),
      });
      onCompanyUpdated(updated);
      try {
        window.localStorage.setItem('upvendas_thermal_width', paperWidth);
      } catch {
        // Ignore storage errors
      }
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <LegalPoliciesModal
        open={legalModalOpen}
        initialTab={legalTab}
        onClose={() => setLegalModalOpen(false)}
      />

      <ModalDialog
        open={deleteModalOpen}
        onClose={() => !deletingAccount && setDeleteModalOpen(false)}
        disableClose={deletingAccount}
        size="md"
        icon={<AlertTriangle className="w-5 h-5 text-red-600" />}
        title={<span className="text-red-700 dark:text-red-400">Excluir Conta e Dados</span>}
        subtitle={`Ação irreversível para ${company.trade_name}`}
        footer={
          <>
            <button
              type="button"
              disabled={deletingAccount}
              onClick={() => setDeleteModalOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="delete-account-form"
              disabled={deletingAccount}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              {deletingAccount ? 'Excluindo...' : 'Excluir Definitivamente'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-medium text-red-900 dark:text-red-200 space-y-1 leading-relaxed">
            <p>
              Todos os usuários, produtos, clientes, vendas, caixas e faturas locais da empresa serão apagados permanentemente, além do cache offline neste navegador.
            </p>
            <p>
              Transações já liquidadas no Mercado Pago seguem os prazos mínimos legais de guarda da operadora.
            </p>
          </div>

          {deleteError && (
            <div className="p-3 rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/40 text-xs sm:text-sm font-medium text-red-800 dark:text-red-300">
              {deleteError}
            </div>
          )}

          <form id="delete-account-form" onSubmit={handleDeleteAccount} className="space-y-3.5">
            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Digite <span className="font-mono font-extrabold">EXCLUIR</span> para confirmar *
              </label>
              <input
                type="text"
                required
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="EXCLUIR"
                className="w-full px-3 py-2 text-sm font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
                Senha do Proprietário *
              </label>
              <input
                type="password"
                required
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-red-600"
              />
            </div>
          </form>
        </div>
      </ModalDialog>

      <ModalDialog
        open={testPrintOpen}
        onClose={() => setTestPrintOpen(false)}
        size="sm"
        printFullscreen
        title="Cupom de Teste"
        subtitle={`Pré-visualização para bobina térmica ${paperWidth}mm (sem valor fiscal).`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setTestPrintOpen(false)}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
            >
              Fechar
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir teste ({paperWidth}mm)</span>
            </button>
          </>
        }
      >
        <div
          className={`mx-auto p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-[#0F172A] dark:text-slate-100 space-y-2 ${
            paperWidth === '58' ? 'thermal-print-58' : 'thermal-print-80'
          }`}
        >
          <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
            <CompanyReceiptLogo logoUrl={logoUrl || company.logo_url} tradeName={tradeName || company.trade_name} />
            <div className="font-bold text-sm">{tradeName || company.trade_name}</div>
            {document && <div>CNPJ/CPF: {document}</div>}
            {phone && <div>Tel/WhatsApp: {phone}</div>}
            {address && <div>{address}</div>}
            <div className="mt-1 font-bold">*** IMPRESSÃO DE TESTE ***</div>
            <div>Largura configurada: {paperWidth}mm</div>
          </div>
          <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
            <div className="flex justify-between"><span>1 UN x Item Exemplo A</span><span>R$ 10,00</span></div>
            <div className="flex justify-between"><span>2 UN x Item Exemplo B</span><span>R$ 25,00</span></div>
          </div>
          <div className="flex justify-between font-bold text-sm">
            <span>TOTAL</span>
            <span>R$ 35,00</span>
          </div>
          <div className="text-center pt-2 border-t border-dashed border-slate-300 dark:border-slate-700 text-[11px] text-[#334155] dark:text-slate-400 print:text-black">
            <div>{receiptFooter || 'Obrigado pela preferência!'}</div>
            <div className="font-bold mt-1">COMPROVANTE SEM VALOR FISCAL</div>
          </div>
        </div>
      </ModalDialog>

    <form onSubmit={handleSave} className={testPrintOpen ? 'space-y-6 no-print' : 'space-y-6'}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-slate-100">
            Personalização e Configurações do Nicho
          </h1>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
            Adapte identidade visual, formas de pagamento, regras de operação e menu lateral da sua empresa.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          style={{ backgroundColor: themeColor }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
        >
          {savedNotice ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'Salvando...' : savedNotice ? 'Alterações Salvas' : 'Salvar Personalização'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-medium text-red-800 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Brand & Identity */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5 shadow-xs">
        <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
          Identidade Visual e Dados da Empresa
        </h2>

        <CompanyLogoField
          logoUrl={logoUrl}
          logoInitials={logoInitials}
          tradeName={tradeName}
          themeColor={themeColor}
          onChange={setLogoUrl}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Nome Fantasia *</label>
            <input
              required
              value={tradeName}
              onChange={(e) => setTradeName(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Razão Social</label>
            <input
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              Segmento de Atuação
            </label>
            <select
              value={segment}
              onChange={(e) => applySegmentPreset(e.target.value as BusinessSegment)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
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
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">CNPJ / CPF</label>
            <input
              value={document}
              onChange={(e) => setDocument(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Telefone / WhatsApp</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="(11) 99999-9999"
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">Chave Pix da Loja</label>
            <input
              value={niche.pix_key || ''}
              onChange={(e) => setNiche({ ...niche, pix_key: e.target.value })}
              placeholder="CPF, CNPJ, telefone, e-mail ou chave aleatória"
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              Sigla / Monograma (até 3 letras)
            </label>
            <input
              maxLength={3}
              value={logoInitials}
              onChange={(e) => setLogoInitials(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 text-sm font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-display focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              Endereço Comercial
            </label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
              E-mail de Contato
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        <div className="pt-2">
          <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-2">
            Cor Principal do Tema da Empresa
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {ACCENT_PRESETS.map((preset) => (
              <button
                key={preset.hex}
                type="button"
                onClick={() => setThemeColor(preset.hex)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                  themeColor === preset.hex
                    ? 'border-[#0F172A] dark:border-white bg-slate-100 dark:bg-slate-800 text-[#0F172A] dark:text-white'
                    : 'border-slate-300 dark:border-slate-700 text-[#334155] dark:text-slate-300'
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-full" style={{ backgroundColor: preset.hex }} />
                <span>{preset.name}</span>
              </button>
            ))}
            <input
              type="color"
              value={themeColor}
              onChange={(e) => setThemeColor(e.target.value)}
              className="w-9 h-8 rounded border border-slate-300 dark:border-slate-700 cursor-pointer"
              title="Cor personalizada"
            />
          </div>
        </div>
      </section>

      {/* Niche Operations & Payment Methods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 shadow-xs">
          <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Regras Operacionais por Segmento
          </h2>
          <div className="space-y-3 text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.allow_decimal_qty}
                onChange={(e) => setNiche({ ...niche, allow_decimal_qty: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">Venda fracionada / por peso (KG/L)</strong> — permite quantidades decimais no PDV (ideal para
                açougues, hortifruti e mercadinhos).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.require_open_register}
                onChange={(e) => setNiche({ ...niche, require_open_register: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">Exigir caixa aberto</strong> — impede finalizar vendas enquanto não houver turno de caixa aberto.
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.track_expiry_batch}
                onChange={(e) => setNiche({ ...niche, track_expiry_batch: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">Campos de Lote e Validade</strong> — exibe controle de lote/validade no cadastro (farmácias e
                alimentos).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.track_size_color}
                onChange={(e) => setNiche({ ...niche, track_size_color: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">Grade de Tamanho e Cor</strong> — habilita tamanho e cor no catálogo (lojas de roupas e calçados).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.track_warranty_serial}
                onChange={(e) => setNiche({ ...niche, track_warranty_serial: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">Marca e Garantia</strong> — exibe marca/modelo e prazo de garantia (eletrônicos e assistência).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.enable_table_reference}
                onChange={(e) => setNiche({ ...niche, enable_table_reference: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100">Referência de Mesa / Comanda</strong> — adiciona campo de mesa ou pedido na tela de venda
                (restaurantes e lanchonetes).
              </span>
            </label>

            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={niche.allow_discount !== false}
                  onChange={(e) => setNiche({ ...niche, allow_discount: e.target.checked })}
                  className="mt-1 accent-emerald-600"
                />
                <span>
                  <strong className="text-[#0F172A] dark:text-slate-100">Permitir desconto no PDV</strong> — habilita desconto em R$ ou % na frente de caixa.
                </span>
              </label>

              {niche.allow_discount !== false && (
                <div className="pl-7 flex items-center gap-3">
                  <label className="text-xs font-bold text-[#0F172A] dark:text-slate-200">
                    Desconto máximo permitido (%):
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="1"
                    value={niche.max_discount_percent ?? 100}
                    onChange={(e) =>
                      setNiche({
                        ...niche,
                        max_discount_percent: Math.min(100, Math.max(0, Number(e.target.value || 0))),
                      })
                    }
                    className="w-24 px-2.5 py-1.5 text-sm font-mono font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950"
                  />
                </div>
              )}

              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(niche.require_customer_on_sale)}
                  onChange={(e) => setNiche({ ...niche, require_customer_on_sale: e.target.checked })}
                  className="mt-1 accent-emerald-600"
                />
                <span>
                  <strong className="text-[#0F172A] dark:text-slate-100">Exigir cliente na venda</strong> — obriga selecionar um cliente cadastrado antes de finalizar qualquer venda.
                </span>
              </label>
            </div>
          </div>
        </section>

        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 shadow-xs">
          <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Formas de Pagamento
          </h2>
          <div className="flex gap-2">
            <input
              value={newPayment}
              onChange={(e) => setNewPayment(e.target.value)}
              placeholder="Nova forma (ex: Vale Alimentação)"
              className="flex-1 px-3 py-2 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-600 dark:placeholder:text-slate-400 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            <button
              type="button"
              onClick={() => {
                if (newPayment.trim() && !paymentMethods.includes(newPayment.trim())) {
                  setPaymentMethods([...paymentMethods, newPayment.trim()]);
                  setNewPayment('');
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {paymentMethods.map((pm) => (
              <div key={pm} className="px-3 py-2 flex items-center justify-between text-xs sm:text-sm">
                <span className="font-bold text-[#0F172A] dark:text-slate-100">{pm}</span>
                {paymentMethods.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setPaymentMethods(paymentMethods.filter((x) => x !== pm))}
                    className="text-red-600 p-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Impressora e cupom */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
              <Printer className="w-4 h-4 text-[#2563EB]" />
              <span>Impressora e cupom</span>
            </h2>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
              A impressão é feita pelo navegador para a impressora instalada no computador ou celular. Emite apenas comprovante sem valor fiscal (não emite NFC-e/NF-e).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTestPrintOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-blue-300 text-xs sm:text-sm font-bold hover:bg-blue-100 dark:hover:bg-blue-900/40 cursor-pointer self-start shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir cupom de teste</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 space-y-2.5">
            <div className="text-xs font-bold text-[#0F172A] dark:text-slate-200">Largura da bobina térmica</div>
            <div className="grid grid-cols-2 gap-2">
              {(['58', '80'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    setNiche({ ...niche, printer_paper_width: w });
                    try {
                      window.localStorage.setItem('upvendas_thermal_width', w);
                    } catch {
                      // ignore storage error
                    }
                  }}
                  className={`py-2.5 px-3 rounded-lg border text-sm font-mono font-bold transition-colors cursor-pointer ${
                    paperWidth === w
                      ? 'border-[#2563EB] bg-[#2563EB] text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {w}mm
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/60 flex items-center">
            <label className="flex items-start gap-3 cursor-pointer text-xs sm:text-sm text-[#334155] dark:text-slate-300">
              <input
                type="checkbox"
                checked={Boolean(niche.auto_print_receipt)}
                onChange={(e) => setNiche({ ...niche, auto_print_receipt: e.target.checked })}
                className="mt-1 accent-emerald-600"
              />
              <span>
                <strong className="text-[#0F172A] dark:text-slate-100 block">
                  Imprimir automaticamente ao finalizar venda
                </strong>
                Abre a janela de impressão do navegador assim que uma venda é concluída no PDV.
              </span>
            </label>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#0F172A] dark:text-slate-200 mb-1">
            Rodapé do comprovante / observação (também usado no envio pelo WhatsApp)
          </label>
          <input
            value={receiptFooter}
            onChange={(e) => setReceiptFooter(e.target.value)}
            placeholder="Ex: Obrigado pela preferência! Volte sempre."
            className="w-full px-3 py-2 text-xs sm:text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </section>

      {/* Customizable Sidebar Menu */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4 shadow-xs">
        <div>
          <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100">
            Personalização do Menu Lateral
          </h2>
          <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
            Reordene, renomeie ou oculte itens do menu lateral para simplificar o fluxo da sua equipe.
          </p>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
          {sidebarOrder.map((item, idx) => (
            <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
              <input
                value={item.label}
                onChange={(e) => {
                  const next = [...sidebarOrder];
                  next[idx] = { ...next[idx], label: e.target.value };
                  setSidebarOrder(next);
                }}
                className="flex-1 max-w-xs px-2.5 py-1.5 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => moveSidebarItem(idx, -1)}
                  disabled={idx === 0}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveSidebarItem(idx, 1)}
                  disabled={idx === sidebarOrder.length - 1}
                  className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                {item.id !== 'settings' && item.id !== 'dashboard' && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = [...sidebarOrder];
                      next[idx] = { ...next[idx], visible: !next[idx].visible };
                      setSidebarOrder(next);
                    }}
                    className={`p-1.5 rounded border cursor-pointer ${
                      item.visible
                        ? 'border-slate-300 dark:border-slate-700 text-[#334155] dark:text-slate-300'
                        : 'border-amber-400 text-amber-700 dark:text-amber-400'
                    }`}
                    title={item.visible ? 'Visível no menu' : 'Oculto no menu'}
                  >
                    {item.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
    </form>

      {/* Legal Documents & LGPD Account Deletion */}
      <section className={`p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5 shadow-xs ${testPrintOpen ? 'no-print' : ''}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
              <Shield className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Termos, Privacidade e Exclusão de Conta (LGPD)</span>
            </h2>
            <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400 mt-0.5">
              Consulte as regras completas de uso, cookies, cobrança por boleto/cartão, cancelamento e eliminação de dados.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {LEGAL_POLICIES.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => openLegalPolicy(doc.id)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#334155] dark:text-slate-400" />
              <span>{doc.shortLabel}</span>
            </button>
          ))}
        </div>

        {currentUser?.role === 'owner' && !isImpersonating && onAccountDeleted && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
              <strong className="text-red-700 dark:text-red-400">Exclusão de conta e dados da empresa:</strong> remove permanentemente os dados operacionais e usuários desta loja no Up Vendas.
            </div>
            <button
              type="button"
              onClick={() => {
                setDeleteConfirmText('');
                setDeletePassword('');
                setDeleteError('');
                setDeleteModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-300 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs sm:text-sm font-bold hover:bg-red-50 dark:hover:bg-red-950/30 whitespace-nowrap self-start sm:self-center cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Excluir Conta e Dados</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
