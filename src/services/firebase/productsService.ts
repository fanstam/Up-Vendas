import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  OperationType,
  assertValidId,
  auth,
  clampText,
  db,
  generateFirestoreId,
  handleFirestoreError,
} from '../../firebase';
import type { ProdutoDoc } from './types';

export interface CreateProdutoInput {
  nome: string;
  sku?: string;
  codigoBarras?: string;
  tipoItem?: 'product' | 'service';
  categoria?: string;
  unidade?: string;
  precoCusto?: number;
  precoVenda: number;
  quantidadeEstoque?: number;
  estoqueMinimo?: number;
  ativo?: boolean;
}

export interface UpdateProdutoInput {
  nome?: string;
  sku?: string;
  codigoBarras?: string;
  tipoItem?: 'product' | 'service';
  categoria?: string;
  unidade?: string;
  precoCusto?: number;
  precoVenda?: number;
  quantidadeEstoque?: number;
  estoqueMinimo?: number;
  ativo?: boolean;
}

export async function listProdutosByEmpresa(empresaId: string, maxResults = 100): Promise<ProdutoDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeEmpresaId = assertValidId(empresaId, 'empresaId');
  const path = 'produtos';
  try {
    const q = query(
      collection(db, path),
      where('empresaId', '==', safeEmpresaId),
      limit(Math.min(200, Math.max(1, maxResults)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ProdutoDoc, 'id'>) }))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeProdutosByEmpresa(
  empresaId: string,
  onData: (produtos: ProdutoDoc[]) => void,
  onError?: (error: Error) => void,
  maxResults = 100
): () => void {
  if (!auth.currentUser) {
    return () => {};
  }
  const safeEmpresaId = assertValidId(empresaId, 'empresaId');
  const path = 'produtos';
  const q = query(
    collection(db, path),
    where('empresaId', '==', safeEmpresaId),
    limit(Math.min(200, Math.max(1, maxResults)))
  );

  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ProdutoDoc, 'id'>) }));
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function getProdutoById(produtoId: string): Promise<ProdutoDoc | null> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(produtoId, 'produtoId');
  const path = `produtos/${safeId}`;
  try {
    const snap = await getDoc(doc(db, 'produtos', safeId));
    return snap.exists() ? { id: snap.id, ...(snap.data() as Omit<ProdutoDoc, 'id'>) } : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createProduto(empresaId: string, input: CreateProdutoInput): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Usuário não autenticado.');
  }
  const safeEmpresaId = assertValidId(empresaId, 'empresaId');
  const produtoId = generateFirestoreId('prd');
  const nome = clampText(input.nome, 160);
  if (!nome) {
    throw new Error('Nome do produto ou serviço é obrigatório.');
  }

  const now = serverTimestamp();
  const path = `produtos/${produtoId}`;
  try {
    await setDoc(doc(db, 'produtos', produtoId), {
      empresaId: safeEmpresaId,
      nome,
      sku: clampText(input.sku, 64),
      codigoBarras: clampText(input.codigoBarras, 64),
      tipoItem: input.tipoItem === 'service' ? 'service' : 'product',
      categoria: clampText(input.categoria, 80),
      unidade: clampText(input.unidade || 'UN', 16) || 'UN',
      precoCusto: Math.max(0, Number(input.precoCusto || 0)),
      precoVenda: Math.max(0, Number(input.precoVenda || 0)),
      quantidadeEstoque: Math.max(0, Number(input.quantidadeEstoque || 0)),
      estoqueMinimo: Math.max(0, Number(input.estoqueMinimo || 0)),
      ativo: input.ativo !== undefined ? Boolean(input.ativo) : true,
      criadoPorUid: uid,
      criadoEm: now,
      atualizadoEm: now,
    });
    return produtoId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProduto(produtoId: string, patch: UpdateProdutoInput): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(produtoId, 'produtoId');
  const path = `produtos/${safeId}`;

  const payload: Record<string, unknown> = {
    atualizadoEm: serverTimestamp(),
  };

  if (patch.nome !== undefined) {
    const clean = clampText(patch.nome, 160);
    if (!clean) throw new Error('Nome do produto não pode ficar vazio.');
    payload.nome = clean;
  }
  if (patch.sku !== undefined) payload.sku = clampText(patch.sku, 64);
  if (patch.codigoBarras !== undefined) payload.codigoBarras = clampText(patch.codigoBarras, 64);
  if (patch.tipoItem !== undefined) payload.tipoItem = patch.tipoItem;
  if (patch.categoria !== undefined) payload.categoria = clampText(patch.categoria, 80);
  if (patch.unidade !== undefined) payload.unidade = clampText(patch.unidade, 16) || 'UN';
  if (patch.precoCusto !== undefined) payload.precoCusto = Math.max(0, Number(patch.precoCusto));
  if (patch.precoVenda !== undefined) payload.precoVenda = Math.max(0, Number(patch.precoVenda));
  if (patch.quantidadeEstoque !== undefined) payload.quantidadeEstoque = Math.max(0, Number(patch.quantidadeEstoque));
  if (patch.estoqueMinimo !== undefined) payload.estoqueMinimo = Math.max(0, Number(patch.estoqueMinimo));
  if (patch.ativo !== undefined) payload.ativo = Boolean(patch.ativo);

  try {
    await updateDoc(doc(db, 'produtos', safeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProduto(produtoId: string): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeId = assertValidId(produtoId, 'produtoId');
  const path = `produtos/${safeId}`;
  try {
    await deleteDoc(doc(db, 'produtos', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
