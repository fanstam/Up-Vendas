import {
  collection,
  doc,
  getDoc,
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
import type { ItemVendaDoc, PagamentoMistoDoc, ProdutoDoc, VendaDoc } from './types';

export interface CreateVendaItemInput {
  produtoId: string;
  quantidade: number;
  precoUnitario?: number;
}

export interface CreateVendaInput {
  empresaId: string;
  numeroVenda: number;
  usuarioNome: string;
  clienteNome?: string;
  desconto?: number;
  formaPagamento: string;
  pagamentosMistos?: PagamentoMistoDoc[];
  observacoes?: string;
  itens: CreateVendaItemInput[];
}

export async function createSaleAtomic(input: CreateVendaInput): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Usuário não autenticado.');
  }
  const safeEmpresaId = assertValidId(input.empresaId, 'empresaId');
  if (!Array.isArray(input.itens) || input.itens.length === 0) {
    throw new Error('Adicione ao menos um item à venda.');
  }

  const vendaId = generateFirestoreId('vnd');
  const vendaRef = doc(db, 'vendas', vendaId);

  try {
    await runTransaction(db, async (tx) => {
      const resolvedItems: Array<{
        itemId: string;
        produtoId: string;
        produtoNome: string;
        unidade: string;
        quantidade: number;
        precoUnitario: number;
        precoTotal: number;
        isProduct: boolean;
        estoqueAnterior: number;
        estoqueNovo: number;
      }> = [];

      const productCache = new Map<string, Omit<ProdutoDoc, 'id'>>();
      const runningStock = new Map<string, number>();
      let subtotal = 0;

      // Phase 1: Execute all reads first
      for (const rawItem of input.itens) {
        const safeProdId = assertValidId(rawItem.produtoId, 'produtoId');
        const qty = Number(rawItem.quantidade);
        if (Number.isNaN(qty) || qty <= 0) {
          throw new Error('Quantidade inválida no item da venda.');
        }

        let prod = productCache.get(safeProdId);
        if (!prod) {
          const prodSnap = await tx.get(doc(db, 'produtos', safeProdId));
          if (!prodSnap.exists()) {
            throw new Error(`Produto ${safeProdId} não encontrado.`);
          }
          prod = prodSnap.data() as Omit<ProdutoDoc, 'id'>;
          if (prod.empresaId !== safeEmpresaId) {
            throw new Error('Acesso negado: item pertence a outra empresa.');
          }
          productCache.set(safeProdId, prod);
          runningStock.set(safeProdId, Number(prod.quantidadeEstoque || 0));
        }

        const unitPrice =
          rawItem.precoUnitario !== undefined ? Math.max(0, Number(rawItem.precoUnitario)) : Number(prod.precoVenda || 0);
        const totalPrice = Number((unitPrice * qty).toFixed(2));
        subtotal = Number((subtotal + totalPrice).toFixed(2));

        const estoqueAnterior = runningStock.get(safeProdId) ?? Number(prod.quantidadeEstoque || 0);
        const isProduct = prod.tipoItem === 'product';
        if (isProduct && estoqueAnterior < qty) {
          throw new Error(`Estoque insuficiente para ${prod.nome}. Disponível: ${estoqueAnterior}.`);
        }
        const estoqueNovo = isProduct ? Number((estoqueAnterior - qty).toFixed(3)) : estoqueAnterior;
        runningStock.set(safeProdId, estoqueNovo);

        resolvedItems.push({
          itemId: generateFirestoreId('itv'),
          produtoId: safeProdId,
          produtoNome: clampText(prod.nome, 160) || 'Item',
          unidade: clampText(prod.unidade, 16) || 'UN',
          quantidade: Number(qty.toFixed(3)),
          precoUnitario: unitPrice,
          precoTotal: totalPrice,
          isProduct,
          estoqueAnterior,
          estoqueNovo,
        });
      }

      const desconto = Math.min(subtotal, Math.max(0, Number(input.desconto || 0)));
      const total = Number((subtotal - desconto).toFixed(2));
      const pagamentosMistos = (Array.isArray(input.pagamentosMistos) ? input.pagamentosMistos : [])
        .map((p) => ({
          metodo: clampText(p.metodo, 60) || 'Dinheiro',
          valor: Math.max(0, Number(Number(p.valor || 0).toFixed(2))),
        }))
        .filter((p) => p.valor > 0)
        .slice(0, 8);

      const now = serverTimestamp();

      // Phase 2: Execute all writes
      tx.set(vendaRef, {
        empresaId: safeEmpresaId,
        numeroVenda: Math.max(1, Math.round(Number(input.numeroVenda || 1))),
        usuarioUid: uid,
        usuarioNome: clampText(input.usuarioNome, 120) || 'Operador',
        clienteNome: clampText(input.clienteNome, 120),
        subtotal,
        desconto,
        total,
        formaPagamento: clampText(input.formaPagamento, 60) || 'Dinheiro',
        pagamentosMistos,
        status: 'completed',
        observacoes: clampText(input.observacoes, 300),
        quantidadeItens: resolvedItems.length,
        criadoEm: now,
        atualizadoEm: now,
      });

      for (const item of resolvedItems) {
        tx.set(doc(db, 'vendas', vendaId, 'itens', item.itemId), {
          empresaId: safeEmpresaId,
          vendaId,
          produtoId: item.produtoId,
          produtoNome: item.produtoNome,
          unidade: item.unidade,
          quantidade: item.quantidade,
          precoUnitario: item.precoUnitario,
          precoTotal: item.precoTotal,
          criadoEm: now,
        });

        if (item.isProduct) {
          const movId = generateFirestoreId('mov');
          tx.set(doc(db, 'movimentacoes_estoque', movId), {
            empresaId: safeEmpresaId,
            produtoId: item.produtoId,
            produtoNome: item.produtoNome,
            usuarioUid: uid,
            usuarioNome: clampText(input.usuarioNome, 120) || 'Operador',
            tipo: 'sale',
            quantidade: item.quantidade,
            estoqueAnterior: item.estoqueAnterior,
            estoqueNovo: item.estoqueNovo,
            motivo: `Venda #${input.numeroVenda}`,
            criadoEm: now,
          });
        }
      }

      for (const [prodId, prod] of productCache.entries()) {
        if (prod.tipoItem === 'product') {
          tx.update(doc(db, 'produtos', prodId), {
            quantidadeEstoque: runningStock.get(prodId) ?? prod.quantidadeEstoque,
            atualizadoEm: now,
          });
        }
      }
    });

    return vendaId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `vendas/${vendaId}`);
  }
}

