import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  CloudUpload,
  Keyboard,
  MessageCircle,
  Minus,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  UserPlus,
  Wallet,
  WifiOff,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOfflineSalesSync } from '../../hooks/useOfflineSalesSync';
import { ApiError, apiFetch, formatBRL, formatDateTime } from '../../lib/api';
import {
  enqueueOfflineSale,
  isLikelyNetworkFailure,
  type OfflineSalePayload,
  readOfflinePosCache,
  writeOfflinePosCache,
} from '../../lib/offlinePosQueue';
import { getLimitStatus, UNLIMITED_PLAN_LIMIT } from '../../lib/planLimits';
import { buildWhatsAppUrl, formatSaleWhatsAppText } from '../../lib/whatsappReceipt';
import type {
  CashRegister,
  Company,
  Customer,
  PlanLimitResource,
  PlanUsageSummary,
  Product,
  Sale,
} from '../../types/pos';
import { CompanyReceiptLogo } from '../CompanyLogo';
import { ModalDialog } from '../ui/ModalDialog';

export interface PosDemoConfig {
  onExitDemo: () => void;
  onStartFreeTrial: () => void;
}

interface PosViewProps {
  company: Company;
  onNavigate: (tab: string) => void;
  demoConfig?: PosDemoConfig;
  planUsage?: PlanUsageSummary | null;
  onRefreshPlanUsage?: () => void;
  onOpenUpgrade?: (reason: PlanLimitResource, mode: 'near' | 'reached') => void;
}

interface CartItem {
  product: Product;
  quantity: number;
  unit_price: number;
}

const DEMO_PRODUCTS: Product[] = [
  {
    id: 'demo-prod-1',
    company_id: 'demo-company',
    category_id: 'demo-cat-1',
    category_name: 'Mercearia',
    sku: 'CAF-500',
    barcode: '7891000100011',
    name: 'Café Torrado e Moído 500g',
    item_type: 'product',
    unit: 'UN',
    cost_price: 11.4,
    sale_price: 18.9,
    stock_qty: 42,
    min_stock: 10,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-2',
    company_id: 'demo-company',
    category_id: 'demo-cat-1',
    category_name: 'Mercearia',
    sku: 'ARR-5KG',
    barcode: '7891000100028',
    name: 'Arroz Branco Tipo 1 (5kg)',
    item_type: 'product',
    unit: 'PCT',
    cost_price: 19.5,
    sale_price: 27.9,
    stock_qty: 28,
    min_stock: 8,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-3',
    company_id: 'demo-company',
    category_id: 'demo-cat-2',
    category_name: 'Bebidas',
    sku: 'REF-2L',
    barcode: '7891000100035',
    name: 'Refrigerante Cola 2 Litros',
    item_type: 'product',
    unit: 'UN',
    cost_price: 5.8,
    sale_price: 9.9,
    stock_qty: 60,
    min_stock: 12,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-4',
    company_id: 'demo-company',
    category_id: 'demo-cat-2',
    category_name: 'Bebidas',
    sku: 'AGU-500',
    barcode: '7891000100042',
    name: 'Água Mineral Sem Gás 500ml',
    item_type: 'product',
    unit: 'UN',
    cost_price: 1.2,
    sale_price: 3.5,
    stock_qty: 95,
    min_stock: 20,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-5',
    company_id: 'demo-company',
    category_id: 'demo-cat-3',
    category_name: 'Eletrônicos',
    sku: 'FON-BT',
    barcode: '7891000100059',
    name: 'Fone Bluetooth Sem Fio TWS',
    item_type: 'product',
    unit: 'UN',
    cost_price: 42.0,
    sale_price: 89.9,
    stock_qty: 14,
    min_stock: 4,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-6',
    company_id: 'demo-company',
    category_id: 'demo-cat-4',
    category_name: 'Vestuário',
    sku: 'CAM-ALG',
    barcode: '7891000100066',
    name: 'Camiseta Básica Algodão (M)',
    item_type: 'product',
    unit: 'UN',
    cost_price: 21.0,
    sale_price: 49.9,
    stock_qty: 23,
    min_stock: 5,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-7',
    company_id: 'demo-company',
    category_id: 'demo-cat-5',
    category_name: 'Padaria',
    sku: 'PAO-KG',
    barcode: '7891000100073',
    name: 'Pão Francês Fresquinho',
    item_type: 'product',
    unit: 'KG',
    cost_price: 6.5,
    sale_price: 14.9,
    stock_qty: 18,
    min_stock: 5,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-prod-8',
    company_id: 'demo-company',
    category_id: 'demo-cat-6',
    category_name: 'Serviços',
    sku: 'SRV-INST',
    barcode: '7891000100080',
    name: 'Aplicação de Película / Setup',
    item_type: 'service',
    unit: 'SRV',
    cost_price: 5.0,
    sale_price: 25.0,
    stock_qty: 0,
    min_stock: 0,
    attributes: {},
    active: true,
    created_at: '2026-01-01T10:00:00.000Z',
  },
];

const DEMO_CUSTOMERS: Customer[] = [
  {
    id: 'demo-cust-1',
    company_id: 'demo-company',
    name: 'Mariana Almeida',
    document: '123.456.789-00',
    phone: '(11) 98765-4321',
    email: 'mariana@exemplo.com',
    address: 'Rua das Flores, 120',
    notes: 'Cliente recorrente (Crediário ativo)',
    total_spent: 482.5,
    visits_count: 9,
    credit_balance: 45,
    credit_limit: 500,
    created_at: '2026-01-01T10:00:00.000Z',
  },
  {
    id: 'demo-cust-2',
    company_id: 'demo-company',
    name: 'Carlos Eduardo Silva',
    document: '987.654.321-11',
    phone: '(11) 99123-4567',
    email: 'carlos@exemplo.com',
    address: 'Av. Brasil, 890',
    notes: 'Compra no atacado',
    total_spent: 1290.0,
    visits_count: 14,
    credit_balance: 0,
    credit_limit: 1000,
    created_at: '2026-01-01T10:00:00.000Z',
  },
];

function isCrediarioMethod(methodName: string): boolean {
  const lower = methodName.toLowerCase();
  return lower.includes('crediário') || lower.includes('crediario') || lower.includes('fiado');
}

