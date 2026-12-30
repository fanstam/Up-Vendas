import {
  AlertTriangle,
  Barcode,
  Calculator,
  Camera,
  CheckCircle2,
  CloudUpload,
  Home,
  LogOut,
  MessageCircle,
  Minus,
  Moon,
  Package,
  Plus,
  Printer,
  RefreshCw,
  ScanBarcode,
  Search,
  Settings,
  ShoppingCart,
  Sparkles,
  Sun,
  Trash2,
  User,
  UserPlus,
  Wallet,
  Wifi,
  WifiOff,
  XCircle,
  BarChart3,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOfflineSalesSync } from '../../hooks/useOfflineSalesSync';
import { ApiError, apiFetch, formatBRL, formatDateTime } from '../../lib/api';
import { getSafeCompanyLogoSrc } from '../../lib/companyLogoUpload';
import {
  enqueueOfflineSale,
  isLikelyNetworkFailure,
  type OfflineSalePayload,
  readOfflinePosCache,
  writeOfflinePosCache,
} from '../../lib/offlinePosQueue';
import { getLimitStatus, UNLIMITED_PLAN_LIMIT } from '../../lib/planLimits';
import { playScannerBeep } from '../../lib/scannerAudio';
import { buildWhatsAppUrl, formatSaleWhatsAppText } from '../../lib/whatsappReceipt';
import type {
  CashRegister,
  Category,
  Company,
  CompanyUser,
  Customer,
  PlanLimitResource,
  PlanUsageSummary,
  Product,
  Sale,
  SidebarConfigItem,
} from '../../types/pos';
import { DEFAULT_CATEGORIES_BY_SEGMENT, SEGMENT_LABELS } from '../../types/pos';
import { CompanyLogo, CompanyReceiptLogo } from '../CompanyLogo';
import { FullscreenButton } from '../FullscreenButton';
import { ModalDialog } from '../ui/ModalDialog';
import { BarcodeCameraScanner } from './BarcodeCameraScanner';
import { PosWorkspaceSkeleton } from './TableSkeleton';

export interface ClassicPosDemoConfig {
  categories: Category[];
  products: Product[];
  customers: Customer[];
  openRegister: CashRegister;
  onExitDemo: () => void;
  onStartFreeTrial: () => void;
}

interface SupermarketPosViewProps {
  company: Company;
  user: CompanyUser;
  visibleMenu: SidebarConfigItem[];
  darkMode: boolean;
  onToggleTheme: () => void;
  onNavigate: (tab: string) => void;
  onExitPos?: () => void;
  isMasterSupport?: boolean;
  planUsage?: PlanUsageSummary | null;
  onRefreshPlanUsage?: () => void;
  onOpenUpgrade?: (reason: PlanLimitResource, mode: 'near' | 'reached') => void;
  demoConfig?: ClassicPosDemoConfig;
}

interface CartItem {
  product: Product;
  quantity: number;
  unit_price: number;
}

function isCrediarioMethod(methodName: string): boolean {
  const lower = methodName.toLowerCase();
  return lower.includes('crediário') || lower.includes('crediario') || lower.includes('fiado');
}

function formatQty(qty: number, unit: string): string {
  const isInt = Math.abs(qty - Math.round(qty)) < 0.0001;
  const formatted = isInt
    ? String(Math.round(qty))
    : qty.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 });
  return `${formatted} ${unit}`;
}

function generateClientSaleId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `off_${Date.now()}_${hex}`;
}