export async function cancelSaleAtomic(vendaId: string, usuarioNome: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Usuário não autenticado.');
  }
  const safeVendaId = assertValidId(vendaId, 'vendaId');
  const vendaRef = doc(db, 'vendas', safeVendaId);

  try {
    const initialVendaSnap = await getDoc(vendaRef);
    if (!initialVendaSnap.exists()) {
      throw new Error('Venda não encontrada.');
    }
    const initialVendaData = initialVendaSnap.data() as Omit<VendaDoc, 'id'>;
    if (initialVendaData.status === 'cancelled') {
      throw new Error('Esta venda já foi cancelada.');
    }

    const itemsSnap = await getDocs(
      query(
        collection(db, 'vendas', safeVendaId, 'itens'),
        where('empresaId', '==', initialVendaData.empresaId),
        limit(100)
      )
    );
    const items = itemsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ItemVendaDoc, 'id'>) }));

    await runTransaction(db, async (tx) => {
      // Phase 1: All reads MUST happen before any write in Firestore transactions
      const vendaSnap = await tx.get(vendaRef);
      if (!vendaSnap.exists()) {
        throw new Error('Venda não encontrada.');
      }
      const vendaData = vendaSnap.data() as Omit<VendaDoc, 'id'>;
      if (vendaData.status === 'cancelled') {
        throw new Error('Esta venda já foi cancelada.');
      }

      const productStockMap = new Map<string, number>();
      const productTypeMap = new Map<string, 'product' | 'service'>();

      for (const item of items) {
        if (!item.produtoId || productStockMap.has(item.produtoId)) continue;
        const prodSnap = await tx.get(doc(db, 'produtos', item.produtoId));
        if (!prodSnap.exists()) continue;
        const prodData = prodSnap.data() as Omit<ProdutoDoc, 'id'>;
        productTypeMap.set(item.produtoId, prodData.tipoItem);
        productStockMap.set(item.produtoId, Number(prodData.quantidadeEstoque || 0));
      }

      // Phase 2: All writes after all reads
      const now = serverTimestamp();
      tx.update(vendaRef, {
        status: 'cancelled',
        atualizadoEm: now,
      });

      for (const item of items) {
        if (!item.produtoId) continue;
        if (productTypeMap.get(item.produtoId) !== 'product') continue;

        const estoqueAnterior = productStockMap.get(item.produtoId) ?? 0;
        const estoqueNovo = Number((estoqueAnterior + Number(item.quantidade || 0)).toFixed(3));
        productStockMap.set(item.produtoId, estoqueNovo);

        const movId = generateFirestoreId('mov');
        tx.set(doc(db, 'movimentacoes_estoque', movId), {
          empresaId: vendaData.empresaId,
          produtoId: item.produtoId,
          produtoNome: item.produtoNome,
          usuarioUid: uid,
          usuarioNome: clampText(usuarioNome, 120) || 'Gerente',
          tipo: 'cancel',
          quantidade: Number(item.quantidade || 0),
          estoqueAnterior,
          estoqueNovo,
          motivo: `Estorno cancelamento Venda #${vendaData.numeroVenda}`,
          criadoEm: now,
        });
      }

      for (const [prodId, newStock] of productStockMap.entries()) {
        if (productTypeMap.get(prodId) === 'product') {
          tx.update(doc(db, 'produtos', prodId), {
            quantidadeEstoque: newStock,
            atualizadoEm: now,
          });
        }
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vendas/${safeVendaId}`);
  }
}

export async function listVendasByEmpresa(empresaId: string, maxResults = 50): Promise<VendaDoc[]> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeEmpresaId = assertValidId(empresaId, 'empresaId');
  const path = 'vendas';
  try {
    const q = query(
      collection(db, path),
      where('empresaId', '==', safeEmpresaId),
      limit(Math.min(100, Math.max(1, maxResults)))
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<VendaDoc, 'id'>) }))
      .sort((a, b) => (b.criadoEm?.toMillis?.() || 0) - (a.criadoEm?.toMillis?.() || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getVendaWithItens(
  vendaId: string
): Promise<{ venda: VendaDoc; itens: ItemVendaDoc[] } | null> {
  if (!auth.currentUser) {
    throw new Error('Usuário não autenticado.');
  }
  const safeVendaId = assertValidId(vendaId, 'vendaId');
  const path = `vendas/${safeVendaId}`;
  try {
    const vendaSnap = await getDoc(doc(db, 'vendas', safeVendaId));
    if (!vendaSnap.exists()) return null;

    const vendaData = vendaSnap.data() as Omit<VendaDoc, 'id'>;
    const itensSnap = await getDocs(
      query(
        collection(db, 'vendas', safeVendaId, 'itens'),
        where('empresaId', '==', vendaData.empresaId),
        limit(100)
      )
    );
    return {
      venda: { id: vendaSnap.id, ...vendaData },
      itens: itensSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ItemVendaDoc, 'id'>) })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
