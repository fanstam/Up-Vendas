import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  HEX_COLOR_REGEX,
  OperationType,
  assertValidId,
  auth,
  clampText,
  db,
  handleFirestoreError,
} from '../../firebase';
import { type Company, type FeatureFlags, type Plan, SEGMENT_LABELS, type SubscriptionInvoice } from '../../types/pos';
import type { FaturaEmpresaDoc, PlanoDoc } from './types';

const VALID_SEGMENTS = new Set<string>(Object.keys(SEGMENT_LABELS));

function toTimestamp(iso?: string | null, fallbackOffsetDays = 30): Timestamp {
  const parsed = iso ? Date.parse(iso) : NaN;
  if (!Number.isNaN(parsed)) {
    return Timestamp.fromMillis(parsed);
  }
  return Timestamp.fromMillis(Date.now() + fallbackOffsetDays * 86400_000);
}

function sanitizeFeatures(features: Partial<FeatureFlags> | undefined): FeatureFlags {
  return {
    pos: Boolean(features?.pos ?? true),
    products: Boolean(features?.products ?? true),
    services: Boolean(features?.services ?? true),
    inventory: Boolean(features?.inventory ?? true),
    customers: Boolean(features?.customers ?? true),
    suppliers: Boolean(features?.suppliers ?? true),
    employees: Boolean(features?.employees ?? true),
    cash_register: Boolean(features?.cash_register ?? true),
    reports: Boolean(features?.reports ?? true),
    custom_branding: Boolean(features?.custom_branding ?? true),
  };
}

