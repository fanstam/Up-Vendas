export type LegalPolicyId =
  | 'terms'
  | 'cookies'
  | 'cancellation'
  | 'billing'
  | 'renewal'
  | 'deletion';

export interface LegalPolicySection {
  heading: string;
  items: string[];
}

export interface LegalPolicyDocument {
  id: LegalPolicyId;
  shortLabel: string;
  title: string;
  summary: string;
  updatedAt: string;
  sections: LegalPolicySection[];
}

export const LEGAL_POLICIES: LegalPolicyDocument[] = [
  {
    id: 'terms',
    shortLabel: 'Termos de Uso',
    title: 'Termos de Uso — Up Vendas',
    summary:
      'Condições gerais de licenciamento, acesso e uso do sistema PDV e gestão comercial Up Vendas em regime SaaS.',
    updatedAt: '07/12/2026',
    sections: [
      {
        heading: '1. Objeto e Natureza do Serviço',
        items: [
          'O Up Vendas é uma plataforma web (SaaS) destinada ao controle de frente de caixa (PDV), catálogo de produtos e serviços, movimentação de estoque, clientes, crediário/fiado, fornecedores e relatórios gerenciais.',
          'Os comprovantes e cupons gerados pelo sistema possuem caráter estritamente gerencial e de controle interno ("Documento sem valor fiscal"), cabendo ao lojista a emissão de documentos fiscais exigidos pela legislação aplicável (como NFC-e, NF-e ou SAT) pelos meios oficiais pertinentes.',
        ],
      },
      {
        heading: '2. Cadastro, Credenciais e Perfis de Acesso',
        items: [
          'Cada empresa contratante possui ambiente isolado e é responsável pela guarda, sigilo e uso correto das credenciais do Proprietário e dos operadores cadastrados.',
          'É proibido compartilhar contas entre empresas distintas, tentar acessar dados de terceiros, automatizar requisições abusivas ou utilizar a plataforma para atividades ilícitas.',
        ],
      },
      {
        heading: '3. Planos, Limites e Disponibilidade',
        items: [
          'Os recursos disponíveis (limite de usuários, produtos/serviços, vendas mensais e módulos) seguem o plano contratado (Essencial, Profissional ou Master / Empresarial).',
          'O modo offline (PWA) permite registrar vendas temporariamente no navegador em caso de instabilidade de rede, sincronizando-as automaticamente ao restabelecimento da conexão.',
        ],
      },
      {
        heading: '4. Suporte e Alterações',
        items: [
          'Dúvidas comerciais e operacionais podem ser tratadas pelo canal oficial de suporte WhatsApp +55 (92) 99516-2483.',
          'Estes Termos podem ser atualizados para refletir melhorias operacionais ou exigências regulatórias, mantendo a versão vigente sempre acessível no sistema.',
        ],
      },
    ],
  },
  {
    id: 'cookies',
    shortLabel: 'Política de Cookies',
    title: 'Política de Cookies e Armazenamento Local',
    summary:
      'Transparência sobre o uso de cookies estritamente necessários e armazenamento local no navegador.',
    updatedAt: '07/12/2026',
    sections: [
      {
        heading: '1. Cookies Estritamente Necessários',
        items: [
          'O Up Vendas utiliza o cookie técnico "upvendas_session" (HttpOnly, Secure, SameSite=None, Partitioned) exclusivamente para manter sua sessão autenticada com segurança entre requisições da API.',
          'Não utilizamos cookies de publicidade, remarketing ou rastreamento comportamental de terceiros.',
        ],
      },
      {
        heading: '2. Armazenamento Local (localStorage e Cache PWA)',
        items: [
          'Para garantir funcionamento rápido e operação offline do PDV, o navegador armazena localmente: preferência de largura de bobina térmica (58mm/80mm), cache do catálogo e fila temporária de vendas offline pendentes de sincronização.',
          'Também gravamos um marcador local confirmando que você visualizou o aviso de cookies essenciais para não exibi-lo repetidamente.',
        ],
      },
      {
        heading: '3. Gerenciamento e Limpeza',
        items: [
          'Cookies essenciais são necessários para login seguro; ao clicar em "Encerrar Sessão" ou excluir a conta, o cookie de sessão é removido e o cache offline da empresa é limpo.',
        ],
      },
    ],
  },
  {
    id: 'cancellation',
    shortLabel: 'Cancelamento e Reembolso',
    title: 'Política de Cancelamento e Reembolso',
    summary:
      'Regras claras de contratação sem fidelidade, cancelamento imediato sem multa e direito de arrependimento.',
    updatedAt: '07/12/2026',
    sections: [
      {
        heading: '1. Contratação sem Fidelidade',
        items: [
          'A ativação inicial do acesso é realizada via WhatsApp para o plano escolhido, em ciclos de 30 dias e sem multa rescisória ou fidelidade mínima.',
          'Dentro do Acesso Empresa (PDV), na aba Assinatura e Planos, você pode renovar ou alterar seu plano pelo Mercado Pago quando desejar.',
        ],
      },
      {
        heading: '2. Como Cancelar a Assinatura',
        items: [
          'O proprietário ou gerente pode cancelar a assinatura a qualquer momento diretamente na aba "Assinatura e Planos → Cancelar Assinatura" ou solicitando pelo WhatsApp oficial de suporte.',
          'O cancelamento interrompe imediatamente novas cobranças e invalida faturas pendentes em aberto, sem cobrança de taxa de cancelamento.',
        ],
      },
      {
        heading: '3. Reembolso e Direito de Arrependimento',
        items: [
          'Na primeira contratação paga, o cliente tem direito ao reembolso integral em até 7 (sete) dias corridos a contar da confirmação do pagamento, conforme o Art. 49 do Código de Defesa do Consumidor.',
          'Após o prazo legal de 7 dias da primeira contratação, mensalidades de ciclos já iniciados não são reembolsadas proporcionalmente, permanecendo válidas até o término ou encerramento solicitado.',
          'Quando aprovado, o reembolso é processado pelo mesmo meio utilizado no Checkout Mercado Pago (estorno no cartão ou devolução em conta/Pix conforme regras do emissor e do Mercado Pago).',
        ],
      },
    ],
  },
  {
    id: 'billing',
    shortLabel: 'Boleto e Cartão',
    title: 'Regras de Cobrança por Boleto, Cartão e Pix',
    summary:
      'Condições de processamento, prazos de compensação e confirmação das faturas via Checkout Mercado Pago.',
    updatedAt: '07/12/2026',
    sections: [
      {
        heading: '1. Meio de Pagamento Oficial',
        items: [
          'Todas as assinaturas e renovações do Up Vendas são processadas em ambiente seguro pelo Checkout Mercado Pago, com suporte a Pix, Cartão de Crédito/Débito, Boleto Bancário e saldo em conta Mercado Pago (conforme disponibilidade no checkout).',
          'O Up Vendas não armazena números completos de cartão nem códigos de segurança (CVV) em seus servidores.',
        ],
      },
      {
        heading: '2. Regras para Cartão (Crédito ou Débito)',
        items: [
          'Pagamentos por cartão costumam ter confirmação imediata, podendo passar por análise antifraude automática da operadora ou do Mercado Pago.',
          'Apenas após o status oficial "Aprovado" (received via webhook ou botão Verificar Pagamento) o ciclo de +30 dias é liberado.',
          'Em caso de recusa pela operadora ou estorno/chargeback posterior, a fatura é marcada como recusada ou reembolsada e a assinatura pode ser suspensa para regularização.',
        ],
      },
      {
        heading: '3. Regras para Boleto Bancário',
        items: [
          'Quando escolhido no Checkout Mercado Pago, o boleto possui prazo de compensação bancária de 1 a 3 dias úteis após o pagamento.',
          'Durante a compensação, a fatura permanece como "Pendente". O acréscimo de +30 dias no vencimento ocorre automaticamente assim que o Mercado Pago confirma a liquidação.',
          'Boletos emitidos e não pagos até o vencimento são encerrados sem gerar multa automática no Up Vendas; basta gerar uma nova cobrança no painel quando desejar pagar.',
        ],
      },
      {
        heading: '4. Regras para Pix',
        items: [
          'Pagamentos via Pix dentro do Checkout Mercado Pago têm compensação em segundos e liberam a renovação de +30 dias automaticamente após confirmação.',
        ],
      },
    ],
  },
  {
    id: 'renewal',
    shortLabel: 'Renovação e Inadimplência',
    title: 'Regras de Renovação e Inadimplência',
    summary:
      'Como funciona o ciclo de 30 dias, renovações antecipadas, atraso de pagamento e reativação de acesso.',
    updatedAt: '07/12/2026',
    sections: [
      {
        heading: '1. Ciclo Mensal de 30 Dias',
        items: [
          'Cada pagamento aprovado ativa ou renova a assinatura da empresa por exatamente 30 dias corridos.',
          'Se a renovação for paga antes do vencimento atual, os novos 30 dias são somados ao vencimento futuro vigente, sem perda dos dias restantes.',
        ],
      },
      {
        heading: '2. Inadimplência (Status "Inadimplente")',
        items: [
          'Caso o ciclo expire sem renovação aprovada, ou ocorra falha/recusa na cobrança recorrente, a assinatura passa para o status "Inadimplente".',
          'Durante a inadimplência, a empresa pode ter novas operações no PDV ou módulos restritos ou suspensos pela administração até a regularização, sem exclusão imediata do histórico cadastrado.',
        ],
      },
      {
        heading: '3. Regularização e Reativação',
        items: [
          'A regularização ocorre a qualquer momento gerando uma nova cobrança pelo Checkout Mercado Pago na aba Assinatura e Planos.',
          'Assim que o pagamento for confirmado pelo Mercado Pago, o status retorna automaticamente para "Ativa" com novo vencimento de +30 dias.',
        ],
      },
    ],
  },
  {
    id: 'deletion',
    shortLabel: 'Exclusão de Dados',
    title: 'Política de Exclusão de Contas e Dados (LGPD)',
    summary:
      'Direitos de eliminação de conta, escopo dos dados removidos e prazos de retenção obrigatórios.',
    updatedAt: '07/12/2026',
    sections: [
      {
        heading: '1. Como Solicitar ou Executar a Exclusão',
        items: [
          'O proprietário da empresa pode executar a exclusão definitiva da conta e dos dados operacionais diretamente em "Configurações → Exclusão de Conta e Dados (LGPD)", mediante confirmação explícita e validação da senha atual.',
          'Alternativamente, a exclusão também pode ser solicitada ao suporte oficial (+55 92 99516-2483) ou executada pelo Painel Administrativo Master após validação de titularidade.',
        ],
      },
      {
        heading: '2. O que é Removido na Exclusão',
        items: [
          'São eliminados de forma irreversível do banco da plataforma: cadastro da empresa, contas de usuários/operadores, produtos, categorias, movimentações de estoque, clientes, fornecedores, registros de caixa, vendas, itens de venda e faturas locais.',
          'Ao concluir a exclusão pelo painel, o cookie de sessão é encerrado e os caches offline locais da loja no navegador são apagados.',
        ],
      },
      {
        heading: '3. Retenção Mínima Legal e Dados de Terceiros',
        items: [
          'Registros estritamente exigidos por obrigações legais, fiscais ou de prevenção a fraudes relacionadas a pagamentos processados permanecem protegidos sob sigilo pelo prazo legal aplicável, inclusive nos sistemas do Mercado Pago para transações já liquidadas.',
          'Caso sua empresa possua espelhamento em nuvem (Firestore) sincronizado pelo Painel Master, a solicitação de exclusão também abrange a remoção desses registros em nuvem em até 15 dias corridos após a confirmação.',
        ],
      },
    ],
  },
];

export function getLegalPolicyById(id: LegalPolicyId): LegalPolicyDocument {
  return LEGAL_POLICIES.find((p) => p.id === id) || LEGAL_POLICIES[0];
}
