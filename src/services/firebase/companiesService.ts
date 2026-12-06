import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  HEX_COLOR_REGEX,
  OperationType,
  assertValidId,
  auth,
  clampText,
  db,
  generateFirestoreId,
  handleFirestoreError,
} from '../../firebase';
import type { BusinessSegment, CompanyStatus, FeatureFlags, UserPermissions, UserRole } from '../../types/pos';
import type { EmpresaDoc, EmpresaPrivadoDoc, UsuarioEmpresaDoc } from './types';

export interface CreateEmpresaInput {
  empresaId?: string;
  nomeFantasia: string;
  razaoSocial?: string;
  documento?: string;
  segmento: BusinessSegment;
  planoId?: string;
  maxUsuarios?: number;
  maxProdutos?: number;
  corTema?: string;
  siglaLogo?: string;
  ownerUid: string;
  ownerNome: string;
  ownerEmail?: string;
  ownerTelefone?: string;
  empresaEmail?: string;
  empresaTelefone?: string;
  empresaEndereco?: string;
  recursos?: Partial<FeatureFlags>;
  formasPagamento?: string[];
}

export interface RegisterCompanyUserInput {
  uid: string;
  empresaId: string;
  nome: string;
  perfil: UserRole;
  permissoes?: Partial<UserPermissions>;
  email?: string;
  telefone?: string;
}

const DEFAULT_RECURSOS: FeatureFlags = {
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
};

const FULL_PERMISSIONS: UserPermissions = {
  pos: true,
  products: true,
  inventory: true,
  customers: true,
  suppliers: true,
  employees: true,
  cash_register: true,
  reports: true,
  settings: true,
};

function sanitizeColor(hex?: string): string {
  const candidate = (hex || '').trim();
  return HEX_COLOR_REGEX.test(candidate) ? candidate : '#0f766e';
}