export async function listPlanosFirestore(): Promise<PlanoDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado no Firebase.');
  }
  const path = 'planos';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as PlanoDoc)
      .sort((a, b) => Number(a.precoMensal) - Number(b.precoMensal));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listFaturasFirestore(empresaId: string, maxResults = 50): Promise<FaturaEmpresaDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado no Firebase.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = `empresas/${safeId}/faturas`;
  try {
    const snap = await getDocs(collection(db, 'empresas', safeId, 'faturas'));
    return snap.docs
      .map((d) => d.data() as FaturaEmpresaDoc)
      .sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0))
      .slice(0, maxResults);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function syncMasterBillingToFirestore(payload: {
  plans: Plan[];
  companies: Company[];
  invoices: SubscriptionInvoice[];
}): Promise<{ syncedPlans: number; syncedCompanies: string[]; syncedInvoices: string[] }> {
  if (!auth.currentUser) {
    throw new Error('Autentique-se com sua conta Google Master no Firebase antes de sincronizar.');
  }

  const now = serverTimestamp();
  const syncedCompanyIds: string[] = [];
  const syncedInvoiceIds: string[] = [];

  // 1. Sync all plans (/planos/{planoId})
  if (payload.plans.length > 0) {
    const planBatch = writeBatch(db);
    for (const plan of payload.plans) {
      const planoId = assertValidId(plan.id, 'planoId');
      planBatch.set(doc(db, 'planos', planoId), {
        planoId,
        nome: clampText(plan.name, 100) || 'Plano',
        slug: clampText(plan.slug, 100) || planoId,
        precoMensal: Math.max(0, Number(plan.price_monthly || 0)),
        maxUsuarios: Math.min(1000, Math.max(1, Number(plan.max_users || 5))),
        maxProdutos: Math.min(500000, Math.max(10, Number(plan.max_products || 500))),
        maxVendasMensais: Math.max(1, Number(plan.max_monthly_sales || 2000)),
        recursosPadrao: sanitizeFeatures(plan.default_features),
        descricao: clampText(plan.description, 300),
        ativo: true,
        atualizadoEm: now,
      });
    }
    try {
      await planBatch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'planos');
    }
  }

  // 2. Sync companies subscription fields & limits (/empresas/{empresaId})
  for (const company of payload.companies) {
    const empresaId = assertValidId(company.id, 'empresaId');
    const compRef = doc(db, 'empresas', empresaId);
    const planId = assertValidId(company.plan_id, 'planoId');
    const subscriptionStatus = company.subscription_status || 'active';
    const expiresAt = toTimestamp(company.subscription_expires_at, 30);

    try {
      const existingSnap = await getDoc(compRef);
      if (existingSnap.exists()) {
        await updateDoc(compRef, {
          status: company.status,
          planoId: planId,
          statusAssinatura: subscriptionStatus,
          assinaturaAtualAte: expiresAt,
          maxUsuarios: Math.min(1000, Math.max(1, Number(company.max_users || 5))),
          maxProdutos: Math.min(500000, Math.max(10, Number(company.max_products || 500))),
          recursos: sanitizeFeatures(company.features),
          atualizadoEm: now,
        });
      } else {
        const safeColor = HEX_COLOR_REGEX.test(company.theme_color) ? company.theme_color : '#0f766e';
        const batch = writeBatch(db);
        batch.set(compRef, {
          empresaId,
          nomeFantasia: clampText(company.trade_name, 120) || 'Empresa',
          razaoSocial: clampText(company.name, 160),
          documento: clampText(company.document, 32),
          segmento: VALID_SEGMENTS.has(company.segment) ? company.segment : 'variedades',
          status: company.status,
          planoId: planId,
          statusAssinatura: subscriptionStatus,
          assinaturaAtualAte: expiresAt,
          maxUsuarios: Math.min(1000, Math.max(1, Number(company.max_users || 5))),
          maxProdutos: Math.min(500000, Math.max(10, Number(company.max_products || 500))),
          corTema: safeColor,
          siglaLogo: clampText(company.logo_initials, 4) || 'UV',
          ownerUid: assertValidId(`usr_${empresaId}_owner`, 'ownerUid'),
          recursos: sanitizeFeatures(company.features),
          formasPagamento:
            Array.isArray(company.payment_methods) && company.payment_methods.length > 0
              ? company.payment_methods.slice(0, 12).map((m) => clampText(m, 60) || 'Dinheiro')
              : ['Dinheiro', 'PIX'],
          ultimoAcessoEm: toTimestamp(company.last_access_at, 0),
          criadoEm: now,
          atualizadoEm: now,
        });
        batch.set(doc(db, 'empresas', empresaId, 'privado', 'contato'), {
          empresaId,
          email: clampText(company.email, 200),
          telefone: clampText(company.phone, 40),
          endereco: clampText(company.address, 240),
          atualizadoEm: now,
        });
        await batch.commit();
      }
      syncedCompanyIds.push(empresaId);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `empresas/${empresaId}`);
    }
  }

  // 3. Sync invoices (/empresas/{empresaId}/faturas/{faturaId})
  if (payload.invoices.length > 0) {
    const chunkSize = 200;
    for (let i = 0; i < payload.invoices.length; i += chunkSize) {
      const slice = payload.invoices.slice(i, i + chunkSize);
      const invBatch = writeBatch(db);
      for (const inv of slice) {
        const empresaId = assertValidId(inv.company_id, 'empresaId');
        const faturaId = assertValidId(inv.id, 'faturaId');
        const planoId = assertValidId(inv.plan_id, 'planoId');

        invBatch.set(doc(db, 'empresas', empresaId, 'faturas', faturaId), {
          faturaId,
          empresaId,
          planoId,
          planoNome: clampText(inv.plan_name, 100) || planoId,
          valor: Math.max(0, Number(inv.amount || 0)),
          metodoPagamento: inv.billing_type,
          status: inv.status,
          mpPaymentId: clampText(inv.mp_payment_id || inv.mp_preapproval_id, 128),
          mpExternalReference: clampText(inv.external_reference, 200),
          periodoInicio: clampText(inv.period_start, 64),
          periodoFim: clampText(inv.period_end, 64),
          criadoEm: toTimestamp(inv.created_at, 0),
          atualizadoEm: now,
        });
        syncedInvoiceIds.push(faturaId);
      }
      try {
        await invBatch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, 'empresas/faturas');
      }
    }
  }

  // Ensure any stale limit check stays safe
  void limit;

  return {
    syncedPlans: payload.plans.length,
    syncedCompanies: syncedCompanyIds,
    syncedInvoices: syncedInvoiceIds,
  };
}
