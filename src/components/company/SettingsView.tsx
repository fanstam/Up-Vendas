import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Plus, Save, Trash2 } from 'lucide-react';
import React, { useState } from 'react';
import { ApiError, apiFetch } from '../../lib/api';
import {
  type BusinessSegment,
  type Company,
  type NicheSettings,
  SEGMENT_LABELS,
  type SidebarConfigItem,
} from '../../types/pos';

interface SettingsViewProps {
  company: Company;
  onCompanyUpdated: (updated: Company) => void;
}

const ACCENT_PRESETS = [
  { name: 'Esmeralda', hex: '#0f766e' },
  { name: 'Azul Safira', hex: '#2563eb' },
  { name: 'Âmbar Bistrô', hex: '#d97706' },
  { name: 'Carmesim', hex: '#dc2626' },
  { name: 'Índigo', hex: '#4f46e5' },
  { name: 'Grafite', hex: '#334155' },
];

export const SettingsView: React.FC<SettingsViewProps> = ({ company, onCompanyUpdated }) => {
  const [tradeName, setTradeName] = useState(company.trade_name);
  const [legalName, setLegalName] = useState(company.name);
  const [document, setDocument] = useState(company.document);
  const [phone, setPhone] = useState(company.phone);
  const [email, setEmail] = useState(company.email);
  const [address, setAddress] = useState(company.address);
  const [segment, setSegment] = useState<BusinessSegment>(company.segment);
  const [themeColor, setThemeColor] = useState(company.theme_color);
  const [logoInitials, setLogoInitials] = useState(company.logo_initials);
  const [receiptFooter, setReceiptFooter] = useState(company.receipt_footer);
  const [paymentMethods, setPaymentMethods] = useState<string[]>(company.payment_methods);
  const [newPayment, setNewPayment] = useState('');
  const [sidebarOrder, setSidebarOrder] = useState<SidebarConfigItem[]>(company.sidebar_order);
  const [niche, setNiche] = useState<NicheSettings>(company.niche_settings);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState('');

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
      allow_decimal_qty: seg === 'acougue' || seg === 'supermercado',
      track_expiry_batch: seg === 'farmacia' || seg === 'supermercado',
      track_size_color: seg === 'vestuario',
      track_warranty_serial: seg === 'eletronicos',
      enable_table_reference: seg === 'restaurante',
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
          receipt_footer: receiptFooter,
          payment_methods: paymentMethods,
          sidebar_order: sidebarOrder,
          niche_settings: niche,
        }),
      });
      onCompanyUpdated(updated);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 3000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold">Personalização e Configurações do Nicho</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Adapte identidade visual, formas de pagamento, regras de operação e menu lateral da sua empresa.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          style={{ backgroundColor: themeColor }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-white text-xs font-semibold cursor-pointer self-start"
        >
          {savedNotice ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
          <span>{saving ? 'Salvando...' : savedNotice ? 'Alterações Salvas' : 'Salvar Personalização'}</span>
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Brand & Identity */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
        <h2 className="font-display text-base font-bold">Identidade Visual e Dados da Empresa</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Nome Fantasia *</label>
            <input
              required
              value={tradeName}
              onChange={(e) => setTradeName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Razão Social</label>
            <input
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Segmento de Atuação</label>
            <select
              value={segment}
              onChange={(e) => applySegmentPreset(e.target.value as BusinessSegment)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            >
              {Object.entries(SEGMENT_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">CNPJ / CPF</label>
            <input
              value={document}
              onChange={(e) => setDocument(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Telefone</label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Sigla / Monograma (até 3 letras)</label>
            <input
              maxLength={3}
              value={logoInitials}
              onChange={(e) => setLogoInitials(e.target.value.toUpperCase())}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-display font-bold"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium mb-1">Endereço Comercial</label>
            <input
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">E-mail de Contato</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="pt-2">
          <div className="text-xs font-medium mb-2">Cor Principal do Tema da Empresa</div>
          <div className="flex flex-wrap items-center gap-3">
            {ACCENT_PRESETS.map((preset) => (
              <button
                key={preset.hex}
                type="button"
                onClick={() => setThemeColor(preset.hex)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  themeColor === preset.hex
                    ? 'border-slate-900 dark:border-white bg-slate-100 dark:bg-slate-800'
                    : 'border-slate-200 dark:border-slate-700'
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
              className="w-9 h-8 rounded border border-slate-200 dark:border-slate-700 cursor-pointer"
              title="Cor personalizada"
            />
          </div>
        </div>
      </section>

      {/* Niche Operations & Payment Methods */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <h2 className="font-display text-base font-bold">Regras Operacionais por Segmento</h2>
          <div className="space-y-3 text-xs">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.allow_decimal_qty}
                onChange={(e) => setNiche({ ...niche, allow_decimal_qty: e.target.checked })}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <strong>Venda fracionada / por peso (KG/L)</strong> — permite quantidades decimais no PDV (ideal para
                açougues, hortifruti e mercadinhos).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.require_open_register}
                onChange={(e) => setNiche({ ...niche, require_open_register: e.target.checked })}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <strong>Exigir caixa aberto</strong> — impede finalizar vendas enquanto não houver turno de caixa aberto.
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.track_expiry_batch}
                onChange={(e) => setNiche({ ...niche, track_expiry_batch: e.target.checked })}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <strong>Campos de Lote e Validade</strong> — exibe controle de lote/validade no cadastro (farmácias e
                alimentos).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.track_size_color}
                onChange={(e) => setNiche({ ...niche, track_size_color: e.target.checked })}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <strong>Grade de Tamanho e Cor</strong> — habilita tamanho e cor no catálogo (lojas de roupas e calçados).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.track_warranty_serial}
                onChange={(e) => setNiche({ ...niche, track_warranty_serial: e.target.checked })}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <strong>Marca e Garantia</strong> — exibe marca/modelo e prazo de garantia (eletrônicos e assistência).
              </span>
            </label>
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={niche.enable_table_reference}
                onChange={(e) => setNiche({ ...niche, enable_table_reference: e.target.checked })}
                className="mt-0.5 accent-teal-700"
              />
              <span>
                <strong>Referência de Mesa / Comanda</strong> — adiciona campo de mesa ou pedido na tela de venda
                (restaurantes e lanchonetes).
              </span>
            </label>
          </div>
        </section>

        <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <h2 className="font-display text-base font-bold">Formas de Pagamento e Cupom</h2>
          <div className="flex gap-2">
            <input
              value={newPayment}
              onChange={(e) => setNewPayment(e.target.value)}
              placeholder="Nova forma (ex: Vale Alimentação)"
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={() => {
                if (newPayment.trim() && !paymentMethods.includes(newPayment.trim())) {
                  setPaymentMethods([...paymentMethods, newPayment.trim()]);
                  setNewPayment('');
                }
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar</span>
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {paymentMethods.map((pm) => (
              <div key={pm} className="px-3 py-2 flex items-center justify-between text-xs">
                <span className="font-medium">{pm}</span>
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

          <div>
            <label className="block text-xs font-medium mb-1">Rodapé do Comprovante de Venda</label>
            <input
              value={receiptFooter}
              onChange={(e) => setReceiptFooter(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
            />
          </div>
        </section>
      </div>

      {/* Customizable Sidebar Menu */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
        <div>
          <h2 className="font-display text-base font-bold">Personalização do Menu Lateral</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reordene, renomeie ou oculte itens do menu lateral para simplificar o fluxo da sua equipe.
          </p>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
          {sidebarOrder.map((item, idx) => (
            <div key={item.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
              <input
                value={item.label}
                onChange={(e) => {
                  const next = [...sidebarOrder];
                  next[idx] = { ...next[idx], label: e.target.value };
                  setSidebarOrder(next);
                }}
                className="flex-1 max-w-xs px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => moveSidebarItem(idx, -1)}
                  disabled={idx === 0}
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveSidebarItem(idx, 1)}
                  disabled={idx === sidebarOrder.length - 1}
                  className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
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
                        ? 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        : 'border-amber-300 text-amber-600'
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
  );
};
