import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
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
import type { MovimentacaoEstoqueDoc, ProdutoDoc, StockMovementTipo } from './types';

export interface AdjustStockInput {
  empresaId: string;
  produtoId: string;
  usuarioNome: string;
  tipo: Exclude<StockMovementTipo, 'sale' | 'cancel'>;
  quantidade: number;
  motivo: string;
}

export async function adjustStockAtomic(input: AdjustStockInput): Promise<{
  movimentoId: string;
  estoqueAnterior: number;
  estoqueNovo: number;
}> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Usuário não autenticado.');
  }
  const safeEmpresaId = assertValidId(input.empresaId, 'empresaId');
  const safeProdutoId = assertValidId(input.produtoId, 'produtoId');
  const qty = Number(input.quantidade);
  if (Number.isNaN(qty) || qty <= 0) {
    throw new Error('A quantidade da movimentação deve ser maior que zero.');
  }

  const movimentoId = generateFirestoreId('mov');
  const produtoRef = doc(db, 'produtos', safeProdutoId);
  const movRef = doc(db, 'movimentacoes_estoque', movimentoId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const prodSnap = await tx.get(produtoRef);
      if (!prodSnap.exists()) {
        throw new Error('Produto não encontrado.');
      }
      const prodData = prodSnap.data() as Omit<ProdutoDoc, 'id'>;
      if (prodData.empresaId !== safeEmpresaId) {
        throw new Error('Acesso negado: produto pertence a outra empresa.');
      }
      if (prodData.tipoItem === 'service') {
        throw new Error('Serviços não possuem controle de saldo de estoque.');
      }

      const estoqueAnterior = Number(prodData.quantidadeEstoque || 0);
      let estoqueNovo = estoqueAnterior;
      if (input.tipo === 'in') {
        estoqueNovo = Number((estoqueAnterior + qty).toFixed(3));
      } else if (input.tipo === 'out') {
        estoqueNovo = Math.max(0, Number((estoqueAnterior - qty).toFixed(3)));
      } else {
        estoqueNovo = Math.max(0, Number(qty.toFixed(3)));
      }

      const now = serverTimestamp();
      tx.update(produtoRef, {
        quantidadeEstoque: estoqueNovo,
        atualizadoEm: now,
      });

      tx.set(movRef, {
        empresaId: safeEmpresaId,
        produtoId: safeProdutoId,
        produtoNome: clampText(prodData.nome, 160) || 'Produto',
        usuarioUid: uid,
        usuarioNome: clampText(input.usuarioNome, 120) || 'Operador',
        tipo: input.tipo,
        quantidade: Number(qty.toFixed(3)),
        estoqueAnterior,
        estoqueNovo,
        motivo: clampText(input.motivo, 240) || 'Ajuste de estoque',
        criadoEm: now,
      });

      return { movimentoId, estoqueAnterior, estoqueNovo };
    });

    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `movimentacoes_estoque/${movimentoId}`);
  }
}

export async function listMovimentacoesByEmpresa(
  empresaId: string,
  maxResults = 100
): Promise<MovimentacaoEstoqueDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeEmpresaId = assertValidId(empresaId, 'empresaId');
  const path = 'movimentacoes_estoque';
  try {
    const q = query(
      collection(db, path),
      where('empresaId', '==', safeEmpresaId),
      limit(Math.min(200, Math.max(1, maxResults)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MovimentacaoEstoqueDoc, 'id'>) }))
      .sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