export const SupermarketPosView: React.FC<SupermarketPosViewProps> = ({
  company,
  user,
  visibleMenu,
  darkMode,
  onToggleTheme,
  onNavigate,
  onExitPos,
  isMasterSupport = false,
  planUsage,
  onRefreshPlanUsage,
  onOpenUpgrade,
  demoConfig,
}) => {
  const isDemoMode = Boolean(demoConfig);
  const canOpenProducts = useMemo(
    () => visibleMenu.some((m) => m.id === 'products'),
    [visibleMenu]
  );
  const hasPanelTab = useMemo(
    () => visibleMenu.some((m) => m.id !== 'pos'),
    [visibleMenu]
  );
  const demoSaleSeqRef = useRef<number>(1001);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [openRegister, setOpenRegister] = useState<CashRegister | null>(null);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);

  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const segmentLabel = SEGMENT_LABELS[company.segment] || 'Frente de Caixa';
  const safeCompanyLogoSrc = useMemo(() => getSafeCompanyLogoSrc(company.logo_url), [company.logo_url]);
  const [companyLogoError, setCompanyLogoError] = useState(false);

  useEffect(() => {
    setCompanyLogoError(false);
  }, [safeCompanyLogoSrc]);

  const companyFallbackInitials = useMemo(() => {
    const configured = (company.logo_initials || '').trim().slice(0, 3).toUpperCase();
    if (configured) return configured;
    const fromName = (company.trade_name || company.name || '').trim();
    return fromName ? fromName.charAt(0).toUpperCase() : '';
  }, [company.logo_initials, company.trade_name, company.name]);

  const basePaymentMethods = useMemo(() => {
    const filtered = company.payment_methods.filter((m) => m.toLowerCase() !== 'valor misto');
    if (company.features.customers && !filtered.some((m) => isCrediarioMethod(m))) {
      return [...filtered, 'Crediário / Fiado'];
    }
    return filtered;
  }, [company.payment_methods, company.features.customers]);

  const availablePaymentOptions = useMemo(() => [...basePaymentMethods, 'Valor Misto'], [basePaymentMethods]);

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [lastAddedProductId, setLastAddedProductId] = useState<string | null>(null);

  // Payment / Checkout state
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [discount, setDiscount] = useState<number>(0);
  const [discountMode, setDiscountMode] = useState<'amount' | 'percent'>('amount');
  const [paymentMethod, setPaymentMethod] = useState<string>(basePaymentMethods[0] || 'Dinheiro');
  const [mixedPayments, setMixedPayments] = useState<Array<{ method: string; amount: string }>>([
    { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
    { method: basePaymentMethods[1] || basePaymentMethods[0] || 'PIX', amount: '' },
  ]);
  const [receivedAmount, setReceivedAmount] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Store POS policy flags (respecting defaults when undefined)
  const allowDiscount = company.niche_settings?.allow_discount !== false;
  const maxDiscountPercent = useMemo(() => {
    const raw = company.niche_settings?.max_discount_percent;
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return 100;
    return Math.min(100, Math.max(0, raw));
  }, [company.niche_settings?.max_discount_percent]);
  const requireCustomerOnSale = company.niche_settings?.require_customer_on_sale === true;

  // Optional Card Fee Pass-Through Calculator
  const [feePanelOpen, setFeePanelOpen] = useState(false);
  const [feePercent, setFeePercent] = useState<string>('');
  const [feeMode, setFeeMode] = useState<'gross_up' | 'simple'>('gross_up');

  // Thermal width preference (synced with company setting and localStorage)
  const [thermalWidth, setThermalWidth] = useState<'58' | '80'>(() => {
    const fromCompany = company.niche_settings?.printer_paper_width;
    if (fromCompany === '58' || fromCompany === '80') return fromCompany;
    if (typeof window === 'undefined') return '80';
    return window.localStorage.getItem('upvendas_thermal_width') === '58' ? '58' : '80';
  });

  useEffect(() => {
    const fromCompany = company.niche_settings?.printer_paper_width;
    if (fromCompany === '58' || fromCompany === '80') {
      setThermalWidth(fromCompany);
    }
  }, [company.niche_settings?.printer_paper_width]);

  // Modals
  const [cameraOpen, setCameraOpen] = useState(false);
  const [priceCheckOpen, setPriceCheckOpen] = useState(false);
  const [priceCheckQuery, setPriceCheckQuery] = useState('');
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [completedSale, setCompletedSale] = useState<Sale | null>(null);
  const [lastCompletedSale, setLastCompletedSale] = useState<Sale | null>(null);
  const [loadingLastSale, setLoadingLastSale] = useState(false);

  // Variable Price Entry / Edit Modal (works for any segment & demo mode)
  const [variablePriceTarget, setVariablePriceTarget] = useState<{
    product: Product;
    mode: 'add' | 'edit';
  } | null>(null);
  const [variablePriceInput, setVariablePriceInput] = useState('');
  const [variablePriceError, setVariablePriceError] = useState('');
  const variablePriceInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [categoriesError, setCategoriesError] = useState('');

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const priceCheckInputRef = useRef<HTMLInputElement | null>(null);
  const discountInputRef = useRef<HTMLInputElement | null>(null);
  const receiptScrollRef = useRef<HTMLDivElement | null>(null);
  const saleSubmitLockRef = useRef(false);
  const autoPrintedSaleIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      !completedSale ||
      isDemoMode ||
      !company.niche_settings?.auto_print_receipt ||
      autoPrintedSaleIdRef.current === completedSale.id
    ) {
      return;
    }
    autoPrintedSaleIdRef.current = completedSale.id;
    const timer = window.setTimeout(() => {
      window.print();
    }, 300);
    return () => window.clearTimeout(timer);
  }, [completedSale, isDemoMode, company.niche_settings?.auto_print_receipt]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    if (demoConfig) {
      setProducts(demoConfig.products.filter((p) => p.active));
      setCustomers(demoConfig.customers);
      setOpenRegister(demoConfig.openRegister);
      setCategories(demoConfig.categories.filter((c) => c.type === 'product'));
      setUsingOfflineCache(false);
      setError('');
      setLoadError('');
      setCategoriesError('');
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError('');
    setCategoriesError('');
    try {
      const [prods, custs, regRes, catsResult] = await Promise.all([
        apiFetch<Product[]>('/api/company/products'),
        apiFetch<Customer[]>('/api/company/customers'),
        apiFetch<{ register: CashRegister | null }>('/api/company/cash-register/current'),
        apiFetch<Category[]>('/api/company/categories')
          .then((data) => ({ ok: true as const, data }))
          .catch((err) => ({ ok: false as const, err })),
      ]);
      const activeProds = prods.filter((p) => p.active);
      setProducts(activeProds);
      setCustomers(custs);
      setOpenRegister(regRes.register);
      if (catsResult.ok) {
        setCategories(Array.isArray(catsResult.data) ? catsResult.data : []);
        setCategoriesError('');
      } else {
        setCategories([]);
        const catErr = catsResult.err;
        setCategoriesError(
          catErr instanceof ApiError
            ? `Erro ao carregar categorias: ${catErr.message}`
            : 'Erro ao carregar categorias da loja.'
        );
      }
      setUsingOfflineCache(false);
      setError('');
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
        setLoadError('');
      } else {
        const msg = err instanceof ApiError ? err.message : 'Erro ao carregar frente de caixa.';
        setError(msg);
        setLoadError(msg);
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
  } = useOfflineSalesSync(isDemoMode ? undefined : company.id, () => {
    void loadData();
  });

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!loading) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [loading]);

  useEffect(() => {
    if (priceCheckOpen) {
      requestAnimationFrame(() => {
        priceCheckInputRef.current?.focus();
        priceCheckInputRef.current?.select();
      });
    }
  }, [priceCheckOpen]);

  useEffect(() => {
    if (variablePriceTarget) {
      requestAnimationFrame(() => {
        variablePriceInputRef.current?.focus();
        variablePriceInputRef.current?.select();
      });
    }
  }, [variablePriceTarget]);

  useEffect(() => {
    if (receiptScrollRef.current) {
      receiptScrollRef.current.scrollTop = receiptScrollRef.current.scrollHeight;
    }
  }, [cart.length]);

  const categoryButtons = useMemo(() => {
    const names = new Map<string, { key: string; label: string; color?: string; count: number }>();

    if (categories.length > 0) {
      for (const c of categories) {
        const label = c.name.trim();
        if (!label) continue;
        const key = label.toLowerCase();
        if (!names.has(key)) {
          names.set(key, { key: label, label, color: c.color, count: 0 });
        }
      }
    } else if (isDemoMode || products.length > 0) {
      const defaults = DEFAULT_CATEGORIES_BY_SEGMENT[company.segment] ?? [];
      for (const rawLabel of defaults) {
        const label = rawLabel.trim();
        if (!label) continue;
        const key = label.toLowerCase();
        if (!names.has(key)) {
          names.set(key, { key: label, label, count: 0 });
        }
      }
    }

    for (const p of products) {
      const label = (p.category_name || '').trim() || 'Diversos';
      const key = label.toLowerCase();
      const existing = names.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        names.set(key, { key: label, label, count: 1 });
      }
    }

    return Array.from(names.values());
  }, [categories, products, company.segment, isDemoMode]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catLabel = (p.category_name || '').trim() || 'Diversos';
      const matchesCategory =
        selectedCategory === 'ALL' || catLabel.toLowerCase() === selectedCategory.toLowerCase();
      if (!matchesCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        catLabel.toLowerCase().includes(q)
      );
    });
  }, [products, search, selectedCategory]);

  const showQuickProductPanel = selectedCategory !== 'ALL' || search.trim().length > 0;

  const priceCheckResults = useMemo(() => {
    const q = priceCheckQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.barcode.toLowerCase() === q ||
          p.sku.toLowerCase() === q ||
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [products, priceCheckQuery]);

  const salesLimitStatus = getLimitStatus(
    planUsage?.monthly_sales_used ?? 0,
    planUsage?.max_monthly_sales ?? company.max_monthly_sales ?? UNLIMITED_PLAN_LIMIT
  );

  const selectedCartItem = useMemo(
    () => cart.find((it) => it.product.id === selectedProductId) || null,
    [cart, selectedProductId]
  );

  const highlightedProduct = useMemo(() => {
    if (selectedProductId) {
      const fromCart = cart.find((it) => it.product.id === selectedProductId)?.product;
      if (fromCart) return fromCart;
      const fromCatalog = products.find((p) => p.id === selectedProductId);
      if (fromCatalog) return fromCatalog;
    }
    if (lastAddedProductId) {
      const fromCart = cart.find((it) => it.product.id === lastAddedProductId)?.product;
      if (fromCart) return fromCart;
    }
    return cart.length > 0 ? cart[cart.length - 1].product : null;
  }, [selectedProductId, lastAddedProductId, cart, products]);

  const highlightedCartItem = useMemo(
    () => (highlightedProduct ? cart.find((it) => it.product.id === highlightedProduct.id) || null : null),
    [highlightedProduct, cart]
  );

  function handleThermalWidthChange(width: '58' | '80') {
    setThermalWidth(width);
    try {
      window.localStorage.setItem('upvendas_thermal_width', width);
    } catch {
      // Ignore storage errors
    }
  }

  const focusSearchInput = useCallback(() => {
    const el = searchInputRef.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);

  const openVariablePriceModal = useCallback(
    (product: Product, mode: 'add' | 'edit', initialAmount?: number) => {
      setError('');
      setVariablePriceError('');
      setVariablePriceInput(
        initialAmount && Number.isFinite(initialAmount) && initialAmount > 0 ? initialAmount.toFixed(2) : ''
      );
      setVariablePriceTarget({ product, mode });
    },
    []
  );

  const handleConfirmVariablePrice = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (!variablePriceTarget) return;
      const normalized = variablePriceInput.trim().replace(',', '.');
      const parsed = Number(normalized);
      if (!normalized || !Number.isFinite(parsed) || parsed <= 0) {
        setVariablePriceError('Informe um valor válido maior que R$ 0,00.');
        return;
      }
      const rounded = Number(parsed.toFixed(2));
      const { product, mode } = variablePriceTarget;

      setCart((prev) => {
        const idx = prev.findIndex((item) => item.product.id === product.id);
        if (idx >= 0) {
          const updated = [...prev];
          updated[idx] = {
            ...updated[idx],
            unit_price: rounded,
            quantity: mode === 'edit' ? updated[idx].quantity : 1,
          };
          return updated;
        }
        return [...prev, { product, quantity: 1, unit_price: rounded }];
      });

      setLastAddedProductId(product.id);
      setSelectedProductId(product.id);
      setVariablePriceTarget(null);
      setVariablePriceInput('');
      setVariablePriceError('');
      requestAnimationFrame(() => searchInputRef.current?.focus());
    },
    [variablePriceTarget, variablePriceInput]
  );

  const addToCart = useCallback(
    (product: Product) => {
      setError('');
      if (product.attributes?.allow_variable_price) {
        const existing = cart.find((item) => item.product.id === product.id);
        openVariablePriceModal(product, existing ? 'edit' : 'add', existing?.unit_price);
        return;
      }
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
      setLastAddedProductId(product.id);
      setSelectedProductId(product.id);
    },
    [cart, openVariablePriceModal]
  );

  const updateItemQty = useCallback(
    (productId: string, newQty: number) => {
      const normalizedQty = company.niche_settings.allow_decimal_qty ? Number(newQty.toFixed(3)) : Math.round(newQty);
      if (!Number.isFinite(normalizedQty) || normalizedQty <= 0) {
        setQtyDrafts((prev) => {
          if (!(productId in prev)) return prev;
          const next = { ...prev };
          delete next[productId];
          return next;
        });
        setCart((prev) => {
          const next = prev.filter((item) => item.product.id !== productId);
          setSelectedProductId((curr) => (curr === productId ? next[next.length - 1]?.product.id || null : curr));
          return next;
        });
        return;
      }
      setCart((prev) =>
        prev.map((item) => (item.product.id === productId ? { ...item, quantity: normalizedQty } : item))
      );
    },
    [company.niche_settings.allow_decimal_qty]
  );

  const handleDeleteSelectedItem = useCallback(() => {
    if (cart.length === 0) return;
    const targetId = selectedProductId || lastAddedProductId || cart[cart.length - 1].product.id;
    updateItemQty(targetId, 0);
    focusSearchInput();
  }, [cart, selectedProductId, lastAddedProductId, updateItemQty, focusSearchInput]);

  function handleSearchSubmit(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = search.trim().toLowerCase();
    if (!q) {
      focusSearchInput();
      return;
    }
    const exactMatch = products.find((p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q);
    if (exactMatch) {
      addToCart(exactMatch);
      setSearch('');
      setSelectedCategory('ALL');
      if (!exactMatch.attributes?.allow_variable_price) {
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
      return;
    }
    if (filteredProducts.length === 1) {
      const single = filteredProducts[0];
      addToCart(single);
      setSearch('');
      if (!single.attributes?.allow_variable_price) {
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    }
  }

  const handleCameraDetected = useCallback(
    (code: string) => {
      const cleaned = code.trim();
      if (!cleaned) return;
      const lower = cleaned.toLowerCase();
      const match = products.find(
        (p) => (p.barcode && p.barcode.trim().toLowerCase() === lower) || (p.sku && p.sku.trim().toLowerCase() === lower)
      );
      setCameraOpen(false);
      if (match) {
        playScannerBeep('success');
        addToCart(match);
        setSearch('');
        setSelectedCategory('ALL');
        setError('');
        if (!match.attributes?.allow_variable_price) {
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }
      } else {
        setSearch(cleaned);
        setError(
          `Código "${cleaned}" não encontrado no catálogo. Você pode buscar manualmente ou cadastrar o produto.`
        );
        requestAnimationFrame(() => searchInputRef.current?.focus());
      }
    },
    [products, addToCart]
  );

  // Totals & payment calculations (same rules as PosView.tsx + store discount policy)
  const subtotal = Number(cart.reduce((sum, item) => sum + item.quantity * item.unit_price, 0).toFixed(2));
  const rawDiscount = Number(discount);
  const safeDiscount = Number.isFinite(rawDiscount) && rawDiscount > 0 ? rawDiscount : 0;
  const maxAllowedDiscountAmount =
    !allowDiscount
      ? 0
      : maxDiscountPercent < 100
        ? Number(((subtotal * maxDiscountPercent) / 100).toFixed(2))
        : subtotal;
  const finalDiscount = !allowDiscount
    ? 0
    : discountMode === 'percent'
      ? Number(
          Math.min(
            subtotal,
            Number(((subtotal * Math.min(maxDiscountPercent, safeDiscount)) / 100).toFixed(2))
          ).toFixed(2)
        )
      : Number(Math.min(maxAllowedDiscountAmount, safeDiscount).toFixed(2));
  const discountExceedsLimit =
    allowDiscount &&
    maxDiscountPercent < 100 &&
    ((discountMode === 'percent' && safeDiscount > maxDiscountPercent) ||
      (discountMode === 'amount' && subtotal > 0 && safeDiscount > maxAllowedDiscountAmount + 0.001));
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
  const rawReceived = Number(receivedAmount || 0);
  const receivedNum = Number.isFinite(rawReceived) && rawReceived > 0 ? rawReceived : 0;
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
  const missingRequiredCustomer = requireCustomerOnSale && !selectedCustomerId;

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  // Automatic change calculation whenever Dinheiro is used (single OR inside mixed payment)
  const cashPortionDue = isMixedPayment
    ? Number(
        parsedMixedPayments
          .filter((p) => p.method.toLowerCase().includes('dinheiro'))
          .reduce((sum, p) => sum + p.amount, 0)
          .toFixed(2)
      )
    : paymentMethod.toLowerCase().includes('dinheiro')
      ? total
      : 0;
  const usesCash = cashPortionDue > 0;
  const changeAmount = usesCash && receivedNum > cashPortionDue ? Number((receivedNum - cashPortionDue).toFixed(2)) : 0;

  const totalUnitsCount = useMemo(
    () => Number(cart.reduce((sum, item) => sum + item.quantity, 0).toFixed(3)),
    [cart]
  );

  function resetAfterSale() {
    setCart([]);
    setQtyDrafts({});
    setSelectedProductId(null);
    setLastAddedProductId(null);
    setSelectedCustomerId('');
    setDiscount(0);
    setDiscountMode('amount');
    setReceivedAmount('');
    setNotes('');
    setFeePercent('');
    setFeePanelOpen(false);
    setMixedPayments([
      { method: basePaymentMethods[0] || 'Dinheiro', amount: '' },
      { method: basePaymentMethods[1] || basePaymentMethods[0] || 'PIX', amount: '' },
    ]);
  }

  function openCheckoutModal() {
    if (submitting || saleSubmitLockRef.current) return;
    if (cart.length === 0) {
      setError('Passe ao menos um produto no leitor antes de finalizar a venda (F8).');
      focusSearchInput();
      return;
    }
    if (company.niche_settings.require_open_register && !openRegister) {
      setError('Esta empresa exige caixa aberto para finalizar vendas. Clique em "Abrir Caixa" acima.');
      return;
    }
    if (!isDemoMode && isOnline && salesLimitStatus.isReached && onOpenUpgrade) {
      onOpenUpgrade('monthly_sales', 'reached');
      return;
    }
    setError('');
    setCheckoutError('');
    setCheckoutOpen(true);
  }

  async function handleFinalizeSale() {
    if (submitting || saleSubmitLockRef.current) return;
    if (cart.length === 0) {
      setCheckoutOpen(false);
      return;
    }
    if (isMixedPayment && !mixedValid) {
      setCheckoutError('Ajuste os valores do pagamento misto até completar o total da venda.');
      return;
    }
    if (crediarioMissingCustomer) {
      setCheckoutError('Selecione um cliente cadastrado para registrar vendas no Crediário / Fiado.');
      return;
    }
    if (missingRequiredCustomer) {
      setCheckoutError('Esta loja exige selecionar um cliente cadastrado para concluir a venda.');
      return;
    }
    if (!isDemoMode && isOnline && salesLimitStatus.isReached && onOpenUpgrade) {
      setCheckoutOpen(false);
      onOpenUpgrade('monthly_sales', 'reached');
      return;
    }

    saleSubmitLockRef.current = true;
    setError('');
    setCheckoutError('');
    setSubmitting(true);

    const paymentDetailsPayload: Sale['payment_details'] = {
      received_amount: receivedNum || total,
      change_amount: changeAmount,
      ...(parsedFeePercent > 0
        ? {
            card_fee_percent: parsedFeePercent,
            card_fee_amount: cardFeeAmount,
            card_fee_mode: feeMode,
          }
        : {}),
      ...(isMixedPayment ? { mixed_payments: parsedMixedPayments } : {}),
    };

    const clientSaleId = generateClientSaleId();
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
        user_id: user.id,
        user_name: user.name,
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
      setCheckoutOpen(false);
      setCompletedSale(previewSale);
      setLastCompletedSale(previewSale);
      resetAfterSale();
    };

    if (isDemoMode) {
      const demoNumber = demoSaleSeqRef.current;
      demoSaleSeqRef.current += 1;
      const demoSale: Sale = {
        id: `demo-sale-${demoNumber}`,
        company_id: company.id,
        register_id: openRegister?.id || null,
        user_id: user.id,
        user_name: user.name,
        customer_id: selectedCustomer?.id || null,
        customer_name: selectedCustomer?.name || null,
        sale_number: demoNumber,
        subtotal,
        discount: finalDiscount,
        total,
        payment_method: paymentMethod,
        payment_details: paymentDetailsPayload,
        status: 'completed',
        notes: notes.trim(),
        created_at: nowIso,
        items: cart.map((item, idx) => ({
          id: `demo-it-${demoNumber}-${idx}`,
          company_id: company.id,
          sale_id: `demo-sale-${demoNumber}`,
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

      setOpenRegister((prev) => {
        if (!prev) return prev;
        const parts = isMixedPayment ? parsedMixedPayments : [{ method: paymentMethod, amount: total }];
        let addCash = 0;
        let addPix = 0;
        let addCard = 0;
        let addCrediario = 0;
        for (const part of parts) {
          const lower = part.method.toLowerCase();
          if (lower.includes('dinheiro')) addCash += part.amount;
          else if (lower.includes('pix')) addPix += part.amount;
          else if (isCrediarioMethod(part.method)) addCrediario += part.amount;
          else if (lower.includes('cartão') || lower.includes('cartao') || lower.includes('débito') || lower.includes('crédito')) {
            addCard += part.amount;
          }
        }
        return {
          ...prev,
          expected_amount: Number((prev.expected_amount + addCash).toFixed(2)),
          total_sales_cash: Number((prev.total_sales_cash + addCash).toFixed(2)),
          total_sales_pix: Number((prev.total_sales_pix + addPix).toFixed(2)),
          total_sales_card: Number((prev.total_sales_card + addCard).toFixed(2)),
          total_sales_crediario: Number(((prev.total_sales_crediario || 0) + addCrediario).toFixed(2)),
        };
      });

      setCheckoutOpen(false);
      setCompletedSale(demoSale);
      setLastCompletedSale(demoSale);
      resetAfterSale();
      saleSubmitLockRef.current = false;
      setSubmitting(false);
      return;
    }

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
      setCheckoutOpen(false);
      setCompletedSale(sale);
      setLastCompletedSale(sale);
      resetAfterSale();
      await loadData();
      onRefreshPlanUsage?.();
    } catch (err) {
      if (err instanceof ApiError && err.data?.code === 'PLAN_LIMIT_REACHED' && onOpenUpgrade) {
        setCheckoutOpen(false);
        onRefreshPlanUsage?.();
        onOpenUpgrade('monthly_sales', 'reached');
      } else if (isLikelyNetworkFailure(err)) {
        queueLocally();
      } else {
        const msg = err instanceof ApiError ? err.message : 'Erro ao finalizar venda.';
        setCheckoutError(msg);
      }
    } finally {
      saleSubmitLockRef.current = false;
      setSubmitting(false);
    }
  }

  const handlePrintLastReceipt = useCallback(async () => {
    if (lastCompletedSale) {
      setCompletedSale(lastCompletedSale);
      return;
    }
    if (isDemoMode) {
      setError('Finalize uma venda de demonstração para reimprimir o cupom.');
      return;
    }
    if (loadingLastSale) return;
    setLoadingLastSale(true);
    setError('');
    try {
      const recent = await apiFetch<Sale[]>('/api/company/sales');
      const latest = Array.isArray(recent) && recent.length > 0 ? recent[0] : null;
      if (!latest) {
        setError('Nenhuma venda encontrada para reimpressão de cupom.');
        return;
      }
      setLastCompletedSale(latest);
      setCompletedSale(latest);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o último cupom.');
    } finally {
      setLoadingLastSale(false);
    }
  }, [lastCompletedSale, loadingLastSale, isDemoMode]);

  const cyclePaymentMethod = useCallback(() => {
    if (availablePaymentOptions.length === 0) return;
    setCheckoutError('');
    setPaymentMethod((prev) => {
      const idx = availablePaymentOptions.indexOf(prev);
      const nextIdx = idx >= 0 ? (idx + 1) % availablePaymentOptions.length : 0;
      return availablePaymentOptions[nextIdx];
    });
  }, [availablePaymentOptions]);

  const shortcutActionsRef = useRef({
    focusSearchInput,
    focusDiscount: () => {
      discountInputRef.current?.focus();
      discountInputRef.current?.select();
    },
    openPriceCheck: () => {
      setPriceCheckQuery('');
      setPriceCheckOpen(true);
    },
    openCheckout: openCheckoutModal,
    confirmSale: handleFinalizeSale,
    cyclePaymentMethod,
    deleteSelected: handleDeleteSelectedItem,
    printLast: handlePrintLastReceipt,
    closeTopModal: () => {
      if (completedSale) {
        setCompletedSale(null);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (priceCheckOpen) {
        setPriceCheckOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (cancelConfirmOpen) {
        setCancelConfirmOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (checkoutOpen && !submitting) {
        setCheckoutOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      return false;
    },
    hasAnyModal: false,
    checkoutOpen: false,
    submitting: false,
  });

  shortcutActionsRef.current = {
    focusSearchInput,
    focusDiscount: () => {
      discountInputRef.current?.focus();
      discountInputRef.current?.select();
    },
    openPriceCheck: () => {
      setPriceCheckQuery('');
      setPriceCheckOpen(true);
    },
    openCheckout: openCheckoutModal,
    confirmSale: handleFinalizeSale,
    cyclePaymentMethod,
    deleteSelected: handleDeleteSelectedItem,
    printLast: handlePrintLastReceipt,
    closeTopModal: () => {
      if (cameraOpen) {
        setCameraOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (variablePriceTarget) {
        setVariablePriceTarget(null);
        setVariablePriceInput('');
        setVariablePriceError('');
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (completedSale) {
        setCompletedSale(null);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (priceCheckOpen) {
        setPriceCheckOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (cancelConfirmOpen) {
        setCancelConfirmOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      if (checkoutOpen && !submitting) {
        setCheckoutOpen(false);
        requestAnimationFrame(() => searchInputRef.current?.focus());
        return true;
      }
      return false;
    },
    hasAnyModal: Boolean(
      cameraOpen || variablePriceTarget || completedSale || priceCheckOpen || cancelConfirmOpen || checkoutOpen
    ),
    checkoutOpen,
    submitting,
  };

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const actions = shortcutActionsRef.current;

      if (e.key === 'Escape') {
        if (actions.closeTopModal()) {
          e.preventDefault();
          return;
        }
        if (search) {
          e.preventDefault();
          setSearch('');
          return;
        }
      }

      if (actions.checkoutOpen) {
        if (e.key === 'F4') {
          e.preventDefault();
          actions.focusDiscount();
        } else if (e.key === 'F9') {
          e.preventDefault();
          actions.cyclePaymentMethod();
        } else if (e.key === 'F8') {
          e.preventDefault();
          if (!actions.submitting) void actions.confirmSale();
        }
        return;
      }

      if (actions.hasAnyModal) return;

      if (e.key === 'F2') {
        e.preventDefault();
        actions.focusSearchInput();
      } else if (e.key === 'F4' || e.key === 'F6') {
        e.preventDefault();
        actions.openPriceCheck();
      } else if (e.key === 'F8') {
        e.preventDefault();
        actions.openCheckout();
      } else if (e.key === 'F10') {
        e.preventDefault();
        void actions.printLast();
      } else if (e.key === 'Delete') {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') {
          e.preventDefault();
          actions.deleteSelected();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [search]);

  const topNavLinks = useMemo(() => {
    const allowed: Array<{ id: string; label: string; icon: React.ReactNode }> = [
      { id: 'dashboard', label: 'Início', icon: <Home className="w-3.5 h-3.5" /> },
      { id: 'products', label: 'Produtos', icon: <Package className="w-3.5 h-3.5" /> },
      { id: 'reports', label: 'Relatórios', icon: <BarChart3 className="w-3.5 h-3.5" /> },
      { id: 'settings', label: 'Configurações', icon: <Settings className="w-3.5 h-3.5" /> },
    ];
    return allowed.filter((item) => visibleMenu.some((m) => m.id === item.id));
  }, [visibleMenu]);

  const completedSaleCustomerPhone = useMemo(() => {
    if (!completedSale?.customer_id) return '';
    return customers.find((c) => c.id === completedSale.customer_id)?.phone || '';
  }, [completedSale, customers]);

  const completedSaleWhatsAppUrl = useMemo(() => {
    if (!completedSale) return '#';
    return buildWhatsAppUrl(completedSaleCustomerPhone, formatSaleWhatsAppText(company, completedSale));
  }, [completedSale, completedSaleCustomerPhone, company]);

  const formattedClock = nowTick.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const registerShortLabel = openRegister ? `Caixa #${openRegister.id.slice(-4).toUpperCase()}` : 'Caixa Fechado';

  if (loading) {
    return <PosWorkspaceSkeleton />;
  }

  return (
    <>
      <div
        className={`flex-1 flex flex-col min-h-0 bg-[#E6ECF2] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 ${
          completedSale ? 'no-print' : ''
        }`}
      >
        {/* 1. Compact Top Bar */}
        <header className="shrink-0 px-3 sm:px-5 py-2 bg-[#071E2E] text-white border-b border-cyan-400/20 flex flex-wrap items-center justify-between gap-2.5 shadow-sm">
          <div className="flex items-center gap-3 min-w-0">
            <CompanyLogo
              logoUrl={company.logo_url}
              logoInitials={company.logo_initials}
              tradeName={company.trade_name}
              themeColor={company.theme_color}
              size="sm"
            />
            <div className="min-w-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs sm:text-sm">
              <span className="font-display font-extrabold text-white truncate max-w-[180px] sm:max-w-[240px]">
                {company.trade_name}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('cash_register')}
                title="Gerenciar turno do caixa"
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-bold text-xs cursor-pointer transition-colors whitespace-nowrap ${
                  openRegister
                    ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40 hover:bg-emerald-500/30'
                    : 'bg-amber-500/25 text-amber-200 border border-amber-400/50 hover:bg-amber-500/35'
                }`}
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{registerShortLabel}</span>
                <span className="opacity-80">· {openRegister ? 'Aberto' : 'Abrir'}</span>
              </button>
              <span className="inline-flex items-center gap-1.5 text-slate-200 font-semibold whitespace-nowrap">
                <User className="w-3.5 h-3.5 text-cyan-300" />
                <span className="truncate max-w-[140px]">{user.name}</span>
              </span>
              <span className="hidden md:inline-block font-mono text-xs text-cyan-100/85 tabular-nums whitespace-nowrap">
                {formattedClock}
              </span>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1.5 shrink-0">
            {topNavLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => onNavigate(link.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                {link.icon}
                <span className="hidden sm:inline">{link.label}</span>
              </button>
            ))}
            <FullscreenButton />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? 'Tema claro' : 'Tema escuro'}
              className="p-1.5 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4 text-cyan-300" /> : <Moon className="w-4 h-4 text-cyan-300" />}
            </button>
          </nav>
        </header>

        {/* Compact Status / Alert Strips */}
        {((!isDemoMode && (!isOnline || usingOfflineCache || pendingCount > 0)) ||
          syncMessage ||
          syncError ||
          categoriesError ||
          (company.niche_settings.require_open_register && !openRegister) ||
          salesLimitStatus.isNear ||
          salesLimitStatus.isReached ||
          error) && (
          <div className="shrink-0 px-3 sm:px-5 pt-2 space-y-1.5">
            {!isDemoMode && (!isOnline || usingOfflineCache || pendingCount > 0) && (
              <div className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-amber-950 dark:text-amber-200">
                <span className="inline-flex items-center gap-2">
                  {!isOnline ? <WifiOff className="w-4 h-4 shrink-0" /> : <CloudUpload className="w-4 h-4 shrink-0" />}
                  {!isOnline
                    ? 'Sem conexão: vendas serão salvas localmente e sincronizadas ao reconectar.'
                    : `${pendingCount} venda(s) na fila offline aguardando sincronização.`}
                </span>
                {isOnline && pendingCount > 0 && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={() => void runSync()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin' : ''}`} />
                    <span>{syncing ? 'Sincronizando...' : 'Sincronizar'}</span>
                  </button>
                )}
              </div>
            )}

            {syncMessage && (
              <div className="px-3 py-2 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{syncMessage}</span>
                </span>
                <button type="button" onClick={dismissMessage} className="underline font-bold cursor-pointer">
                  Dispensar
                </button>
              </div>
            )}

            {syncError && (
              <div className="px-3 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-800 dark:text-red-300">
                Falha na sincronização offline: {syncError}
              </div>
            )}

            {company.niche_settings.require_open_register && !openRegister && (
              <div className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs font-semibold text-amber-950 dark:text-amber-200 flex items-center justify-between gap-3">
                <span>
                  <strong>Caixa fechado:</strong> é necessário abrir o caixa para finalizar vendas.
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('cash_register')}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-amber-700 hover:bg-amber-800 text-white font-bold cursor-pointer whitespace-nowrap"
                >
                  <Wallet className="w-3.5 h-3.5" />
                  <span>Abrir Caixa</span>
                </button>
              </div>
            )}

            {(salesLimitStatus.isNear || salesLimitStatus.isReached) && (
              <div className="px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs font-semibold text-amber-950 dark:text-amber-100 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {salesLimitStatus.isReached
                      ? 'Limite mensal de vendas atingido.'
                      : `Volume mensal de vendas em ${salesLimitStatus.percent}%.`}
                  </span>
                </span>
                {onOpenUpgrade && (
                  <button
                    type="button"
                    onClick={() => onOpenUpgrade('monthly_sales', salesLimitStatus.isReached ? 'reached' : 'near')}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Upgrade</span>
                  </button>
                )}
              </div>
            )}

            {categoriesError && (
              <div className="px-3 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs font-semibold text-red-800 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
                <span>{categoriesError}</span>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-700 hover:bg-red-800 text-white font-bold cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Tentar novamente</span>
                </button>
              </div>
            )}

            {error && (
              <div className="px-3 py-2 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs font-bold text-red-800 dark:text-red-300 flex flex-wrap items-center justify-between gap-2">
                <span>{error}</span>
                <div className="flex items-center gap-3">
                  {loadError && (
                    <button
                      type="button"
                      onClick={() => void loadData()}
                      className="inline-flex items-center gap-1 underline cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Tentar novamente</span>
                    </button>
                  )}
                  <button type="button" onClick={() => setError('')} className="underline cursor-pointer">
                    Fechar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2. Prominent Full-Width Barcode / Search Bar + Camera Scanner */}
        <form onSubmit={handleSearchSubmit} className="shrink-0 px-3 sm:px-5 pt-2.5 pb-1.5">
          <div className="flex items-stretch gap-2">
            <div className="relative flex-1 min-w-0">
              <ScanBarcode className="w-6 h-6 text-[#0B4A60] dark:text-cyan-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nome, código ou código de barras"
                className="w-full h-12 sm:h-14 pl-11 sm:pl-12 pr-3 sm:pr-14 rounded-xl border-2 border-[#0B4A60]/35 dark:border-cyan-500/40 bg-white dark:bg-slate-900 text-sm sm:text-lg font-bold text-slate-900 dark:text-white placeholder:font-medium placeholder:text-slate-600 dark:placeholder:text-slate-400 shadow-xs focus:outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/30"
              />
              <kbd className="hidden sm:inline-block absolute right-3.5 top-1/2 -translate-y-1/2 px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 font-mono text-xs font-bold text-[#334155] dark:text-slate-300 pointer-events-none">
                F2
              </kbd>
            </div>
            <button
              type="button"
              onClick={() => {
                setError('');
                setCameraOpen(true);
              }}
              title="Ler código de barras com a câmera"
              aria-label="Ler código de barras com a câmera"
              className="h-12 sm:h-14 px-3 sm:px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-extrabold text-sm sm:text-base inline-flex items-center gap-2 shadow-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Camera className="w-5 h-5" />
              <span className="hidden md:inline">Câmera</span>
            </button>
            <button
              type="submit"
              className="h-12 sm:h-14 px-3.5 sm:px-7 rounded-xl bg-[#0B4A60] hover:bg-[#0D5C76] text-white font-extrabold text-sm sm:text-base inline-flex items-center gap-2 shadow-xs cursor-pointer transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-5 h-5" />
              <span className="hidden sm:inline">Buscar</span>
            </button>
          </div>
        </form>

        {/* 2b. Discoverable Payment Methods & Discount Strip (visible even with empty cart) */}
        <div className="shrink-0 px-3 sm:px-5 pb-2">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-300/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900 shadow-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 whitespace-nowrap mr-1">
                Pagamento:
              </span>
              {availablePaymentOptions.map((pm) => {
                const active = paymentMethod === pm;
                return (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    className={`shrink-0 px-2.5 py-1 rounded-md border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#2563EB] border-[#1D4ED8] text-white shadow-xs'
                        : 'bg-[#F4F7FA] dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {pm}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {allowDiscount ? (
                <>
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    Desconto:
                  </span>
                  <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-800">
                    {(['amount', 'percent'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setDiscountMode(mode)}
                        className={`px-2 py-1 text-xs font-bold cursor-pointer transition-colors ${
                          discountMode === mode
                            ? 'bg-[#071E2E] dark:bg-blue-600 text-white'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        {mode === 'amount' ? 'R$' : '%'}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={discountMode === 'percent' ? maxDiscountPercent : undefined}
                    step="0.01"
                    value={discount || ''}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      setDiscount(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
                    }}
                    placeholder={discountMode === 'percent' ? '0%' : '0,00'}
                    aria-label="Desconto da venda"
                    className="w-20 px-2 py-1 text-xs font-mono font-bold text-right rounded-md border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  {maxDiscountPercent < 100 && (
                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap">
                      máx. {maxDiscountPercent}%
                    </span>
                  )}
                </>
              ) : (
                <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  Desconto desativado nas configurações da loja
                </span>
              )}
            </div>
          </div>
        </div>

        {/* 3. Central 3-Column Area */}
        <div className="flex-1 min-h-0 px-3 sm:px-5 pb-28 lg:pb-3 grid grid-cols-1 lg:grid-cols-12 gap-3 overflow-y-auto lg:overflow-hidden">
          {/* LEFT: Categories */}
          <aside className="lg:col-span-2 flex flex-col min-h-0 rounded-xl border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="shrink-0 px-3 py-2 bg-[#0F2A3F] text-white text-xs font-extrabold uppercase tracking-wider">
              Categorias
            </div>
            <div className="flex lg:flex-col gap-1.5 p-2 overflow-x-auto lg:overflow-y-auto lg:overflow-x-hidden flex-1">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('ALL');
                  focusSearchInput();
                }}
                className={`shrink-0 lg:w-full text-left px-3 py-3 rounded-lg border text-xs sm:text-sm font-extrabold transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                  selectedCategory === 'ALL'
                    ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs'
                    : 'bg-[#F4F7FA] dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-[#0F172A] dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">Todas</span>
                <span className="font-mono text-[11px] opacity-80">{products.length}</span>
              </button>

              {categoryButtons.length === 0 ? (
                <div className="px-3 py-3 text-xs font-medium text-slate-600 dark:text-slate-400">
                  Nenhuma categoria cadastrada.
                </div>
              ) : (
                categoryButtons.map((cat) => {
                  const active = selectedCategory.toLowerCase() === cat.key.toLowerCase();
                  return (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => {
                        setSelectedCategory(active ? 'ALL' : cat.key);
                        focusSearchInput();
                      }}
                      className={`shrink-0 lg:w-full text-left px-3 py-3 rounded-lg border text-xs sm:text-sm font-bold transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs'
                          : 'bg-[#F4F7FA] dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-[#0F172A] dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="truncate">{cat.label}</span>
                      <span className="font-mono text-[11px] opacity-75">{cat.count}</span>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* CENTER: Highlighted Product OR Category/Search Quick Picker */}
          <section className="lg:col-span-4 flex flex-col min-h-0 rounded-xl border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="shrink-0 px-3.5 py-2 bg-[#0F2A3F] text-white text-xs font-extrabold uppercase tracking-wider flex items-center justify-between gap-2">
              <span className="truncate">
                {showQuickProductPanel
                  ? selectedCategory !== 'ALL'
                    ? `Produtos · ${selectedCategory}`
                    : `Resultados da Busca (${filteredProducts.length})`
                  : 'Item em Destaque'}
              </span>
              {showQuickProductPanel && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('ALL');
                    setSearch('');
                    focusSearchInput();
                  }}
                  className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer shrink-0"
                >
                  Limpar
                </button>
              )}
            </div>

            {showQuickProductPanel ? (
              <div className="flex-1 min-h-0 overflow-y-auto p-2.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 content-start">
                {filteredProducts.length === 0 ? (
                  <div className="col-span-full py-10 px-4 text-center text-sm font-semibold text-[#334155] dark:text-slate-400">
                    Nenhum produto encontrado para o filtro atual.
                  </div>
                ) : (
                  filteredProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        addToCart(p);
                        if (search.trim()) setSearch('');
                        if (!p.attributes?.allow_variable_price) {
                          focusSearchInput();
                        }
                      }}
                      className="w-full text-left p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 hover:border-emerald-600 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-[#0F172A] dark:text-slate-100 truncate">
                          {p.name}
                        </div>
                        <div className="text-[11px] font-mono font-semibold text-[#334155] dark:text-slate-400 truncate mt-0.5">
                          {p.barcode || p.sku || 'S/C'} ·{' '}
                          {p.item_type === 'service' ? 'SRV' : `Est: ${formatQty(p.stock_qty, p.unit)}`}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono font-extrabold text-base text-emerald-700 dark:text-emerald-400 tabular-nums">
                          {p.attributes?.allow_variable_price && p.sale_price <= 0
                            ? 'R$ variável'
                            : formatBRL(p.sale_price)}
                        </div>
                        {p.attributes?.allow_variable_price && (
                          <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                            {p.sale_price > 0 ? `Ref./${p.unit} · variável` : 'Informar R$'}
                          </div>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            ) : highlightedProduct ? (
              <div className="flex-1 min-h-0 flex flex-col justify-between p-4 sm:p-5 bg-gradient-to-b from-[#F8FAFC] to-white dark:from-slate-900 dark:to-slate-950">
                <div className="flex flex-col items-center text-center gap-3 my-auto">
                  <div className="space-y-1 max-w-full">
                    <h2 className="font-display text-lg sm:text-xl font-extrabold text-[#0F172A] dark:text-white leading-snug line-clamp-2">
                      {highlightedProduct.name}
                    </h2>
                    <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#334155] dark:text-slate-400">
                      <Barcode className="w-3.5 h-3.5" />
                      <span>{highlightedProduct.barcode || highlightedProduct.sku || 'Sem código'}</span>
                    </div>
                  </div>

                  <div className="w-full rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3.5 space-y-0.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      {highlightedProduct.attributes?.allow_variable_price
                        ? 'Valor Lançado (Variável)'
                        : `Valor Unitário (${highlightedProduct.unit})`}
                    </div>
                    <div className="font-mono text-3xl sm:text-4xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatBRL(highlightedCartItem?.unit_price ?? highlightedProduct.sale_price)}
                    </div>
                    {highlightedProduct.attributes?.allow_variable_price && highlightedProduct.sale_price > 0 && (
                      <div className="text-[11px] font-mono font-semibold text-emerald-800/85 dark:text-emerald-300/80">
                        Ref.: {formatBRL(highlightedProduct.sale_price)}/{highlightedProduct.unit}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 mt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-[#334155] dark:text-slate-400">
                    Estoque:{' '}
                    <strong
                      className={`font-mono font-bold ${
                        highlightedProduct.item_type === 'product' &&
                        highlightedProduct.stock_qty <= highlightedProduct.min_stock
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-[#0F172A] dark:text-slate-200'
                      }`}
                    >
                      {highlightedProduct.item_type === 'service'
                        ? 'Serviço'
                        : formatQty(highlightedProduct.stock_qty, highlightedProduct.unit)}
                    </strong>
                  </div>

                  {highlightedCartItem && (
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateItemQty(highlightedCartItem.product.id, highlightedCartItem.quantity - 1)
                        }
                        aria-label="Diminuir quantidade"
                        className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="min-w-[3.2rem] text-center font-mono text-sm font-extrabold tabular-nums">
                        {highlightedCartItem.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateItemQty(highlightedCartItem.product.id, highlightedCartItem.quantity + 1)
                        }
                        aria-label="Aumentar quantidade"
                        className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : !isDemoMode && loadError && products.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-4 bg-gradient-to-b from-[#F8FAFC] to-white dark:from-slate-900 dark:to-slate-950">
                <div className="w-16 h-16 rounded-2xl bg-red-100 dark:bg-red-950/60 border border-red-300 dark:border-red-900 flex items-center justify-center">
                  <AlertTriangle className="w-8 h-8 text-red-700 dark:text-red-400" />
                </div>
                <div className="space-y-1.5 max-w-sm">
                  <div className="font-display text-xl font-extrabold text-[#0F172A] dark:text-white">
                    Não foi possível carregar os itens
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-red-700 dark:text-red-300">
                    {loadError}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadData()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0B4A60] hover:bg-[#0D5C76] text-white text-sm font-bold cursor-pointer transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>Tentar novamente</span>
                </button>
              </div>
            ) : !isDemoMode && products.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-4 bg-gradient-to-b from-[#F8FAFC] to-white dark:from-slate-900 dark:to-slate-950">
                <div className="w-20 h-20 rounded-2xl bg-slate-100 dark:bg-slate-800 border-2 border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center">
                  <Package className="w-10 h-10 text-slate-600 dark:text-slate-300" />
                </div>
                <div className="space-y-1.5 max-w-sm">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 truncate">
                    {company.trade_name}
                  </div>
                  <div className="font-display text-xl sm:text-2xl font-extrabold text-[#0F172A] dark:text-white">
                    Nenhum item cadastrado
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-300">
                    Esta loja ainda não possui produtos ou serviços ativos para vender no PDV.
                  </p>
                </div>
                {canOpenProducts ? (
                  <button
                    type="button"
                    onClick={() => onNavigate('products')}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold shadow-xs cursor-pointer transition-colors"
                  >
                    <Package className="w-4 h-4" />
                    <span>Ir para Produtos e Serviços</span>
                  </button>
                ) : (
                  <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    Solicite ao responsável da loja o cadastro de produtos ou serviços.
                  </p>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-6 gap-4 bg-gradient-to-b from-[#F8FAFC] to-white dark:from-slate-900 dark:to-slate-950">
                {safeCompanyLogoSrc && !companyLogoError ? (
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-3xl bg-white border-2 border-slate-200 dark:border-slate-700 shadow-md overflow-hidden flex items-center justify-center p-3">
                    <img
                      src={safeCompanyLogoSrc}
                      alt={company.trade_name ? `Logo de ${company.trade_name}` : 'Logo da empresa'}
                      onError={() => setCompanyLogoError(true)}
                      className="w-full h-full object-contain"
                    />
                  </div>
                ) : (
                  <div
                    style={{ backgroundColor: company.theme_color || '#0f766e' }}
                    className="w-32 h-32 sm:w-40 sm:h-40 rounded-3xl border-2 border-white/25 shadow-md flex items-center justify-center text-white font-display font-extrabold text-5xl sm:text-6xl select-none"
                  >
                    {companyFallbackInitials || <ShoppingCart className="w-16 h-16 sm:w-20 sm:h-20 text-white/95" />}
                  </div>
                )}
                <div className="space-y-1.5 max-w-xs">
                  {company.trade_name && (
                    <div className="text-xs sm:text-sm font-bold uppercase tracking-wider text-[#334155] dark:text-slate-300 truncate">
                      {company.trade_name}
                    </div>
                  )}
                  <div className="font-display text-2xl font-extrabold text-[#0F172A] dark:text-white">
                    Caixa Livre
                  </div>
                  <p className="text-xs sm:text-sm font-medium text-[#334155] dark:text-slate-400">
                    Passe um produto no leitor de código de barras ou escolha uma categoria ao lado para iniciar a venda.
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* RIGHT: Classic Receipt Item Table */}
          <section className="lg:col-span-6 flex flex-col min-h-[280px] lg:min-h-0 rounded-xl border border-slate-300 dark:border-slate-800 bg-[#FCFDFD] dark:bg-slate-900 shadow-xs overflow-hidden">
            <div className="shrink-0 px-3.5 py-2 bg-[#0F2A3F] text-white text-xs font-extrabold uppercase tracking-wider flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2">
                <ShoppingCart className="w-3.5 h-3.5 text-emerald-300" />
                <span>Cupom de Venda</span>
              </span>
              <span className="font-mono text-cyan-200 tabular-nums">
                {cart.length} {cart.length === 1 ? 'item' : 'itens'} · {totalUnitsCount} un.
              </span>
            </div>

            <div ref={receiptScrollRef} className="flex-1 min-h-0 overflow-auto">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[#EBF1F6] dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700 text-[11px] font-extrabold uppercase tracking-wider text-[#0F172A] dark:text-slate-200">
                  <tr>
                    <th className="py-2.5 px-2.5 w-24 sm:w-28">Código</th>
                    <th className="py-2.5 px-2.5">Descrição do Produto</th>
                    <th className="py-2.5 px-2 text-center w-24">Qtd.</th>
                    <th className="py-2.5 px-2.5 text-right w-24">Valor Unit.</th>
                    <th className="py-2.5 px-3 text-right w-24 sm:w-28">Total</th>
                    <th className="py-2.5 px-2 w-10 text-center" aria-label="Remover item" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm font-mono">
                  {cart.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-16 px-6 text-center font-sans text-sm font-medium text-[#334155] dark:text-slate-400"
                      >
                        Nenhum item lançado no cupom atual.
                      </td>
                    </tr>
                  ) : (
                    cart.map((item, idx) => {
                      const isSelected = item.product.id === selectedProductId;
                      const isLastAdded = item.product.id === lastAddedProductId && idx === cart.length - 1;
                      const lineTotal = Number((item.quantity * item.unit_price).toFixed(2));
                      return (
                        <tr
                          key={item.product.id}
                          onClick={() => setSelectedProductId(item.product.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-emerald-100/80 dark:bg-emerald-950/50 ring-1 ring-inset ring-emerald-500'
                              : isLastAdded
                                ? 'bg-cyan-50/90 dark:bg-cyan-950/35'
                                : idx % 2 === 1
                                  ? 'bg-slate-50/70 dark:bg-slate-900/60 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                                  : 'bg-white dark:bg-slate-900 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                          }`}
                        >
                          <td className="py-2.5 px-2.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 truncate max-w-[112px]">
                            {item.product.barcode || item.product.sku || String(idx + 1).padStart(3, '0')}
                          </td>
                          <td className="py-2.5 px-2.5 font-sans font-bold text-slate-900 dark:text-slate-100">
                            <div className="line-clamp-1">{item.product.name}</div>
                          </td>
                          <td className="py-2 px-2 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type={company.niche_settings.allow_decimal_qty ? 'text' : 'number'}
                              inputMode={company.niche_settings.allow_decimal_qty ? 'decimal' : 'numeric'}
                              min={company.niche_settings.allow_decimal_qty ? undefined : '1'}
                              step={company.niche_settings.allow_decimal_qty ? undefined : '1'}
                              value={qtyDrafts[item.product.id] ?? String(item.quantity)}
                              onFocus={() => setSelectedProductId(item.product.id)}
                              onChange={(e) => {
                                const raw = e.target.value;
                                if (company.niche_settings.allow_decimal_qty) {
                                  const cleaned = raw.replace(/[^0-9.,]/g, '');
                                  setQtyDrafts((prev) => ({ ...prev, [item.product.id]: cleaned }));
                                  const normalized = cleaned.replace(',', '.');
                                  if (!normalized || normalized.endsWith('.') || normalized === '0') return;
                                  const parsed = Number(normalized);
                                  if (Number.isFinite(parsed) && parsed > 0) {
                                    updateItemQty(item.product.id, parsed);
                                  }
                                } else {
                                  setQtyDrafts((prev) => ({ ...prev, [item.product.id]: raw }));
                                  if (!raw.trim()) return;
                                  const parsed = Number(raw);
                                  if (Number.isFinite(parsed) && parsed > 0) {
                                    updateItemQty(item.product.id, parsed);
                                  }
                                }
                              }}
                              onBlur={() => {
                                setQtyDrafts((prev) => {
                                  if (!(item.product.id in prev)) return prev;
                                  const next = { ...prev };
                                  delete next[item.product.id];
                                  return next;
                                });
                              }}
                              aria-label={`Quantidade de ${item.product.name}`}
                              className={`${
                                company.niche_settings.allow_decimal_qty ? 'w-20' : 'w-16'
                              } text-center py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs sm:text-sm font-extrabold text-[#0F172A] dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600`}
                            />
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-semibold text-[#334155] dark:text-slate-300 tabular-nums whitespace-nowrap">
                            {item.product.attributes?.allow_variable_price ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openVariablePriceModal(item.product, 'edit', item.unit_price);
                                }}
                                title="Clique para alterar o valor (R$) deste item"
                                className="inline-flex flex-col items-end underline decoration-dotted underline-offset-2 text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer"
                              >
                                <span>{formatBRL(item.unit_price)}</span>
                                <span className="text-[10px] font-sans font-bold no-underline text-amber-700 dark:text-amber-400">
                                  editar R$
                                </span>
                              </button>
                            ) : (
                              formatBRL(item.unit_price)
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-extrabold text-[#0F172A] dark:text-white tabular-nums whitespace-nowrap">
                            {formatBRL(lineTotal)}
                          </td>
                          <td className="py-2 px-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => updateItemQty(item.product.id, 0)}
                              title={`Remover ${item.product.name}`}
                              aria-label={`Remover ${item.product.name}`}
                              className="p-1.5 rounded-md text-slate-600 dark:text-slate-400 hover:text-red-700 hover:bg-red-50 dark:hover:text-red-400 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Selected Row Quick Bar */}
            <div className="shrink-0 px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-[#F1F5F9] dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 text-xs">
              {selectedCartItem ? (
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-bold text-[#0F172A] dark:text-slate-100 truncate max-w-[220px]">
                    Selecionado: {selectedCartItem.product.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateItemQty(selectedCartItem.product.id, selectedCartItem.quantity - 1)}
                    className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    onClick={() => updateItemQty(selectedCartItem.product.id, selectedCartItem.quantity + 1)}
                    className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    +
                  </button>
                </div>
              ) : (
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Clique em um item do cupom para editar a quantidade ou excluir.
                </span>
              )}
              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                Subtotal: {formatBRL(subtotal)}
              </div>
            </div>
          </section>
        </div>

        {/* 4. Fixed Bottom Checkout Bar */}
        <div className="shrink-0 sticky bottom-0 z-20 px-2.5 sm:px-5 py-2 sm:py-2.5 bg-[#0A2233] border-t-2 border-cyan-400/25 shadow-[0_-4px_20px_-6px_rgba(0,0,0,0.35)]">
          {/* Compact bar for narrow screens (< xl) */}
          <div className="xl:hidden flex flex-col gap-1.5">
            <div className="flex items-stretch gap-2">
              <div className="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-white text-[#0F172A] border-2 border-emerald-500 flex flex-col justify-center shadow-sm">
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-800 leading-tight">
                  <span>Total</span>
                  {finalDiscount > 0 && (
                    <span className="font-mono text-amber-700 truncate">(-{formatBRL(finalDiscount)})</span>
                  )}
                </div>
                <div className="font-mono text-xl sm:text-2xl font-extrabold text-[#071E2E] tabular-nums leading-tight truncate">
                  {formatBRL(total)}
                </div>
              </div>
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={openCheckoutModal}
                className="shrink-0 min-h-[48px] px-4 sm:px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800/50 disabled:text-white/60 text-white font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Finalizar Venda</span>
              </button>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => setCancelConfirmOpen(true)}
                className="min-h-[42px] px-1.5 py-1 rounded-lg bg-red-600 hover:bg-red-500 disabled:bg-red-900/40 disabled:text-white/50 text-white font-bold text-[10px] sm:text-xs flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">Cancelar</span>
              </button>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={handleDeleteSelectedItem}
                className="min-h-[42px] px-1.5 py-1 rounded-lg bg-slate-600 hover:bg-slate-500 disabled:bg-slate-800/70 disabled:text-white/40 text-white font-bold text-[10px] sm:text-xs flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">Excluir</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPriceCheckQuery('');
                  setPriceCheckOpen(true);
                }}
                className="min-h-[42px] px-1.5 py-1 rounded-lg bg-[#0E5A78] hover:bg-[#117096] text-white font-bold text-[10px] sm:text-xs flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer"
              >
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">Preço</span>
              </button>

              <button
                type="button"
                disabled={loadingLastSale}
                onClick={() => void handlePrintLastReceipt()}
                className="min-h-[42px] px-1.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 disabled:opacity-60 text-white font-bold text-[10px] sm:text-xs flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">{loadingLastSale ? '...' : 'Cupom'}</span>
              </button>

              <button
                type="button"
                onClick={() => (demoConfig ? demoConfig.onExitDemo() : onExitPos ? onExitPos() : onNavigate('dashboard'))}
                className="min-h-[42px] px-1.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white font-bold text-[10px] sm:text-xs flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate max-w-full">Sair</span>
              </button>
            </div>
          </div>

          {/* Full 1-row desktop bar (>= xl) */}
          <div className="hidden xl:flex flex-row items-center justify-between gap-2.5">
            {/* LEFT: Big Total Card */}
            <div className="min-w-[280px] px-4 py-2 rounded-xl bg-white text-[#0F172A] border-2 border-emerald-500 flex flex-col items-start justify-between shadow-sm">
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                <span>Total da Venda</span>
                {finalDiscount > 0 && (
                  <span className="font-mono text-amber-700">(-{formatBRL(finalDiscount)})</span>
                )}
              </div>
              <div className="font-mono text-4xl font-extrabold text-[#071E2E] tabular-nums leading-none">
                {formatBRL(total)}
              </div>
            </div>

            {/* RIGHT: Action Buttons */}
            <div className="grid grid-cols-6 gap-2 flex-1">
              <button
                type="button"
                disabled={cart.length === 0 || submitting}
                onClick={openCheckoutModal}
                className="min-h-[56px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800/50 disabled:text-white/60 text-white font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Finalizar Venda</span>
                </span>
                <span className="font-mono text-[10px] font-bold opacity-85">F8</span>
              </button>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => setCancelConfirmOpen(true)}
                className="min-h-[56px] px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:bg-red-900/40 disabled:text-white/50 text-white font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <XCircle className="w-4 h-4 shrink-0" />
                  <span>Cancelar Venda</span>
                </span>
                <span className="text-[10px] font-semibold opacity-85">Limpar cupom</span>
              </button>

              <button
                type="button"
                disabled={cart.length === 0}
                onClick={handleDeleteSelectedItem}
                className="min-h-[56px] px-3 py-2 rounded-xl bg-slate-600 hover:bg-slate-500 disabled:bg-slate-800/70 disabled:text-white/40 text-white font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Excluir Item</span>
                </span>
                <span className="font-mono text-[10px] font-bold opacity-85">Del</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setPriceCheckQuery('');
                  setPriceCheckOpen(true);
                }}
                className="min-h-[56px] px-3 py-2 rounded-xl bg-[#0E5A78] hover:bg-[#117096] text-white font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Search className="w-4 h-4 shrink-0" />
                  <span>Consultar Preço</span>
                </span>
                <span className="font-mono text-[10px] font-bold opacity-85">F4</span>
              </button>

              <button
                type="button"
                disabled={loadingLastSale}
                onClick={() => void handlePrintLastReceipt()}
                className="min-h-[56px] px-3 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 disabled:opacity-60 text-white font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>{loadingLastSale ? 'Carregando...' : 'Imprimir Cupom'}</span>
                </span>
                <span className="font-mono text-[10px] font-bold opacity-85">F10</span>
              </button>

              <button
                type="button"
                onClick={() => (demoConfig ? demoConfig.onExitDemo() : onExitPos ? onExitPos() : onNavigate('dashboard'))}
                title={
                  demoConfig
                    ? 'Sair da demonstração e voltar à página inicial'
                    : isMasterSupport && !hasPanelTab
                      ? 'Voltar ao Painel Master'
                      : 'Voltar para o painel da empresa (não fecha o caixa nem encerra sua sessão)'
                }
                className="min-h-[56px] px-3 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 text-white font-extrabold text-sm flex flex-col items-center justify-center gap-0.5 shadow-sm transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <LogOut className="w-4 h-4 shrink-0" />
                  <span>Sair</span>
                </span>
                <span className="text-[10px] font-semibold opacity-90">
                  {demoConfig
                    ? 'Voltar ao início'
                    : isMasterSupport && !hasPanelTab
                      ? 'Voltar ao Master'
                      : 'Voltar ao painel'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* 5. Discreet Footer */}
        <footer className="shrink-0 px-4 py-1 bg-[#061824] text-slate-300/80 text-[11px] font-medium flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            {isDemoMode ? (
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
            ) : isOnline ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-amber-400" />
            )}
            <span>
              {isDemoMode
                ? 'Modo demonstração local · nenhum dado é gravado no banco'
                : `${isOnline ? 'Sistema conectado' : 'Modo offline local'}${
                    pendingCount > 0 ? ` · ${pendingCount} venda(s) pendente(s)` : ''
                  }`}
            </span>
          </span>
          <span>Up Vendas · Frente de Caixa · {segmentLabel} · v1.0</span>
        </footer>
      </div>

      {/* Price Check Modal (F4) — Read-only, never adds to cart */}
      <ModalDialog
        open={priceCheckOpen}
        onClose={() => {
          setPriceCheckOpen(false);
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        size="md"
        icon={<Search className="w-5 h-5 text-[#0E5A78] dark:text-cyan-400" />}
        title="Consulta Rápida de Preço (F4)"
        subtitle="Digite ou passe o código de barras para consultar sem adicionar ao cupom"
        footer={
          <button
            type="button"
            onClick={() => {
              setPriceCheckOpen(false);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            className="px-4 py-2 rounded-lg bg-[#0B4A60] hover:bg-[#0D5C76] text-white text-sm font-bold cursor-pointer"
          >
            Fechar (Esc)
          </button>
        }
      >
        <div className="space-y-4">
          <div className="relative">
            <ScanBarcode className="w-5 h-5 text-[#0B4A60] dark:text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={priceCheckInputRef}
              type="text"
              value={priceCheckQuery}
              onChange={(e) => setPriceCheckQuery(e.target.value)}
              placeholder="Código de barras, SKU ou nome do produto..."
              className="w-full h-12 pl-11 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-base font-bold text-[#0F172A] dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-600"
            />
          </div>

          {!priceCheckQuery.trim() ? (
            <div className="py-8 text-center text-sm font-medium text-[#334155] dark:text-slate-400">
              Aguardando leitura ou digitação do produto...
            </div>
          ) : priceCheckResults.length === 0 ? (
            <div className="py-8 text-center text-sm font-semibold text-red-700 dark:text-red-400">
              Nenhum produto encontrado para "{priceCheckQuery}".
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
              {priceCheckResults.map((p) => (
                <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#0F172A] dark:text-slate-100 truncate">{p.name}</div>
                    <div className="text-xs font-mono font-medium text-[#334155] dark:text-slate-400 mt-0.5">
                      {p.barcode || p.sku || 'S/C'} ·{' '}
                      {p.item_type === 'service' ? 'Serviço' : `Estoque: ${formatQty(p.stock_qty, p.unit)}`}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="font-mono text-xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatBRL(p.sale_price)}
                    </div>
                    <div className="text-[11px] font-semibold text-[#334155] dark:text-slate-400">por {p.unit}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalDialog>

      {/* Cancel Sale Confirmation Modal */}
      <ModalDialog
        open={cancelConfirmOpen}
        onClose={() => {
          setCancelConfirmOpen(false);
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        size="sm"
        icon={<XCircle className="w-5 h-5 text-red-600" />}
        title="Cancelar venda atual?"
        subtitle={`Todos os ${cart.length} item(ns) do cupom atual serão removidos.`}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setCancelConfirmOpen(false);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Manter itens
            </button>
            <button
              type="button"
              onClick={() => {
                resetAfterSale();
                setCancelConfirmOpen(false);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-bold cursor-pointer"
            >
              Sim, cancelar venda
            </button>
          </>
        }
      >
        <p className="text-sm font-medium text-[#334155] dark:text-slate-300">
          O turno do caixa continuará aberto e nenhuma venda será registrada.
        </p>
      </ModalDialog>

      {/* Checkout / Payment Finalization Modal (F8) */}
      <ModalDialog
        open={checkoutOpen}
        onClose={() => {
          if (!submitting) {
            setCheckoutOpen(false);
            setCheckoutError('');
            requestAnimationFrame(() => searchInputRef.current?.focus());
          }
        }}
        disableClose={submitting}
        size="lg"
        icon={<ShoppingCart className="w-5 h-5 text-emerald-600" />}
        title="Finalizar Venda"
        subtitle={`${cart.length} ${cart.length === 1 ? 'item' : 'itens'} · ${totalUnitsCount} unidade(s)`}
        footer={
          <>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setCheckoutOpen(false);
                setCheckoutError('');
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              Voltar (Esc)
            </button>
            <button
              type="button"
              disabled={submitting || cart.length === 0 || !mixedValid || crediarioMissingCustomer || missingRequiredCustomer}
              onClick={() => void handleFinalizeSale()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{submitting ? 'Registrando venda...' : 'Confirmar Venda'}</span>
              {!submitting && (
                <kbd className="px-1.5 py-0.5 rounded bg-black/20 font-mono text-[11px] font-bold">F8</kbd>
              )}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {checkoutError && (
            <div className="p-3 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs sm:text-sm font-semibold text-red-800 dark:text-red-300">
              {checkoutError}
            </div>
          )}

          {!isDemoMode && !isOnline && (
            <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs font-medium text-amber-950 dark:text-amber-200 flex items-start gap-2">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Modo offline ativo: a venda será salva localmente e sincronizada quando a conexão retornar.
              </span>
            </div>
          )}

          {/* Customer */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#334155] dark:text-slate-400 shrink-0" />
              <select
                value={selectedCustomerId}
                required={requireCustomerOnSale || usesCrediario}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
                className={`w-full px-3 py-2 text-xs sm:text-sm font-semibold text-[#0F172A] dark:text-slate-100 rounded-lg border bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                  missingRequiredCustomer || crediarioMissingCustomer
                    ? 'border-amber-500 dark:border-amber-500'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
              >
                <option value="">
                  {requireCustomerOnSale || usesCrediario
                    ? 'Selecione um cliente (obrigatório)...'
                    : 'Consumidor Final (Sem vínculo)'}
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.document ? `· ${c.document}` : ''}
                    {(c.credit_balance || 0) > 0 ? ` · Fiado: ${formatBRL(c.credit_balance)}` : ''}
                  </option>
                ))}
              </select>
            </div>
            {missingRequiredCustomer && !crediarioMissingCustomer && (
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 pl-6">
                Esta loja exige identificar um cliente cadastrado para concluir a venda.
              </p>
            )}
          </div>

          {/* Payment Methods */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-100">
                Forma de Pagamento
              </span>
              <button
                type="button"
                onClick={cyclePaymentMethod}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#334155] dark:text-slate-300 hover:text-[#0F172A] cursor-pointer"
              >
                <kbd className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 font-mono text-[11px] font-bold">
                  F9
                </kbd>
                <span>Alternar</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {availablePaymentOptions.map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPaymentMethod(pm)}
                  className={`py-2.5 px-3 rounded-lg border text-xs sm:text-sm font-bold truncate cursor-pointer transition-colors ${
                    paymentMethod === pm
                      ? 'bg-emerald-600 text-white border-emerald-700 shadow-xs'
                      : 'border-slate-300 dark:border-slate-700 text-[#0F172A] dark:text-slate-200 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {pm}
                </button>
              ))}
            </div>
          </div>

          {crediarioMissingCustomer && (
            <div className="p-2.5 rounded-lg border border-amber-300 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/30 text-xs font-semibold text-amber-950 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Selecione um cliente cadastrado acima para lançar no Crediário / Fiado.</span>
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
                  className="font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  + Adicionar forma
                </button>
              </div>
              <div className="space-y-2">
                {mixedPayments.map((row, idx) => {
                  const otherSum = Number(
                    mixedPayments
                      .reduce((sum, item, i) => {
                        if (i === idx) return sum;
                        const val = Number(item.amount || 0);
                        return sum + (Number.isFinite(val) && val > 0 ? val : 0);
                      }, 0)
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
                        className="w-24 px-2.5 py-2 text-xs sm:text-sm font-mono font-bold text-right text-[#0F172A] dark:text-slate-100 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 tabular-nums"
                      />
                      {total > 0 && rowFill > 0 && Math.abs(Number(row.amount || 0) - rowFill) > 0.01 && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...mixedPayments];
                            next[idx] = { ...next[idx], amount: rowFill.toFixed(2) };
                            setMixedPayments(next);
                          }}
                          className="px-2 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#0F172A] dark:text-slate-100 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          Rest.
                        </button>
                      )}
                      {mixedPayments.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setMixedPayments((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold text-[#0F172A] dark:text-slate-200">
                <span>Informado: {formatBRL(mixedPaidTotal)}</span>
                <span className={Math.abs(mixedRemaining) <= 0.02 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                  {Math.abs(mixedRemaining) <= 0.02
                    ? 'Valor completo'
                    : mixedRemaining > 0
                      ? `Falta ${formatBRL(mixedRemaining)}`
                      : `Excedente ${formatBRL(Math.abs(mixedRemaining))}`}
                </span>
              </div>
            </div>
          )}

          {/* Discount & Cash Change */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-[#334155] dark:text-slate-300">
                  Desconto {discountMode === 'percent' ? '(%)' : '(R$)'}
                </label>
                {allowDiscount && (
                  <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden bg-slate-100 dark:bg-slate-800">
                    {(['amount', 'percent'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setDiscountMode(mode)}
                        className={`px-2 py-0.5 text-[11px] font-bold cursor-pointer ${
                          discountMode === mode
                            ? 'bg-[#071E2E] dark:bg-blue-600 text-white'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {mode === 'amount' ? 'R$' : '%'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {allowDiscount ? (
                <>
                  <input
                    ref={discountInputRef}
                    type="number"
                    min={0}
                    max={discountMode === 'percent' ? maxDiscountPercent : undefined}
                    step="0.01"
                    value={discount || ''}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      setDiscount(Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
                    }}
                    placeholder={discountMode === 'percent' ? '0' : '0,00'}
                    className="w-full px-3 py-2.5 text-sm font-mono font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  {maxDiscountPercent < 100 && (
                    <p
                      className={`mt-1 text-[11px] font-semibold ${
                        discountExceedsLimit
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Limite da loja: até {maxDiscountPercent}% ({formatBRL(maxAllowedDiscountAmount)}).
                      {discountExceedsLimit ? ` Aplicado: ${formatBRL(finalDiscount)}.` : ''}
                    </p>
                  )}
                </>
              ) : (
                <div className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Desconto desativado nas configurações da loja.
                </div>
              )}
            </div>

            {usesCash && (
              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
                  Valor Recebido em Dinheiro (R$)
                  {isMixedPayment && (
                    <span className="ml-1 font-normal text-slate-600 dark:text-slate-400">
                      (parte: {formatBRL(cashPortionDue)})
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={receivedAmount}
                  onChange={(e) => setReceivedAmount(e.target.value)}
                  placeholder={cashPortionDue.toFixed(2)}
                  className="w-full px-3 py-2.5 text-sm font-mono font-bold text-[#0F172A] dark:text-slate-100 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {[20, 50, 100, 200].map((bill) => (
                    <button
                      key={bill}
                      type="button"
                      onClick={() => setReceivedAmount(bill.toFixed(2))}
                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#0F172A] dark:text-slate-100 text-[11px] font-mono font-bold hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      R$ {bill}
                    </button>
                  ))}
                  {changeAmount > 0 && (
                    <span className="ml-auto text-xs font-extrabold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
                      Troco: {formatBRL(changeAmount)}
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Optional Card Fee Pass-Through */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70">
            <button
              type="button"
              onClick={() => setFeePanelOpen((prev) => !prev)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-[#0F172A] dark:text-slate-200 cursor-pointer"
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
              <div className="px-3 pb-3 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {['1.99', '3.49', '4.99'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setFeePercent(preset)}
                      className={`px-2.5 py-1 rounded border font-mono cursor-pointer ${
                        feePercent === preset
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-bold'
                          : 'border-slate-300 dark:border-slate-700 font-semibold'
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
                    className="w-20 px-2 py-1 font-mono font-semibold text-[#0F172A] dark:text-slate-100 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3 font-medium text-[#0F172A] dark:text-slate-200">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="smFeeMode"
                      checked={feeMode === 'gross_up'}
                      onChange={() => setFeeMode('gross_up')}
                    />
                    <span>Repasse exato</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="radio"
                      name="smFeeMode"
                      checked={feeMode === 'simple'}
                      onChange={() => setFeeMode('simple')}
                    />
                    <span>Acréscimo simples</span>
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Table/Comanda & Preparation Notes */}
          <div>
            <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1">
              {company.niche_settings.enable_table_reference ||
              company.segment === 'restaurante' ||
              company.segment === 'lanchonete'
                ? 'Mesa / Comanda e Observação de Preparo'
                : 'Observação do Pedido (opcional)'}
            </label>
            <input
              type="text"
              maxLength={200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={
                company.niche_settings.enable_table_reference ||
                company.segment === 'restaurante' ||
                company.segment === 'lanchonete'
                  ? 'Ex.: Mesa 07 · Sem cebola · Molho à parte'
                  : 'Ex.: Observação para o cupom...'
              }
              className="w-full px-3 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 text-[#0F172A] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {/* Summary Totals */}
          <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-1 text-sm">
            <div className="flex justify-between font-medium text-[#334155] dark:text-slate-300">
              <span>Subtotal</span>
              <span className="font-mono font-bold tabular-nums">{formatBRL(subtotal)}</span>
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
                <span className="font-mono tabular-nums">+ {formatBRL(cardFeeAmount)}</span>
              </div>
            )}
            <div className="flex justify-between items-baseline pt-1.5 border-t border-emerald-200/70 dark:border-emerald-900/60">
              <span className="font-extrabold text-[#0F172A] dark:text-white">Total a Pagar</span>
              <span className="font-mono text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatBRL(total)}
              </span>
            </div>
            {changeAmount > 0 && (
              <div className="flex justify-between font-extrabold text-emerald-800 dark:text-emerald-300 pt-1">
                <span>Troco</span>
                <span className="font-mono text-lg tabular-nums">{formatBRL(changeAmount)}</span>
              </div>
            )}
          </div>
        </div>
      </ModalDialog>

      {/* Receipt Modal (58mm/80mm Thermal & WhatsApp) — Shared layout with PosView */}
      <ModalDialog
        open={Boolean(completedSale)}
        onClose={() => {
          setCompletedSale(null);
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        size="md"
        printFullscreen
        icon={<CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
        title={
          completedSale?.offline_pending
            ? 'Venda salva offline com sucesso'
            : completedSale
              ? `Cupom #${completedSale.sale_number}`
              : 'Cupom'
        }
        subtitle={
          completedSale ? `${formatBRL(completedSale.total)} · ${completedSale.payment_method}` : undefined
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
                onClick={() => {
                  setCompletedSale(null);
                  requestAnimationFrame(() => searchInputRef.current?.focus());
                }}
                className="px-4 py-2 rounded-lg bg-[#0B4A60] hover:bg-[#0D5C76] text-white text-xs sm:text-sm font-bold cursor-pointer whitespace-nowrap"
              >
                Nova Venda
              </button>
            </>
          ) : undefined
        }
      >
        {completedSale && (
          <div className="space-y-4">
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
                {completedSale.notes && (
                  <div className="font-semibold">Obs.: {completedSale.notes}</div>
                )}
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
          </div>
        )}
      </ModalDialog>

      {/* Variable Price Entry / Edit Modal (All Segments & Demo Mode) */}
      <ModalDialog
        open={Boolean(variablePriceTarget)}
        onClose={() => {
          setVariablePriceTarget(null);
          setVariablePriceInput('');
          setVariablePriceError('');
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        size="sm"
        icon={<Calculator className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />}
        title={variablePriceTarget?.mode === 'edit' ? 'Editar valor do item' : 'Informar valor da venda'}
        subtitle={variablePriceTarget?.product.name}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setVariablePriceTarget(null);
                setVariablePriceInput('');
                setVariablePriceError('');
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
              className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs sm:text-sm font-bold text-[#0F172A] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancelar (Esc)
            </button>
            <button
              type="submit"
              form="variable-price-form"
              className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold cursor-pointer"
            >
              {variablePriceTarget?.mode === 'edit' ? 'Atualizar valor' : 'Adicionar ao cupom'}
            </button>
          </>
        }
      >
        {variablePriceTarget && (() => {
          const refPrice = Number(variablePriceTarget.product.sale_price || 0);
          const typedVal = Number(variablePriceInput.trim().replace(',', '.'));
          const estimatedQty =
            refPrice > 0 && Number.isFinite(typedVal) && typedVal > 0 ? typedVal / refPrice : null;

          return (
            <form id="variable-price-form" onSubmit={handleConfirmVariablePrice} className="space-y-3.5">
              {variablePriceError && (
                <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-800 dark:text-red-300">
                  {variablePriceError}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#334155] dark:text-slate-300 mb-1.5">
                  Valor total (R$)
                </label>
                <input
                  ref={variablePriceInputRef}
                  type="text"
                  inputMode="decimal"
                  value={variablePriceInput}
                  onChange={(e) => {
                    const cleaned = e.target.value.replace(/[^0-9.,]/g, '');
                    setVariablePriceInput(cleaned);
                    setVariablePriceError('');
                  }}
                  placeholder="Ex.: 12,50"
                  className="w-full h-12 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-[#F8FAFC] dark:bg-slate-950 font-mono text-2xl font-extrabold text-right text-[#0F172A] dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {refPrice > 0 && (
                <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-[#F8FAFC] dark:bg-slate-950/70 text-xs space-y-1">
                  <div className="flex justify-between gap-2 text-[#334155] dark:text-slate-400">
                    <span className="font-semibold">Referência cadastrada:</span>
                    <span className="font-mono font-bold text-[#0F172A] dark:text-slate-200 tabular-nums">
                      {formatBRL(refPrice)} / {variablePriceTarget.product.unit}
                    </span>
                  </div>
                  {estimatedQty !== null && (
                    <div className="flex justify-between gap-2 text-emerald-700 dark:text-emerald-400">
                      <span className="font-semibold">Estimativa visual:</span>
                      <span className="font-mono font-bold tabular-nums">
                        ~{estimatedQty.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 })}{' '}
                        {variablePriceTarget.product.unit}
                      </span>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] font-medium text-[#334155] dark:text-slate-400">
                Sem necessidade de balança integrada ou código de barras. O item entra no cupom com o valor informado acima.
              </p>
            </form>
          );
        })()}
      </ModalDialog>

      {/* Camera Barcode Scanner Modal */}
      <ModalDialog
        open={cameraOpen}
        onClose={() => {
          setCameraOpen(false);
          requestAnimationFrame(() => searchInputRef.current?.focus());
        }}
        size="md"
        icon={<Camera className="w-5 h-5 text-teal-600 dark:text-teal-400" />}
        title="Leitor de Código de Barras por Câmera"
        subtitle="Aponte a câmera para o código de barras do produto para adicionar ao cupom"
        footer={
          <button
            type="button"
            onClick={() => {
              setCameraOpen(false);
              requestAnimationFrame(() => searchInputRef.current?.focus());
            }}
            className="px-4 py-2 rounded-lg bg-[#071E2E] hover:bg-[#0B2D45] text-white text-xs sm:text-sm font-bold cursor-pointer"
          >
            Voltar para busca manual
          </button>
        }
      >
        <div className="space-y-3">
          {cameraOpen && (
            <BarcodeCameraScanner
              onDetected={handleCameraDetected}
              onClose={() => {
                setCameraOpen(false);
                requestAnimationFrame(() => searchInputRef.current?.focus());
              }}
            />
          )}
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Se o dispositivo não tiver câmera ou permissão liberada, feche esta janela e continue usando a busca manual ou leitor USB/Bluetooth.
          </p>
        </div>
      </ModalDialog>
    </>
  );
};
