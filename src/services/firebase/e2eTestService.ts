import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  OperationType,
  db,
  handleFirestoreError,
  testConnection,
} from '../../firebase';
import {
  BOOTSTRAP_MASTER_EMAIL,
  ensureMasterAdminDoc,
  resolveTenantSession,
} from './authService';
import {
  createEmpresaWithOwner,
  getEmpresaById,
  listCompanyUsersByEmpresa,
  listEmpresasMaster,
  registerCompanyUser,
} from './companiesService';
import { adjustStockAtomic, listMovimentacoesByEmpresa } from './inventoryService';
import { createProduto, getProdutoById, listProdutosByEmpresa } from './productsService';
import {
  cancelSaleAtomic,
  createSaleAtomic,
  getVendaWithItens,
  listVendasByEmpresa,
} from './salesService';

export const E2E_TEST_EMPRESA_ID = 'emp_e2e_upvendas_modelo';
export const E2E_OTHER_EMPRESA_ID = 'emp_e2e_outra_empresa_isolada';
export const E2E_TEST_OWNER_UID = 'usr_e2e_owner_modelo';
export const E2E_TEST_CASHIER_UID = 'usr_e2e_caixa_modelo';

export interface E2EStepResult {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface E2EFixtureSummary {
  projectId: string;
  databaseId: string;
  masterUid: string;
  masterEmail: string;
  adminDocPath: string;
  empresaId: string;
  ownerUid: string;
  cashierUid: string;
  produtoId: string;
  entradaMovimentoId: string;
  vendaId: string;
  estoqueInicial: number;
  estoqueAposEntrada: number;
  estoqueAposVenda: number;
  estoqueAposCancelamento: number | null;
  vendaStatus: string;
  steps: E2EStepResult[];
}

export interface E2ECleanupSummary {
  removedEmpresa: boolean;
  removedUsers: number;
  removedProducts: number;
  removedMovements: number;
  removedSales: number;
  removedSaleItems: number;
}

export async function runFirebaseE2ESeedAndFlow(user: User): Promise<E2EFixtureSummary> {
  const steps: E2EStepResult[] = [];

  // 1. Verificar conexão com o banco nomeado
  const conn = await testConnection();
  steps.push({
    id: 'connection',
    label: 'Conexão com banco Firestore nomeado',
    ok: conn.connected,
    detail: `${conn.projectId} / ${conn.databaseId} (${conn.code})`,
  });
  if (!conn.connected) {
    throw new Error(`Falha na conexão com ${conn.databaseId}: ${conn.message}`);
  }

  // 2. Validar sessão Master (e-mail + /admins/{uid})
  const email = (user.email || '').toLowerCase();
  if (!user.emailVerified || email !== BOOTSTRAP_MASTER_EMAIL) {
    throw new Error(
      `Acesso Master exigido (${BOOTSTRAP_MASTER_EMAIL}). Conta atual: ${user.email || 'desconhecida'}.`
    );
  }

  const adminDoc = await ensureMasterAdminDoc(user);
  const session = await resolveTenantSession(user);
  const empresasMaster = await listEmpresasMaster(10);

  steps.push({
    id: 'master',
    label: 'Validação Master e /admins/{uid}',
    ok: session.isMaster && adminDoc.ativo === true,
    detail: `admins/${user.uid} ativo=true · ${empresasMaster.length} empresa(s) listada(s) antes do teste`,
  });

  // 3. Limpar resíduos anteriores do conjunto de teste para evitar duplicidade
  await cleanupFirebaseE2EData();

  // 4. Criar empresa de exemplo + owner vinculado a empresaId
  const empresaId = await createEmpresaWithOwner({
    empresaId: E2E_TEST_EMPRESA_ID,
    nomeFantasia: 'Mercado Modelo Up Vendas (Teste E2E)',
    razaoSocial: 'Mercado Modelo Up Vendas E2E Ltda',
    documento: '12.345.678/0001-99',
    segmento: 'supermercado',
    corTema: '#0f766e',
    siglaLogo: 'MM',
    ownerUid: E2E_TEST_OWNER_UID,
    ownerNome: 'Proprietário Teste E2E',
    ownerEmail: 'owner.teste@upvendas.local',
    ownerTelefone: '(11) 99999-0001',
    empresaEmail: 'contato@mercadomodelo.local',
    empresaTelefone: '(11) 3333-0001',
    empresaEndereco: 'Av. Teste Integração, 100 - São Paulo/SP',
  });

  const empresaCriada = await getEmpresaById(empresaId);
  if (!empresaCriada || empresaCriada.empresaId !== E2E_TEST_EMPRESA_ID) {
    throw new Error('Empresa de teste não foi localizada após criação.');
  }

  steps.push({
    id: 'company',
    label: 'Empresa de exemplo e proprietário criados',
    ok: true,
    detail: `empresas/${empresaId} · owner usuarios/${E2E_TEST_OWNER_UID}`,
  });

  // 5. Registrar segundo usuário vinculado ao mesmo empresaId
  await registerCompanyUser({
    uid: E2E_TEST_CASHIER_UID,
    empresaId,
    nome: 'Operador Caixa Teste E2E',
    perfil: 'cashier',
    email: 'caixa.teste@upvendas.local',
    telefone: '(11) 99999-0002',
  });

  const companyUsers = await listCompanyUsersByEmpresa(empresaId, 20);
  const allMatchTenant = companyUsers.length >= 2 && companyUsers.every((u) => u.empresaId === empresaId);
  if (!allMatchTenant) {
    throw new Error('Falha ao validar usuários vinculados ao empresaId.');
  }

  steps.push({
    id: 'users',
    label: 'Usuários vinculados ao empresaId',
    ok: true,
    detail: `${companyUsers.length} usuários em ${empresaId} (${E2E_TEST_OWNER_UID}, ${E2E_TEST_CASHIER_UID})`,
  });

  // 6. Criar produto de exemplo com estoque inicial = 10
  const estoqueInicial = 10;
  const produtoId = await createProduto(empresaId, {
    nome: 'Café Torrado Up 500g (E2E)',
    sku: 'CAF-E2E-500',
    codigoBarras: '7898000005001',
    tipoItem: 'product',
    categoria: 'Mercearia',
    unidade: 'UN',
    precoCusto: 11.5,
    precoVenda: 18.9,
    quantidadeEstoque: estoqueInicial,
    estoqueMinimo: 5,
    ativo: true,
  });

  const produtoCriado = await getProdutoById(produtoId);
  if (!produtoCriado || produtoCriado.quantidadeEstoque !== estoqueInicial) {
    throw new Error('Produto de exemplo não persistiu com o estoque inicial esperado.');
  }

  steps.push({
    id: 'product',
    label: 'Produto de exemplo criado',
    ok: true,
    detail: `produtos/${produtoId} · estoque inicial ${estoqueInicial} UN · R$ 18,90`,
  });

  // 7. Movimentação de estoque (+15 => 25)
  const movEntrada = await adjustStockAtomic({
    empresaId,
    produtoId,
    usuarioNome: user.displayName || 'Master E2E',
    tipo: 'in',
    quantidade: 15,
    motivo: 'Reposição inicial de teste E2E',
  });

  if (movEntrada.estoqueAnterior !== 10 || movEntrada.estoqueNovo !== 25) {
    throw new Error(`Saldo inesperado após entrada: ${movEntrada.estoqueAnterior} -> ${movEntrada.estoqueNovo}`);
  }

  steps.push({
    id: 'stock_in',
    label: 'Movimentação de estoque atômica (entrada +15)',
    ok: true,
    detail: `movimentacoes_estoque/${movEntrada.movimentoId} · saldo 10 -> 25`,
  });

  // 8. Venda com baixa atômica (3 unidades => estoque 22)
  const vendaId = await createSaleAtomic({
    empresaId,
    numeroVenda: 9001,
    usuarioNome: user.displayName || 'Master E2E',
    clienteNome: 'Cliente Balcão E2E',
    desconto: 0,
    formaPagamento: 'PIX',
    observacoes: 'Venda de validação ponta a ponta',
    itens: [{ produtoId, quantidade: 3 }],
  });

  const produtoAposVenda = await getProdutoById(produtoId);
  const vendaDetalhe = await getVendaWithItens(vendaId);
  const movsAposVenda = await listMovimentacoesByEmpresa(empresaId, 20);
  const temMovVenda = movsAposVenda.some((m) => m.tipo === 'sale' && m.produtoId === produtoId && m.estoqueNovo === 22);

  if (!produtoAposVenda || produtoAposVenda.quantidadeEstoque !== 22) {
    throw new Error(`Baixa atômica incorreta: esperado 22, obtido ${produtoAposVenda?.quantidadeEstoque}`);
  }
  if (!vendaDetalhe || vendaDetalhe.venda.status !== 'completed' || vendaDetalhe.itens.length !== 1) {
    throw new Error('Documento da venda ou subcoleção /itens não foi salvo corretamente.');
  }
  if (!temMovVenda) {
    throw new Error('Registro de saída "sale" não localizado em movimentacoes_estoque.');
  }

  steps.push({
    id: 'sale_atomic',
    label: 'Venda com baixa atômica no estoque',
    ok: true,
    detail: `vendas/${vendaId} (R$ ${vendaDetalhe.venda.total.toFixed(2)}) · 1 item · estoque 25 -> 22`,
  });

  // 9. Validação de isolamento por empresaId (consultas e bloqueio cross-tenant)
  const [otherProducts, otherMovs, otherSales, otherUsers] = await Promise.all([
    listProdutosByEmpresa(E2E_OTHER_EMPRESA_ID, 20),
    listMovimentacoesByEmpresa(E2E_OTHER_EMPRESA_ID, 20),
    listVendasByEmpresa(E2E_OTHER_EMPRESA_ID, 20),
    listCompanyUsersByEmpresa(E2E_OTHER_EMPRESA_ID, 20),
  ]);

  const zeroCrossLeaks =
    otherProducts.length === 0 &&
    otherMovs.length === 0 &&
    otherSales.length === 0 &&
    otherUsers.length === 0;

  let crossTenantRejected = false;
  try {
    await adjustStockAtomic({
      empresaId: E2E_OTHER_EMPRESA_ID,
      produtoId,
      usuarioNome: 'Tentativa Cruzada',
      tipo: 'out',
      quantidade: 1,
      motivo: 'Teste isolamento',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    crossTenantRejected = msg.includes('outra empresa');
  }

  if (!zeroCrossLeaks || !crossTenantRejected) {
    throw new Error('Falha na verificação de isolamento por empresaId.');
  }

  steps.push({
    id: 'isolation',
    label: 'Isolamento por empresaId validado',
    ok: true,
    detail: `Consultas em ${E2E_OTHER_EMPRESA_ID} retornaram 0 docs · mutação cross-tenant bloqueada`,
  });

  return {
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID,
    masterUid: user.uid,
    masterEmail: email,
    adminDocPath: `admins/${user.uid}`,
    empresaId,
    ownerUid: E2E_TEST_OWNER_UID,
    cashierUid: E2E_TEST_CASHIER_UID,
    produtoId,
    entradaMovimentoId: movEntrada.movimentoId,
    vendaId,
    estoqueInicial,
    estoqueAposEntrada: movEntrada.estoqueNovo,
    estoqueAposVenda: produtoAposVenda.quantidadeEstoque,
    estoqueAposCancelamento: null,
    vendaStatus: vendaDetalhe.venda.status,
    steps,
  };
}

export async function runFirebaseSaleCancellationCheck(
  summary: E2EFixtureSummary,
  operatorName: string
): Promise<E2EFixtureSummary> {
  await cancelSaleAtomic(summary.vendaId, operatorName);

  const vendaAtual = await getVendaWithItens(summary.vendaId);
  const produtoAtual = await getProdutoById(summary.produtoId);
  const movs = await listMovimentacoesByEmpresa(summary.empresaId, 30);
  const movEstorno = movs.find(
    (m) => m.tipo === 'cancel' && m.produtoId === summary.produtoId && m.estoqueNovo === 25
  );

  if (!vendaAtual || vendaAtual.venda.status !== 'cancelled') {
    throw new Error('Status da venda não foi atualizado para cancelled.');
  }
  if (!produtoAtual || produtoAtual.quantidadeEstoque !== 25) {
    throw new Error(`Estorno de estoque incorreto: esperado 25, obtido ${produtoAtual?.quantidadeEstoque}`);
  }
  if (!movEstorno) {
    throw new Error('Movimentação "cancel" não foi gravada no ledger.');
  }

  let duplicateBlocked = false;
  try {
    await cancelSaleAtomic(summary.vendaId, operatorName);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    duplicateBlocked = msg.includes('já foi cancelada');
  }

  const nextSteps: E2EStepResult[] = [
    ...summary.steps.filter((s) => s.id !== 'cancel_sale'),
    {
      id: 'cancel_sale',
      label: 'Cancelamento atômico e estorno de estoque',
      ok: duplicateBlocked,
      detail: `vendas/${summary.vendaId} status=cancelled · estoque 22 -> ${produtoAtual.quantidadeEstoque} · duplo cancelamento bloqueado`,
    },
  ];

  return {
    ...summary,
    vendaStatus: vendaAtual.venda.status,
    estoqueAposCancelamento: produtoAtual.quantidadeEstoque,
    steps: nextSteps,
  };
}

export async function cleanupFirebaseE2EData(empresaId = E2E_TEST_EMPRESA_ID): Promise<E2ECleanupSummary> {
  const result: E2ECleanupSummary = {
    removedEmpresa: false,
    removedUsers: 0,
    removedProducts: 0,
    removedMovements: 0,
    removedSales: 0,
    removedSaleItems: 0,
  };

  // 1. Delete sales & line items for test empresaId
  try {
    const salesSnap = await getDocs(
      query(collection(db, 'vendas'), where('empresaId', '==', empresaId), limit(100))
    );
    for (const saleDoc of salesSnap.docs) {
      const itemsSnap = await getDocs(
        query(collection(db, 'vendas', saleDoc.id, 'itens'), limit(100))
      );
      for (const itemDoc of itemsSnap.docs) {
        await deleteDoc(doc(db, 'vendas', saleDoc.id, 'itens', itemDoc.id));
        result.removedSaleItems += 1;
      }
      await deleteDoc(doc(db, 'vendas', saleDoc.id));
      result.removedSales += 1;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `vendas (${empresaId})`);
  }

  // 2. Delete stock movements
  try {
    const movsSnap = await getDocs(
      query(collection(db, 'movimentacoes_estoque'), where('empresaId', '==', empresaId), limit(200))
    );
    for (const movDoc of movsSnap.docs) {
      await deleteDoc(doc(db, 'movimentacoes_estoque', movDoc.id));
      result.removedMovements += 1;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `movimentacoes_estoque (${empresaId})`);
  }

  // 3. Delete products
  try {
    const prodsSnap = await getDocs(
      query(collection(db, 'produtos'), where('empresaId', '==', empresaId), limit(200))
    );
    for (const prodDoc of prodsSnap.docs) {
      await deleteDoc(doc(db, 'produtos', prodDoc.id));
      result.removedProducts += 1;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `produtos (${empresaId})`);
  }

  // 4. Delete test company users and their private subcollection docs
  try {
    const usersSnap = await getDocs(
      query(collection(db, 'usuarios'), where('empresaId', '==', empresaId), limit(100))
    );
    for (const userDoc of usersSnap.docs) {
      const privSnap = await getDocs(query(collection(db, 'usuarios', userDoc.id, 'privado'), limit(20)));
      for (const pDoc of privSnap.docs) {
        await deleteDoc(doc(db, 'usuarios', userDoc.id, 'privado', pDoc.id));
      }
      await deleteDoc(doc(db, 'usuarios', userDoc.id));
      result.removedUsers += 1;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `usuarios (${empresaId})`);
  }

  // 5. Delete company private/faturas docs and company document
  try {
    const compPrivSnap = await getDocs(query(collection(db, 'empresas', empresaId, 'privado'), limit(20)));
    for (const privDoc of compPrivSnap.docs) {
      await deleteDoc(doc(db, 'empresas', empresaId, 'privado', privDoc.id));
    }
    const compFaturasSnap = await getDocs(query(collection(db, 'empresas', empresaId, 'faturas'), limit(50)));
    for (const fatDoc of compFaturasSnap.docs) {
      await deleteDoc(doc(db, 'empresas', empresaId, 'faturas', fatDoc.id));
    }
    const compSnap = await getDoc(doc(db, 'empresas', empresaId));
    if (compSnap.exists()) {
      await deleteDoc(doc(db, 'empresas', empresaId));
      result.removedEmpresa = true;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `empresas/${empresaId}`);
  }

  return result;
}