function sanitizePaymentMethods(methods?: string[]): string[] {
  const list = (Array.isArray(methods) ? methods : ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito'])
    .map((m) => clampText(m, 60))
    .filter(Boolean)
    .slice(0, 12);
  return list.length > 0 ? list : ['Dinheiro'];
}

export async function listEmpresasMaster(maxResults = 50): Promise<EmpresaDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const path = 'empresas';
  try {
    const q = query(collection(db, path), orderBy('criadoEm', 'desc'), limit(Math.min(100, Math.max(1, maxResults))));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as EmpresaDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getEmpresaById(empresaId: string): Promise<EmpresaDoc | null> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = `empresas/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'empresas', safeId));
    return snap.exists() ? (snap.data() as EmpresaDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getEmpresaContatoPrivado(empresaId: string): Promise<EmpresaPrivadoDoc | null> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = `empresas/${safeId}/privado/contato`;
  try {
    const snap = await getDoc(doc(db, 'empresas', safeId, 'privado', 'contato'));
    return snap.exists() ? (snap.data() as EmpresaPrivadoDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createEmpresaWithOwner(input: CreateEmpresaInput): Promise<string> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const empresaId = input.empresaId ? assertValidId(input.empresaId, 'empresaId') : generateFirestoreId('emp');
  const ownerUid = assertValidId(input.ownerUid, 'ownerUid');
  const planoId = assertValidId(input.planoId || 'plan_profissional', 'planoId');

  const nomeFantasia = clampText(input.nomeFantasia, 120);
  if (!nomeFantasia) {
    throw new Error('Nome fantasia é obrigatório.');
  }

  const siglaFallback =
    nomeFantasia
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'UV';

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'empresas', empresaId), {
    empresaId,
    nomeFantasia,
    razaoSocial: clampText(input.razaoSocial || nomeFantasia, 160),
    documento: clampText(input.documento, 32),
    segmento: input.segmento,
    status: 'active',
    planoId,
    statusAssinatura: 'active',
    assinaturaAtualAte: Timestamp.fromMillis(Date.now() + 30 * 86400_000),
    maxUsuarios: Math.min(1000, Math.max(1, Number(input.maxUsuarios || 10))),
    maxProdutos: Math.min(500000, Math.max(10, Number(input.maxProdutos || 2000))),
    corTema: sanitizeColor(input.corTema),
    siglaLogo: clampText(input.siglaLogo || siglaFallback, 4) || 'UV',
    ownerUid,
    recursos: { ...DEFAULT_RECURSOS, ...(input.recursos || {}) },
    formasPagamento: sanitizePaymentMethods(input.formasPagamento),
    ultimoAcessoEm: now,
    criadoEm: now,
    atualizadoEm: now,
  });

  batch.set(doc(db, 'empresas', empresaId, 'privado', 'contato'), {
    empresaId,
    email: clampText(input.empresaEmail, 200),
    telefone: clampText(input.empresaTelefone, 40),
    endereco: clampText(input.empresaEndereco, 240),
    atualizadoEm: now,
  });

  batch.set(doc(db, 'usuarios', ownerUid), {
    uid: ownerUid,
    empresaId,
    nome: clampText(input.ownerNome, 120) || 'Administrador',
    perfil: 'owner',
    ativo: true,
    permissoes: { ...FULL_PERMISSIONS },
    ultimoLoginEm: now,
    criadoEm: now,
    atualizadoEm: now,
  });

  batch.set(doc(db, 'usuarios', ownerUid, 'privado', 'contato'), {
    uid: ownerUid,
    empresaId,
    email: clampText(input.ownerEmail, 200),
    telefone: clampText(input.ownerTelefone, 40),
    atualizadoEm: now,
  });

  try {
    await batch.commit();
    return empresaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `empresas/${empresaId}`);
  }
}

export async function updateEmpresaStatus(empresaId: string, status: CompanyStatus): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = `empresas/${safeId}`;
  try {
    await updateDoc(doc(db, 'empresas', safeId), {
      status,
      atualizadoEm: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateEmpresaBranding(
  empresaId: string,
  patch: {
    nomeFantasia?: string;
    razaoSocial?: string;
    documento?: string;
    segmento?: BusinessSegment;
    corTema?: string;
    siglaLogo?: string;
    formasPagamento?: string[];
  }
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = `empresas/${safeId}`;
  const updatePayload: Record<string, unknown> = {
    atualizadoEm: serverTimestamp(),
  };
  if (patch.nomeFantasia !== undefined) {
    const clean = clampText(patch.nomeFantasia, 120);
    if (!clean) throw new Error('Nome fantasia não pode ficar vazio.');
    updatePayload.nomeFantasia = clean;
  }
  if (patch.razaoSocial !== undefined) updatePayload.razaoSocial = clampText(patch.razaoSocial, 160);
  if (patch.documento !== undefined) updatePayload.documento = clampText(patch.documento, 32);
  if (patch.segmento !== undefined) updatePayload.segmento = patch.segmento;
  if (patch.corTema !== undefined) updatePayload.corTema = sanitizeColor(patch.corTema);
  if (patch.siglaLogo !== undefined) updatePayload.siglaLogo = clampText(patch.siglaLogo, 4) || 'UV';
  if (patch.formasPagamento !== undefined) {
    updatePayload.formasPagamento = sanitizePaymentMethods(patch.formasPagamento);
  }

  try {
    await updateDoc(doc(db, 'empresas', safeId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertEmpresaContatoPrivado(
  empresaId: string,
  data: { email?: string; telefone?: string; endereco?: string }
): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = `empresas/${safeId}/privado/contato`;
  try {
    await setDoc(doc(db, 'empresas', safeId, 'privado', 'contato'), {
      empresaId: safeId,
      email: clampText(data.email, 200),
      telefone: clampText(data.telefone, 40),
      endereco: clampText(data.endereco, 240),
      atualizadoEm: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function registerCompanyUser(input: RegisterCompanyUserInput): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const uid = assertValidId(input.uid, 'uid');
  const empresaId = assertValidId(input.empresaId, 'empresaId');
  const nome = clampText(input.nome, 120);
  if (!nome) {
    throw new Error('Nome do usuário é obrigatório.');
  }

  const defaultPerms: UserPermissions =
    input.perfil === 'owner' || input.perfil === 'manager'
      ? { ...FULL_PERMISSIONS }
      : {
          pos: true,
          products: input.perfil === 'stockist',
          inventory: input.perfil === 'stockist',
          customers: true,
          suppliers: input.perfil === 'stockist',
          employees: false,
          cash_register: input.perfil === 'cashier',
          reports: false,
          settings: false,
        };

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'usuarios', uid), {
    uid,
    empresaId,
    nome,
    perfil: input.perfil,
    ativo: true,
    permissoes: { ...defaultPerms, ...(input.permissoes || {}) },
    ultimoLoginEm: now,
    criadoEm: now,
    atualizadoEm: now,
  });

  batch.set(doc(db, 'usuarios', uid, 'privado', 'contato'), {
    uid,
    empresaId,
    email: clampText(input.email, 200),
    telefone: clampText(input.telefone, 40),
    atualizadoEm: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `usuarios/${uid}`);
  }
}

export async function listCompanyUsersByEmpresa(
  empresaId: string,
  maxResults = 50
): Promise<UsuarioEmpresaDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(empresaId, 'empresaId');
  const path = 'usuarios';
  try {
    const q = query(
      collection(db, path),
      where('empresaId', '==', safeId),
      limit(Math.min(100, Math.max(1, maxResults)))
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UsuarioEmpresaDoc);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
