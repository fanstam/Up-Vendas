import {
  type BusinessSegment,
  DEFAULT_SIDEBAR_ORDER,
  SEGMENT_LABELS,
} from '../../src/types/pos.js';
import { generateReadablePassword, hashPassword } from '../auth.js';
import {
  FULL_PERMISSIONS,
  db,
  defaultNicheForSegment,
  ensureCompanyInternalNotesColumn,
  ensureCompanyLogoColumn,
  ensureCompanyResellerColumn,
  ensureResellerCreditsSchema,
  mapPlanRow,
} from '../db.js';

export const SAMPLE_COMPANY_PREFIX = 'comp_sample_';
export const SAMPLE_NAME_PREFIX = '[Exemplo]';
export const SAMPLE_NOTE_MARKER = '[SEED_EXEMPLO]';

interface SampleItemSpec {
  name: string;
  category: string;
  sku: string;
  barcode?: string;
  item_type?: 'product' | 'service';
  unit: string;
  cost_price: number;
  sale_price: number;
  stock_qty: number;
  min_stock?: number;
}

interface SampleCategorySpec {
  name: string;
  type: 'product' | 'service';
  color: string;
}

interface SampleSegmentCatalog {
  theme_color: string;
  categories: SampleCategorySpec[];
  items: SampleItemSpec[];
}

