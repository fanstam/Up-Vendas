import type { Timestamp } from 'firebase/firestore';
import type {
  BusinessSegment,
  CompanyStatus,
  FeatureFlags,
  SubscriptionStatus,
  UserPermissions,
  UserRole,
} from '../../types/pos';

export interface MasterAdminDoc {
  uid: string;
  email: string;
  nome: string;
  ativo: boolean;
  criadoEm: Timestamp;
}

export interface EmpresaDoc {
  empresaId: string;
  nomeFantasia: string;
  razaoSocial: string;
  documento: string;
  segmento: BusinessSegment;
  status: CompanyStatus;
  planoId: string;
  statusAssinatura: SubscriptionStatus;
  assinaturaAtualAte: Timestamp;
  maxUsuarios: number;
  maxProdutos: number;
  corTema: string;
  siglaLogo: string;
  ownerUid: string;
  recursos: FeatureFlags;
  formasPagamento: string[];
  ultimoAcessoEm: Timestamp;
  criadoEm: Timestamp;
  atualizadoEm: Timestamp;
}

export interface PlanoDoc {
  planoId: string;
  nome: string;
  slug: string;
  precoMensal: number;
  maxUsuarios: number;
  maxProdutos: number;
  maxVendasMensais: number;
  recursosPadrao: FeatureFlags;
  descricao: string;
  ativo: boolean;
  atualizadoEm: Timestamp;
}

export interface FaturaEmpresaDoc {
  faturaId: string;
  empresaId: string;
  planoId: string;
  planoNome: string;
  valor: number;
  metodoPagamento: 'pix' | 'checkout' | 'recurring';
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'refunded';
  mpPaymentId: string;
  mpExternalReference: string;
  periodoInicio: string;
  periodoFim: string;
  criadoEm: Timestamp;
  atualizadoEm: Timestamp;
}

export interface EmpresaPrivadoDoc {
  empresaId: string;
  email: string;
  telefone: string;
  endereco: string;
  atualizadoEm: Timestamp;
}

export interface UsuarioEmpresaDoc {
  uid: string;
  empresaId: string;
  nome: string;
  perfil: UserRole;
  ativo: boolean;
  permissoes: UserPermissions;
  ultimoLoginEm: Timestamp;
  criadoEm: Timestamp;
  atualizadoEm: Timestamp;
}

export interface UsuarioPrivadoDoc {
  uid: string;
  empresaId: string;
  email: string;
  telefone: string;
  atualizadoEm: Timestamp;
}

export interface ProdutoDoc {
  id: string;
  empresaId: string;
  nome: string;
  sku: string;
  codigoBarras: string;
  tipoItem: 'product' | 'service';
  categoria: string;
  unidade: string;
  precoCusto: number;
  precoVenda: number;
  quantidadeEstoque: number;
  estoqueMinimo: number;
  ativo: boolean;
  criadoPorUid: string;
  criadoEm: Timestamp;
  atualizadoEm: Timestamp;
}

export type StockMovementTipo = 'in' | 'out' | 'adjustment' | 'sale' | 'cancel';

export interface MovimentacaoEstoqueDoc {
  id: string;
  empresaId: string;
  produtoId: string;
  produtoNome: string;
  usuarioUid: string;
  usuarioNome: string;
  tipo: StockMovementTipo;
  quantidade: number;
  estoqueAnterior: number;
  estoqueNovo: number;
  motivo: string;
  criadoEm: Timestamp;
}

export interface PagamentoMistoDoc {
  metodo: string;
  valor: number;
}

export type VendaStatus = 'open' | 'completed' | 'cancelled';

export interface VendaDoc {
  id: string;
  empresaId: string;
  numeroVenda: number;
  usuarioUid: string;
  usuarioNome: string;
  clienteNome: string;
  subtotal: number;
  desconto: number;
  total: number;
  formaPagamento: string;
  pagamentosMistos: PagamentoMistoDoc[];
  status: VendaStatus;
  observacoes: string;
  quantidadeItens: number;
  criadoEm: Timestamp;
  atualizadoEm: Timestamp;
}

export interface ItemVendaDoc {
  id: string;
  empresaId: string;
  vendaId: string;
  produtoId: string;
  produtoNome: string;
  unidade: string;
  quantidade: number;
  precoUnitario: number;
  precoTotal: number;
  criadoEm: Timestamp;
}

export interface TenantSession {
  uid: string;
  email: string;
  emailVerified: boolean;
  isMaster: boolean;
  usuario: UsuarioEmpresaDoc | null;
  empresa: EmpresaDoc | null;
}