export const PosView: React.FC<PosViewProps> = ({
  company,
  onNavigate,
  demoConfig,
  planUsage,
  onRefreshPlanUsage,
  onOpenUpgrade,
}) => {
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [openRegister, setOpenRegister] = useState<CashRegister | null>(null);
  const [demoSaleCounter, setDemoSaleCounter] = useState<number>(101);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);

  const basePaymentMethods = useMemo(() => {
    const filtered = company.payment_methods.filter((m) => m.toLowerCase() !== 'valor misto');
    if (company.features.customers && !filtered.some((m) => isCrediarioMethod(m))) {
      return [...filtered, 'Crediário / Fiado'];
    }
    return filtered;
  }, [company.payment_methods, company.features.customers]);

  const availablePaymentOptions = useMemo(() => [...basePaymentMethods, 'Valor Misto'], [basePaymentMethods]);

  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [discount, setDiscount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<string>(basePaymentMethods[0] || 'Dinheiro');
  const [mixedPayments, setMixedPayments] = useState<Array<{ method: string; amount: string }>>([
    { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
    { method: basePaymentMethods[1] || basePaymentMethods[0] || 'PIX', amount: '' },
  ]);
  const [receivedAmount, setReceivedAmount] = useState<string>('');
  const [tableReference, setTableReference] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Optional Card Fee Pass-Through Calculator
  const [feePanelOpen, setFeePanelOpen] = useState(false);
  const [feePercent, setFeePercent] = useState<string>('');
  const [feeMode, setFeeMode] = useState<'gross_up' | 'simple'>('gross_up');

  // Thermal printer width preference
  const [thermalWidth, setThermalWidth] = useState<'58' | '80'>(() => {
    if (typeof window === 'undefined') return '80';
    return window.localStorage.getItem('upvendas_thermal_width') === '58' ? '58' : '80';
  });

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [confirmSaleOpen, setConfirmSaleOpen] = useState(false);
  const [confirmSaleError, setConfirmSaleError] = useState('');
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const discountInputRef = useRef<HTMLInputElement | null>(null);
  const saleSubmitLockRef = useRef(false);

  const loadData = useCallback(async () => {
    if (demoConfig) {
      setProducts(DEMO_PRODUCTS);
      setCustomers(DEMO_CUSTOMERS);
      setOpenRegister({
        id: 'demo-reg-1',
        company_id: 'demo-company',
        user_id: 'demo-user-1',
        user_name: 'Operador Demo',
        status: 'open',
        opening_amount: 150,
        closing_amount: null,
        expected_amount: 150,
        total_sales_cash: 0,
        total_sales_card: 0,
        total_sales_pix: 0,
        total_bleeds: 0,
        total_supplies: 0,
        notes: 'Caixa aberto em demonstração',
        opened_at: new Date().toISOString(),
        closed_at: null,
      });
      setCart((prev) =>
        prev.length > 0
          ? prev
          : [
              { product: DEMO_PRODUCTS[0], quantity: 1, unit_price: DEMO_PRODUCTS[0].sale_price },
              { product: DEMO_PRODUCTS[2], quantity: 2, unit_price: DEMO_PRODUCTS[2].sale_price },
            ]
      );
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [prods, custs, regRes] = await Promise.all([
        apiFetch<Product[]>('/api/company/products'),
        apiFetch<Customer[]>('/api/company/customers'),
        apiFetch<{ register: CashRegister | null }>('/api/company/cash-register/current'),
      ]);
      const activeProds = prods.filter((p) => p.active);
      setProducts(activeProds);
      setCustomers(custs);
      setOpenRegister(regRes.register);
      setUsingOfflineCache(false);
      writeOfflinePosCache(company.id, {
        products: activeProds,
        customers: custs,
        openRegister: regRes.register,
      });
    } catch (err) {
      const cached = readOfflinePosCache(company.id);
      if (cached && (isLikelyNetworkFailure(err) || (typeof navigator !== 'undefined' && !navigator.onLine))) {
        setProducts(cached.products);
        setCustomers(cached.customers);
        setOpenRegister(cached.openRegister);
        setUsingOfflineCache(true);
        setError('');
      } else {
        setError(err instanceof ApiError ? err.message : 'Erro ao carregar frente de caixa.');
      }
    } finally {
      setLoading(false);
    }
  }, [company.id, demoConfig]);

  const {
    isOnline,
    pendingCount,
    syncing,
    syncMessage,
    syncError,
    dismissMessage,
    runSync,
    refreshQueue,
  } = useOfflineSalesSync(demoConfig ? undefined : company.id, () => {
    void loadData();
  });

  useEffect(() => {
    loadData();
  }, [loadData]);

  const salesLimitStatus = !demoConfig
    ? getLimitStatus(
        planUsage?.monthly_sales_used ?? 0,
        planUsage?.max_monthly_sales ?? company.max_monthly_sales ?? UNLIMITED_PLAN_LIMIT
      )
    : null;

  function handleThermalWidthChange(width: '58' | '80') {
    setThermalWidth(width);
    try {
      window.localStorage.setItem('upvendas_thermal_width', width);
    } catch {
      // Ignore storage quota errors
    }
  }

  function addToCart(product: Product) {
    setError('');
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.product.id === product.id);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          quantity: Number((updated[idx].quantity + 1).toFixed(3)),
        };
        return updated;
      }
      return [...prev, { product, quantity: 1, unit_price: product.sale_price }];
    });
  }

  function updateItemQty(productId: string, newQty: number) {
    if (Number.isNaN(newQty) || newQty <= 0) {
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((item) =>
        item.product.id === productId
          ? {
              ...item,
              quantity: company.niche_settings.allow_decimal_qty ? Number(newQty.toFixed(3)) : Math.round(newQty),
            }
          : item
      )
    );
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter' && search.trim()) {
      const q = search.trim().toLowerCase();
      const exactMatch = products.find((p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q);
      if (exactMatch) {
        e.preventDefault();
        addToCart(exactMatch);
        setSearch('');
      }
    }
  }

  const subtotal = Number(cart.reduce((sum, item) => sum + item.quantity * item.unit_price, 0).toFixed(2));
  const finalDiscount = Math.min(subtotal, Math.max(0, Number(discount || 0)));
  const netAfterDiscount = Number((subtotal - finalDiscount).toFixed(2));

  const parsedFeePercentRaw = Number(feePercent || 0);
  const parsedFeePercent =
    Number.isFinite(parsedFeePercentRaw) && parsedFeePercentRaw > 0 && parsedFeePercentRaw <= 25
      ? Number(parsedFeePercentRaw.toFixed(2))
      : 0;

  let cardFeeAmount = 0;
  if (parsedFeePercent > 0 && netAfterDiscount > 0) {
    if (feeMode === 'gross_up') {
      const grossTotal = Number((netAfterDiscount / (1 - parsedFeePercent / 100)).toFixed(2));
      cardFeeAmount = Number((grossTotal - netAfterDiscount).toFixed(2));
    } else {
      cardFeeAmount = Number((netAfterDiscount * (parsedFeePercent / 100)).toFixed(2));
    }
  }

  const total = Number((netAfterDiscount + cardFeeAmount).toFixed(2));
  const receivedNum = Number(receivedAmount || 0);
  const isMixedPayment = paymentMethod === 'Valor Misto';

  const parsedMixedPayments = mixedPayments
    .map((p) => ({
      method: p.method,
      amount: Number(Number(p.amount || 0).toFixed(2)),
    }))
    .filter((p) => !Number.isNaN(p.amount) && p.amount > 0);

  const mixedPaidTotal = Number(parsedMixedPayments.reduce((sum, p) => sum + p.amount, 0).toFixed(2));
  const mixedRemaining = Number((total - mixedPaidTotal).toFixed(2));
  const mixedValid = !isMixedPayment || (parsedMixedPayments.length > 0 && Math.abs(mixedRemaining) <= 0.02);

  const usesCrediario = isMixedPayment
    ? parsedMixedPayments.some((p) => isCrediarioMethod(p.method))
    : isCrediarioMethod(paymentMethod);
  const crediarioMissingCustomer = usesCrediario && !selectedCustomerId;

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const changeAmount =
    paymentMethod.toLowerCase().includes('dinheiro') && receivedNum > total
      ? Number((receivedNum - total).toFixed(2))
      : 0;

  const totalUnitsCount = useMemo(
    () => Number(cart.reduce((sum, item) => sum + item.quantity, 0).toFixed(3)),
    [cart]
  );

  function resetAfterSale() {
    setCart([]);
    setDiscount(0);
    setReceivedAmount('');
    setTableReference('');
    setNotes('');
    setFeePercent('');
    setFeePanelOpen(false);
    setMixedPayments([
      { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
      { method: basePaymentMethods[1] || basePaymentMethods[0] || 'PIX', amount: '' },
    ]);
  }

  function validateSalePreconditions(): boolean {
    if (cart.length === 0) return false;
    if (isMixedPayment && !mixedValid) {
      setError('Ajuste os valores do pagamento misto até completar o total da venda.');
      return false;
    }
    if (crediarioMissingCustomer) {
      setError('Selecione um cliente cadastrado para registrar vendas no Crediário / Fiado.');
      return false;
    }
    if (!demoConfig && isOnline && salesLimitStatus?.isReached && onOpenUpgrade) {
      onOpenUpgrade('monthly_sales', 'reached');
      return false;
    }
    return true;
  }

  function requestFinalizeSaleConfirmation() {
    if (submitting || saleSubmitLockRef.current) return;
    if (!validateSalePreconditions()) return;
    setError('');
    setConfirmSaleError('');
    setConfirmSaleOpen(true);
  }

  async function handleFinalizeSale() {
    if (submitting || saleSubmitLockRef.current) return;
    if (!validateSalePreconditions()) {
      setConfirmSaleOpen(false);
      return;
    }

    saleSubmitLockRef.current = true;
    setError('');
    setConfirmSaleError('');
    setSubmitting(true);

    const paymentDetailsPayload: Sale['payment_details'] = {
      received_amount: receivedNum || total,
      change_amount: changeAmount,
      table_reference: tableReference || undefined,
      ...(parsedFeePercent > 0
        ? {
            card_fee_percent: parsedFeePercent,
            card_fee_amount: cardFeeAmount,
            card_fee_mode: feeMode,
          }
        : {}),
      ...(isMixedPayment ? { mixed_payments: parsedMixedPayments } : {}),
    };

    if (demoConfig) {
      const customer = selectedCustomer;
      const syntheticSaleId = `demo-sale-${Date.now()}`;
      const syntheticSale: Sale = {
        id: syntheticSaleId,
        company_id: company.id,
        register_id: openRegister?.id || null,
        user_id: 'demo-user-1',
        user_name: 'Operador Demonstração',
        customer_id: customer?.id || null,
        customer_name: customer?.name || null,
        sale_number: demoSaleCounter,
        subtotal,
        discount: finalDiscount,
        total,
        payment_method: paymentMethod,
        payment_details: paymentDetailsPayload,
        status: 'completed',
        notes,
        created_at: new Date().toISOString(),
        items: cart.map((item, idx) => ({
          id: `${syntheticSaleId}-it-${idx}`,
          company_id: company.id,
          sale_id: syntheticSaleId,
          product_id: item.product.id,
          product_name: item.product.name,
          unit: item.product.unit,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total_price: Number((item.quantity * item.unit_price).toFixed(2)),
        })),
      };

      setProducts((prev) =>
        prev.map((prod) => {
          if (prod.item_type === 'service') return prod;
          const soldItem = cart.find((item) => item.product.id === prod.id);
          if (!soldItem) return prod;
          return {
            ...prod,
            stock_qty: Math.max(0, Number((prod.stock_qty - soldItem.quantity).toFixed(3))),
          };
        })
      );
      setDemoSaleCounter((n) => n + 1);
      setConfirmSaleOpen(false);
      setCompletedSale(syntheticSale);
      resetAfterSale();
      saleSubmitLockRef.current = false;
      setSubmitting(false);
      return;
    }

    const clientSaleId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `off_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();

    const payload: OfflineSalePayload = {
      client_sale_id: clientSaleId,
      created_at_offline: nowIso,
      items: cart.map((item) => ({
        product_id: item.product.id,
        quantity: item.quantity,
        unit_price: item.unit_price,
      })),
      discount: finalDiscount,
      payment_method: paymentMethod,
      customer_id: selectedCustomerId || null,
      notes,
      payment_details: paymentDetailsPayload,
    };

    const queueLocally = () => {
      const offlinePreviewNumber = 9000 + pendingCount + 1;
      const previewSale: Sale = {
        id: `offline_${clientSaleId}`,
        company_id: company.id,
        register_id: openRegister?.id || null,
        user_id: 'offline-local',
        user_name: 'PDV Offline',
        customer_id: selectedCustomer?.id || null,
        customer_name: selectedCustomer?.name || null,
        client_sale_id: clientSaleId,
        offline_pending: true,
        sale_number: offlinePreviewNumber,
        subtotal,
        discount: finalDiscount,
        total,
        payment_method: paymentMethod,
        payment_details: paymentDetailsPayload,
        status: 'completed',
        notes,
        created_at: nowIso,
        items: cart.map((item, idx) => ({
          id: `off-it-${idx}`,
          company_id: company.id,
          sale_id: `offline_${clientSaleId}`,
          product_id: item.product.id,
          product_name: item.product.name,
          unit: item.product.unit,
          quantity: item.quantity,
          unit_price: item.unit_price,
          total_price: Number((item.quantity * item.unit_price).toFixed(2)),
        })),
      };

      enqueueOfflineSale(company.id, {
        client_sale_id: clientSaleId,
        company_id: company.id,
        created_at: nowIso,
        payload,
        sale_preview: previewSale,
      });

      setProducts((prev) =>
        prev.map((prod) => {
          if (prod.item_type === 'service') return prod;
          const soldQty = cart
            .filter((item) => item.product.id === prod.id)
            .reduce((sum, item) => sum + item.quantity, 0);
          if (soldQty <= 0) return prod;
          return {
            ...prod,
            stock_qty: Math.max(0, Number((prod.stock_qty - soldQty).toFixed(3))),
          };
        })
      );

      refreshQueue();
      setConfirmSaleOpen(false);
      setCompletedSale(previewSale);
      resetAfterSale();
    };

    if (!isOnline) {
      queueLocally();
      saleSubmitLockRef.current = false;
      setSubmitting(false);
      return;
    }

    try {
      const sale = await apiFetch<Sale>('/api/company/sales', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setConfirmSaleOpen(false);
      setCompletedSale(sale);
      resetAfterSale();
      await loadData();
      onRefreshPlanUsage?.();
    } catch (err) {
      if (err instanceof ApiError && err.data?.code === 'PLAN_LIMIT_REACHED' && onOpenUpgrade) {
        setConfirmSaleOpen(false);
        onRefreshPlanUsage?.();
        onOpenUpgrade('monthly_sales', 'reached');
      } else if (isLikelyNetworkFailure(err)) {
        queueLocally();
      } else {
        const msg = err instanceof ApiError ? err.message : 'Erro ao finalizar venda.';
        setConfirmSaleError(msg);
        setError(msg);
      }
    } finally {
      saleSubmitLockRef.current = false;
      setSubmitting(false);
    }
  }

  const focusSearchInput = useCallback(() => {
    const el = searchInputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const focusDiscountInput = useCallback(() => {
    const el = discountInputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const cyclePaymentMethod = useCallback(() => {
    if (availablePaymentOptions.length === 0) return;
    setError('');
    setPaymentMethod((prev) => {
      const idx = availablePaymentOptions.indexOf(prev);
      const nextIdx = idx >= 0 ? (idx + 1) % availablePaymentOptions.length : 0;
      return availablePaymentOptions[nextIdx];
    });
  }, [availablePaymentOptions]);

  const shortcutActionsRef = useRef({
    focusSearchInput,
    focusDiscountInput,
    cyclePaymentMethod,
    requestFinalizeSale: requestFinalizeSaleConfirmation,
    confirmFinalizeSale: handleFinalizeSale,
    closeReceipt: () => {
      setCompletedSale(null);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    },
    hasConfirmSale: false,
    hasCompletedSale: false,
    cartCount: 0,
    submitting: false,
  });

  shortcutActionsRef.current = {
    focusSearchInput,
    focusDiscountInput,
    cyclePaymentMethod,
    requestFinalizeSale: requestFinalizeSaleConfirmation,
    confirmFinalizeSale: handleFinalizeSale,
    closeReceipt: () => {
      setCompletedSale(null);
      requestAnimationFrame(() => searchInputRef.current?.focus());
    },
    hasConfirmSale: confirmSaleOpen,
    hasCompletedSale: Boolean(completedSale),
    cartCount: cart.length,
    submitting,
  };

  useEffect(() => {
    function handlePosKeyDown(e: KeyboardEvent) {
      const actions = shortcutActionsRef.current;

      if (e.key === 'Escape' && actions.hasCompletedSale) {
        e.preventDefault();
        actions.closeReceipt();
        return;
      }

      if (actions.hasCompletedSale) return;

      if (actions.hasConfirmSale) {
        if (e.key === 'F8') {
          e.preventDefault();
          if (!actions.submitting) {
            void actions.confirmFinalizeSale();
          }
        }
        return;
      }

      if (e.key === 'F2') {
        e.preventDefault();
        actions.focusSearchInput();
      } else if (e.key === 'F4') {
        e.preventDefault();
        actions.focusDiscountInput();
      } else if (e.key === 'F9') {
        e.preventDefault();
        actions.cyclePaymentMethod();
      } else if (e.key === 'F8') {
        e.preventDefault();
        if (actions.submitting) return;
        if (actions.cartCount === 0) {
          setError('Adicione ao menos um item ao cupom antes de finalizar a venda (F8).');
          actions.focusSearchInput();
          return;
        }
        actions.requestFinalizeSale();
      }
    }

    window.addEventListener('keydown', handlePosKeyDown);
    return () => window.removeEventListener('keydown', handlePosKeyDown);
  }, []);

  const filteredProducts = products.filter((p) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.barcode.toLowerCase().includes(q) ||
      (p.category_name || '').toLowerCase().includes(q)
    );
  });

  const completedSaleCustomerPhone = useMemo(() => {
    if (!completedSale?.customer_id) return '';
    return customers.find((c) => c.id === completedSale.customer_id)?.phone || '';
  }, [completedSale, customers]);

  const completedSaleWhatsAppUrl = useMemo(() => {
    if (!completedSale) return '#';
    return buildWhatsAppUrl(completedSaleCustomerPhone, formatSaleWhatsAppText(company, completedSale));
  }, [completedSale, completedSaleCustomerPhone, company]);

  if (loading) {
    return (
      <div className="p-8 text-sm font-semibold text-[#334155] dark:text-slate-300">
        Carregando Frente de Caixa...
      </div>
    );
  }

  return (
    <>
      <div className={completedSale ? 'space-y-4 no-print' : 'space-y-4'}>
        {/* Offline & Sync Banners */}
        {!demoConfig && (!isOnline || usingOfflineCache || pendingCount > 0) && (
          <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm font-medium text-amber-950 dark:text-amber-200">
              {!isOnline ? (
                <WifiOff className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <CloudUpload className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <div>
                {!isOnline ? (
                  <>
                    <strong>Sem conexão no momento:</strong> O PDV está usando o cache local. Continue vendendo normalmente — as vendas serão enviadas ao servidor assim que a internet voltar.
                  </>
                ) : (
                  <>
                    <strong>{pendingCount} venda(s) na fila offline:</strong> Clique para sincronizar agora e atualizar o estoque no servidor.
                  </>
                )}
              </div>
            </div>
            {isOnline && pendingCount > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void runSync()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs sm:text-sm font-bold cursor-pointer self-start whitespace-nowrap disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Sincronizando...' : 'Sincronizar Agora'}</span>
              </button>
            )}
          </div>
        )}

        {syncMessage && (
          <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs sm:text-sm font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{syncMessage}</span>
            </span>
            <button type="button" onClick={dismissMessage} className="underline font-bold cursor-pointer">
              Dispensar
            </button>
          </div>
        )}

        {syncError && (
          <div className="p-3.5 rounded-xl border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
            Falha parcial ao sincronizar fila offline: {syncError}
          </div>
        )}

        {company.niche_settings.require_open_register && !openRegister && (
          <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-medium text-amber-950 dark:text-amber-200">
              <strong>Caixa fechado:</strong> Esta empresa exige caixa aberto para registrar vendas.
            </div>
            <button
              type="button"
              onClick={() => onNavigate('cash_register')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs sm:text-sm font-bold cursor-pointer self-start"
            >
              <Wallet className="w-4 h-4" />
              <span>Abrir Caixa Agora</span>
            </button>
          </div>
        )}

        {salesLimitStatus && (salesLimitStatus.isNear || salesLimitStatus.isReached) && (
          <div
            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              salesLimitStatus.isReached
                ? 'border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-950 dark:text-red-100'
                : 'border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-950 dark:text-amber-100'
            }`}
          >
            <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
              <div>
                <span className="font-bold">
                  {salesLimitStatus.isReached
                    ? 'Limite mensal de vendas atingido'
                    : 'Volume de vendas perto do limite mensal'}
                </span>{' '}
                <span className="font-medium">
                  ({salesLimitStatus.used.toLocaleString('pt-BR')} /{' '}
                  {salesLimitStatus.max.toLocaleString('pt-BR')} vendas neste mês · {salesLimitStatus.percent}%).{' '}
                  {salesLimitStatus.isReached
                    ? 'Faça upgrade para continuar registrando vendas no PDV.'
                    : 'Atualize seu plano antes de atingir o limite.'}
                </span>
              </div>
            </div>
            {onOpenUpgrade && (
              <button
                type="button"
                onClick={() => onOpenUpgrade('monthly_sales', salesLimitStatus.isReached ? 'reached' : 'near')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap self-start sm:self-center cursor-pointer shadow-xs"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Fazer upgrade</span>
              </button>
            )}
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="underline font-bold cursor-pointer">
              Fechar
            </button>
          </div>
        )}

        {/* Keyboard Shortcuts Toolbar */}
        <div className="px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shadow-xs">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#334155] dark:text-slate-300">
            <Keyboard className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>Atalhos do PDV</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={focusSearchInput}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer transition-colors"
            >
              <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px] font-bold text-[#0F172A] dark:text-slate-100">
                F2
              </kbd>
              <span>Buscar produto</span>
            </button>
            <button
              type="button"
              onClick={focusDiscountInput}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer transition-colors"
            >
              <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px] font-bold text-[#0F172A] dark:text-slate-100">
                F4
              </kbd>
              <span>Desconto</span>
            </button>
            <button
              type="button"
              onClick={cyclePaymentMethod}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer transition-colors"
            >
              <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px] font-bold text-[#0F172A] dark:text-slate-100">
                F9
              </kbd>
              <span>Trocar pagamento</span>
            </button>
            <button
              type="button"
              disabled={cart.length === 0 || submitting || !mixedValid || crediarioMissingCustomer}
              onClick={requestFinalizeSaleConfirmation}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 text-xs font-bold text-emerald-800 dark:text-emerald-300 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <kbd className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-mono text-[11px] font-bold">
                F8
              </kbd>
              <span>Finalizar venda</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Catalog Search & Grid */}
          <div className="lg:col-span-7 xl:col-span-8 space-y-4">
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs">
              <div className="relative">
                <Search className="w-4 h-4 text-[#334155] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Buscar por nome, código SKU ou código de barras (Enter adiciona · F2 foca)..."
                  className="w-full pl-10 pr-12 py-3 text-sm sm:text-base font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
                />
                <kbd className="hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px] font-bold text-[#334155] dark:text-slate-400 pointer-events-none">
                  F2
                </kbd>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.length === 0 ? (
                <div className="col-span-full p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
                  Nenhum produto ou serviço encontrado.
                </div>
              ) : (
                filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => addToCart(p)}
                    className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-600 dark:hover:border-emerald-500 hover:shadow-sm text-left transition-all flex flex-col justify-between min-h-[124px] cursor-pointer shadow-xs"
                  >
                    <div>
                      <div className="text-xs font-semibold text-[#334155] dark:text-slate-400 truncate">
                        {p.category_name || (p.item_type === 'service' ? 'Serviço' : 'Produto')} · {p.sku}
                      </div>
                      <div className="mt-1.5 font-bold text-sm sm:text-base text-[#0F172A] dark:text-slate-100 line-clamp-2 leading-snug">
                        {p.name}
                      </div>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 flex items-baseline justify-between gap-2">
                      <span
                        className="font-mono font-extrabold text-base tabular-nums"
                        style={{ color: company.theme_color }}
                      >
                        {formatBRL(p.sale_price)}
                      </span>
                      <span
                        className={`text-xs font-mono font-bold tabular-nums ${
                          p.item_type === 'product' && p.stock_qty <= p.min_stock
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-[#334155] dark:text-slate-400'
                        }`}
                      >
                        {p.item_type === 'service' ? 'SRV' : `${p.stock_qty} ${p.unit}`}
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right: Checkout Cart */}
          <div className="lg:col-span-5 xl:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 lg:sticky lg:top-0 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto shadow-xs">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-[#0F172A] dark:text-slate-100 flex items-center gap-2">
                <ShoppingCart className="w-4 h-4" />
                <span>Cupom Atual ({cart.length})</span>
              </h2>
              {cart.length > 0 && (
                <button
                  type="button"
                  onClick={() => setCart([])}
                  className="text-xs sm:text-sm font-bold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                >
                  Limpar
                </button>
              )}
            </div>

            {/* Customer & Optional Table/Comanda */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#334155] dark:text-slate-400 shrink-0" />
                <select
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(e.target.value)}
                  className="w-full px-3 py-2 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="">Consumidor Final (Sem vínculo)</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.document ? `· ${c.document}` : ''}
                      {(c.credit_balance || 0) > 0 ? ` · Fiado: ${formatBRL(c.credit_balance)}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {selectedCustomer && (
                <div className="px-3 py-2 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                  <span className="font-medium text-[#334155] dark:text-slate-300">
                    Saldo no crediário:{' '}
                    <strong
                      className={`font-mono font-bold tabular-nums ${
                        (selectedCustomer.credit_balance || 0) > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {formatBRL(selectedCustomer.credit_balance || 0)}
                    </strong>
                  </span>
                  {(selectedCustomer.credit_limit || 0) > 0 && (
                    <span className="text-[#334155] dark:text-slate-400 font-mono font-semibold">
                      Limite {formatBRL(selectedCustomer.credit_limit)}
                    </span>
                  )}
                </div>
              )}

              {company.niche_settings.enable_table_reference && (
                <input
                  type="text"
                  value={tableReference}
                  onChange={(e) => setTableReference(e.target.value)}
                  placeholder="Mesa / Comanda / Pedido (ex: Mesa 04)"
                  className="w-full px-3 py-2 text-sm font-medium text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              )}
            </div>

            {/* Cart Items */}
            <div className="max-h-56 xl:max-h-64 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
              {cart.length === 0 ? (
                <div className="py-10 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
                  Clique nos itens ao lado ou bipe o código de barras para iniciar a venda.
                </div>
              ) : (
                cart.map((item) => (
                  <div key={item.product.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#0F172A] dark:text-slate-100 truncate">
                        {item.product.name}
                      </div>
                      <div className="text-xs font-mono font-semibold text-[#334155] dark:text-slate-400 tabular-nums">
                        {formatBRL(item.unit_price)} / {item.product.unit}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateItemQty(item.product.id, item.quantity - 1)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step={company.niche_settings.allow_decimal_qty ? '0.05' : '1'}
                        value={item.quantity}
                        onChange={(e) => updateItemQty(item.product.id, Number(e.target.value))}
                        className="w-14 text-center py-1 text-sm font-mono font-bold text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => updateItemQty(item.product.id, item.quantity + 1)}
                        className="p-1.5 rounded border border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateItemQty(item.product.id, 0)}
                        className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Payment Method & Optional Fee Pass-through */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100">
                    Forma de Pagamento
                  </div>
                  <button
                    type="button"
                    onClick={cyclePaymentMethod}
                    className="inline-flex items-center gap-1 text-xs font-bold text-[#334155] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white cursor-pointer"
                  >
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px] font-bold">
                      F9
                    </kbd>
                    <span>Alternar</span>
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {availablePaymentOptions.map((pm) => (
                    <button
                      key={pm}
                      type="button"
                      onClick={() => setPaymentMethod(pm)}
                      className={`py-2.5 px-2.5 rounded-lg border text-xs sm:text-sm font-bold truncate cursor-pointer transition-colors ${
                        paymentMethod === pm
                          ? 'text-white border-transparent shadow-xs'
                          : 'border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-[#F8FAFC] dark:hover:bg-slate-800'
                      }`}
                      style={paymentMethod === pm ? { backgroundColor: company.theme_color } : undefined}
                    >
                      {pm}
                    </button>
                  ))}
                </div>
              </div>

              {crediarioMissingCustomer && (
                <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-950 dark:text-amber-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Selecione um cliente cadastrado acima para lançar a venda no Crediário / Fiado.</span>
                </div>
              )}

              {isMixedPayment && (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#0F172A] dark:text-slate-200">Dividir Valor Misto</span>
                    <button
                      type="button"
                      onClick={() =>
                        setMixedPayments((prev) => [
                          ...prev,
                          { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
                        ])
                      }
                      className="font-bold hover:underline cursor-pointer"
                      style={{ color: company.theme_color }}
                    >
                      + Adicionar forma
                    </button>
                  </div>

                  <div className="space-y-2">
                    {mixedPayments.map((row, idx) => {
                      const otherSum = Number(
                        mixedPayments
                          .reduce((sum, item, i) => (i === idx ? sum : sum + Number(item.amount || 0)), 0)
                          .toFixed(2)
                      );
                      const rowFill = Math.max(0, Number((total - otherSum).toFixed(2)));

                      return (
                        <div key={idx} className="flex items-center gap-1.5">
                          <select
                            value={row.method}
                            onChange={(e) => {
                              const next = [...mixedPayments];
                              next[idx] = { ...next[idx], method: e.target.value };
                              setMixedPayments(next);
                            }}
                            className="flex-1 min-w-0 px-2.5 py-2 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          >
                            {basePaymentMethods.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={row.amount}
                            onChange={(e) => {
                              const next = [...mixedPayments];
                              next[idx] = { ...next[idx], amount: e.target.value };
                              setMixedPayments(next);
                            }}
                            placeholder="0,00"
                            className="w-24 px-2.5 py-2 text-xs sm:text-sm font-mono font-bold text-[#0F172A] dark:text-slate-100 text-right rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                          />
                          {total > 0 && rowFill > 0 && Math.abs(Number(row.amount || 0) - rowFill) > 0.01 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = [...mixedPayments];
                                next[idx] = { ...next[idx], amount: rowFill.toFixed(2) };
                                setMixedPayments(next);
                              }}
                              title="Preencher valor restante"
                              className="px-2 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                            >
                              Rest.
                            </button>
                          )}
                          {mixedPayments.length > 2 && (
                            <button
                              type="button"
                              onClick={() => setMixedPayments((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer shrink-0"
                              title="Remover linha"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#334155] dark:text-slate-300">
                      Informado: <strong className="font-mono text-[#0F172A] dark:text-slate-100 tabular-nums">{formatBRL(mixedPaidTotal)}</strong>
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        Math.abs(mixedRemaining) <= 0.02
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : mixedRemaining > 0
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {Math.abs(mixedRemaining) <= 0.02
                        ? 'Valor completo'
                        : mixedRemaining > 0
                          ? `Falta ${formatBRL(mixedRemaining)}`
                          : `Excedente ${formatBRL(Math.abs(mixedRemaining))}`}
                    </span>
                  </div>
                </div>
              )}

              {/* Optional Card Fee Pass-Through Calculator */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
                <button
                  type="button"
                  onClick={() => setFeePanelOpen((prev) => !prev)}
                  className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Calculator className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>Repasse de Taxa da Maquininha</span>
                  </span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    {parsedFeePercent > 0 ? `+${parsedFeePercent}% (${formatBRL(cardFeeAmount)})` : 'Opcional'}
                  </span>
                </button>
                {feePanelOpen && (
                  <div className="px-3 pb-3 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {['1.99', '3.49', '4.99'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setFeePercent(preset)}
                          className={`px-2.5 py-1.5 rounded border font-mono cursor-pointer ${
                            feePercent === preset
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold'
                              : 'border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold'
                          }`}
                        >
                          {preset.replace('.', ',')}%
                        </button>
                      ))}
                      <input
                        type="number"
                        min={0}
                        max={25}
                        step="0.01"
                        value={feePercent}
                        onChange={(e) => setFeePercent(e.target.value)}
                        placeholder="% taxa"
                        className="w-20 px-2.5 py-1.5 font-mono font-semibold text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      {parsedFeePercent > 0 && (
                        <button
                          type="button"
                          onClick={() => setFeePercent('')}
                          className="ml-auto font-semibold text-[#334155] dark:text-slate-400 hover:underline cursor-pointer"
                        >
                          Zerar
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#334155] dark:text-slate-300">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="feeMode"
                          checked={feeMode === 'gross_up'}
                          onChange={() => setFeeMode('gross_up')}
                        />
                        <span>Repasse exato (receber líquido)</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="feeMode"
                          checked={feeMode === 'simple'}
                          onChange={() => setFeeMode('simple')}
                        />
                        <span>Acréscimo simples</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center justify-between text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                    <span>Desconto (R$)</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[10px] font-bold text-[#0F172A] dark:text-slate-200">
                      F4
                    </kbd>
                  </label>
                  <input
                    ref={discountInputRef}
                    type="number"
                    min={0}
                    step="0.01"
                    value={discount || ''}
                    onChange={(e) => setDiscount(Number(e.target.value))}
                    placeholder="0,00"
                    className="w-full px-3 py-2 text-sm font-mono font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                {paymentMethod.toLowerCase().includes('dinheiro') && (
                  <div>
                    <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                      Valor Recebido (R$)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={receivedAmount}
                      onChange={(e) => setReceivedAmount(e.target.value)}
                      placeholder={total.toFixed(2)}
                      className="w-full px-3 py-2 text-sm font-mono font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-sm">
                <div className="flex justify-between font-medium text-[#334155] dark:text-slate-300">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums font-semibold">{formatBRL(subtotal)}</span>
                </div>
                {finalDiscount > 0 && (
                  <div className="flex justify-between font-semibold text-amber-700 dark:text-amber-400">
                    <span>Desconto</span>
                    <span className="font-mono tabular-nums">- {formatBRL(finalDiscount)}</span>
                  </div>
                )}
                {cardFeeAmount > 0 && (
                  <div className="flex justify-between font-medium text-[#334155] dark:text-slate-300">
                    <span>Taxa maquininha ({parsedFeePercent}%)</span>
                    <span className="font-mono tabular-nums font-semibold">+ {formatBRL(cardFeeAmount)}</span>
                  </div>
                )}
                {changeAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-bold">
                    <span>Troco</span>
                    <span className="font-mono tabular-nums">{formatBRL(changeAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-1.5 text-base font-extrabold text-[#0F172A] dark:text-slate-100">
                  <span>Total a Pagar</span>
                  <span className="font-mono tabular-nums text-xl font-extrabold" style={{ color: company.theme_color }}>
                    {formatBRL(total)}
                  </span>
                </div>
              </div>

              <button
                type="button"
                disabled={cart.length === 0 || submitting || !mixedValid || crediarioMissingCustomer}
                onClick={requestFinalizeSaleConfirmation}
                style={{ backgroundColor: company.theme_color }}
                className="w-full py-3.5 px-4 rounded-xl text-white text-sm sm:text-base font-bold disabled:opacity-50 hover:opacity-90 transition-opacity cursor-pointer shadow-xs inline-flex items-center justify-center gap-2"
              >
                <span>
                  {submitting
                    ? 'Registrando Venda...'
                    : !isOnline && !demoConfig
                      ? 'Finalizar Venda (Modo Offline)'
                      : 'Finalizar Venda'}
                </span>
                {!submitting && (
                  <kbd className="px-1.5 py-0.5 rounded bg-black/20 font-mono text-xs font-bold">F8</kbd>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Sale Confirmation Modal */}
      <ModalDialog
        open={confirmSaleOpen}
        onClose={() => {
          if (!submitting) {
            setConfirmSaleOpen(false);
            setConfirmSaleError('');
          }
        }}
        disableClose={submitting}
        size="lg"
        icon={<ShoppingCart className="w-5 h-5" style={{ color: company.theme_color }} />}
        title="Confirmar finalização da venda"
        subtitle={
          selectedCustomer
            ? `Cliente: ${selectedCustomer.name}${tableReference ? ` · ${tableReference}` : ''}`
            : tableReference
              ? `Consumidor Final · ${tableReference}`
              : 'Consumidor Final · Confira os dados antes de registrar'
        }
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setConfirmSaleOpen(false);
                setConfirmSaleError('');
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Voltar
            </button>
            <button
              type="button"
              disabled={submitting || cart.length === 0}
              onClick={() => void handleFinalizeSale()}
              style={{ backgroundColor: company.theme_color }}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer hover:opacity-90 transition-opacity disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Registrando venda...' : 'Confirmar venda'}</span>
              {!submitting && (
                <kbd className="px-1.5 py-0.5 rounded bg-black/20 font-mono text-[11px] font-bold">F8</kbd>
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {confirmSaleError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
              {confirmSaleError}
            </div>
          )}

          {!isOnline && !demoConfig && (
            <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-950 dark:text-amber-200 flex items-start gap-2">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Modo offline ativo: a venda será salva localmente e sincronizada automaticamente quando a conexão retornar.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
              <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Quantidade de itens</div>
              <div className="mt-1 font-display font-extrabold text-base text-[#0F172A] dark:text-slate-100 tabular-nums">
                {cart.length} {cart.length === 1 ? 'item' : 'itens'}
              </div>
              <div className="text-xs font-mono font-medium text-[#334155] dark:text-slate-400 tabular-nums">
                {totalUnitsCount} unidade(s)
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
              <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Forma de pagamento</div>
              <div className="mt-1 font-display font-extrabold text-base text-[#0F172A] dark:text-slate-100 truncate">
                {paymentMethod}
              </div>
              {changeAmount > 0 ? (
                <div className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  Troco: {formatBRL(changeAmount)}
                </div>
              ) : isMixedPayment ? (
                <div className="text-xs font-medium text-[#334155] dark:text-slate-400">
                  {parsedMixedPayments.length} formas combinadas
                </div>
              ) : null}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
              <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">Valor total</div>
              <div
                className="mt-1 font-mono font-extrabold text-xl tabular-nums"
                style={{ color: company.theme_color }}
              >
                {formatBRL(total)}
              </div>
              {finalDiscount > 0 && (
                <div className="text-xs font-mono font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
                  Desconto: -{formatBRL(finalDiscount)}
                </div>
              )}
            </div>
          </div>

          {isMixedPayment && parsedMixedPayments.length > 0 && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs space-y-1">
              <div className="font-bold text-[#0F172A] dark:text-slate-200">Detalhamento do Valor Misto</div>
              {parsedMixedPayments.map((mp, idx) => (
                <div key={idx} className="flex justify-between font-medium text-[#334155] dark:text-slate-300">
                  <span>{mp.method}</span>
                  <span className="font-mono font-bold tabular-nums">{formatBRL(mp.amount)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F8FAFC] dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-bold text-[#334155] dark:text-slate-300">
              Itens do Cupom
            </div>
            <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
              {cart.map((item) => (
                <div key={item.product.id} className="px-3.5 py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-[#0F172A] dark:text-slate-100 truncate">{item.product.name}</div>
                    <div className="text-xs font-mono text-[#334155] dark:text-slate-400 tabular-nums">
                      {item.quantity} {item.product.unit} × {formatBRL(item.unit_price)}
                    </div>
                  </div>
                  <div className="font-mono font-bold text-[#0F172A] dark:text-slate-100 tabular-nums shrink-0">
                    {formatBRL(item.quantity * item.unit_price)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </ModalDialog>

      {/* Receipt & Success Modal (58mm/80mm Thermal & WhatsApp) */}
      <ModalDialog
        open={Boolean(completedSale)}
        onClose={() => setCompletedSale(null)}
        size="md"
        printFullscreen
        icon={<CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
        title={
          completedSale?.offline_pending
            ? 'Venda salva offline com sucesso'
            : completedSale
              ? `Venda #${completedSale.sale_number} concluída com sucesso`
              : 'Venda concluída'
        }
        subtitle={
          completedSale
            ? `${formatBRL(completedSale.total)} · ${completedSale.payment_method}`
            : undefined
        }
        footer={
          completedSale ? (
            <>
              <a
                href={completedSaleWhatsAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold whitespace-nowrap"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Enviar no WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir ({thermalWidth}mm)</span>
              </button>
              <button
                type="button"
                onClick={() => setCompletedSale(null)}
                style={{ backgroundColor: company.theme_color }}
                className="px-4 py-2 rounded-lg text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                Nova Venda
              </button>
            </>
          ) : undefined
        }
      >
        {completedSale && (
          <div className="space-y-4">
            {!completedSale.offline_pending ? (
              <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-900/50 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center gap-2 no-print">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Venda registrada com sucesso no sistema e estoque atualizado.</span>
              </div>
            ) : (
              <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-950 dark:text-amber-200 flex items-start gap-2 no-print">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                <span>
                  Venda registrada localmente com sucesso! Ela ficará guardada no navegador e será sincronizada com o banco e estoque automaticamente assim que a internet voltar.
                </span>
              </div>
            )}

            {/* Thermal Paper Width Selector */}
            <div className="flex items-center justify-between text-xs sm:text-sm no-print">
              <span className="font-semibold text-[#334155] dark:text-slate-300">Largura da bobina térmica:</span>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700">
                {(['58', '80'] as const).map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => handleThermalWidthChange(w)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold cursor-pointer ${
                      thermalWidth === w
                        ? 'bg-white dark:bg-slate-900 text-[#0F172A] dark:text-white shadow-xs'
                        : 'text-[#334155] dark:text-slate-400'
                    }`}
                  >
                    {w}mm
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`p-4 rounded-lg bg-[#F8FAFC] dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-[#0F172A] dark:text-slate-100 space-y-2 ${
                thermalWidth === '58' ? 'thermal-print-58' : 'thermal-print-80'
              }`}
            >
              <div className="text-center border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                <CompanyReceiptLogo logoUrl={company.logo_url} tradeName={company.trade_name} />
                <div className="font-bold text-sm">{company.trade_name}</div>
                {company.document && <div>CNPJ/CPF: {company.document}</div>}
                {company.address && <div>{company.address}</div>}
                {company.phone && <div>Tel: {company.phone}</div>}
                <div className="mt-1">
                  CUPOM #{completedSale.sale_number} · {formatDateTime(completedSale.created_at)}
                </div>
                {completedSale.customer_name && <div>Cliente: {completedSale.customer_name}</div>}
              </div>

              <div className="space-y-1 border-b border-dashed border-slate-300 dark:border-slate-700 pb-2">
                {(completedSale.items || []).map((it) => (
                  <div key={it.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {it.quantity} {it.unit} x {it.product_name}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatBRL(it.total_price)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1">
                <div className="flex justify-between">
                  <span>Subtotal:</span>
                  <span>{formatBRL(completedSale.subtotal)}</span>
                </div>
                {completedSale.discount > 0 && (
                  <div className="flex justify-between">
                    <span>Desconto:</span>
                    <span>- {formatBRL(completedSale.discount)}</span>
                  </div>
                )}
                {completedSale.payment_details?.card_fee_amount ? (
                  <div className="flex justify-between">
                    <span>Taxa cartão ({completedSale.payment_details.card_fee_percent ?? 0}%):</span>
                    <span>+ {formatBRL(completedSale.payment_details.card_fee_amount)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between font-bold text-sm pt-1">
                  <span>TOTAL ({completedSale.payment_method}):</span>
                  <span>{formatBRL(completedSale.total)}</span>
                </div>
                {completedSale.payment_details?.mixed_payments &&
                  completedSale.payment_details.mixed_payments.length > 0 && (
                    <div className="pt-1 space-y-0.5 text-xs text-[#334155] dark:text-slate-400 print:text-black">
                      {completedSale.payment_details.mixed_payments.map((mp, idx) => (
                        <div key={idx} className="flex justify-between">
                          <span>· {mp.method}:</span>
                          <span>{formatBRL(mp.amount)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                {completedSale.payment_details?.change_amount ? (
                  <div className="flex justify-between">
                    <span>Troco:</span>
                    <span>{formatBRL(completedSale.payment_details.change_amount)}</span>
                  </div>
                ) : null}
              </div>

              <div className="text-center pt-2 border-t border-dashed border-slate-300 dark:border-slate-700 text-xs text-[#334155] dark:text-slate-400 print:text-black">
                <div>{company.receipt_footer}</div>
                <div>{company.niche_settings.default_tax_note}</div>
              </div>
            </div>

            {demoConfig && (
              <div className="p-3.5 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 flex items-center justify-between gap-3 no-print">
                <span className="text-xs sm:text-sm font-medium text-emerald-950 dark:text-emerald-200">
                  Venda simulada em segundos. Quer usar na sua loja?
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setCompletedSale(null);
                    demoConfig.onStartFreeTrial();
                  }}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Escolher Plano
                </button>
              </div>
            )}

          </div>
        )}
      </ModalDialog>
    </>
  );
};