const SAMPLE_CATALOG_BY_SEGMENT: Record<BusinessSegment, SampleSegmentCatalog> = {
  supermercado: {
    theme_color: '#0f766e',
    categories: [
      { name: 'Mercearia', type: 'product', color: '#0f766e' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
      { name: 'Hortifruti', type: 'product', color: '#16a34a' },
      { name: 'Limpeza', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Arroz Branco Tipo 1 5kg', category: 'Mercearia', sku: 'SM001', barcode: '7896001000011', unit: 'UN', cost_price: 21.5, sale_price: 28.9, stock_qty: 48 },
      { name: 'Feijão Carioca 1kg', category: 'Mercearia', sku: 'SM002', barcode: '7896001000028', unit: 'UN', cost_price: 5.2, sale_price: 7.99, stock_qty: 60 },
      { name: 'Café Torrado e Moído 500g', category: 'Mercearia', sku: 'SM003', barcode: '7896001000035', unit: 'UN', cost_price: 13.8, sale_price: 18.9, stock_qty: 35 },
      { name: 'Refrigerante Cola 2L', category: 'Bebidas', sku: 'SM004', barcode: '7896001000042', unit: 'UN', cost_price: 6.4, sale_price: 9.5, stock_qty: 72 },
      { name: 'Banana Prata', category: 'Hortifruti', sku: 'SM005', barcode: '7896001000059', unit: 'KG', cost_price: 4.1, sale_price: 6.99, stock_qty: 28 },
      { name: 'Detergente Líquido 500ml', category: 'Limpeza', sku: 'SM006', barcode: '7896001000066', unit: 'UN', cost_price: 1.8, sale_price: 2.99, stock_qty: 90 },
    ],
  },
  mercadinho: {
    theme_color: '#0d9488',
    categories: [
      { name: 'Mercearia', type: 'product', color: '#0f766e' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
      { name: 'Frios e Laticínios', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Açúcar Cristal 1kg', category: 'Mercearia', sku: 'MC001', barcode: '7896002000018', unit: 'UN', cost_price: 3.1, sale_price: 4.89, stock_qty: 40 },
      { name: 'Macarrão Espaguete 500g', category: 'Mercearia', sku: 'MC002', barcode: '7896002000025', unit: 'UN', cost_price: 2.8, sale_price: 4.5, stock_qty: 50 },
      { name: 'Leite Integral 1L', category: 'Frios e Laticínios', sku: 'MC003', barcode: '7896002000032', unit: 'UN', cost_price: 3.9, sale_price: 5.49, stock_qty: 48 },
      { name: 'Água Mineral 500ml', category: 'Bebidas', sku: 'MC004', barcode: '7896002000049', unit: 'UN', cost_price: 0.9, sale_price: 2.5, stock_qty: 120 },
      { name: 'Suco de Laranja 1L', category: 'Bebidas', sku: 'MC005', barcode: '7896002000056', unit: 'UN', cost_price: 4.6, sale_price: 7.2, stock_qty: 30 },
    ],
  },
  hortifruti: {
    theme_color: '#16a34a',
    categories: [
      { name: 'Frutas', type: 'product', color: '#16a34a' },
      { name: 'Verduras', type: 'product', color: '#15803d' },
      { name: 'Legumes', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Maçã Gala', category: 'Frutas', sku: 'HF001', barcode: '7896003000015', unit: 'KG', cost_price: 6.2, sale_price: 9.9, stock_qty: 35 },
      { name: 'Laranja Pera', category: 'Frutas', sku: 'HF002', barcode: '7896003000022', unit: 'KG', cost_price: 2.9, sale_price: 4.99, stock_qty: 60 },
      { name: 'Alface Crespa', category: 'Verduras', sku: 'HF003', barcode: '7896003000039', unit: 'UN', cost_price: 1.8, sale_price: 3.5, stock_qty: 25 },
      { name: 'Tomate Italiano', category: 'Legumes', sku: 'HF004', barcode: '7896003000046', unit: 'KG', cost_price: 5.5, sale_price: 8.99, stock_qty: 40 },
      { name: 'Batata Inglesa', category: 'Legumes', sku: 'HF005', barcode: '7896003000053', unit: 'KG', cost_price: 3.4, sale_price: 5.99, stock_qty: 55 },
    ],
  },
  acougue: {
    theme_color: '#b91c1c',
    categories: [
      { name: 'Bovinos', type: 'product', color: '#dc2626' },
      { name: 'Suínos', type: 'product', color: '#d97706' },
      { name: 'Aves', type: 'product', color: '#ea580c' },
      { name: 'Churrasco', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Patinho Moído', category: 'Bovinos', sku: 'AC001', barcode: '7896004000012', unit: 'KG', cost_price: 28.0, sale_price: 39.9, stock_qty: 30 },
      { name: 'Contra-Filé Bovino', category: 'Bovinos', sku: 'AC002', barcode: '7896004000029', unit: 'KG', cost_price: 36.0, sale_price: 49.9, stock_qty: 25 },
      { name: 'Costela Suína', category: 'Suínos', sku: 'AC003', barcode: '7896004000036', unit: 'KG', cost_price: 18.5, sale_price: 26.9, stock_qty: 22 },
      { name: 'Filé de Peito de Frango', category: 'Aves', sku: 'AC004', barcode: '7896004000043', unit: 'KG', cost_price: 15.0, sale_price: 21.9, stock_qty: 35 },
      { name: 'Linguiça Toscana', category: 'Churrasco', sku: 'AC005', barcode: '7896004000050', unit: 'KG', cost_price: 16.5, sale_price: 24.9, stock_qty: 20 },
    ],
  },
  casa_de_carnes: {
    theme_color: '#991b1b',
    categories: [
      { name: 'Cortes Nobres', type: 'product', color: '#991b1b' },
      { name: 'Churrasco', type: 'product', color: '#d97706' },
      { name: 'Acompanhamentos', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Picanha Maturada', category: 'Cortes Nobres', sku: 'CC001', barcode: '7896005000019', unit: 'KG', cost_price: 58.0, sale_price: 79.9, stock_qty: 18 },
      { name: 'Fraldinha Especial', category: 'Cortes Nobres', sku: 'CC002', barcode: '7896005000026', unit: 'KG', cost_price: 35.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Ancho Angus', category: 'Cortes Nobres', sku: 'CC003', barcode: '7896005000033', unit: 'KG', cost_price: 62.0, sale_price: 89.9, stock_qty: 12 },
      { name: 'Pão de Alho Tradicional', category: 'Acompanhamentos', sku: 'CC004', barcode: '7896005000040', unit: 'UN', cost_price: 9.0, sale_price: 14.9, stock_qty: 30 },
      { name: 'Carvão Vegetal 5kg', category: 'Churrasco', sku: 'CC005', barcode: '7896005000057', unit: 'UN', cost_price: 16.0, sale_price: 24.9, stock_qty: 40 },
    ],
  },
  peixaria: {
    theme_color: '#0369a1',
    categories: [
      { name: 'Peixes', type: 'product', color: '#0284c7' },
      { name: 'Frutos do Mar', type: 'product', color: '#0369a1' },
      { name: 'Temperos', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Filé de Tilápia Fresco', category: 'Peixes', sku: 'PX001', barcode: '7896006000016', unit: 'KG', cost_price: 32.0, sale_price: 44.9, stock_qty: 18 },
      { name: 'Salmão em Postas', category: 'Peixes', sku: 'PX002', barcode: '7896006000023', unit: 'KG', cost_price: 72.0, sale_price: 98.0, stock_qty: 10 },
      { name: 'Camarão Limpo G', category: 'Frutos do Mar', sku: 'PX003', barcode: '7896006000030', unit: 'KG', cost_price: 64.0, sale_price: 89.9, stock_qty: 12 },
      { name: 'Azeite de Dendê 200ml', category: 'Temperos', sku: 'PX004', barcode: '7896006000047', unit: 'UN', cost_price: 8.5, sale_price: 13.9, stock_qty: 25 },
      { name: 'Tempero para Peixes 100g', category: 'Temperos', sku: 'PX005', barcode: '7896006000054', unit: 'UN', cost_price: 4.0, sale_price: 7.9, stock_qty: 40 },
    ],
  },
  padaria: {
    theme_color: '#d97706',
    categories: [
      { name: 'Pães', type: 'product', color: '#d97706' },
      { name: 'Salgados', type: 'product', color: '#ea580c' },
      { name: 'Bolos', type: 'product', color: '#db2777' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Pão Francês', category: 'Pães', sku: 'PD001', barcode: '7896007000013', unit: 'KG', cost_price: 8.0, sale_price: 15.9, stock_qty: 25 },
      { name: 'Pão de Queijo Grande', category: 'Salgados', sku: 'PD002', barcode: '7896007000020', unit: 'UN', cost_price: 1.8, sale_price: 4.5, stock_qty: 60 },
      { name: 'Coxinha de Frango', category: 'Salgados', sku: 'PD003', barcode: '7896007000037', unit: 'UN', cost_price: 2.5, sale_price: 6.5, stock_qty: 45 },
      { name: 'Bolo de Cenoura com Cobertura', category: 'Bolos', sku: 'PD004', barcode: '7896007000044', unit: 'UN', cost_price: 11.0, sale_price: 22.9, stock_qty: 12 },
      { name: 'Café Expresso 100ml', category: 'Bebidas', sku: 'PD005', barcode: '7896007000051', unit: 'UN', cost_price: 1.2, sale_price: 4.0, stock_qty: 100 },
    ],
  },
  confeitaria: {
    theme_color: '#db2777',
    categories: [
      { name: 'Bolos', type: 'product', color: '#db2777' },
      { name: 'Doces', type: 'product', color: '#d97706' },
      { name: 'Tortas', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Bolo Brigadeiro 1kg', category: 'Bolos', sku: 'CF001', barcode: '7896008000010', unit: 'UN', cost_price: 38.0, sale_price: 69.9, stock_qty: 8 },
      { name: 'Torta de Limão Fatia', category: 'Tortas', sku: 'CF002', barcode: '7896008000027', unit: 'UN', cost_price: 5.5, sale_price: 12.9, stock_qty: 20 },
      { name: 'Brigadeiro Gourmet', category: 'Doces', sku: 'CF003', barcode: '7896008000034', unit: 'UN', cost_price: 1.4, sale_price: 3.5, stock_qty: 80 },
      { name: 'Beijinho Tradicional', category: 'Doces', sku: 'CF004', barcode: '7896008000041', unit: 'UN', cost_price: 1.3, sale_price: 3.5, stock_qty: 80 },
      { name: 'Caixa Presente 6 Doces', category: 'Doces', sku: 'CF005', barcode: '7896008000058', unit: 'CX', cost_price: 10.0, sale_price: 24.0, stock_qty: 15 },
    ],
  },
  doceria: {
    theme_color: '#be185d',
    categories: [
      { name: 'Doces', type: 'product', color: '#be185d' },
      { name: 'Sobremesas', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Pudim de Leite Pote', category: 'Sobremesas', sku: 'DC001', barcode: '7896009000017', unit: 'UN', cost_price: 4.5, sale_price: 10.9, stock_qty: 25 },
      { name: 'Brownie Recheado', category: 'Doces', sku: 'DC002', barcode: '7896009000024', unit: 'UN', cost_price: 4.0, sale_price: 9.5, stock_qty: 30 },
      { name: 'Trufa de Chocolate', category: 'Doces', sku: 'DC003', barcode: '7896009000031', unit: 'UN', cost_price: 2.0, sale_price: 5.0, stock_qty: 60 },
      { name: 'Bolo no Pote Ninho', category: 'Sobremesas', sku: 'DC004', barcode: '7896009000048', unit: 'UN', cost_price: 5.0, sale_price: 12.0, stock_qty: 24 },
      { name: 'Cappuccino Gelado', category: 'Bebidas', sku: 'DC005', barcode: '7896009000055', unit: 'UN', cost_price: 3.2, sale_price: 8.5, stock_qty: 40 },
    ],
  },
  cafeteria: {
    theme_color: '#78350f',
    categories: [
      { name: 'Cafés', type: 'product', color: '#78350f' },
      { name: 'Salgados', type: 'product', color: '#d97706' },
      { name: 'Doces', type: 'product', color: '#db2777' },
    ],
    items: [
      { name: 'Expresso Duplo', category: 'Cafés', sku: 'CA001', barcode: '7896010000013', unit: 'UN', cost_price: 2.0, sale_price: 7.5, stock_qty: 100 },
      { name: 'Cappuccino Cremoso', category: 'Cafés', sku: 'CA002', barcode: '7896010000020', unit: 'UN', cost_price: 3.5, sale_price: 11.9, stock_qty: 100 },
      { name: 'Iced Latte', category: 'Cafés', sku: 'CA003', barcode: '7896010000037', unit: 'UN', cost_price: 4.0, sale_price: 13.5, stock_qty: 80 },
      { name: 'Croissant Manteiga', category: 'Salgados', sku: 'CA004', barcode: '7896010000044', unit: 'UN', cost_price: 4.2, sale_price: 10.9, stock_qty: 25 },
      { name: 'Cookie Gotas de Chocolate', category: 'Doces', sku: 'CA005', barcode: '7896010000051', unit: 'UN', cost_price: 3.0, sale_price: 8.5, stock_qty: 30 },
    ],
  },
  acaiteria: {
    theme_color: '#6d28d9',
    categories: [
      { name: 'Açaí', type: 'product', color: '#7c3aed' },
      { name: 'Adicionais', type: 'product', color: '#db2777' },
      { name: 'Sorvetes', type: 'product', color: '#0284c7' },
      { name: 'Bebidas', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Copo de Açaí 300ml', category: 'Açaí', sku: 'AT001', barcode: '7896011000010', unit: 'UN', cost_price: 6.5, sale_price: 15.9, stock_qty: 60 },
      { name: 'Copo de Açaí 500ml', category: 'Açaí', sku: 'AT002', barcode: '7896011000027', unit: 'UN', cost_price: 9.5, sale_price: 21.9, stock_qty: 50 },
      { name: 'Barca de Açaí 1L', category: 'Açaí', sku: 'AT003', barcode: '7896011000034', unit: 'UN', cost_price: 20.0, sale_price: 44.9, stock_qty: 20 },
      { name: 'Adicional Creme de Ninho', category: 'Adicionais', sku: 'AT004', barcode: '7896011000041', unit: 'UN', cost_price: 1.8, sale_price: 4.5, stock_qty: 100 },
      { name: 'Adicional Morango', category: 'Adicionais', sku: 'AT005', barcode: '7896011000058', unit: 'UN', cost_price: 1.5, sale_price: 4.0, stock_qty: 80 },
      { name: 'Água sem Gás 500ml', category: 'Bebidas', sku: 'AT006', barcode: '7896011000065', unit: 'UN', cost_price: 1.0, sale_price: 3.5, stock_qty: 90 },
    ],
  },
  sorveteria: {
    theme_color: '#0284c7',
    categories: [
      { name: 'Sorvetes', type: 'product', color: '#0284c7' },
      { name: 'Picolés', type: 'product', color: '#0f766e' },
      { name: 'Milk-shakes', type: 'product', color: '#db2777' },
    ],
    items: [
      { name: 'Sorvete Self-Service', category: 'Sorvetes', sku: 'SV001', barcode: '7896012000017', unit: 'KG', cost_price: 26.0, sale_price: 54.9, stock_qty: 20 },
      { name: 'Casquinha 2 Bolas', category: 'Sorvetes', sku: 'SV002', barcode: '7896012000024', unit: 'UN', cost_price: 4.0, sale_price: 11.9, stock_qty: 80 },
      { name: 'Picolé de Fruta', category: 'Picolés', sku: 'SV003', barcode: '7896012000031', unit: 'UN', cost_price: 1.5, sale_price: 4.5, stock_qty: 100 },
      { name: 'Picolé Cremoso Chocolate', category: 'Picolés', sku: 'SV004', barcode: '7896012000048', unit: 'UN', cost_price: 2.2, sale_price: 6.5, stock_qty: 80 },
      { name: 'Milk-shake Ovomaltine 400ml', category: 'Milk-shakes', sku: 'SV005', barcode: '7896012000055', unit: 'UN', cost_price: 6.8, sale_price: 16.9, stock_qty: 50 },
    ],
  },
  restaurante: {
    theme_color: '#ea580c',
    categories: [
      { name: 'Pratos', type: 'product', color: '#ea580c' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
      { name: 'Sobremesas', type: 'product', color: '#db2777' },
    ],
    items: [
      { name: 'Prato Feito Executivo', category: 'Pratos', sku: 'RT001', barcode: '7896013000014', unit: 'UN', cost_price: 12.0, sale_price: 26.9, stock_qty: 50 },
      { name: 'Parmegiana de Frango', category: 'Pratos', sku: 'RT002', barcode: '7896013000021', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Picanha na Chapa (2 pessoas)', category: 'Pratos', sku: 'RT003', barcode: '7896013000038', unit: 'UN', cost_price: 42.0, sale_price: 89.9, stock_qty: 20 },
      { name: 'Suco Natural 400ml', category: 'Bebidas', sku: 'RT004', barcode: '7896013000045', unit: 'UN', cost_price: 2.5, sale_price: 8.9, stock_qty: 60 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'RT005', barcode: '7896013000052', unit: 'UN', cost_price: 2.6, sale_price: 6.5, stock_qty: 80 },
      { name: 'Pudim Fatia', category: 'Sobremesas', sku: 'RT006', barcode: '7896013000069', unit: 'UN', cost_price: 3.5, sale_price: 9.9, stock_qty: 24 },
    ],
  },
  lanchonete: {
    theme_color: '#f59e0b',
    categories: [
      { name: 'Lanches', type: 'product', color: '#d97706' },
      { name: 'Porções', type: 'product', color: '#ea580c' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'X-Tudo Especial', category: 'Lanches', sku: 'LC001', barcode: '7896014000011', unit: 'UN', cost_price: 9.5, sale_price: 22.9, stock_qty: 50 },
      { name: 'X-Salada Tradicional', category: 'Lanches', sku: 'LC002', barcode: '7896014000028', unit: 'UN', cost_price: 6.5, sale_price: 15.9, stock_qty: 60 },
      { name: 'Cachorro-Quente Prensado', category: 'Lanches', sku: 'LC003', barcode: '7896014000035', unit: 'UN', cost_price: 5.0, sale_price: 13.5, stock_qty: 45 },
      { name: 'Batata Frita Média', category: 'Porções', sku: 'LC004', barcode: '7896014000042', unit: 'UN', cost_price: 4.5, sale_price: 12.9, stock_qty: 40 },
      { name: 'Guaraná Lata 350ml', category: 'Bebidas', sku: 'LC005', barcode: '7896014000059', unit: 'UN', cost_price: 2.5, sale_price: 6.0, stock_qty: 90 },
    ],
  },
  hamburgueria: {
    theme_color: '#b45309',
    categories: [
      { name: 'Artesanais', type: 'product', color: '#b45309' },
      { name: 'Combos', type: 'product', color: '#dc2626' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Smash Duplo Bacon', category: 'Artesanais', sku: 'HB001', barcode: '7896015000018', unit: 'UN', cost_price: 13.0, sale_price: 31.9, stock_qty: 40 },
      { name: 'Burger Cheddar Melt', category: 'Artesanais', sku: 'HB002', barcode: '7896015000025', unit: 'UN', cost_price: 12.0, sale_price: 28.9, stock_qty: 40 },
      { name: 'Combo Smash + Fritas + Refri', category: 'Combos', sku: 'HB003', barcode: '7896015000032', unit: 'UN', cost_price: 19.0, sale_price: 42.9, stock_qty: 30 },
      { name: 'Onion Rings 12 un.', category: 'Combos', sku: 'HB004', barcode: '7896015000049', unit: 'UN', cost_price: 7.0, sale_price: 18.9, stock_qty: 35 },
      { name: 'Milk-shake Chocolate 400ml', category: 'Bebidas', sku: 'HB005', barcode: '7896015000056', unit: 'UN', cost_price: 6.5, sale_price: 17.9, stock_qty: 30 },
    ],
  },
  pizzaria: {
    theme_color: '#dc2626',
    categories: [
      { name: 'Pizzas', type: 'product', color: '#dc2626' },
      { name: 'Bordas', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Pizza Calabresa Grande', category: 'Pizzas', sku: 'PZ001', barcode: '7896016000015', unit: 'UN', cost_price: 20.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Pizza Mussarela Grande', category: 'Pizzas', sku: 'PZ002', barcode: '7896016000022', unit: 'UN', cost_price: 19.0, sale_price: 46.9, stock_qty: 30 },
      { name: 'Pizza Portuguesa Grande', category: 'Pizzas', sku: 'PZ003', barcode: '7896016000039', unit: 'UN', cost_price: 22.0, sale_price: 54.9, stock_qty: 25 },
      { name: 'Borda Recheada Catupiry', category: 'Bordas', sku: 'PZ004', barcode: '7896016000046', unit: 'UN', cost_price: 4.0, sale_price: 10.0, stock_qty: 50 },
      { name: 'Refrigerante 2L', category: 'Bebidas', sku: 'PZ005', barcode: '7896016000053', unit: 'UN', cost_price: 6.5, sale_price: 12.0, stock_qty: 60 },
    ],
  },
  marmitaria: {
    theme_color: '#ca8a04',
    categories: [
      { name: 'Marmitas', type: 'product', color: '#ca8a04' },
      { name: 'Adicionais', type: 'product', color: '#ea580c' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Marmita Pequena (P)', category: 'Marmitas', sku: 'MM001', barcode: '7896017000012', unit: 'UN', cost_price: 7.5, sale_price: 16.0, stock_qty: 50 },
      { name: 'Marmita Média (M)', category: 'Marmitas', sku: 'MM002', barcode: '7896017000029', unit: 'UN', cost_price: 9.5, sale_price: 19.0, stock_qty: 60 },
      { name: 'Marmita Grande (G)', category: 'Marmitas', sku: 'MM003', barcode: '7896017000036', unit: 'UN', cost_price: 12.0, sale_price: 24.0, stock_qty: 40 },
      { name: 'Bife Acebolado Extra', category: 'Adicionais', sku: 'MM004', barcode: '7896017000043', unit: 'UN', cost_price: 5.0, sale_price: 10.0, stock_qty: 30 },
      { name: 'Suco em Lata 350ml', category: 'Bebidas', sku: 'MM005', barcode: '7896017000050', unit: 'UN', cost_price: 3.0, sale_price: 6.5, stock_qty: 60 },
    ],
  },
  bar: {
    theme_color: '#d97706',
    categories: [
      { name: 'Cervejas', type: 'product', color: '#d97706' },
      { name: 'Drinks', type: 'product', color: '#7c3aed' },
      { name: 'Porções', type: 'product', color: '#ea580c' },
    ],
    items: [
      { name: 'Cerveja Pilsen 600ml', category: 'Cervejas', sku: 'BR001', barcode: '7896018000019', unit: 'UN', cost_price: 6.5, sale_price: 13.0, stock_qty: 120 },
      { name: 'Cerveja Long Neck 330ml', category: 'Cervejas', sku: 'BR002', barcode: '7896018000026', unit: 'UN', cost_price: 4.5, sale_price: 10.0, stock_qty: 100 },
      { name: 'Caipirinha de Limão', category: 'Drinks', sku: 'BR003', barcode: '7896018000033', unit: 'UN', cost_price: 5.5, sale_price: 18.0, stock_qty: 60 },
      { name: 'Porção de Calabresa Acebolada', category: 'Porções', sku: 'BR004', barcode: '7896018000040', unit: 'UN', cost_price: 14.0, sale_price: 34.0, stock_qty: 25 },
      { name: 'Água com Gás 500ml', category: 'Drinks', sku: 'BR005', barcode: '7896018000057', unit: 'UN', cost_price: 1.5, sale_price: 5.0, stock_qty: 80 },
    ],
  },
  adega: {
    theme_color: '#5b21b6',
    categories: [
      { name: 'Vinhos', type: 'product', color: '#7c3aed' },
      { name: 'Destilados', type: 'product', color: '#475569' },
      { name: 'Conveniência', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Vinho Tinto Seco 750ml', category: 'Vinhos', sku: 'AD001', barcode: '7896019000016', unit: 'UN', cost_price: 28.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Espumante Brut 750ml', category: 'Vinhos', sku: 'AD002', barcode: '7896019000023', unit: 'UN', cost_price: 35.0, sale_price: 62.0, stock_qty: 20 },
      { name: 'Whisky Importado 1L', category: 'Destilados', sku: 'AD003', barcode: '7896019000030', unit: 'UN', cost_price: 89.0, sale_price: 139.9, stock_qty: 15 },
      { name: 'Gin Nacional 900ml', category: 'Destilados', sku: 'AD004', barcode: '7896019000047', unit: 'UN', cost_price: 42.0, sale_price: 69.9, stock_qty: 18 },
      { name: 'Saco de Gelo 5kg', category: 'Conveniência', sku: 'AD005', barcode: '7896019000054', unit: 'UN', cost_price: 5.0, sale_price: 12.0, stock_qty: 40 },
    ],
  },
  distribuidora_bebidas: {
    theme_color: '#0369a1',
    categories: [
      { name: 'Cervejas', type: 'product', color: '#d97706' },
      { name: 'Refrigerantes', type: 'product', color: '#0284c7' },
      { name: 'Águas e Gelo', type: 'product', color: '#0d9488' },
    ],
    items: [
      { name: 'Fardo Cerveja Lata 12un', category: 'Cervejas', sku: 'DB001', barcode: '7896020000012', unit: 'CX', cost_price: 31.0, sale_price: 42.9, stock_qty: 45 },
      { name: 'Fardo Refrigerante 2L 6un', category: 'Refrigerantes', sku: 'DB002', barcode: '7896020000029', unit: 'CX', cost_price: 36.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Água Mineral Galão 20L', category: 'Águas e Gelo', sku: 'DB003', barcode: '7896020000036', unit: 'UN', cost_price: 8.5, sale_price: 16.0, stock_qty: 40 },
      { name: 'Energético Lata 473ml', category: 'Refrigerantes', sku: 'DB004', barcode: '7896020000043', unit: 'UN', cost_price: 5.2, sale_price: 9.5, stock_qty: 80 },
      { name: 'Gelo Filtrado 3kg', category: 'Águas e Gelo', sku: 'DB005', barcode: '7896020000050', unit: 'UN', cost_price: 4.0, sale_price: 9.0, stock_qty: 50 },
    ],
  },
  farmacia: {
    theme_color: '#2563eb',
    categories: [
      { name: 'Medicamentos', type: 'product', color: '#2563eb' },
      { name: 'Higiene', type: 'product', color: '#0d9488' },
      { name: 'Vitaminas', type: 'product', color: '#16a34a' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Dipirona 500mg 10cp', category: 'Medicamentos', sku: 'FM001', barcode: '7896021000019', unit: 'CX', cost_price: 3.5, sale_price: 7.9, stock_qty: 80 },
      { name: 'Paracetamol 750mg 20cp', category: 'Medicamentos', sku: 'FM002', barcode: '7896021000026', unit: 'CX', cost_price: 6.0, sale_price: 12.5, stock_qty: 60 },
      { name: 'Vitamina C 1g 10cp Efervescente', category: 'Vitaminas', sku: 'FM003', barcode: '7896021000033', unit: 'CX', cost_price: 9.5, sale_price: 19.9, stock_qty: 40 },
      { name: 'Álcool em Gel 70% 500ml', category: 'Higiene', sku: 'FM004', barcode: '7896021000040', unit: 'UN', cost_price: 6.8, sale_price: 13.9, stock_qty: 50 },
      { name: 'Aferição de Pressão', category: 'Serviços', sku: 'FM005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 10.0, stock_qty: 999 },
    ],
  },
  drogaria: {
    theme_color: '#1d4ed8',
    categories: [
      { name: 'Genéricos', type: 'product', color: '#2563eb' },
      { name: 'Perfumaria', type: 'product', color: '#db2777' },
      { name: 'Higiene', type: 'product', color: '#0d9488' },
    ],
    items: [
      { name: 'Ibuprofeno 600mg 20cp', category: 'Genéricos', sku: 'DG001', barcode: '7896022000016', unit: 'CX', cost_price: 7.2, sale_price: 15.9, stock_qty: 55 },
      { name: 'Soro Fisiológico 0,9% 500ml', category: 'Genéricos', sku: 'DG002', barcode: '7896022000023', unit: 'UN', cost_price: 4.1, sale_price: 8.9, stock_qty: 65 },
      { name: 'Protetor Solar FPS 50 120ml', category: 'Perfumaria', sku: 'DG003', barcode: '7896022000030', unit: 'UN', cost_price: 28.0, sale_price: 49.9, stock_qty: 24 },
      { name: 'Creme Dental Branqueador 90g', category: 'Higiene', sku: 'DG004', barcode: '7896022000047', unit: 'UN', cost_price: 5.5, sale_price: 11.9, stock_qty: 48 },
      { name: 'Sabonete Líquido Neutro 250ml', category: 'Higiene', sku: 'DG005', barcode: '7896022000054', unit: 'UN', cost_price: 8.0, sale_price: 16.5, stock_qty: 35 },
    ],
  },
  otica: {
    theme_color: '#0f766e',
    categories: [
      { name: 'Armações', type: 'product', color: '#0f766e' },
      { name: 'Óculos de Sol', type: 'product', color: '#d97706' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Armação Acetato Clássica', category: 'Armações', sku: 'OT001', barcode: '7896023000013', unit: 'UN', cost_price: 85.0, sale_price: 249.0, stock_qty: 16 },
      { name: 'Óculos de Sol Polarizado', category: 'Óculos de Sol', sku: 'OT002', barcode: '7896023000020', unit: 'UN', cost_price: 95.0, sale_price: 289.0, stock_qty: 14 },
      { name: 'Kit Limpa Lentes + Flanela', category: 'Armações', sku: 'OT003', barcode: '7896023000037', unit: 'UN', cost_price: 9.0, sale_price: 29.9, stock_qty: 40 },
      { name: 'Estojo Rígido com Zíper', category: 'Armações', sku: 'OT004', barcode: '7896023000044', unit: 'UN', cost_price: 12.0, sale_price: 35.0, stock_qty: 35 },
      { name: 'Ajuste e Higienização de Armação', category: 'Serviços', sku: 'OT005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 25.0, stock_qty: 999 },
    ],
  },
  suplementos: {
    theme_color: '#dc2626',
    categories: [
      { name: 'Proteínas', type: 'product', color: '#dc2626' },
      { name: 'Performance', type: 'product', color: '#0f766e' },
      { name: 'Acessórios', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Whey Protein Concentrado 900g', category: 'Proteínas', sku: 'SP001', barcode: '7896024000010', unit: 'UN', cost_price: 68.0, sale_price: 119.9, stock_qty: 28 },
      { name: 'Creatina Monohidratada 300g', category: 'Performance', sku: 'SP002', barcode: '7896024000027', unit: 'UN', cost_price: 42.0, sale_price: 79.9, stock_qty: 35 },
      { name: 'Pré-Treino Frutas Vermelhas 300g', category: 'Performance', sku: 'SP003', barcode: '7896024000034', unit: 'UN', cost_price: 48.0, sale_price: 89.9, stock_qty: 22 },
      { name: 'Barra de Proteína Chocolate', category: 'Proteínas', sku: 'SP004', barcode: '7896024000041', unit: 'UN', cost_price: 5.5, sale_price: 11.9, stock_qty: 60 },
      { name: 'Coqueteleira 700ml', category: 'Acessórios', sku: 'SP005', barcode: '7896024000058', unit: 'UN', cost_price: 10.0, sale_price: 24.9, stock_qty: 30 },
    ],
  },
  barbearia: {
    theme_color: '#1e293b',
    categories: [
      { name: 'Serviços', type: 'service', color: '#0f766e' },
      { name: 'Produtos', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Corte Masculino Degradê', category: 'Serviços', sku: 'BB001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 40.0, stock_qty: 999 },
      { name: 'Barba Completa com Toalha', category: 'Serviços', sku: 'BB002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 35.0, stock_qty: 999 },
      { name: 'Combo Corte + Barba', category: 'Serviços', sku: 'BB003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 65.0, stock_qty: 999 },
      { name: 'Pomada Modeladora Matte 120g', category: 'Produtos', sku: 'BB004', barcode: '7896025000048', unit: 'UN', cost_price: 18.0, sale_price: 39.9, stock_qty: 20 },
      { name: 'Óleo para Barba 30ml', category: 'Produtos', sku: 'BB005', barcode: '7896025000055', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 18 },
      { name: 'Cerveja Long Neck', category: 'Bebidas', sku: 'BB006', barcode: '7896025000062', unit: 'UN', cost_price: 4.5, sale_price: 10.0, stock_qty: 40 },
    ],
  },
  salao_beleza: {
    theme_color: '#db2777',
    categories: [
      { name: 'Cabelo', type: 'service', color: '#db2777' },
      { name: 'Unhas', type: 'service', color: '#7c3aed' },
      { name: 'Produtos', type: 'product', color: '#0d9488' },
    ],
    items: [
      { name: 'Corte Feminino', category: 'Cabelo', sku: 'SB001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Escova Modelada', category: 'Cabelo', sku: 'SB002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 55.0, stock_qty: 999 },
      { name: 'Hidratação Profunda', category: 'Cabelo', sku: 'SB003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 85.0, stock_qty: 999 },
      { name: 'Manicure e Pedicure', category: 'Unhas', sku: 'SB004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Máscara Capilar 500g', category: 'Produtos', sku: 'SB005', barcode: '7896026000052', unit: 'UN', cost_price: 32.0, sale_price: 69.9, stock_qty: 16 },
    ],
  },
  cosmeticos: {
    theme_color: '#e11d48',
    categories: [
      { name: 'Maquiagem', type: 'product', color: '#e11d48' },
      { name: 'Skincare', type: 'product', color: '#0d9488' },
      { name: 'Cabelos', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Base Líquida Matte 30ml', category: 'Maquiagem', sku: 'CS001', barcode: '7896027000011', unit: 'UN', cost_price: 18.0, sale_price: 39.9, stock_qty: 28 },
      { name: 'Batom Líquido Nude', category: 'Maquiagem', sku: 'CS002', barcode: '7896027000028', unit: 'UN', cost_price: 9.5, sale_price: 22.9, stock_qty: 40 },
      { name: 'Sérum Facial Vitamina C 30ml', category: 'Skincare', sku: 'CS003', barcode: '7896027000035', unit: 'UN', cost_price: 24.0, sale_price: 54.9, stock_qty: 22 },
      { name: 'Água Micelar 200ml', category: 'Skincare', sku: 'CS004', barcode: '7896027000042', unit: 'UN', cost_price: 14.0, sale_price: 29.9, stock_qty: 30 },
      { name: 'Shampoo Reconstrutor 300ml', category: 'Cabelos', sku: 'CS005', barcode: '7896027000059', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 25 },
    ],
  },
  perfumaria: {
    theme_color: '#7c3aed',
    categories: [
      { name: 'Perfumes', type: 'product', color: '#7c3aed' },
      { name: 'Corpo e Banho', type: 'product', color: '#db2777' },
      { name: 'Kits Presente', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Perfume Feminino Floral 100ml', category: 'Perfumes', sku: 'PF001', barcode: '7896028000018', unit: 'UN', cost_price: 68.0, sale_price: 139.9, stock_qty: 16 },
      { name: 'Perfume Masculino Amadeirado 100ml', category: 'Perfumes', sku: 'PF002', barcode: '7896028000025', unit: 'UN', cost_price: 72.0, sale_price: 149.9, stock_qty: 16 },
      { name: 'Body Splash Baunilha 200ml', category: 'Corpo e Banho', sku: 'PF003', barcode: '7896028000032', unit: 'UN', cost_price: 22.0, sale_price: 49.9, stock_qty: 28 },
      { name: 'Creme Hidratante Corporal 400ml', category: 'Corpo e Banho', sku: 'PF004', barcode: '7896028000049', unit: 'UN', cost_price: 24.0, sale_price: 52.9, stock_qty: 24 },
      { name: 'Kit Presente Miniaturas 3un', category: 'Kits Presente', sku: 'PF005', barcode: '7896028000056', unit: 'CX', cost_price: 45.0, sale_price: 94.9, stock_qty: 14 },
    ],
  },
  vestuario: {
    theme_color: '#db2777',
    categories: [
      { name: 'Feminino', type: 'product', color: '#db2777' },
      { name: 'Masculino', type: 'product', color: '#1d4ed8' },
      { name: 'Acessórios', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Camiseta Básica Algodão P/M/G', category: 'Masculino', sku: 'VS001', barcode: '7896029000015', unit: 'UN', cost_price: 24.0, sale_price: 59.9, stock_qty: 40 },
      { name: 'Calça Jeans Skinny', category: 'Feminino', sku: 'VS002', barcode: '7896029000022', unit: 'UN', cost_price: 58.0, sale_price: 139.9, stock_qty: 24 },
      { name: 'Vestido Midi Estampado', category: 'Feminino', sku: 'VS003', barcode: '7896029000039', unit: 'UN', cost_price: 62.0, sale_price: 149.9, stock_qty: 18 },
      { name: 'Bermuda Sarja Masculina', category: 'Masculino', sku: 'VS004', barcode: '7896029000046', unit: 'UN', cost_price: 42.0, sale_price: 99.9, stock_qty: 22 },
      { name: 'Cinto de Couro Sintético', category: 'Acessórios', sku: 'VS005', barcode: '7896029000053', unit: 'UN', cost_price: 18.0, sale_price: 44.9, stock_qty: 30 },
    ],
  },
  calcados: {
    theme_color: '#1d4ed8',
    categories: [
      { name: 'Tênis', type: 'product', color: '#1d4ed8' },
      { name: 'Sandálias', type: 'product', color: '#db2777' },
      { name: 'Infantil', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Tênis Esportivo Running 40', category: 'Tênis', sku: 'CL001', barcode: '7896030000011', unit: 'PAR', cost_price: 95.0, sale_price: 199.9, stock_qty: 16 },
      { name: 'Tênis Casual Branco 38', category: 'Tênis', sku: 'CL002', barcode: '7896030000028', unit: 'PAR', cost_price: 78.0, sale_price: 169.9, stock_qty: 18 },
      { name: 'Sandália Rasteira Dourada 37', category: 'Sandálias', sku: 'CL003', barcode: '7896030000035', unit: 'PAR', cost_price: 38.0, sale_price: 89.9, stock_qty: 22 },
      { name: 'Chinelo Conforto 41', category: 'Sandálias', sku: 'CL004', barcode: '7896030000042', unit: 'PAR', cost_price: 22.0, sale_price: 49.9, stock_qty: 35 },
      { name: 'Tênis Infantil Velcro 30', category: 'Infantil', sku: 'CL005', barcode: '7896030000059', unit: 'PAR', cost_price: 55.0, sale_price: 119.9, stock_qty: 18 },
    ],
  },
  bijuterias: {
    theme_color: '#c026d3',
    categories: [
      { name: 'Colares', type: 'product', color: '#c026d3' },
      { name: 'Brincos', type: 'product', color: '#db2777' },
      { name: 'Pulseiras', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Colar Ponto de Luz Dourado', category: 'Colares', sku: 'BJ001', barcode: '7896031000018', unit: 'UN', cost_price: 12.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Brinco Argola Média', category: 'Brincos', sku: 'BJ002', barcode: '7896031000025', unit: 'PAR', cost_price: 8.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Pulseira Elos Prateada', category: 'Pulseiras', sku: 'BJ003', barcode: '7896031000032', unit: 'UN', cost_price: 10.0, sale_price: 29.9, stock_qty: 32 },
      { name: 'Kit 3 Anéis Reguláveis', category: 'Pulseiras', sku: 'BJ004', barcode: '7896031000049', unit: 'UN', cost_price: 11.0, sale_price: 32.0, stock_qty: 28 },
      { name: 'Porta-Joias Viagem', category: 'Colares', sku: 'BJ005', barcode: '7896031000056', unit: 'UN', cost_price: 19.0, sale_price: 49.9, stock_qty: 20 },
    ],
  },
  lava_jato: {
    theme_color: '#0284c7',
    categories: [
      { name: 'Lavagens', type: 'service', color: '#0284c7' },
      { name: 'Higienização', type: 'service', color: '#0f766e' },
      { name: 'Produtos', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Lavagem Simples (Carro Passeio)', category: 'Lavagens', sku: 'LJ001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 45.0, stock_qty: 999 },
      { name: 'Lavagem Completa + Cera', category: 'Lavagens', sku: 'LJ002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Lavagem SUV / Caminhonete', category: 'Lavagens', sku: 'LJ003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 90.0, stock_qty: 999 },
      { name: 'Lavagem de Moto', category: 'Lavagens', sku: 'LJ004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 30.0, stock_qty: 999 },
      { name: 'Higienização Interna de Bancos', category: 'Higienização', sku: 'LJ005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 180.0, stock_qty: 999 },
      { name: 'Aromatizante Automotivo', category: 'Produtos', sku: 'LJ006', barcode: '7896032000060', unit: 'UN', cost_price: 6.0, sale_price: 15.0, stock_qty: 40 },
    ],
  },
  oficina_mecanica: {
    theme_color: '#334155',
    categories: [
      { name: 'Serviços Mecânicos', type: 'service', color: '#0f766e' },
      { name: 'Óleos e Filtros', type: 'product', color: '#d97706' },
      { name: 'Peças', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Troca de Óleo + Filtro (Mão de Obra)', category: 'Serviços Mecânicos', sku: 'OF001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Alinhamento e Balanceamento', category: 'Serviços Mecânicos', sku: 'OF002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Óleo Sintético 5W30 1L', category: 'Óleos e Filtros', sku: 'OF003', barcode: '7896033000036', unit: 'L', cost_price: 32.0, sale_price: 54.0, stock_qty: 48 },
      { name: 'Filtro de Óleo Universal', category: 'Óleos e Filtros', sku: 'OF004', barcode: '7896033000043', unit: 'UN', cost_price: 18.0, sale_price: 35.0, stock_qty: 30 },
      { name: 'Jogo Pastilha de Freio Dianteira', category: 'Peças', sku: 'OF005', barcode: '7896033000050', unit: 'JG', cost_price: 68.0, sale_price: 129.0, stock_qty: 14 },
    ],
  },
  autopecas: {
    theme_color: '#475569',
    categories: [
      { name: 'Peças', type: 'product', color: '#475569' },
      { name: 'Lubrificantes', type: 'product', color: '#d97706' },
      { name: 'Acessórios', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Palheta Limpador Parabrisa', category: 'Acessórios', sku: 'AP001', barcode: '7896034000019', unit: 'UN', cost_price: 22.0, sale_price: 45.0, stock_qty: 32 },
      { name: 'Lâmpada Farol H7 12V', category: 'Peças', sku: 'AP002', barcode: '7896034000026', unit: 'UN', cost_price: 14.0, sale_price: 29.9, stock_qty: 40 },
      { name: 'Fluido de Freio DOT4 500ml', category: 'Lubrificantes', sku: 'AP003', barcode: '7896034000033', unit: 'UN', cost_price: 16.0, sale_price: 32.0, stock_qty: 28 },
      { name: 'Aditivo Radiador 1L', category: 'Lubrificantes', sku: 'AP004', barcode: '7896034000040', unit: 'UN', cost_price: 18.0, sale_price: 36.0, stock_qty: 30 },
      { name: 'Jogo Tapete Borracha 4pç', category: 'Acessórios', sku: 'AP005', barcode: '7896034000057', unit: 'JG', cost_price: 48.0, sale_price: 94.9, stock_qty: 16 },
    ],
  },
  borracharia: {
    theme_color: '#1e293b',
    categories: [
      { name: 'Serviços', type: 'service', color: '#0f766e' },
      { name: 'Pneus', type: 'product', color: '#334155' },
      { name: 'Acessórios', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Conserto de Pneu (Remendo)', category: 'Serviços', sku: 'BC001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 30.0, stock_qty: 999 },
      { name: 'Montagem e Balanceamento Roda', category: 'Serviços', sku: 'BC002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 35.0, stock_qty: 999 },
      { name: 'Calibragem / Bico Novo', category: 'Serviços', sku: 'BC003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 15.0, stock_qty: 999 },
      { name: 'Pneu Aro 14 175/65', category: 'Pneus', sku: 'BC004', barcode: '7896035000047', unit: 'UN', cost_price: 210.0, sale_price: 329.0, stock_qty: 12 },
      { name: 'Spray Reparador de Pneu', category: 'Acessórios', sku: 'BC005', barcode: '7896035000054', unit: 'UN', cost_price: 20.0, sale_price: 42.0, stock_qty: 20 },
    ],
  },
  estetica_automotiva: {
    theme_color: '#0e7490',
    categories: [
      { name: 'Estética', type: 'service', color: '#0e7490' },
      { name: 'Proteção', type: 'service', color: '#7c3aed' },
      { name: 'Produtos', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Polimento Técnico', category: 'Estética', sku: 'EA001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 450.0, stock_qty: 999 },
      { name: 'Vitrificação de Pintura', category: 'Proteção', sku: 'EA002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 890.0, stock_qty: 999 },
      { name: 'Cristalização de Para-brisa', category: 'Proteção', sku: 'EA003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Lavagem Detalhada', category: 'Estética', sku: 'EA004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 140.0, stock_qty: 999 },
      { name: 'Cera Carnaúba Premium 200g', category: 'Produtos', sku: 'EA005', barcode: '7896036000051', unit: 'UN', cost_price: 38.0, sale_price: 79.9, stock_qty: 18 },
    ],
  },
  eletronicos: {
    theme_color: '#2563eb',
    categories: [
      { name: 'Áudio', type: 'product', color: '#2563eb' },
      { name: 'Acessórios', type: 'product', color: '#0f766e' },
      { name: 'Energia', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Fone Bluetooth TWS', category: 'Áudio', sku: 'EL001', barcode: '7896037000010', unit: 'UN', cost_price: 48.0, sale_price: 119.9, stock_qty: 24 },
      { name: 'Caixa de Som Portátil', category: 'Áudio', sku: 'EL002', barcode: '7896037000027', unit: 'UN', cost_price: 75.0, sale_price: 169.9, stock_qty: 15 },
      { name: 'Carregador Rápido USB-C 20W', category: 'Energia', sku: 'EL003', barcode: '7896037000034', unit: 'UN', cost_price: 24.0, sale_price: 59.9, stock_qty: 40 },
      { name: 'Cabo USB-C Reforçado 1,5m', category: 'Acessórios', sku: 'EL004', barcode: '7896037000041', unit: 'UN', cost_price: 12.0, sale_price: 34.9, stock_qty: 50 },
      { name: 'Power Bank 10.000mAh', category: 'Energia', sku: 'EL005', barcode: '7896037000058', unit: 'UN', cost_price: 58.0, sale_price: 129.9, stock_qty: 18 },
    ],
  },
  loja_celulares: {
    theme_color: '#1d4ed8',
    categories: [
      { name: 'Capinhas e Películas', type: 'product', color: '#0f766e' },
      { name: 'Acessórios', type: 'product', color: '#2563eb' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Película de Vidro 3D', category: 'Capinhas e Películas', sku: 'LCEL1', barcode: '7896038000017', unit: 'UN', cost_price: 4.5, sale_price: 25.0, stock_qty: 120 },
      { name: 'Capinha Silicone Premium', category: 'Capinhas e Películas', sku: 'LCEL2', barcode: '7896038000024', unit: 'UN', cost_price: 9.0, sale_price: 35.0, stock_qty: 80 },
      { name: 'Carregador Turbo Original', category: 'Acessórios', sku: 'LCEL3', barcode: '7896038000031', unit: 'UN', cost_price: 32.0, sale_price: 79.9, stock_qty: 30 },
      { name: 'Fone com Fio P2', category: 'Acessórios', sku: 'LCEL4', barcode: '7896038000048', unit: 'UN', cost_price: 8.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Aplicação de Película', category: 'Serviços', sku: 'LCEL5', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 10.0, stock_qty: 999 },
    ],
  },
  informatica: {
    theme_color: '#0369a1',
    categories: [
      { name: 'Periféricos', type: 'product', color: '#0369a1' },
      { name: 'Armazenamento', type: 'product', color: '#0f766e' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Mouse Sem Fio Óptico', category: 'Periféricos', sku: 'IN001', barcode: '7896039000014', unit: 'UN', cost_price: 24.0, sale_price: 54.9, stock_qty: 30 },
      { name: 'Teclado USB ABNT2', category: 'Periféricos', sku: 'IN002', barcode: '7896039000021', unit: 'UN', cost_price: 32.0, sale_price: 69.9, stock_qty: 24 },
      { name: 'SSD SATA 480GB', category: 'Armazenamento', sku: 'IN003', barcode: '7896039000038', unit: 'UN', cost_price: 145.0, sale_price: 249.0, stock_qty: 14 },
      { name: 'Pen Drive 64GB USB 3.0', category: 'Armazenamento', sku: 'IN004', barcode: '7896039000045', unit: 'UN', cost_price: 26.0, sale_price: 59.9, stock_qty: 35 },
      { name: 'Formatação e Backup', category: 'Serviços', sku: 'IN005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
    ],
  },
  assistencia_tecnica: {
    theme_color: '#7c3aed',
    categories: [
      { name: 'Manutenção', type: 'service', color: '#7c3aed' },
      { name: 'Peças', type: 'product', color: '#2563eb' },
      { name: 'Acessórios', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Troca de Tela Smartphone', category: 'Manutenção', sku: 'ATEX1', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 260.0, stock_qty: 999 },
      { name: 'Troca de Bateria Smartphone', category: 'Manutenção', sku: 'ATEX2', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 140.0, stock_qty: 999 },
      { name: 'Limpeza de Conector de Carga', category: 'Manutenção', sku: 'ATEX3', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Conector USB-C Reposição', category: 'Peças', sku: 'ATEX4', barcode: '7896040000043', unit: 'UN', cost_price: 18.0, sale_price: 45.0, stock_qty: 30 },
      { name: 'Cabo Dados Reforçado', category: 'Acessórios', sku: 'ATEX5', barcode: '7896040000050', unit: 'UN', cost_price: 10.0, sale_price: 29.9, stock_qty: 40 },
    ],
  },
  pet_shop: {
    theme_color: '#0d9488',
    categories: [
      { name: 'Rações', type: 'product', color: '#d97706' },
      { name: 'Higiene', type: 'product', color: '#0d9488' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Ração Cães Adultos 10kg', category: 'Rações', sku: 'PT001', barcode: '7896041000017', unit: 'UN', cost_price: 74.0, sale_price: 119.9, stock_qty: 20 },
      { name: 'Ração Gatos Castrados 3kg', category: 'Rações', sku: 'PT002', barcode: '7896041000024', unit: 'UN', cost_price: 46.0, sale_price: 74.9, stock_qty: 24 },
      { name: 'Areia Higiênica 4kg', category: 'Higiene', sku: 'PT003', barcode: '7896041000031', unit: 'UN', cost_price: 11.0, sale_price: 21.9, stock_qty: 40 },
      { name: 'Shampoo Pet Neutro 500ml', category: 'Higiene', sku: 'PT004', barcode: '7896041000048', unit: 'UN', cost_price: 12.0, sale_price: 26.9, stock_qty: 30 },
      { name: 'Banho e Tosa Porte Pequeno', category: 'Serviços', sku: 'PT005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 65.0, stock_qty: 999 },
    ],
  },
  agropecuaria: {
    theme_color: '#15803d',
    categories: [
      { name: 'Rações', type: 'product', color: '#d97706' },
      { name: 'Jardinagem', type: 'product', color: '#16a34a' },
      { name: 'Ferramentas', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Ração Bovina Balanceada 25kg', category: 'Rações', sku: 'AG001', barcode: '7896042000014', unit: 'UN', cost_price: 58.0, sale_price: 89.0, stock_qty: 30 },
      { name: 'Milho em Grãos 10kg', category: 'Rações', sku: 'AG002', barcode: '7896042000021', unit: 'UN', cost_price: 18.0, sale_price: 29.9, stock_qty: 45 },
      { name: 'Adubo Orgânico 5kg', category: 'Jardinagem', sku: 'AG003', barcode: '7896042000038', unit: 'UN', cost_price: 11.0, sale_price: 22.9, stock_qty: 35 },
      { name: 'Pulverizador Manual 2L', category: 'Jardinagem', sku: 'AG004', barcode: '7896042000045', unit: 'UN', cost_price: 24.0, sale_price: 49.9, stock_qty: 18 },
      { name: 'Luva de Raspa Couro', category: 'Ferramentas', sku: 'AG005', barcode: '7896042000052', unit: 'PAR', cost_price: 12.0, sale_price: 24.9, stock_qty: 30 },
    ],
  },
  material_construcao: {
    theme_color: '#ea580c',
    categories: [
      { name: 'Básicos', type: 'product', color: '#475569' },
      { name: 'Pintura', type: 'product', color: '#0284c7' },
      { name: 'Ferramentas', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Cimento CP-II 50kg', category: 'Básicos', sku: 'MTC01', barcode: '7896043000011', unit: 'SC', cost_price: 29.0, sale_price: 38.9, stock_qty: 80 },
      { name: 'Argamassa AC-II 20kg', category: 'Básicos', sku: 'MTC02', barcode: '7896043000028', unit: 'SC', cost_price: 18.0, sale_price: 27.9, stock_qty: 60 },
      { name: 'Tinta Acrílica Branca 3,6L', category: 'Pintura', sku: 'MTC03', barcode: '7896043000035', unit: 'UN', cost_price: 68.0, sale_price: 109.9, stock_qty: 24 },
      { name: 'Rolo de Lã 23cm', category: 'Pintura', sku: 'MTC04', barcode: '7896043000042', unit: 'UN', cost_price: 14.0, sale_price: 28.9, stock_qty: 35 },
      { name: 'Trena Emborrachada 5m', category: 'Ferramentas', sku: 'MTC05', barcode: '7896043000059', unit: 'UN', cost_price: 16.0, sale_price: 32.9, stock_qty: 28 },
    ],
  },
  ferragens: {
    theme_color: '#334155',
    categories: [
      { name: 'Fixação', type: 'product', color: '#475569' },
      { name: 'Ferramentas', type: 'product', color: '#d97706' },
      { name: 'Hidráulica', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Martelo Unha 27mm', category: 'Ferramentas', sku: 'FR001', barcode: '7896044000018', unit: 'UN', cost_price: 24.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Chave Phillips Média', category: 'Ferramentas', sku: 'FR002', barcode: '7896044000025', unit: 'UN', cost_price: 9.0, sale_price: 19.9, stock_qty: 35 },
      { name: 'Caixa Parafuso Bucha 6mm (50un)', category: 'Fixação', sku: 'FR003', barcode: '7896044000032', unit: 'CX', cost_price: 11.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Fita Veda Rosca 18mm', category: 'Hidráulica', sku: 'FR004', barcode: '7896044000049', unit: 'UN', cost_price: 2.8, sale_price: 6.5, stock_qty: 80 },
      { name: 'Cadeado Latão 35mm', category: 'Fixação', sku: 'FR005', barcode: '7896044000056', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 28 },
    ],
  },
  floricultura: {
    theme_color: '#16a34a',
    categories: [
      { name: 'Flores', type: 'product', color: '#db2777' },
      { name: 'Plantas', type: 'product', color: '#16a34a' },
      { name: 'Vasos', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Buquê de Rosas Vermelhas (12un)', category: 'Flores', sku: 'FL001', barcode: '7896045000015', unit: 'UN', cost_price: 45.0, sale_price: 99.0, stock_qty: 12 },
      { name: 'Orquídea Phalaenopsis', category: 'Flores', sku: 'FL002', barcode: '7896045000022', unit: 'UN', cost_price: 32.0, sale_price: 69.9, stock_qty: 16 },
      { name: 'Suculenta Mini Pote 6', category: 'Plantas', sku: 'FL003', barcode: '7896045000039', unit: 'UN', cost_price: 4.5, sale_price: 12.0, stock_qty: 40 },
      { name: 'Vaso Cerâmica Médio', category: 'Vasos', sku: 'FL004', barcode: '7896045000046', unit: 'UN', cost_price: 18.0, sale_price: 42.0, stock_qty: 20 },
      { name: 'Substrato para Flores 2kg', category: 'Plantas', sku: 'FL005', barcode: '7896045000053', unit: 'UN', cost_price: 7.5, sale_price: 16.9, stock_qty: 30 },
    ],
  },
  variedades: {
    theme_color: '#0f766e',
    categories: [
      { name: 'Utilidades', type: 'product', color: '#0f766e' },
      { name: 'Presentes', type: 'product', color: '#db2777' },
      { name: 'Papelaria', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Garrafa Térmica 1L', category: 'Utilidades', sku: 'VR001', barcode: '7896046000012', unit: 'UN', cost_price: 22.0, sale_price: 44.9, stock_qty: 24 },
      { name: 'Conjunto Potes Herméticos 3pç', category: 'Utilidades', sku: 'VR002', barcode: '7896046000029', unit: 'JG', cost_price: 14.0, sale_price: 29.9, stock_qty: 30 },
      { name: 'Caneca Porcelana Decorada', category: 'Presentes', sku: 'VR003', barcode: '7896046000036', unit: 'UN', cost_price: 9.5, sale_price: 24.9, stock_qty: 40 },
      { name: 'Pilha Alcalina AA 4un', category: 'Utilidades', sku: 'VR004', barcode: '7896046000043', unit: 'PCT', cost_price: 8.0, sale_price: 17.9, stock_qty: 50 },
      { name: 'Caderno Espiral 96 Folhas', category: 'Papelaria', sku: 'VR005', barcode: '7896046000050', unit: 'UN', cost_price: 7.2, sale_price: 15.9, stock_qty: 45 },
    ],
  },
  papelaria: {
    theme_color: '#0284c7',
    categories: [
      { name: 'Escolar', type: 'product', color: '#0284c7' },
      { name: 'Escritório', type: 'product', color: '#475569' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Caderno Universitário 10 Mat.', category: 'Escolar', sku: 'PP001', barcode: '7896047000019', unit: 'UN', cost_price: 14.0, sale_price: 28.9, stock_qty: 40 },
      { name: 'Caixa Lápis de Cor 12 cores', category: 'Escolar', sku: 'PP002', barcode: '7896047000026', unit: 'CX', cost_price: 9.5, sale_price: 21.9, stock_qty: 35 },
      { name: 'Caneta Esferográfica Azul', category: 'Escritório', sku: 'PP003', barcode: '7896047000033', unit: 'UN', cost_price: 0.9, sale_price: 2.5, stock_qty: 200 },
      { name: 'Resma Papel A4 500 Folhas', category: 'Escritório', sku: 'PP004', barcode: '7896047000040', unit: 'PCT', cost_price: 22.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Impressão Colorida A4', category: 'Serviços', sku: 'PP005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 2.0, stock_qty: 999 },
    ],
  },
  grafica: {
    theme_color: '#4338ca',
    categories: [
      { name: 'Impressões', type: 'service', color: '#0284c7' },
      { name: 'Comunicação Visual', type: 'service', color: '#4338ca' },
      { name: 'Produtos', type: 'product', color: '#db2777' },
    ],
    items: [
      { name: 'Cartão de Visita (1000un)', category: 'Impressões', sku: 'GF001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Banner Lona 90x120cm', category: 'Comunicação Visual', sku: 'GF002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 85.0, stock_qty: 999 },
      { name: 'Panfletos A5 (1000un)', category: 'Impressões', sku: 'GF003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 190.0, stock_qty: 999 },
      { name: 'Caneca Personalizada', category: 'Produtos', sku: 'GF004', barcode: '7896048000047', unit: 'UN', cost_price: 14.0, sale_price: 38.0, stock_qty: 30 },
      { name: 'Adesivo Vinil Recorte m²', category: 'Comunicação Visual', sku: 'GF005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
    ],
  },
  tabacaria: {
    theme_color: '#3f3f46',
    categories: [
      { name: 'Essências', type: 'product', color: '#d97706' },
      { name: 'Acessórios', type: 'product', color: '#475569' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Essência Menta 50g', category: 'Essências', sku: 'TB001', barcode: '7896049000013', unit: 'UN', cost_price: 8.5, sale_price: 16.0, stock_qty: 60 },
      { name: 'Carvão Coco 1kg', category: 'Acessórios', sku: 'TB002', barcode: '7896049000020', unit: 'CX', cost_price: 24.0, sale_price: 42.0, stock_qty: 30 },
      { name: 'Isqueiro Recarregável', category: 'Acessórios', sku: 'TB003', barcode: '7896049000037', unit: 'UN', cost_price: 4.0, sale_price: 10.0, stock_qty: 50 },
      { name: 'Seda Slim King Size', category: 'Acessórios', sku: 'TB004', barcode: '7896049000044', unit: 'UN', cost_price: 2.5, sale_price: 6.5, stock_qty: 100 },
      { name: 'Energético 269ml', category: 'Bebidas', sku: 'TB005', barcode: '7896049000051', unit: 'UN', cost_price: 4.8, sale_price: 9.0, stock_qty: 48 },
    ],
  },
  lavanderia: {
    theme_color: '#0891b2',
    categories: [
      { name: 'Lavagem', type: 'service', color: '#0284c7' },
      { name: 'Passadoria', type: 'service', color: '#0f766e' },
      { name: 'Especiais', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Lavagem Cesto até 10kg', category: 'Lavagem', sku: 'LV001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 55.0, stock_qty: 999 },
      { name: 'Passadoria de Camisa Social', category: 'Passadoria', sku: 'LV002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 12.0, stock_qty: 999 },
      { name: 'Lavagem de Edredom Casal', category: 'Especiais', sku: 'LV003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 48.0, stock_qty: 999 },
      { name: 'Lavagem de Terno Completo', category: 'Especiais', sku: 'LV004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 65.0, stock_qty: 999 },
      { name: 'Secagem Expressa', category: 'Lavagem', sku: 'LV005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 25.0, stock_qty: 999 },
    ],
  },
  servicos: {
    theme_color: '#0f766e',
    categories: [
      { name: 'Serviços', type: 'service', color: '#0f766e' },
      { name: 'Materiais', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Atendimento Técnico (Hora)', category: 'Serviços', sku: 'SR001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 90.0, stock_qty: 999 },
      { name: 'Visita e Orçamento', category: 'Serviços', sku: 'SR002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 50.0, stock_qty: 999 },
      { name: 'Manutenção Preventiva', category: 'Serviços', sku: 'SR003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 150.0, stock_qty: 999 },
      { name: 'Kit Material Auxiliar', category: 'Materiais', sku: 'SR004', barcode: '7896051000047', unit: 'UN', cost_price: 22.0, sale_price: 45.0, stock_qty: 25 },
      { name: 'Peça de Reposição Padrão', category: 'Materiais', sku: 'SR005', barcode: '7896051000054', unit: 'UN', cost_price: 35.0, sale_price: 75.0, stock_qty: 20 },
    ],
  },
};

export interface SampleSeedSummary {
  total_segments: number;
  created_companies: number;
  existing_companies: number;
  created_categories: number;
  created_products: number;
  sample_company_ids: string[];
}

export async function seedSampleCompaniesBySegment(): Promise<SampleSeedSummary> {
  await ensureCompanyLogoColumn();
  await ensureCompanyInternalNotesColumn();
  await ensureCompanyResellerColumn();
  await ensureResellerCreditsSchema();

  let planRow = await db.get<Record<string, unknown>>(
    'SELECT * FROM plans WHERE id = ? LIMIT 1',
    'plan_profissional'
  );
  if (!planRow) {
    planRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM plans ORDER BY active DESC, monthly_price ASC LIMIT 1'
    );
  }
  if (!planRow) {
    throw new Error('Nenhum plano encontrado no banco de dados para vincular às empresas de exemplo.');
  }
  const plan = mapPlanRow(planRow);

  const existingRows = await db.all<{ id: string }>(
    'SELECT id FROM companies WHERE id LIKE ?',
    `${SAMPLE_COMPANY_PREFIX}%`
  );
  const existingCompanyIds = new Set(existingRows.map((r) => r.id));

  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();

  const segments = Object.keys(SEGMENT_LABELS) as BusinessSegment[];

  let createdCompanies = 0;
  let existingCompanies = 0;
  let createdCategories = 0;
  let createdProducts = 0;
  const sampleCompanyIds: string[] = [];

  for (const segment of segments) {
    const label = SEGMENT_LABELS[segment];
    const catalog = SAMPLE_CATALOG_BY_SEGMENT[segment];
    const companyId = `${SAMPLE_COMPANY_PREFIX}${segment}`;
    const userId = `usr_sample_${segment}`;
    const baseUsername = `exemplo.${segment}.admin`;
    const tradeName = `${SAMPLE_NAME_PREFIX} ${label}`;
    const email = `exemplo.${segment}@upvendas.local`;
    const initials =
      label
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('') || 'EX';

    sampleCompanyIds.push(companyId);

    const alreadyExists = existingCompanyIds.has(companyId);
    if (alreadyExists) {
      existingCompanies += 1;
    }

    await db.transaction(async (tx) => {
      if (!alreadyExists) {
        let username = baseUsername;
        const usernameTaken = await tx.get<{ id: string }>(
          'SELECT id FROM users WHERE lower(username) = ?',
          username.toLowerCase()
        );
        if (usernameTaken) {
          username = `${baseUsername}.${segment.slice(0, 4)}`;
        }

        const { hash, salt } = hashPassword(generateReadablePassword(16));

        await tx.run(
          `INSERT INTO companies (
            id, name, trade_name, document, segment, email, phone, address, status, plan_id,
            subscription_status, subscription_expires_at,
            max_users, max_products, features_json, theme_color, logo_initials, logo_url,
            payment_methods_json, receipt_footer, sidebar_order_json, niche_settings_json,
            internal_notes, reseller_id, credit_plan, last_access_at, created_at
          ) VALUES (?, ?, ?, '', ?, ?, '(00) 00000-0000', 'Endereço de Exemplo · Ambiente de Testes', 'active', ?, 'active', ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, NULL, NULL, NULL, ?)`,
          companyId,
          `${tradeName} Ltda`,
          tradeName,
          segment,
          email,
          plan.id,
          expiresAtIso,
          Math.max(5, plan.max_users),
          Math.max(100, plan.max_products),
          JSON.stringify(plan.default_features),
          catalog.theme_color,
          initials,
          JSON.stringify(['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito']),
          `${tradeName} · Loja de exemplo para testes`,
          JSON.stringify(DEFAULT_SIDEBAR_ORDER),
          JSON.stringify(defaultNicheForSegment(segment)),
          `${SAMPLE_NOTE_MARKER} Empresa de exemplo do segmento "${label}" (${segment}) para testes do PDV Tradicional.`,
          nowIso
        );

        await tx.run(
          `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'owner', ?, 1, NULL, ?)`,
          userId,
          companyId,
          `Responsável (${label})`,
          username,
          hash,
          salt,
          JSON.stringify(FULL_PERMISSIONS),
          nowIso
        );

        createdCompanies += 1;
      }

      // Ensure sample categories exist (idempotent by deterministic ID or name inside company_id)
      const existingCats = await tx.all<{ id: string; name: string }>(
        'SELECT id, name FROM categories WHERE company_id = ?',
        companyId
      );
      const catIdByLowerName = new Map<string, string>();
      for (const c of existingCats) {
        catIdByLowerName.set(c.name.trim().toLowerCase(), c.id);
      }

      for (let i = 0; i < catalog.categories.length; i += 1) {
        const spec = catalog.categories[i];
        const key = spec.name.trim().toLowerCase();
        if (catIdByLowerName.has(key)) continue;
        const catId = `cat_sample_${segment}_${i + 1}`;
        await tx.run(
          'INSERT OR IGNORE INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)',
          catId,
          companyId,
          spec.name,
          spec.type,
          spec.color
        );
        catIdByLowerName.set(key, catId);
        createdCategories += 1;
      }

      // Ensure sample products/services exist (idempotent by deterministic ID or SKU inside company_id)
      const existingProds = await tx.all<{ id: string; sku: string }>(
        'SELECT id, sku FROM products WHERE company_id = ?',
        companyId
      );
      const existingProdIds = new Set(existingProds.map((p) => p.id));
      const existingProdSkus = new Set(existingProds.map((p) => p.sku.trim().toUpperCase()).filter(Boolean));

      for (let i = 0; i < catalog.items.length; i += 1) {
        const item = catalog.items[i];
        const prodId = `prd_sample_${segment}_${i + 1}`;
        const skuUpper = item.sku.trim().toUpperCase();
        if (existingProdIds.has(prodId) || (skuUpper && existingProdSkus.has(skuUpper))) {
          continue;
        }
        const categoryId = catIdByLowerName.get(item.category.trim().toLowerCase()) || null;
        await tx.run(
          `INSERT OR IGNORE INTO products (
            id, company_id, category_id, sku, barcode, name, item_type, unit,
            cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 1, ?)`,
          prodId,
          companyId,
          categoryId,
          item.sku,
          item.barcode || '',
          item.name,
          item.item_type || 'product',
          item.unit,
          item.cost_price,
          item.sale_price,
          item.stock_qty,
          item.min_stock ?? 5,
          nowIso
        );
        createdProducts += 1;
      }

      // Ensure at least one sample customer exists (scoped by company_id)
      const customerId = `cust_sample_${segment}_1`;
      const existingCustomer = await tx.get<{ id: string }>(
        'SELECT id FROM customers WHERE company_id = ? AND id = ? LIMIT 1',
        companyId,
        customerId
      );
      if (!existingCustomer) {
        await tx.run(
          `INSERT OR IGNORE INTO customers (
            id, company_id, name, document, phone, email, address, notes,
            total_spent, visits_count, credit_balance, credit_limit, created_at
          ) VALUES (?, ?, ?, '', '(00) 90000-0000', ?, 'Endereço de Exemplo', ?, 0, 0, 0, 500, ?)`,
          customerId,
          companyId,
          'Cliente Exemplo',
          `cliente.${segment}@upvendas.local`,
          `${SAMPLE_NOTE_MARKER} Cliente fictício para testes do PDV Tradicional.`,
          nowIso
        );
      }

      // Ensure an open cash register exists only if the company has never had one (never reopen closed ones)
      const registerCountRow = await tx.get<{ count: number }>(
        'SELECT COUNT(*) as count FROM cash_registers WHERE company_id = ?',
        companyId
      );
      if ((registerCountRow?.count ?? 0) === 0) {
        const regId = `reg_sample_${segment}`;
        await tx.run(
          `INSERT OR IGNORE INTO cash_registers (
            id, company_id, user_id, user_name, status, opening_amount, closing_amount,
            expected_amount, total_sales_cash, total_sales_card, total_sales_debit,
            total_sales_credit, total_sales_pix, total_sales_crediario,
            total_bleeds, total_supplies, notes, closing_breakdown_json, opened_at, closed_at
          ) VALUES (?, ?, ?, ?, 'open', 200, NULL, 200, 0, 0, 0, 0, 0, 0, 0, 0, ?, '{}', ?, NULL)`,
          regId,
          companyId,
          userId,
          `Responsável (${label})`,
          `${SAMPLE_NOTE_MARKER} Caixa inicial aberto automaticamente para testes.`,
          nowIso
        );
      }
    });
  }

  return {
    total_segments: segments.length,
    created_companies: createdCompanies,
    existing_companies: existingCompanies,
    created_categories: createdCategories,
    created_products: createdProducts,
    sample_company_ids: sampleCompanyIds,
  };
}
