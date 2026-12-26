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
  item_type?: 'product' | 'service';
  unit: string;
  cost_price: number;
  sale_price: number;
  stock_qty: number;
  min_stock?: number;
  icon?: string;
  brand?: string;
}

interface SampleCategorySpec {
  name: string;
  type: 'product' | 'service';
  color: string;
}

interface SampleSegmentCatalog {
  theme_color: string;
  default_icon: string;
  categories: SampleCategorySpec[];
  items: SampleItemSpec[];
}

function makeEan13(segmentNumber: number, itemNumber: number): string {
  const base12 = `7896${String(segmentNumber).padStart(3, '0')}${String(itemNumber).padStart(5, '0')}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(base12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base12}${check}`;
}

export const SAMPLE_CATALOG_BY_SEGMENT: Record<BusinessSegment, SampleSegmentCatalog> = {
  supermercado: {
    theme_color: '#0f766e',
    default_icon: 'shopping-basket',
    categories: [
      { name: 'Mercearia', type: 'product', color: '#0f766e' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
      { name: 'Hortifruti', type: 'product', color: '#16a34a' },
      { name: 'Limpeza', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Arroz Branco Tipo 1 5kg', category: 'Mercearia', sku: 'SM001', unit: 'UN', cost_price: 21.5, sale_price: 28.9, stock_qty: 48 },
      { name: 'Feijão Carioca 1kg', category: 'Mercearia', sku: 'SM002', unit: 'UN', cost_price: 5.2, sale_price: 7.99, stock_qty: 60 },
      { name: 'Café Torrado e Moído 500g', category: 'Mercearia', sku: 'SM003', unit: 'UN', cost_price: 13.8, sale_price: 18.9, stock_qty: 35 },
      { name: 'Óleo de Soja 900ml', category: 'Mercearia', sku: 'SM004', unit: 'UN', cost_price: 5.1, sale_price: 7.49, stock_qty: 52 },
      { name: 'Açúcar Refinado 1kg', category: 'Mercearia', sku: 'SM005', unit: 'UN', cost_price: 3.4, sale_price: 4.99, stock_qty: 70 },
      { name: 'Refrigerante Cola 2L', category: 'Bebidas', sku: 'SM006', unit: 'UN', cost_price: 6.4, sale_price: 9.5, stock_qty: 72 },
      { name: 'Suco Integral Uva 1L', category: 'Bebidas', sku: 'SM007', unit: 'UN', cost_price: 8.2, sale_price: 12.9, stock_qty: 36 },
      { name: 'Água Mineral 1,5L', category: 'Bebidas', sku: 'SM008', unit: 'UN', cost_price: 1.5, sale_price: 3.2, stock_qty: 90 },
      { name: 'Banana Prata', category: 'Hortifruti', sku: 'SM009', unit: 'KG', cost_price: 4.1, sale_price: 6.99, stock_qty: 28 },
      { name: 'Tomate Italiano', category: 'Hortifruti', sku: 'SM010', unit: 'KG', cost_price: 5.3, sale_price: 8.9, stock_qty: 32 },
      { name: 'Detergente Líquido 500ml', category: 'Limpeza', sku: 'SM011', unit: 'UN', cost_price: 1.8, sale_price: 2.99, stock_qty: 90 },
      { name: 'Sabão em Pó 1,6kg', category: 'Limpeza', sku: 'SM012', unit: 'UN', cost_price: 15.0, sale_price: 22.9, stock_qty: 40 },
    ],
  },
  mercadinho: {
    theme_color: '#0d9488',
    default_icon: 'store',
    categories: [
      { name: 'Mercearia', type: 'product', color: '#0f766e' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
      { name: 'Frios e Laticínios', type: 'product', color: '#d97706' },
      { name: 'Higiene', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Açúcar Cristal 1kg', category: 'Mercearia', sku: 'MC001', unit: 'UN', cost_price: 3.1, sale_price: 4.89, stock_qty: 40 },
      { name: 'Macarrão Espaguete 500g', category: 'Mercearia', sku: 'MC002', unit: 'UN', cost_price: 2.8, sale_price: 4.5, stock_qty: 50 },
      { name: 'Molho de Tomate 340g', category: 'Mercearia', sku: 'MC003', unit: 'UN', cost_price: 1.9, sale_price: 3.49, stock_qty: 60 },
      { name: 'Farinha de Trigo 1kg', category: 'Mercearia', sku: 'MC004', unit: 'UN', cost_price: 3.6, sale_price: 5.79, stock_qty: 36 },
      { name: 'Leite Integral 1L', category: 'Frios e Laticínios', sku: 'MC005', unit: 'UN', cost_price: 3.9, sale_price: 5.49, stock_qty: 48 },
      { name: 'Manteiga com Sal 200g', category: 'Frios e Laticínios', sku: 'MC006', unit: 'UN', cost_price: 8.5, sale_price: 12.9, stock_qty: 24 },
      { name: 'Queijo Mussarela Fatiado', category: 'Frios e Laticínios', sku: 'MC007', unit: 'KG', cost_price: 32.0, sale_price: 46.9, stock_qty: 12 },
      { name: 'Água Mineral 500ml', category: 'Bebidas', sku: 'MC008', unit: 'UN', cost_price: 0.9, sale_price: 2.5, stock_qty: 120 },
      { name: 'Suco de Laranja 1L', category: 'Bebidas', sku: 'MC009', unit: 'UN', cost_price: 4.6, sale_price: 7.2, stock_qty: 30 },
      { name: 'Refrigerante Guaraná 2L', category: 'Bebidas', sku: 'MC010', unit: 'UN', cost_price: 5.8, sale_price: 8.9, stock_qty: 36 },
      { name: 'Papel Higiênico 4 Rolos', category: 'Higiene', sku: 'MC011', unit: 'PCT', cost_price: 4.2, sale_price: 6.9, stock_qty: 42 },
      { name: 'Sabonete em Barra 90g', category: 'Higiene', sku: 'MC012', unit: 'UN', cost_price: 1.9, sale_price: 3.49, stock_qty: 65 },
    ],
  },
  hortifruti: {
    theme_color: '#16a34a',
    default_icon: 'apple',
    categories: [
      { name: 'Frutas', type: 'product', color: '#16a34a' },
      { name: 'Verduras', type: 'product', color: '#15803d' },
      { name: 'Legumes', type: 'product', color: '#d97706' },
      { name: 'Temperos', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Maçã Gala', category: 'Frutas', sku: 'HF001', unit: 'KG', cost_price: 6.2, sale_price: 9.9, stock_qty: 35 },
      { name: 'Laranja Pera', category: 'Frutas', sku: 'HF002', unit: 'KG', cost_price: 2.9, sale_price: 4.99, stock_qty: 60 },
      { name: 'Mamão Papaya', category: 'Frutas', sku: 'HF003', unit: 'UN', cost_price: 4.5, sale_price: 7.5, stock_qty: 28 },
      { name: 'Manga Palmer', category: 'Frutas', sku: 'HF004', unit: 'KG', cost_price: 5.0, sale_price: 8.49, stock_qty: 30 },
      { name: 'Alface Crespa', category: 'Verduras', sku: 'HF005', unit: 'UN', cost_price: 1.8, sale_price: 3.5, stock_qty: 25 },
      { name: 'Couve Manteiga Maço', category: 'Verduras', sku: 'HF006', unit: 'UN', cost_price: 2.0, sale_price: 3.99, stock_qty: 22 },
      { name: 'Rúcula Fresca Maço', category: 'Verduras', sku: 'HF007', unit: 'UN', cost_price: 2.2, sale_price: 4.5, stock_qty: 20 },
      { name: 'Tomate Italiano', category: 'Legumes', sku: 'HF008', unit: 'KG', cost_price: 5.5, sale_price: 8.99, stock_qty: 40 },
      { name: 'Batata Inglesa', category: 'Legumes', sku: 'HF009', unit: 'KG', cost_price: 3.4, sale_price: 5.99, stock_qty: 55 },
      { name: 'Cenoura Vermelha', category: 'Legumes', sku: 'HF010', unit: 'KG', cost_price: 3.2, sale_price: 5.49, stock_qty: 35 },
      { name: 'Alho Branco', category: 'Temperos', sku: 'HF011', unit: 'KG', cost_price: 22.0, sale_price: 34.9, stock_qty: 12 },
      { name: 'Cheiro Verde Maço', category: 'Temperos', sku: 'HF012', unit: 'UN', cost_price: 1.4, sale_price: 2.99, stock_qty: 30 },
    ],
  },
  acougue: {
    theme_color: '#b91c1c',
    default_icon: 'beef',
    categories: [
      { name: 'Bovinos', type: 'product', color: '#dc2626' },
      { name: 'Suínos', type: 'product', color: '#d97706' },
      { name: 'Aves', type: 'product', color: '#ea580c' },
      { name: 'Churrasco', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Patinho Moído', category: 'Bovinos', sku: 'AC001', unit: 'KG', cost_price: 28.0, sale_price: 39.9, stock_qty: 30 },
      { name: 'Contra-Filé Bovino', category: 'Bovinos', sku: 'AC002', unit: 'KG', cost_price: 36.0, sale_price: 49.9, stock_qty: 25 },
      { name: 'Alcatra Bovina', category: 'Bovinos', sku: 'AC003', unit: 'KG', cost_price: 34.0, sale_price: 46.9, stock_qty: 22 },
      { name: 'Acém em Cubos', category: 'Bovinos', sku: 'AC004', unit: 'KG', cost_price: 24.0, sale_price: 33.9, stock_qty: 28 },
      { name: 'Costela Suína', category: 'Suínos', sku: 'AC005', unit: 'KG', cost_price: 18.5, sale_price: 26.9, stock_qty: 22 },
      { name: 'Lombo Suíno', category: 'Suínos', sku: 'AC006', unit: 'KG', cost_price: 19.0, sale_price: 27.9, stock_qty: 20 },
      { name: 'Bisteca Suína', category: 'Suínos', sku: 'AC007', unit: 'KG', cost_price: 15.0, sale_price: 22.9, stock_qty: 26 },
      { name: 'Filé de Peito de Frango', category: 'Aves', sku: 'AC008', unit: 'KG', cost_price: 15.0, sale_price: 21.9, stock_qty: 35 },
      { name: 'Coxa e Sobrecoxa', category: 'Aves', sku: 'AC009', unit: 'KG', cost_price: 9.8, sale_price: 14.9, stock_qty: 40 },
      { name: 'Linguiça Toscana', category: 'Churrasco', sku: 'AC010', unit: 'KG', cost_price: 16.5, sale_price: 24.9, stock_qty: 20 },
      { name: 'Coração de Frango', category: 'Churrasco', sku: 'AC011', unit: 'KG', cost_price: 24.0, sale_price: 34.9, stock_qty: 14 },
      { name: 'Sal Grosso Churrasco 1kg', category: 'Churrasco', sku: 'AC012', unit: 'UN', cost_price: 2.5, sale_price: 4.99, stock_qty: 50 },
    ],
  },
  casa_de_carnes: {
    theme_color: '#991b1b',
    default_icon: 'flame',
    categories: [
      { name: 'Cortes Nobres', type: 'product', color: '#991b1b' },
      { name: 'Churrasco', type: 'product', color: '#d97706' },
      { name: 'Acompanhamentos', type: 'product', color: '#475569' },
      { name: 'Temperos e Molhos', type: 'product', color: '#16a34a' },
    ],
    items: [
      { name: 'Picanha Maturada', category: 'Cortes Nobres', sku: 'CC001', unit: 'KG', cost_price: 58.0, sale_price: 79.9, stock_qty: 18 },
      { name: 'Fraldinha Especial', category: 'Cortes Nobres', sku: 'CC002', unit: 'KG', cost_price: 35.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Ancho Angus', category: 'Cortes Nobres', sku: 'CC003', unit: 'KG', cost_price: 62.0, sale_price: 89.9, stock_qty: 12 },
      { name: 'Chorizo Premium', category: 'Cortes Nobres', sku: 'CC004', unit: 'KG', cost_price: 54.0, sale_price: 76.9, stock_qty: 14 },
      { name: 'Costela Janela Bovina', category: 'Churrasco', sku: 'CC005', unit: 'KG', cost_price: 24.0, sale_price: 36.9, stock_qty: 22 },
      { name: 'Linguiça Cuiabana', category: 'Churrasco', sku: 'CC006', unit: 'KG', cost_price: 26.0, sale_price: 38.9, stock_qty: 16 },
      { name: 'Carvão Vegetal 5kg', category: 'Churrasco', sku: 'CC007', unit: 'UN', cost_price: 16.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Pão de Alho Tradicional', category: 'Acompanhamentos', sku: 'CC008', unit: 'UN', cost_price: 9.0, sale_price: 14.9, stock_qty: 30 },
      { name: 'Queijo Coalho Espeto 400g', category: 'Acompanhamentos', sku: 'CC009', unit: 'UN', cost_price: 14.5, sale_price: 22.9, stock_qty: 24 },
      { name: 'Farofa Gourmet Alho 300g', category: 'Acompanhamentos', sku: 'CC010', unit: 'UN', cost_price: 6.0, sale_price: 11.9, stock_qty: 35 },
      { name: 'Sal de Parrilla 500g', category: 'Temperos e Molhos', sku: 'CC011', unit: 'UN', cost_price: 8.5, sale_price: 15.9, stock_qty: 30 },
      { name: 'Molho Chimichurri 250ml', category: 'Temperos e Molhos', sku: 'CC012', unit: 'UN', cost_price: 11.0, sale_price: 19.9, stock_qty: 25 },
    ],
  },
  peixaria: {
    theme_color: '#0369a1',
    default_icon: 'fish',
    categories: [
      { name: 'Peixes', type: 'product', color: '#0284c7' },
      { name: 'Frutos do Mar', type: 'product', color: '#0369a1' },
      { name: 'Congelados', type: 'product', color: '#475569' },
      { name: 'Temperos', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Filé de Tilápia Fresco', category: 'Peixes', sku: 'PX001', unit: 'KG', cost_price: 32.0, sale_price: 44.9, stock_qty: 18 },
      { name: 'Salmão em Postas', category: 'Peixes', sku: 'PX002', unit: 'KG', cost_price: 72.0, sale_price: 98.0, stock_qty: 10 },
      { name: 'Posta de Cação', category: 'Peixes', sku: 'PX003', unit: 'KG', cost_price: 26.0, sale_price: 38.9, stock_qty: 16 },
      { name: 'Filé de Merluza', category: 'Peixes', sku: 'PX004', unit: 'KG', cost_price: 22.0, sale_price: 33.9, stock_qty: 20 },
      { name: 'Camarão Limpo G', category: 'Frutos do Mar', sku: 'PX005', unit: 'KG', cost_price: 64.0, sale_price: 89.9, stock_qty: 12 },
      { name: 'Anéis de Lula', category: 'Frutos do Mar', sku: 'PX006', unit: 'KG', cost_price: 46.0, sale_price: 68.0, stock_qty: 10 },
      { name: 'Mexilhão Desconchado', category: 'Frutos do Mar', sku: 'PX007', unit: 'KG', cost_price: 28.0, sale_price: 42.9, stock_qty: 12 },
      { name: 'Bolinho de Bacalhau 500g', category: 'Congelados', sku: 'PX008', unit: 'PCT', cost_price: 24.0, sale_price: 36.9, stock_qty: 20 },
      { name: 'Isca de Peixe Empanada 500g', category: 'Congelados', sku: 'PX009', unit: 'PCT', cost_price: 18.0, sale_price: 29.9, stock_qty: 24 },
      { name: 'Azeite de Dendê 200ml', category: 'Temperos', sku: 'PX010', unit: 'UN', cost_price: 8.5, sale_price: 13.9, stock_qty: 25 },
      { name: 'Leite de Coco 200ml', category: 'Temperos', sku: 'PX011', unit: 'UN', cost_price: 4.2, sale_price: 7.5, stock_qty: 30 },
      { name: 'Tempero para Peixes 100g', category: 'Temperos', sku: 'PX012', unit: 'UN', cost_price: 4.0, sale_price: 7.9, stock_qty: 40 },
    ],
  },
  padaria: {
    theme_color: '#d97706',
    default_icon: 'croissant',
    categories: [
      { name: 'Pães', type: 'product', color: '#d97706' },
      { name: 'Salgados', type: 'product', color: '#ea580c' },
      { name: 'Bolos', type: 'product', color: '#db2777' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Pão Francês', category: 'Pães', sku: 'PD001', unit: 'KG', cost_price: 8.0, sale_price: 15.9, stock_qty: 25 },
      { name: 'Pão Integral Fatiado', category: 'Pães', sku: 'PD002', unit: 'UN', cost_price: 5.5, sale_price: 9.9, stock_qty: 18 },
      { name: 'Baguete Artesanal', category: 'Pães', sku: 'PD003', unit: 'UN', cost_price: 3.5, sale_price: 7.5, stock_qty: 20 },
      { name: 'Pão de Queijo Grande', category: 'Salgados', sku: 'PD004', unit: 'UN', cost_price: 1.8, sale_price: 4.5, stock_qty: 60 },
      { name: 'Coxinha de Frango', category: 'Salgados', sku: 'PD005', unit: 'UN', cost_price: 2.5, sale_price: 6.5, stock_qty: 45 },
      { name: 'Enroladinho de Salsicha', category: 'Salgados', sku: 'PD006', unit: 'UN', cost_price: 2.2, sale_price: 5.5, stock_qty: 40 },
      { name: 'Empada de Palmito', category: 'Salgados', sku: 'PD007', unit: 'UN', cost_price: 2.8, sale_price: 7.0, stock_qty: 35 },
      { name: 'Bolo de Cenoura com Cobertura', category: 'Bolos', sku: 'PD008', unit: 'UN', cost_price: 11.0, sale_price: 22.9, stock_qty: 12 },
      { name: 'Bolo de Fubá Caseiro', category: 'Bolos', sku: 'PD009', unit: 'UN', cost_price: 9.5, sale_price: 18.9, stock_qty: 14 },
      { name: 'Café Expresso 100ml', category: 'Bebidas', sku: 'PD010', unit: 'UN', cost_price: 1.2, sale_price: 4.0, stock_qty: 100 },
      { name: 'Café com Leite 250ml', category: 'Bebidas', sku: 'PD011', unit: 'UN', cost_price: 1.8, sale_price: 5.5, stock_qty: 100 },
      { name: 'Suco Natural Laranja 300ml', category: 'Bebidas', sku: 'PD012', unit: 'UN', cost_price: 2.4, sale_price: 7.0, stock_qty: 50 },
    ],
  },
  confeitaria: {
    theme_color: '#db2777',
    default_icon: 'cake',
    categories: [
      { name: 'Bolos', type: 'product', color: '#db2777' },
      { name: 'Doces', type: 'product', color: '#d97706' },
      { name: 'Tortas', type: 'product', color: '#7c3aed' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Bolo Brigadeiro 1kg', category: 'Bolos', sku: 'CF001', unit: 'UN', cost_price: 38.0, sale_price: 69.9, stock_qty: 8 },
      { name: 'Bolo Red Velvet Fatia', category: 'Bolos', sku: 'CF002', unit: 'UN', cost_price: 6.0, sale_price: 14.9, stock_qty: 20 },
      { name: 'Bolo Ninho com Morango 1kg', category: 'Bolos', sku: 'CF003', unit: 'UN', cost_price: 42.0, sale_price: 78.0, stock_qty: 6 },
      { name: 'Torta de Limão Fatia', category: 'Tortas', sku: 'CF004', unit: 'UN', cost_price: 5.5, sale_price: 12.9, stock_qty: 20 },
      { name: 'Torta Holandesa Fatia', category: 'Tortas', sku: 'CF005', unit: 'UN', cost_price: 6.0, sale_price: 13.9, stock_qty: 18 },
      { name: 'Cheesecake Frutas Vermelhas', category: 'Tortas', sku: 'CF006', unit: 'UN', cost_price: 7.0, sale_price: 16.0, stock_qty: 15 },
      { name: 'Brigadeiro Gourmet', category: 'Doces', sku: 'CF007', unit: 'UN', cost_price: 1.4, sale_price: 3.5, stock_qty: 80 },
      { name: 'Beijinho Tradicional', category: 'Doces', sku: 'CF008', unit: 'UN', cost_price: 1.3, sale_price: 3.5, stock_qty: 80 },
      { name: 'Camafeu de Nozes', category: 'Doces', sku: 'CF009', unit: 'UN', cost_price: 2.2, sale_price: 5.0, stock_qty: 60 },
      { name: 'Caixa Presente 6 Doces', category: 'Doces', sku: 'CF010', unit: 'CX', cost_price: 10.0, sale_price: 24.0, stock_qty: 15 },
      { name: 'Cappuccino Cremoso', category: 'Bebidas', sku: 'CF011', unit: 'UN', cost_price: 3.0, sale_price: 9.5, stock_qty: 50 },
      { name: 'Água com Gás 300ml', category: 'Bebidas', sku: 'CF012', unit: 'UN', cost_price: 1.5, sale_price: 4.5, stock_qty: 40 },
    ],
  },
  doceria: {
    theme_color: '#be185d',
    default_icon: 'candy',
    categories: [
      { name: 'Doces', type: 'product', color: '#be185d' },
      { name: 'Sobremesas', type: 'product', color: '#d97706' },
      { name: 'Presentes', type: 'product', color: '#7c3aed' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Pudim de Leite Pote', category: 'Sobremesas', sku: 'DC001', unit: 'UN', cost_price: 4.5, sale_price: 10.9, stock_qty: 25 },
      { name: 'Bolo no Pote Ninho', category: 'Sobremesas', sku: 'DC002', unit: 'UN', cost_price: 5.0, sale_price: 12.0, stock_qty: 24 },
      { name: 'Mousse de Maracujá 180ml', category: 'Sobremesas', sku: 'DC003', unit: 'UN', cost_price: 3.8, sale_price: 9.5, stock_qty: 28 },
      { name: 'Brownie Recheado', category: 'Doces', sku: 'DC004', unit: 'UN', cost_price: 4.0, sale_price: 9.5, stock_qty: 30 },
      { name: 'Trufa de Chocolate', category: 'Doces', sku: 'DC005', unit: 'UN', cost_price: 2.0, sale_price: 5.0, stock_qty: 60 },
      { name: 'Palha Italiana Artesanal', category: 'Doces', sku: 'DC006', unit: 'UN', cost_price: 2.8, sale_price: 6.9, stock_qty: 40 },
      { name: 'Cone Trufado Prestígio', category: 'Doces', sku: 'DC007', unit: 'UN', cost_price: 3.5, sale_price: 8.5, stock_qty: 32 },
      { name: 'Caixa Surpresa 12 Brigadeiros', category: 'Presentes', sku: 'DC008', unit: 'CX', cost_price: 16.0, sale_price: 38.0, stock_qty: 14 },
      { name: 'Ovo de Colher Mini', category: 'Presentes', sku: 'DC009', unit: 'UN', cost_price: 11.0, sale_price: 26.0, stock_qty: 18 },
      { name: 'Cappuccino Gelado', category: 'Bebidas', sku: 'DC010', unit: 'UN', cost_price: 3.2, sale_price: 8.5, stock_qty: 40 },
      { name: 'Chocolate Quente 250ml', category: 'Bebidas', sku: 'DC011', unit: 'UN', cost_price: 3.6, sale_price: 9.9, stock_qty: 40 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'DC012', unit: 'UN', cost_price: 2.6, sale_price: 6.0, stock_qty: 50 },
    ],
  },
  cafeteria: {
    theme_color: '#78350f',
    default_icon: 'coffee',
    categories: [
      { name: 'Cafés Quentes', type: 'product', color: '#78350f' },
      { name: 'Bebidas Geladas', type: 'product', color: '#0284c7' },
      { name: 'Salgados', type: 'product', color: '#d97706' },
      { name: 'Doces', type: 'product', color: '#db2777' },
    ],
    items: [
      { name: 'Expresso Duplo', category: 'Cafés Quentes', sku: 'CA001', unit: 'UN', cost_price: 2.0, sale_price: 7.5, stock_qty: 100 },
      { name: 'Cappuccino Cremoso', category: 'Cafés Quentes', sku: 'CA002', unit: 'UN', cost_price: 3.5, sale_price: 11.9, stock_qty: 100 },
      { name: 'Café Latte Baunilha', category: 'Cafés Quentes', sku: 'CA003', unit: 'UN', cost_price: 3.8, sale_price: 12.9, stock_qty: 90 },
      { name: 'Mocha Chocolate Belga', category: 'Cafés Quentes', sku: 'CA004', unit: 'UN', cost_price: 4.5, sale_price: 14.5, stock_qty: 80 },
      { name: 'Iced Latte', category: 'Bebidas Geladas', sku: 'CA005', unit: 'UN', cost_price: 4.0, sale_price: 13.5, stock_qty: 80 },
      { name: 'Frappuccino Caramelo', category: 'Bebidas Geladas', sku: 'CA006', unit: 'UN', cost_price: 5.5, sale_price: 16.9, stock_qty: 60 },
      { name: 'Soda Italiana Frutas Vermelhas', category: 'Bebidas Geladas', sku: 'CA007', unit: 'UN', cost_price: 3.2, sale_price: 11.0, stock_qty: 60 },
      { name: 'Croissant Manteiga', category: 'Salgados', sku: 'CA008', unit: 'UN', cost_price: 4.2, sale_price: 10.9, stock_qty: 25 },
      { name: 'Pão de Queijo na Chapa', category: 'Salgados', sku: 'CA009', unit: 'UN', cost_price: 2.5, sale_price: 7.5, stock_qty: 35 },
      { name: 'Misto Quente Artesanal', category: 'Salgados', sku: 'CA010', unit: 'UN', cost_price: 5.0, sale_price: 13.9, stock_qty: 30 },
      { name: 'Cookie Gotas de Chocolate', category: 'Doces', sku: 'CA011', unit: 'UN', cost_price: 3.0, sale_price: 8.5, stock_qty: 30 },
      { name: 'Torta de Maçã Fatia', category: 'Doces', sku: 'CA012', unit: 'UN', cost_price: 5.2, sale_price: 13.5, stock_qty: 16 },
    ],
  },
  acaiteria: {
    theme_color: '#6d28d9',
    default_icon: 'cup-soda',
    categories: [
      { name: 'Açaí', type: 'product', color: '#7c3aed' },
      { name: 'Adicionais', type: 'product', color: '#db2777' },
      { name: 'Sorvetes', type: 'product', color: '#0284c7' },
      { name: 'Bebidas', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Copo de Açaí 300ml', category: 'Açaí', sku: 'AT001', unit: 'UN', cost_price: 6.5, sale_price: 15.9, stock_qty: 60 },
      { name: 'Copo de Açaí 500ml', category: 'Açaí', sku: 'AT002', unit: 'UN', cost_price: 9.5, sale_price: 21.9, stock_qty: 50 },
      { name: 'Copo de Açaí 700ml', category: 'Açaí', sku: 'AT003', unit: 'UN', cost_price: 12.5, sale_price: 27.9, stock_qty: 40 },
      { name: 'Barca de Açaí 1L', category: 'Açaí', sku: 'AT004', unit: 'UN', cost_price: 20.0, sale_price: 44.9, stock_qty: 20 },
      { name: 'Açaí Self-Service', category: 'Açaí', sku: 'AT005', unit: 'KG', cost_price: 28.0, sale_price: 59.9, stock_qty: 20 },
      { name: 'Adicional Creme de Ninho', category: 'Adicionais', sku: 'AT006', unit: 'UN', cost_price: 1.8, sale_price: 4.5, stock_qty: 100 },
      { name: 'Adicional Morango', category: 'Adicionais', sku: 'AT007', unit: 'UN', cost_price: 1.5, sale_price: 4.0, stock_qty: 80 },
      { name: 'Adicional Paçoca', category: 'Adicionais', sku: 'AT008', unit: 'UN', cost_price: 1.0, sale_price: 3.0, stock_qty: 100 },
      { name: 'Adicional Nutella', category: 'Adicionais', sku: 'AT009', unit: 'UN', cost_price: 3.5, sale_price: 7.5, stock_qty: 60 },
      { name: 'Creme de Cupuaçu 300ml', category: 'Sorvetes', sku: 'AT010', unit: 'UN', cost_price: 7.0, sale_price: 16.9, stock_qty: 35 },
      { name: 'Milk-shake de Açaí 400ml', category: 'Bebidas', sku: 'AT011', unit: 'UN', cost_price: 7.5, sale_price: 18.9, stock_qty: 40 },
      { name: 'Água sem Gás 500ml', category: 'Bebidas', sku: 'AT012', unit: 'UN', cost_price: 1.0, sale_price: 3.5, stock_qty: 90 },
    ],
  },
  sorveteria: {
    theme_color: '#0284c7',
    default_icon: 'ice-cream-cone',
    categories: [
      { name: 'Sorvetes', type: 'product', color: '#0284c7' },
      { name: 'Picolés', type: 'product', color: '#0f766e' },
      { name: 'Milk-shakes', type: 'product', color: '#db2777' },
      { name: 'Coberturas e Extras', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Sorvete Self-Service', category: 'Sorvetes', sku: 'SV001', unit: 'KG', cost_price: 26.0, sale_price: 54.9, stock_qty: 20 },
      { name: 'Casquinha 1 Bola', category: 'Sorvetes', sku: 'SV002', unit: 'UN', cost_price: 2.5, sale_price: 7.9, stock_qty: 80 },
      { name: 'Casquinha 2 Bolas', category: 'Sorvetes', sku: 'SV003', unit: 'UN', cost_price: 4.0, sale_price: 11.9, stock_qty: 80 },
      { name: 'Pote Sorvete Família 1,5L', category: 'Sorvetes', sku: 'SV004', unit: 'UN', cost_price: 18.0, sale_price: 34.9, stock_qty: 24 },
      { name: 'Picolé de Fruta', category: 'Picolés', sku: 'SV005', unit: 'UN', cost_price: 1.5, sale_price: 4.5, stock_qty: 100 },
      { name: 'Picolé Cremoso Chocolate', category: 'Picolés', sku: 'SV006', unit: 'UN', cost_price: 2.2, sale_price: 6.5, stock_qty: 80 },
      { name: 'Paleta Mexicana Recheada', category: 'Picolés', sku: 'SV007', unit: 'UN', cost_price: 4.8, sale_price: 12.0, stock_qty: 50 },
      { name: 'Milk-shake Ovomaltine 400ml', category: 'Milk-shakes', sku: 'SV008', unit: 'UN', cost_price: 6.8, sale_price: 16.9, stock_qty: 50 },
      { name: 'Milk-shake Morango 400ml', category: 'Milk-shakes', sku: 'SV009', unit: 'UN', cost_price: 6.0, sale_price: 15.9, stock_qty: 50 },
      { name: 'Sundae Chocolate', category: 'Coberturas e Extras', sku: 'SV010', unit: 'UN', cost_price: 5.0, sale_price: 13.5, stock_qty: 40 },
      { name: 'Adicional Calda Quente', category: 'Coberturas e Extras', sku: 'SV011', unit: 'UN', cost_price: 1.2, sale_price: 3.5, stock_qty: 90 },
      { name: 'Cascão Recheado', category: 'Coberturas e Extras', sku: 'SV012', unit: 'UN', cost_price: 2.0, sale_price: 5.0, stock_qty: 70 },
    ],
  },
  restaurante: {
    theme_color: '#ea580c',
    default_icon: 'utensils',
    categories: [
      { name: 'Pratos', type: 'product', color: '#ea580c' },
      { name: 'Porções', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
      { name: 'Sobremesas', type: 'product', color: '#db2777' },
    ],
    items: [
      { name: 'Prato Feito Executivo', category: 'Pratos', sku: 'RT001', unit: 'UN', cost_price: 12.0, sale_price: 26.9, stock_qty: 50 },
      { name: 'Parmegiana de Frango', category: 'Pratos', sku: 'RT002', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Picanha na Chapa (2 pessoas)', category: 'Pratos', sku: 'RT003', unit: 'UN', cost_price: 42.0, sale_price: 89.9, stock_qty: 20 },
      { name: 'Strogonoff de Carne', category: 'Pratos', sku: 'RT004', unit: 'UN', cost_price: 15.0, sale_price: 32.9, stock_qty: 30 },
      { name: 'Buffet Self-Service', category: 'Pratos', sku: 'RT005', unit: 'KG', cost_price: 30.0, sale_price: 69.9, stock_qty: 25 },
      { name: 'Batata Frita com Cheddar', category: 'Porções', sku: 'RT006', unit: 'UN', cost_price: 11.0, sale_price: 28.9, stock_qty: 35 },
      { name: 'Isca de Frango Crocante', category: 'Porções', sku: 'RT007', unit: 'UN', cost_price: 14.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Suco Natural 400ml', category: 'Bebidas', sku: 'RT008', unit: 'UN', cost_price: 2.5, sale_price: 8.9, stock_qty: 60 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'RT009', unit: 'UN', cost_price: 2.6, sale_price: 6.5, stock_qty: 80 },
      { name: 'Água Mineral 500ml', category: 'Bebidas', sku: 'RT010', unit: 'UN', cost_price: 1.2, sale_price: 4.5, stock_qty: 90 },
      { name: 'Pudim Fatia', category: 'Sobremesas', sku: 'RT011', unit: 'UN', cost_price: 3.5, sale_price: 9.9, stock_qty: 24 },
      { name: 'Petit Gateau com Sorvete', category: 'Sobremesas', sku: 'RT012', unit: 'UN', cost_price: 7.5, sale_price: 19.9, stock_qty: 20 },
    ],
  },
  lanchonete: {
    theme_color: '#f59e0b',
    default_icon: 'sandwich',
    categories: [
      { name: 'Lanches', type: 'product', color: '#d97706' },
      { name: 'Salgados', type: 'product', color: '#ea580c' },
      { name: 'Porções', type: 'product', color: '#b45309' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'X-Tudo Especial', category: 'Lanches', sku: 'LC001', unit: 'UN', cost_price: 9.5, sale_price: 22.9, stock_qty: 50 },
      { name: 'X-Salada Tradicional', category: 'Lanches', sku: 'LC002', unit: 'UN', cost_price: 6.5, sale_price: 15.9, stock_qty: 60 },
      { name: 'X-Bacon Duplo', category: 'Lanches', sku: 'LC003', unit: 'UN', cost_price: 9.0, sale_price: 21.9, stock_qty: 45 },
      { name: 'Cachorro-Quente Prensado', category: 'Lanches', sku: 'LC004', unit: 'UN', cost_price: 5.0, sale_price: 13.5, stock_qty: 45 },
      { name: 'Bauru de Carne', category: 'Lanches', sku: 'LC005', unit: 'UN', cost_price: 7.5, sale_price: 18.5, stock_qty: 40 },
      { name: 'Pastel de Carne', category: 'Salgados', sku: 'LC006', unit: 'UN', cost_price: 3.0, sale_price: 8.5, stock_qty: 50 },
      { name: 'Coxinha Catupiry', category: 'Salgados', sku: 'LC007', unit: 'UN', cost_price: 2.8, sale_price: 7.0, stock_qty: 45 },
      { name: 'Batata Frita Média', category: 'Porções', sku: 'LC008', unit: 'UN', cost_price: 4.5, sale_price: 12.9, stock_qty: 40 },
      { name: 'Batata Frita Grande', category: 'Porções', sku: 'LC009', unit: 'UN', cost_price: 7.0, sale_price: 19.9, stock_qty: 35 },
      { name: 'Guaraná Lata 350ml', category: 'Bebidas', sku: 'LC010', unit: 'UN', cost_price: 2.5, sale_price: 6.0, stock_qty: 90 },
      { name: 'Suco de Abacaxi 400ml', category: 'Bebidas', sku: 'LC011', unit: 'UN', cost_price: 2.4, sale_price: 7.5, stock_qty: 50 },
      { name: 'Vitamina de Banana 400ml', category: 'Bebidas', sku: 'LC012', unit: 'UN', cost_price: 3.2, sale_price: 9.5, stock_qty: 40 },
    ],
  },
  hamburgueria: {
    theme_color: '#b45309',
    default_icon: 'flame',
    categories: [
      { name: 'Artesanais', type: 'product', color: '#b45309' },
      { name: 'Combos', type: 'product', color: '#dc2626' },
      { name: 'Acompanhamentos', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Smash Duplo Bacon', category: 'Artesanais', sku: 'HB001', unit: 'UN', cost_price: 13.0, sale_price: 31.9, stock_qty: 40 },
      { name: 'Burger Cheddar Melt', category: 'Artesanais', sku: 'HB002', unit: 'UN', cost_price: 12.0, sale_price: 28.9, stock_qty: 40 },
      { name: 'Classic Salad Burger', category: 'Artesanais', sku: 'HB003', unit: 'UN', cost_price: 10.5, sale_price: 25.9, stock_qty: 45 },
      { name: 'Chicken Crispy Burger', category: 'Artesanais', sku: 'HB004', unit: 'UN', cost_price: 11.0, sale_price: 26.9, stock_qty: 35 },
      { name: 'Combo Smash + Fritas + Refri', category: 'Combos', sku: 'HB005', unit: 'UN', cost_price: 19.0, sale_price: 42.9, stock_qty: 30 },
      { name: 'Combo Duplo Família', category: 'Combos', sku: 'HB006', unit: 'UN', cost_price: 36.0, sale_price: 74.9, stock_qty: 20 },
      { name: 'Onion Rings 12 un.', category: 'Acompanhamentos', sku: 'HB007', unit: 'UN', cost_price: 7.0, sale_price: 18.9, stock_qty: 35 },
      { name: 'Batata Rústica com Páprica', category: 'Acompanhamentos', sku: 'HB008', unit: 'UN', cost_price: 6.5, sale_price: 17.9, stock_qty: 40 },
      { name: 'Nuggets Artesanais 8un', category: 'Acompanhamentos', sku: 'HB009', unit: 'UN', cost_price: 7.5, sale_price: 19.9, stock_qty: 30 },
      { name: 'Milk-shake Chocolate 400ml', category: 'Bebidas', sku: 'HB010', unit: 'UN', cost_price: 6.5, sale_price: 17.9, stock_qty: 30 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'HB011', unit: 'UN', cost_price: 2.6, sale_price: 6.5, stock_qty: 80 },
      { name: 'Limonada Suíça 400ml', category: 'Bebidas', sku: 'HB012', unit: 'UN', cost_price: 3.0, sale_price: 9.9, stock_qty: 50 },
    ],
  },
  pizzaria: {
    theme_color: '#dc2626',
    default_icon: 'pizza',
    categories: [
      { name: 'Pizzas Salgadas', type: 'product', color: '#dc2626' },
      { name: 'Pizzas Doces', type: 'product', color: '#db2777' },
      { name: 'Bordas e Extras', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Pizza Calabresa Grande', category: 'Pizzas Salgadas', sku: 'PZ001', unit: 'UN', cost_price: 20.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Pizza Mussarela Grande', category: 'Pizzas Salgadas', sku: 'PZ002', unit: 'UN', cost_price: 19.0, sale_price: 46.9, stock_qty: 30 },
      { name: 'Pizza Portuguesa Grande', category: 'Pizzas Salgadas', sku: 'PZ003', unit: 'UN', cost_price: 22.0, sale_price: 54.9, stock_qty: 25 },
      { name: 'Pizza Frango com Catupiry', category: 'Pizzas Salgadas', sku: 'PZ004', unit: 'UN', cost_price: 21.0, sale_price: 52.9, stock_qty: 25 },
      { name: 'Pizza Marguerita Grande', category: 'Pizzas Salgadas', sku: 'PZ005', unit: 'UN', cost_price: 19.5, sale_price: 48.9, stock_qty: 25 },
      { name: 'Pizza Quatro Queijos Grande', category: 'Pizzas Salgadas', sku: 'PZ006', unit: 'UN', cost_price: 23.0, sale_price: 56.9, stock_qty: 22 },
      { name: 'Pizza Chocolate com Morango', category: 'Pizzas Doces', sku: 'PZ007', unit: 'UN', cost_price: 18.0, sale_price: 44.9, stock_qty: 20 },
      { name: 'Pizza Romeu e Julieta Broto', category: 'Pizzas Doces', sku: 'PZ008', unit: 'UN', cost_price: 11.0, sale_price: 28.9, stock_qty: 20 },
      { name: 'Borda Recheada Catupiry', category: 'Bordas e Extras', sku: 'PZ009', unit: 'UN', cost_price: 4.0, sale_price: 10.0, stock_qty: 50 },
      { name: 'Borda Recheada Cheddar', category: 'Bordas e Extras', sku: 'PZ010', unit: 'UN', cost_price: 4.0, sale_price: 10.0, stock_qty: 50 },
      { name: 'Refrigerante 2L', category: 'Bebidas', sku: 'PZ011', unit: 'UN', cost_price: 6.5, sale_price: 12.0, stock_qty: 60 },
      { name: 'Suco em Lata 350ml', category: 'Bebidas', sku: 'PZ012', unit: 'UN', cost_price: 3.0, sale_price: 7.0, stock_qty: 50 },
    ],
  },
  marmitaria: {
    theme_color: '#ca8a04',
    default_icon: 'utensils',
    categories: [
      { name: 'Marmitas', type: 'product', color: '#ca8a04' },
      { name: 'Fitness', type: 'product', color: '#16a34a' },
      { name: 'Adicionais', type: 'product', color: '#ea580c' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Marmita Pequena (P)', category: 'Marmitas', sku: 'MM001', unit: 'UN', cost_price: 7.5, sale_price: 16.0, stock_qty: 50 },
      { name: 'Marmita Média (M)', category: 'Marmitas', sku: 'MM002', unit: 'UN', cost_price: 9.5, sale_price: 19.0, stock_qty: 60 },
      { name: 'Marmita Grande (G)', category: 'Marmitas', sku: 'MM003', unit: 'UN', cost_price: 12.0, sale_price: 24.0, stock_qty: 40 },
      { name: 'Marmita Feijoada (Quarta/Sáb)', category: 'Marmitas', sku: 'MM004', unit: 'UN', cost_price: 13.0, sale_price: 27.0, stock_qty: 30 },
      { name: 'Marmita Fit Frango Grelhado', category: 'Fitness', sku: 'MM005', unit: 'UN', cost_price: 10.5, sale_price: 22.0, stock_qty: 30 },
      { name: 'Marmita Low Carb Patinho', category: 'Fitness', sku: 'MM006', unit: 'UN', cost_price: 12.0, sale_price: 25.0, stock_qty: 25 },
      { name: 'Bife Acebolado Extra', category: 'Adicionais', sku: 'MM007', unit: 'UN', cost_price: 5.0, sale_price: 10.0, stock_qty: 30 },
      { name: 'Ovo Frito Extra', category: 'Adicionais', sku: 'MM008', unit: 'UN', cost_price: 1.0, sale_price: 3.0, stock_qty: 60 },
      { name: 'Farofa Temperada Pote', category: 'Adicionais', sku: 'MM009', unit: 'UN', cost_price: 1.5, sale_price: 4.0, stock_qty: 50 },
      { name: 'Suco em Lata 350ml', category: 'Bebidas', sku: 'MM010', unit: 'UN', cost_price: 3.0, sale_price: 6.5, stock_qty: 60 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'MM011', unit: 'UN', cost_price: 2.6, sale_price: 6.0, stock_qty: 80 },
      { name: 'Água Mineral 500ml', category: 'Bebidas', sku: 'MM012', unit: 'UN', cost_price: 1.0, sale_price: 3.5, stock_qty: 90 },
    ],
  },
  bar: {
    theme_color: '#d97706',
    default_icon: 'beer',
    categories: [
      { name: 'Cervejas', type: 'product', color: '#d97706' },
      { name: 'Drinks', type: 'product', color: '#7c3aed' },
      { name: 'Porções', type: 'product', color: '#ea580c' },
      { name: 'Sem Álcool', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Cerveja Pilsen 600ml', category: 'Cervejas', sku: 'BR001', unit: 'UN', cost_price: 6.5, sale_price: 13.0, stock_qty: 120 },
      { name: 'Cerveja Long Neck 330ml', category: 'Cervejas', sku: 'BR002', unit: 'UN', cost_price: 4.5, sale_price: 10.0, stock_qty: 100 },
      { name: 'Cerveja Puro Malte 600ml', category: 'Cervejas', sku: 'BR003', unit: 'UN', cost_price: 7.5, sale_price: 15.0, stock_qty: 90 },
      { name: 'Chopp Pilsen 500ml', category: 'Cervejas', sku: 'BR004', unit: 'UN', cost_price: 5.0, sale_price: 14.0, stock_qty: 80 },
      { name: 'Caipirinha de Limão', category: 'Drinks', sku: 'BR005', unit: 'UN', cost_price: 5.5, sale_price: 18.0, stock_qty: 60 },
      { name: 'Gin Tônica Clássico', category: 'Drinks', sku: 'BR006', unit: 'UN', cost_price: 8.5, sale_price: 26.0, stock_qty: 50 },
      { name: 'Dose Whisky', category: 'Drinks', sku: 'BR007', unit: 'UN', cost_price: 9.0, sale_price: 24.0, stock_qty: 40 },
      { name: 'Porção de Calabresa Acebolada', category: 'Porções', sku: 'BR008', unit: 'UN', cost_price: 14.0, sale_price: 34.0, stock_qty: 25 },
      { name: 'Porção de Mandioca Frita', category: 'Porções', sku: 'BR009', unit: 'UN', cost_price: 9.0, sale_price: 24.0, stock_qty: 28 },
      { name: 'Tábua de Frios Mista', category: 'Porções', sku: 'BR010', unit: 'UN', cost_price: 24.0, sale_price: 54.0, stock_qty: 15 },
      { name: 'Água com Gás 500ml', category: 'Sem Álcool', sku: 'BR011', unit: 'UN', cost_price: 1.5, sale_price: 5.0, stock_qty: 80 },
      { name: 'Refrigerante Lata 350ml', category: 'Sem Álcool', sku: 'BR012', unit: 'UN', cost_price: 2.6, sale_price: 6.5, stock_qty: 90 },
    ],
  },
  adega: {
    theme_color: '#5b21b6',
    default_icon: 'wine',
    categories: [
      { name: 'Vinhos', type: 'product', color: '#7c3aed' },
      { name: 'Destilados', type: 'product', color: '#475569' },
      { name: 'Cervejas', type: 'product', color: '#d97706' },
      { name: 'Conveniência', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Vinho Tinto Seco 750ml', category: 'Vinhos', sku: 'AD001', unit: 'UN', cost_price: 28.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Vinho Branco Suave 750ml', category: 'Vinhos', sku: 'AD002', unit: 'UN', cost_price: 26.0, sale_price: 46.9, stock_qty: 24 },
      { name: 'Espumante Brut 750ml', category: 'Vinhos', sku: 'AD003', unit: 'UN', cost_price: 35.0, sale_price: 62.0, stock_qty: 20 },
      { name: 'Whisky Importado 1L', category: 'Destilados', sku: 'AD004', unit: 'UN', cost_price: 89.0, sale_price: 139.9, stock_qty: 15 },
      { name: 'Gin Nacional 900ml', category: 'Destilados', sku: 'AD005', unit: 'UN', cost_price: 42.0, sale_price: 69.9, stock_qty: 18 },
      { name: 'Vodka Premium 1L', category: 'Destilados', sku: 'AD006', unit: 'UN', cost_price: 38.0, sale_price: 64.9, stock_qty: 20 },
      { name: 'Cachaça Artesanal Envelhecida', category: 'Destilados', sku: 'AD007', unit: 'UN', cost_price: 24.0, sale_price: 44.9, stock_qty: 22 },
      { name: 'Cerveja IPA Artesanal 500ml', category: 'Cervejas', sku: 'AD008', unit: 'UN', cost_price: 11.0, sale_price: 21.9, stock_qty: 36 },
      { name: 'Cerveja Pack 6 Long Neck', category: 'Cervejas', sku: 'AD009', unit: 'CX', cost_price: 27.0, sale_price: 39.9, stock_qty: 28 },
      { name: 'Saco de Gelo 5kg', category: 'Conveniência', sku: 'AD010', unit: 'UN', cost_price: 5.0, sale_price: 12.0, stock_qty: 40 },
      { name: 'Energético 473ml', category: 'Conveniência', sku: 'AD011', unit: 'UN', cost_price: 5.5, sale_price: 10.5, stock_qty: 60 },
      { name: 'Água Tônica 350ml', category: 'Conveniência', sku: 'AD012', unit: 'UN', cost_price: 2.8, sale_price: 6.0, stock_qty: 50 },
    ],
  },
  distribuidora_bebidas: {
    theme_color: '#0369a1',
    default_icon: 'package',
    categories: [
      { name: 'Cervejas', type: 'product', color: '#d97706' },
      { name: 'Refrigerantes', type: 'product', color: '#0284c7' },
      { name: 'Energéticos e Sucos', type: 'product', color: '#7c3aed' },
      { name: 'Águas e Gelo', type: 'product', color: '#0d9488' },
    ],
    items: [
      { name: 'Fardo Cerveja Lata 12un', category: 'Cervejas', sku: 'DB001', unit: 'CX', cost_price: 31.0, sale_price: 42.9, stock_qty: 45 },
      { name: 'Caixa Cerveja 600ml 24un', category: 'Cervejas', sku: 'DB002', unit: 'CX', cost_price: 148.0, sale_price: 189.0, stock_qty: 16 },
      { name: 'Fardo Long Neck 6un', category: 'Cervejas', sku: 'DB003', unit: 'CX', cost_price: 26.0, sale_price: 36.9, stock_qty: 35 },
      { name: 'Fardo Refrigerante Cola 2L 6un', category: 'Refrigerantes', sku: 'DB004', unit: 'CX', cost_price: 36.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Fardo Guaraná Lata 12un', category: 'Refrigerantes', sku: 'DB005', unit: 'CX', cost_price: 28.0, sale_price: 39.9, stock_qty: 32 },
      { name: 'Refrigerante PET 2L Unidade', category: 'Refrigerantes', sku: 'DB006', unit: 'UN', cost_price: 6.2, sale_price: 9.5, stock_qty: 60 },
      { name: 'Energético Lata 473ml', category: 'Energéticos e Sucos', sku: 'DB007', unit: 'UN', cost_price: 5.2, sale_price: 9.5, stock_qty: 80 },
      { name: 'Energético Pack 6un 250ml', category: 'Energéticos e Sucos', sku: 'DB008', unit: 'CX', cost_price: 28.0, sale_price: 42.0, stock_qty: 24 },
      { name: 'Suco Caixa 1L', category: 'Energéticos e Sucos', sku: 'DB009', unit: 'UN', cost_price: 4.5, sale_price: 7.9, stock_qty: 48 },
      { name: 'Água Mineral Galão 20L', category: 'Águas e Gelo', sku: 'DB010', unit: 'UN', cost_price: 8.5, sale_price: 16.0, stock_qty: 40 },
      { name: 'Fardo Água 500ml 12un', category: 'Águas e Gelo', sku: 'DB011', unit: 'CX', cost_price: 10.0, sale_price: 16.5, stock_qty: 35 },
      { name: 'Gelo Filtrado 3kg', category: 'Águas e Gelo', sku: 'DB012', unit: 'UN', cost_price: 4.0, sale_price: 9.0, stock_qty: 50 },
    ],
  },
  farmacia: {
    theme_color: '#2563eb',
    default_icon: 'pill',
    categories: [
      { name: 'Medicamentos', type: 'product', color: '#2563eb' },
      { name: 'Higiene', type: 'product', color: '#0d9488' },
      { name: 'Vitaminas', type: 'product', color: '#16a34a' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Dipirona 500mg 10cp', category: 'Medicamentos', sku: 'FM001', unit: 'CX', cost_price: 3.5, sale_price: 7.9, stock_qty: 80 },
      { name: 'Paracetamol 750mg 20cp', category: 'Medicamentos', sku: 'FM002', unit: 'CX', cost_price: 6.0, sale_price: 12.5, stock_qty: 60 },
      { name: 'Loratadina 10mg 12cp', category: 'Medicamentos', sku: 'FM003', unit: 'CX', cost_price: 5.5, sale_price: 11.9, stock_qty: 45 },
      { name: 'Omeprazol 20mg 28cp', category: 'Medicamentos', sku: 'FM004', unit: 'CX', cost_price: 9.0, sale_price: 18.9, stock_qty: 40 },
      { name: 'Álcool em Gel 70% 500ml', category: 'Higiene', sku: 'FM005', unit: 'UN', cost_price: 6.8, sale_price: 13.9, stock_qty: 50 },
      { name: 'Algodão Hidrófilo 100g', category: 'Higiene', sku: 'FM006', unit: 'UN', cost_price: 3.2, sale_price: 6.9, stock_qty: 48 },
      { name: 'Fio Dental 100m', category: 'Higiene', sku: 'FM007', unit: 'UN', cost_price: 4.5, sale_price: 9.9, stock_qty: 50 },
      { name: 'Vitamina C 1g 10cp Efervescente', category: 'Vitaminas', sku: 'FM008', unit: 'CX', cost_price: 9.5, sale_price: 19.9, stock_qty: 40 },
      { name: 'Polivitamínico A-Z 60cp', category: 'Vitaminas', sku: 'FM009', unit: 'FR', cost_price: 24.0, sale_price: 44.9, stock_qty: 30 },
      { name: 'Vitamina D3 2000UI 30cp', category: 'Vitaminas', sku: 'FM010', unit: 'CX', cost_price: 14.0, sale_price: 27.9, stock_qty: 32 },
      { name: 'Aferição de Pressão', category: 'Serviços', sku: 'FM011', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 10.0, stock_qty: 999 },
      { name: 'Teste de Glicemia', category: 'Serviços', sku: 'FM012', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 15.0, stock_qty: 999 },
    ],
  },
  drogaria: {
    theme_color: '#1d4ed8',
    default_icon: 'heart-pulse',
    categories: [
      { name: 'Genéricos', type: 'product', color: '#2563eb' },
      { name: 'Perfumaria', type: 'product', color: '#db2777' },
      { name: 'Higiene', type: 'product', color: '#0d9488' },
      { name: 'Primeiros Socorros', type: 'product', color: '#dc2626' },
    ],
    items: [
      { name: 'Ibuprofeno 600mg 20cp', category: 'Genéricos', sku: 'DG001', unit: 'CX', cost_price: 7.2, sale_price: 15.9, stock_qty: 55 },
      { name: 'Soro Fisiológico 0,9% 500ml', category: 'Genéricos', sku: 'DG002', unit: 'UN', cost_price: 4.1, sale_price: 8.9, stock_qty: 65 },
      { name: 'Losartana 50mg 30cp', category: 'Genéricos', sku: 'DG003', unit: 'CX', cost_price: 4.0, sale_price: 9.5, stock_qty: 50 },
      { name: 'Protetor Solar FPS 50 120ml', category: 'Perfumaria', sku: 'DG004', unit: 'UN', cost_price: 28.0, sale_price: 49.9, stock_qty: 24 },
      { name: 'Desodorante Roll-On 50ml', category: 'Perfumaria', sku: 'DG005', unit: 'UN', cost_price: 6.5, sale_price: 12.9, stock_qty: 40 },
      { name: 'Hidratante Corporal 200ml', category: 'Perfumaria', sku: 'DG006', unit: 'UN', cost_price: 11.0, sale_price: 21.9, stock_qty: 30 },
      { name: 'Creme Dental Branqueador 90g', category: 'Higiene', sku: 'DG007', unit: 'UN', cost_price: 5.5, sale_price: 11.9, stock_qty: 48 },
      { name: 'Sabonete Líquido Neutro 250ml', category: 'Higiene', sku: 'DG008', unit: 'UN', cost_price: 8.0, sale_price: 16.5, stock_qty: 35 },
      { name: 'Escova Dental Macia', category: 'Higiene', sku: 'DG009', unit: 'UN', cost_price: 3.5, sale_price: 8.9, stock_qty: 45 },
      { name: 'Curativo Adesivo Caixa 20un', category: 'Primeiros Socorros', sku: 'DG010', unit: 'CX', cost_price: 3.8, sale_price: 8.5, stock_qty: 40 },
      { name: 'Esparadrapo 10x4,5m', category: 'Primeiros Socorros', sku: 'DG011', unit: 'UN', cost_price: 5.0, sale_price: 10.9, stock_qty: 30 },
      { name: 'Água Oxigenada 10V 100ml', category: 'Primeiros Socorros', sku: 'DG012', unit: 'UN', cost_price: 2.5, sale_price: 5.9, stock_qty: 40 },
    ],
  },
  otica: {
    theme_color: '#0f766e',
    default_icon: 'glasses',
    categories: [
      { name: 'Armações', type: 'product', color: '#0f766e' },
      { name: 'Óculos de Sol', type: 'product', color: '#d97706' },
      { name: 'Acessórios', type: 'product', color: '#0284c7' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Armação Acetato Clássica', category: 'Armações', sku: 'OT001', unit: 'UN', cost_price: 85.0, sale_price: 249.0, stock_qty: 16 },
      { name: 'Armação Metal Redonda', category: 'Armações', sku: 'OT002', unit: 'UN', cost_price: 78.0, sale_price: 229.0, stock_qty: 18 },
      { name: 'Armação Infantil Flexível', category: 'Armações', sku: 'OT003', unit: 'UN', cost_price: 62.0, sale_price: 179.0, stock_qty: 14 },
      { name: 'Óculos de Sol Polarizado', category: 'Óculos de Sol', sku: 'OT004', unit: 'UN', cost_price: 95.0, sale_price: 289.0, stock_qty: 14 },
      { name: 'Óculos de Sol Aviador UV400', category: 'Óculos de Sol', sku: 'OT005', unit: 'UN', cost_price: 82.0, sale_price: 239.0, stock_qty: 16 },
      { name: 'Kit Limpa Lentes + Flanela', category: 'Acessórios', sku: 'OT006', unit: 'UN', cost_price: 9.0, sale_price: 29.9, stock_qty: 40 },
      { name: 'Estojo Rígido com Zíper', category: 'Acessórios', sku: 'OT007', unit: 'UN', cost_price: 12.0, sale_price: 35.0, stock_qty: 35 },
      { name: 'Cordinha Salva-Óculos', category: 'Acessórios', sku: 'OT008', unit: 'UN', cost_price: 4.5, sale_price: 15.0, stock_qty: 50 },
      { name: 'Solução Lente de Contato 360ml', category: 'Acessórios', sku: 'OT009', unit: 'UN', cost_price: 24.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Ajuste e Higienização de Armação', category: 'Serviços', sku: 'OT010', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 25.0, stock_qty: 999 },
      { name: 'Troca de Plaqueta / Parafuso', category: 'Serviços', sku: 'OT011', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 20.0, stock_qty: 999 },
    ],
  },
  suplementos: {
    theme_color: '#dc2626',
    default_icon: 'dumbbell',
    categories: [
      { name: 'Proteínas', type: 'product', color: '#dc2626' },
      { name: 'Performance', type: 'product', color: '#0f766e' },
      { name: 'Vitaminas', type: 'product', color: '#16a34a' },
      { name: 'Acessórios', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Whey Protein Concentrado 900g', category: 'Proteínas', sku: 'SP001', unit: 'UN', cost_price: 68.0, sale_price: 119.9, stock_qty: 28 },
      { name: 'Whey Protein Isolado 900g', category: 'Proteínas', sku: 'SP002', unit: 'UN', cost_price: 112.0, sale_price: 189.9, stock_qty: 16 },
      { name: 'Barra de Proteína Chocolate', category: 'Proteínas', sku: 'SP003', unit: 'UN', cost_price: 5.5, sale_price: 11.9, stock_qty: 60 },
      { name: 'Pasta de Amendoim Integral 1kg', category: 'Proteínas', sku: 'SP004', unit: 'UN', cost_price: 16.0, sale_price: 29.9, stock_qty: 30 },
      { name: 'Creatina Monohidratada 300g', category: 'Performance', sku: 'SP005', unit: 'UN', cost_price: 42.0, sale_price: 79.9, stock_qty: 35 },
      { name: 'Pré-Treino Frutas Vermelhas 300g', category: 'Performance', sku: 'SP006', unit: 'UN', cost_price: 48.0, sale_price: 89.9, stock_qty: 22 },
      { name: 'BCAA em Pó 200g', category: 'Performance', sku: 'SP007', unit: 'UN', cost_price: 28.0, sale_price: 54.9, stock_qty: 24 },
      { name: 'Ômega 3 1000mg 120caps', category: 'Vitaminas', sku: 'SP008', unit: 'FR', cost_price: 26.0, sale_price: 49.9, stock_qty: 28 },
      { name: 'Multivitamínico Esportivo 60caps', category: 'Vitaminas', sku: 'SP009', unit: 'FR', cost_price: 22.0, sale_price: 42.9, stock_qty: 30 },
      { name: 'Coqueteleira 700ml', category: 'Acessórios', sku: 'SP010', unit: 'UN', cost_price: 10.0, sale_price: 24.9, stock_qty: 30 },
      { name: 'Strap Musculação Par', category: 'Acessórios', sku: 'SP011', unit: 'PAR', cost_price: 16.0, sale_price: 39.9, stock_qty: 18 },
    ],
  },
  barbearia: {
    theme_color: '#1e293b',
    default_icon: 'scissors',
    categories: [
      { name: 'Cortes e Barba', type: 'service', color: '#0f766e' },
      { name: 'Tratamentos', type: 'service', color: '#7c3aed' },
      { name: 'Produtos', type: 'product', color: '#d97706' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Corte Masculino Degradê', category: 'Cortes e Barba', sku: 'BB001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 40.0, stock_qty: 999 },
      { name: 'Corte Social Tesoura', category: 'Cortes e Barba', sku: 'BB002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 38.0, stock_qty: 999 },
      { name: 'Barba Completa com Toalha', category: 'Cortes e Barba', sku: 'BB003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 35.0, stock_qty: 999 },
      { name: 'Combo Corte + Barba', category: 'Cortes e Barba', sku: 'BB004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 65.0, stock_qty: 999 },
      { name: 'Pezinho e Acabamento', category: 'Cortes e Barba', sku: 'BB005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 15.0, stock_qty: 999 },
      { name: 'Sobrancelha na Navalha', category: 'Tratamentos', sku: 'BB006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 18.0, stock_qty: 999 },
      { name: 'Hidratação Facial Negra', category: 'Tratamentos', sku: 'BB007', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 30.0, stock_qty: 999 },
      { name: 'Pomada Modeladora Matte 120g', category: 'Produtos', sku: 'BB008', unit: 'UN', cost_price: 18.0, sale_price: 39.9, stock_qty: 20 },
      { name: 'Óleo para Barba 30ml', category: 'Produtos', sku: 'BB009', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 18 },
      { name: 'Balm Pós-Barba 100ml', category: 'Produtos', sku: 'BB010', unit: 'UN', cost_price: 15.0, sale_price: 32.9, stock_qty: 18 },
      { name: 'Cerveja Long Neck', category: 'Bebidas', sku: 'BB011', unit: 'UN', cost_price: 4.5, sale_price: 10.0, stock_qty: 40 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'BRB12', unit: 'UN', cost_price: 2.6, sale_price: 6.0, stock_qty: 40 },
    ],
  },
  salao_beleza: {
    theme_color: '#db2777',
    default_icon: 'sparkles',
    categories: [
      { name: 'Cabelo', type: 'service', color: '#db2777' },
      { name: 'Unhas', type: 'service', color: '#7c3aed' },
      { name: 'Estética', type: 'service', color: '#0d9488' },
      { name: 'Produtos', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Corte Feminino', category: 'Cabelo', sku: 'SB001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Escova Modelada', category: 'Cabelo', sku: 'SB002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 55.0, stock_qty: 999 },
      { name: 'Hidratação Profunda', category: 'Cabelo', sku: 'SB003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 85.0, stock_qty: 999 },
      { name: 'Coloração Completa', category: 'Cabelo', sku: 'SB004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 160.0, stock_qty: 999 },
      { name: 'Manicure Simples', category: 'Unhas', sku: 'SB005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 30.0, stock_qty: 999 },
      { name: 'Pedicure Simples', category: 'Unhas', sku: 'SB006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 35.0, stock_qty: 999 },
      { name: 'Combo Manicure e Pedicure', category: 'Unhas', sku: 'SB007', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Design de Sobrancelha', category: 'Estética', sku: 'SB008', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 40.0, stock_qty: 999 },
      { name: 'Maquiagem Social', category: 'Estética', sku: 'SB009', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 130.0, stock_qty: 999 },
      { name: 'Máscara Capilar 500g', category: 'Produtos', sku: 'SB010', unit: 'UN', cost_price: 32.0, sale_price: 69.9, stock_qty: 16 },
      { name: 'Óleo Reparador de Pontas 60ml', category: 'Produtos', sku: 'SB011', unit: 'UN', cost_price: 18.0, sale_price: 42.0, stock_qty: 20 },
    ],
  },
  cosmeticos: {
    theme_color: '#e11d48',
    default_icon: 'sparkles',
    categories: [
      { name: 'Maquiagem', type: 'product', color: '#e11d48' },
      { name: 'Skincare', type: 'product', color: '#0d9488' },
      { name: 'Cabelos', type: 'product', color: '#7c3aed' },
      { name: 'Acessórios', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Base Líquida Matte 30ml', category: 'Maquiagem', sku: 'CS001', unit: 'UN', cost_price: 18.0, sale_price: 39.9, stock_qty: 28 },
      { name: 'Batom Líquido Nude', category: 'Maquiagem', sku: 'CS002', unit: 'UN', cost_price: 9.5, sale_price: 22.9, stock_qty: 40 },
      { name: 'Máscara de Cílios Volume', category: 'Maquiagem', sku: 'CS003', unit: 'UN', cost_price: 14.0, sale_price: 32.9, stock_qty: 30 },
      { name: 'Paleta de Sombras 12 Cores', category: 'Maquiagem', sku: 'CS004', unit: 'UN', cost_price: 22.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Sérum Facial Vitamina C 30ml', category: 'Skincare', sku: 'CS005', unit: 'UN', cost_price: 24.0, sale_price: 54.9, stock_qty: 22 },
      { name: 'Água Micelar 200ml', category: 'Skincare', sku: 'CS006', unit: 'UN', cost_price: 14.0, sale_price: 29.9, stock_qty: 30 },
      { name: 'Gel de Limpeza Facial 150g', category: 'Skincare', sku: 'CS007', unit: 'UN', cost_price: 15.0, sale_price: 34.9, stock_qty: 26 },
      { name: 'Shampoo Reconstrutor 300ml', category: 'Cabelos', sku: 'CS008', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 25 },
      { name: 'Condicionador Hidratação 300ml', category: 'Cabelos', sku: 'CS009', unit: 'UN', cost_price: 16.5, sale_price: 36.9, stock_qty: 25 },
      { name: 'Kit Pincéis Maquiagem 7un', category: 'Acessórios', sku: 'CS010', unit: 'JG', cost_price: 18.0, sale_price: 44.9, stock_qty: 20 },
      { name: 'Esponja de Maquiagem Gota', category: 'Acessórios', sku: 'CS011', unit: 'UN', cost_price: 4.5, sale_price: 12.9, stock_qty: 50 },
    ],
  },
  perfumaria: {
    theme_color: '#7c3aed',
    default_icon: 'sparkles',
    categories: [
      { name: 'Perfumes', type: 'product', color: '#7c3aed' },
      { name: 'Corpo e Banho', type: 'product', color: '#db2777' },
      { name: 'Ambiente', type: 'product', color: '#0d9488' },
      { name: 'Kits Presente', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Perfume Feminino Floral 100ml', category: 'Perfumes', sku: 'PF001', unit: 'UN', cost_price: 68.0, sale_price: 139.9, stock_qty: 16 },
      { name: 'Perfume Masculino Amadeirado 100ml', category: 'Perfumes', sku: 'PF002', unit: 'UN', cost_price: 72.0, sale_price: 149.9, stock_qty: 16 },
      { name: 'Colônia Infantil Suave 100ml', category: 'Perfumes', sku: 'PF003', unit: 'UN', cost_price: 22.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Body Splash Baunilha 200ml', category: 'Corpo e Banho', sku: 'PF004', unit: 'UN', cost_price: 22.0, sale_price: 49.9, stock_qty: 28 },
      { name: 'Creme Hidratante Corporal 400ml', category: 'Corpo e Banho', sku: 'PF005', unit: 'UN', cost_price: 24.0, sale_price: 52.9, stock_qty: 24 },
      { name: 'Sabonete Perfumado Kit 4un', category: 'Corpo e Banho', sku: 'PF006', unit: 'CX', cost_price: 16.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Difusor de Varetas Lavanda 250ml', category: 'Ambiente', sku: 'PF007', unit: 'UN', cost_price: 26.0, sale_price: 58.0, stock_qty: 18 },
      { name: 'Vela Aromática Baunilha', category: 'Ambiente', sku: 'PF008', unit: 'UN', cost_price: 19.0, sale_price: 44.9, stock_qty: 20 },
      { name: 'Kit Presente Miniaturas 3un', category: 'Kits Presente', sku: 'PF009', unit: 'CX', cost_price: 45.0, sale_price: 94.9, stock_qty: 14 },
      { name: 'Kit Banho Luxo Presente', category: 'Kits Presente', sku: 'PF010', unit: 'CX', cost_price: 52.0, sale_price: 109.9, stock_qty: 12 },
      { name: 'Sacola Presente Especial', category: 'Kits Presente', sku: 'PF011', unit: 'UN', cost_price: 2.5, sale_price: 7.9, stock_qty: 60 },
    ],
  },
  vestuario: {
    theme_color: '#db2777',
    default_icon: 'shirt',
    categories: [
      { name: 'Feminino', type: 'product', color: '#db2777' },
      { name: 'Masculino', type: 'product', color: '#1d4ed8' },
      { name: 'Básicos', type: 'product', color: '#475569' },
      { name: 'Acessórios', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Vestido Midi Estampado', category: 'Feminino', sku: 'VS001', unit: 'UN', cost_price: 62.0, sale_price: 149.9, stock_qty: 18 },
      { name: 'Calça Jeans Skinny', category: 'Feminino', sku: 'VS002', unit: 'UN', cost_price: 58.0, sale_price: 139.9, stock_qty: 24 },
      { name: 'Blusa Viscose Manga Curta', category: 'Feminino', sku: 'VS003', unit: 'UN', cost_price: 28.0, sale_price: 69.9, stock_qty: 30 },
      { name: 'Camiseta Básica Algodão Masculina', category: 'Masculino', sku: 'VS004', unit: 'UN', cost_price: 24.0, sale_price: 59.9, stock_qty: 40 },
      { name: 'Bermuda Sarja Masculina', category: 'Masculino', sku: 'VS005', unit: 'UN', cost_price: 42.0, sale_price: 99.9, stock_qty: 22 },
      { name: 'Camisa Polo Piquet', category: 'Masculino', sku: 'VS006', unit: 'UN', cost_price: 36.0, sale_price: 89.9, stock_qty: 25 },
      { name: 'Moletom Canguru Unissex', category: 'Básicos', sku: 'VS007', unit: 'UN', cost_price: 64.0, sale_price: 149.9, stock_qty: 16 },
      { name: 'Kit 3 Pares Meias Algodão', category: 'Básicos', sku: 'VS008', unit: 'PCT', cost_price: 12.0, sale_price: 29.9, stock_qty: 45 },
      { name: 'Cinto de Couro Sintético', category: 'Acessórios', sku: 'VS009', unit: 'UN', cost_price: 18.0, sale_price: 44.9, stock_qty: 30 },
      { name: 'Boné Aba Curva Clássico', category: 'Acessórios', sku: 'VS010', unit: 'UN', cost_price: 16.0, sale_price: 49.9, stock_qty: 25 },
      { name: 'Bolsa Tote Casual', category: 'Acessórios', sku: 'VS011', unit: 'UN', cost_price: 48.0, sale_price: 119.9, stock_qty: 14 },
    ],
  },
  calcados: {
    theme_color: '#1d4ed8',
    default_icon: 'footprints',
    categories: [
      { name: 'Tênis', type: 'product', color: '#1d4ed8' },
      { name: 'Sandálias', type: 'product', color: '#db2777' },
      { name: 'Social e Botas', type: 'product', color: '#475569' },
      { name: 'Infantil', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Tênis Esportivo Running 40', category: 'Tênis', sku: 'CL001', unit: 'PAR', cost_price: 95.0, sale_price: 199.9, stock_qty: 16 },
      { name: 'Tênis Casual Branco 38', category: 'Tênis', sku: 'CL002', unit: 'PAR', cost_price: 78.0, sale_price: 169.9, stock_qty: 18 },
      { name: 'Tênis Slip-On Preto 41', category: 'Tênis', sku: 'CL003', unit: 'PAR', cost_price: 68.0, sale_price: 149.9, stock_qty: 20 },
      { name: 'Sandália Rasteira Dourada 37', category: 'Sandálias', sku: 'CL004', unit: 'PAR', cost_price: 38.0, sale_price: 89.9, stock_qty: 22 },
      { name: 'Sandália Salto Bloco 36', category: 'Sandálias', sku: 'CL005', unit: 'PAR', cost_price: 62.0, sale_price: 139.9, stock_qty: 14 },
      { name: 'Chinelo Conforto 41', category: 'Sandálias', sku: 'CL006', unit: 'PAR', cost_price: 22.0, sale_price: 49.9, stock_qty: 35 },
      { name: 'Sapato Social Couro 42', category: 'Social e Botas', sku: 'CL007', unit: 'PAR', cost_price: 98.0, sale_price: 219.9, stock_qty: 12 },
      { name: 'Bota Chelsea Feminina 37', category: 'Social e Botas', sku: 'CL008', unit: 'PAR', cost_price: 92.0, sale_price: 209.9, stock_qty: 12 },
      { name: 'Tênis Infantil Velcro 30', category: 'Infantil', sku: 'CL009', unit: 'PAR', cost_price: 55.0, sale_price: 119.9, stock_qty: 18 },
      { name: 'Sandália Infantil Anatômica 26', category: 'Infantil', sku: 'CL010', unit: 'PAR', cost_price: 34.0, sale_price: 79.9, stock_qty: 20 },
      { name: 'Palmilha Gel Conforto', category: 'Social e Botas', sku: 'CL011', unit: 'PAR', cost_price: 11.0, sale_price: 29.9, stock_qty: 30 },
    ],
  },
  bijuterias: {
    theme_color: '#c026d3',
    default_icon: 'gem',
    categories: [
      { name: 'Colares', type: 'product', color: '#c026d3' },
      { name: 'Brincos', type: 'product', color: '#db2777' },
      { name: 'Pulseiras e Anéis', type: 'product', color: '#d97706' },
      { name: 'Organizadores', type: 'product', color: '#0f766e' },
    ],
    items: [
      { name: 'Colar Ponto de Luz Dourado', category: 'Colares', sku: 'BJ001', unit: 'UN', cost_price: 12.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Choker Corrente Delicada', category: 'Colares', sku: 'BJ002', unit: 'UN', cost_price: 9.0, sale_price: 27.9, stock_qty: 32 },
      { name: 'Colar Duplo Medalha', category: 'Colares', sku: 'BJ003', unit: 'UN', cost_price: 14.0, sale_price: 39.9, stock_qty: 25 },
      { name: 'Brinco Argola Média', category: 'Brincos', sku: 'BJ004', unit: 'PAR', cost_price: 8.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Brinco Pérola Clássico', category: 'Brincos', sku: 'BJ005', unit: 'PAR', cost_price: 6.5, sale_price: 19.9, stock_qty: 45 },
      { name: 'Brinco Gota Zircônia', category: 'Brincos', sku: 'BJ006', unit: 'PAR', cost_price: 11.0, sale_price: 32.9, stock_qty: 28 },
      { name: 'Pulseira Elos Prateada', category: 'Pulseiras e Anéis', sku: 'BJ007', unit: 'UN', cost_price: 10.0, sale_price: 29.9, stock_qty: 32 },
      { name: 'Kit 3 Anéis Reguláveis', category: 'Pulseiras e Anéis', sku: 'BJ008', unit: 'UN', cost_price: 11.0, sale_price: 32.0, stock_qty: 28 },
      { name: 'Tornozeleira Búzios', category: 'Pulseiras e Anéis', sku: 'BJ009', unit: 'UN', cost_price: 7.0, sale_price: 22.9, stock_qty: 30 },
      { name: 'Porta-Joias Viagem', category: 'Organizadores', sku: 'BJ010', unit: 'UN', cost_price: 19.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Bandeja Veludo Anéis', category: 'Organizadores', sku: 'BJ011', unit: 'UN', cost_price: 16.0, sale_price: 42.9, stock_qty: 18 },
    ],
  },
  lava_jato: {
    theme_color: '#0284c7',
    default_icon: 'car',
    categories: [
      { name: 'Lavagens', type: 'service', color: '#0284c7' },
      { name: 'Higienização', type: 'service', color: '#0f766e' },
      { name: 'Estética Rápida', type: 'service', color: '#7c3aed' },
      { name: 'Produtos', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Lavagem Simples (Carro Passeio)', category: 'Lavagens', sku: 'LJ001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 45.0, stock_qty: 999 },
      { name: 'Lavagem Completa + Cera', category: 'Lavagens', sku: 'LJ002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Lavagem SUV / Caminhonete', category: 'Lavagens', sku: 'LJ003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 90.0, stock_qty: 999 },
      { name: 'Lavagem de Moto', category: 'Lavagens', sku: 'LJ004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 30.0, stock_qty: 999 },
      { name: 'Ducha Rápida Externa', category: 'Lavagens', sku: 'LJ005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 25.0, stock_qty: 999 },
      { name: 'Higienização Interna de Bancos', category: 'Higienização', sku: 'LJ006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 180.0, stock_qty: 999 },
      { name: 'Oxi-Sanitização Interna', category: 'Higienização', sku: 'LJ007', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 95.0, stock_qty: 999 },
      { name: 'Lavagem de Motor a Seco', category: 'Estética Rápida', sku: 'LJ008', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 80.0, stock_qty: 999 },
      { name: 'Hidratação de Bancos de Couro', category: 'Estética Rápida', sku: 'LJ009', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 110.0, stock_qty: 999 },
      { name: 'Aromatizante Automotivo', category: 'Produtos', sku: 'LJ010', unit: 'UN', cost_price: 6.0, sale_price: 15.0, stock_qty: 40 },
      { name: 'Pretinho Pneu 500ml', category: 'Produtos', sku: 'LJ011', unit: 'UN', cost_price: 9.0, sale_price: 24.9, stock_qty: 28 },
      { name: 'Flanela Microfibra 40x40', category: 'Produtos', sku: 'LJ012', unit: 'UN', cost_price: 5.5, sale_price: 14.9, stock_qty: 35 },
    ],
  },
  oficina_mecanica: {
    theme_color: '#334155',
    default_icon: 'wrench',
    categories: [
      { name: 'Serviços Mecânicos', type: 'service', color: '#0f766e' },
      { name: 'Óleos e Filtros', type: 'product', color: '#d97706' },
      { name: 'Freios e Suspensão', type: 'product', color: '#dc2626' },
      { name: 'Revisão', type: 'service', color: '#2563eb' },
    ],
    items: [
      { name: 'Troca de Óleo + Filtro (Mão de Obra)', category: 'Serviços Mecânicos', sku: 'OF001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Alinhamento e Balanceamento', category: 'Serviços Mecânicos', sku: 'OF002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Troca de Correia Dentada (Mão de Obra)', category: 'Serviços Mecânicos', sku: 'OF003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 280.0, stock_qty: 999 },
      { name: 'Diagnóstico Scanner Eletrônico', category: 'Revisão', sku: 'OF004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 90.0, stock_qty: 999 },
      { name: 'Revisão Preventiva Completa', category: 'Revisão', sku: 'OF005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 220.0, stock_qty: 999 },
      { name: 'Óleo Sintético 5W30 1L', category: 'Óleos e Filtros', sku: 'OF006', unit: 'L', cost_price: 32.0, sale_price: 54.0, stock_qty: 48 },
      { name: 'Filtro de Óleo Universal', category: 'Óleos e Filtros', sku: 'OF007', unit: 'UN', cost_price: 18.0, sale_price: 35.0, stock_qty: 30 },
      { name: 'Filtro de Ar do Motor', category: 'Óleos e Filtros', sku: 'OF008', unit: 'UN', cost_price: 24.0, sale_price: 48.0, stock_qty: 20 },
      { name: 'Jogo Pastilha de Freio Dianteira', category: 'Freios e Suspensão', sku: 'OF009', unit: 'JG', cost_price: 68.0, sale_price: 129.0, stock_qty: 14 },
      { name: 'Disco de Freio Par', category: 'Freios e Suspensão', sku: 'OF010', unit: 'PAR', cost_price: 125.0, sale_price: 229.0, stock_qty: 10 },
      { name: 'Amortecedor Dianteiro Unidade', category: 'Freios e Suspensão', sku: 'OF011', unit: 'UN', cost_price: 165.0, sale_price: 295.0, stock_qty: 12 },
    ],
  },
  autopecas: {
    theme_color: '#475569',
    default_icon: 'cog',
    categories: [
      { name: 'Peças', type: 'product', color: '#475569' },
      { name: 'Lubrificantes', type: 'product', color: '#d97706' },
      { name: 'Elétrica', type: 'product', color: '#2563eb' },
      { name: 'Acessórios', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Lâmpada Farol H7 12V', category: 'Elétrica', sku: 'AP001', unit: 'UN', cost_price: 14.0, sale_price: 29.9, stock_qty: 40 },
      { name: 'Bateria Automotiva 60Ah', category: 'Elétrica', sku: 'AP002', unit: 'UN', cost_price: 260.0, sale_price: 429.0, stock_qty: 10 },
      { name: 'Jogo Vela de Ignição 4un', category: 'Elétrica', sku: 'AP003', unit: 'JG', cost_price: 52.0, sale_price: 98.0, stock_qty: 18 },
      { name: 'Correia Dentada Padrão', category: 'Peças', sku: 'AP004', unit: 'UN', cost_price: 45.0, sale_price: 89.0, stock_qty: 20 },
      { name: 'Filtro de Combustível', category: 'Peças', sku: 'AP005', unit: 'UN', cost_price: 15.0, sale_price: 32.0, stock_qty: 30 },
      { name: 'Bieleta de Suspensão', category: 'Peças', sku: 'AP006', unit: 'UN', cost_price: 34.0, sale_price: 68.0, stock_qty: 22 },
      { name: 'Fluido de Freio DOT4 500ml', category: 'Lubrificantes', sku: 'AP007', unit: 'UN', cost_price: 16.0, sale_price: 32.0, stock_qty: 28 },
      { name: 'Aditivo Radiador 1L', category: 'Lubrificantes', sku: 'AP008', unit: 'UN', cost_price: 18.0, sale_price: 36.0, stock_qty: 30 },
      { name: 'Óleo Semissintético 15W40 1L', category: 'Lubrificantes', sku: 'AP009', unit: 'L', cost_price: 24.0, sale_price: 42.0, stock_qty: 40 },
      { name: 'Palheta Limpador Parabrisa', category: 'Acessórios', sku: 'AP010', unit: 'UN', cost_price: 22.0, sale_price: 45.0, stock_qty: 32 },
      { name: 'Jogo Tapete Borracha 4pç', category: 'Acessórios', sku: 'AP011', unit: 'JG', cost_price: 48.0, sale_price: 94.9, stock_qty: 16 },
    ],
  },
  borracharia: {
    theme_color: '#1e293b',
    default_icon: 'circle-dot',
    categories: [
      { name: 'Serviços', type: 'service', color: '#0f766e' },
      { name: 'Pneus', type: 'product', color: '#334155' },
      { name: 'Câmaras e Bicos', type: 'product', color: '#0284c7' },
      { name: 'Acessórios', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Conserto de Pneu (Remendo)', category: 'Serviços', sku: 'BC001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 30.0, stock_qty: 999 },
      { name: 'Vulcanização de Pneu', category: 'Serviços', sku: 'BC002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Montagem e Balanceamento Roda', category: 'Serviços', sku: 'BC003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 35.0, stock_qty: 999 },
      { name: 'Rodízio de Pneus (4 rodas)', category: 'Serviços', sku: 'BC004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Calibragem / Bico Novo', category: 'Serviços', sku: 'BC005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 15.0, stock_qty: 999 },
      { name: 'Pneu Aro 14 175/65', category: 'Pneus', sku: 'BC006', unit: 'UN', cost_price: 210.0, sale_price: 329.0, stock_qty: 12 },
      { name: 'Pneu Aro 15 195/65', category: 'Pneus', sku: 'BC007', unit: 'UN', cost_price: 255.0, sale_price: 389.0, stock_qty: 10 },
      { name: 'Pneu Moto Traseiro 90/90-18', category: 'Pneus', sku: 'BC008', unit: 'UN', cost_price: 125.0, sale_price: 199.0, stock_qty: 12 },
      { name: 'Câmara de Ar Moto Aro 18', category: 'Câmaras e Bicos', sku: 'BC009', unit: 'UN', cost_price: 22.0, sale_price: 45.0, stock_qty: 20 },
      { name: 'Válvula / Bico Tubeless', category: 'Câmaras e Bicos', sku: 'BC010', unit: 'UN', cost_price: 4.0, sale_price: 12.0, stock_qty: 60 },
      { name: 'Spray Reparador de Pneu', category: 'Acessórios', sku: 'BC011', unit: 'UN', cost_price: 20.0, sale_price: 42.0, stock_qty: 20 },
    ],
  },
  estetica_automotiva: {
    theme_color: '#0e7490',
    default_icon: 'sparkles',
    categories: [
      { name: 'Estética', type: 'service', color: '#0e7490' },
      { name: 'Proteção', type: 'service', color: '#7c3aed' },
      { name: 'Interior', type: 'service', color: '#0f766e' },
      { name: 'Produtos', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Polimento Técnico', category: 'Estética', sku: 'EA001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 450.0, stock_qty: 999 },
      { name: 'Lavagem Detalhada', category: 'Estética', sku: 'EA002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 140.0, stock_qty: 999 },
      { name: 'Revitalização de Faróis (Par)', category: 'Estética', sku: 'EA003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 160.0, stock_qty: 999 },
      { name: 'Vitrificação de Pintura', category: 'Proteção', sku: 'EA004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 890.0, stock_qty: 999 },
      { name: 'Cristalização de Para-brisa', category: 'Proteção', sku: 'EA005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Impermeabilização de Bancos', category: 'Interior', sku: 'EA006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 260.0, stock_qty: 999 },
      { name: 'Higienização Interna Completa', category: 'Interior', sku: 'EA007', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 320.0, stock_qty: 999 },
      { name: 'Cera Carnaúba Premium 200g', category: 'Produtos', sku: 'EA008', unit: 'UN', cost_price: 38.0, sale_price: 79.9, stock_qty: 18 },
      { name: 'Shampoo Automotivo Neutro 1L', category: 'Produtos', sku: 'EA009', unit: 'UN', cost_price: 22.0, sale_price: 48.0, stock_qty: 24 },
      { name: 'Limpa Couro Condicionador 500ml', category: 'Produtos', sku: 'EA010', unit: 'UN', cost_price: 26.0, sale_price: 56.0, stock_qty: 20 },
      { name: 'Toalha Secagem Microfibra G', category: 'Produtos', sku: 'EA011', unit: 'UN', cost_price: 18.0, sale_price: 42.0, stock_qty: 24 },
    ],
  },
  eletronicos: {
    theme_color: '#2563eb',
    default_icon: 'cpu',
    categories: [
      { name: 'Áudio', type: 'product', color: '#2563eb' },
      { name: 'Energia', type: 'product', color: '#d97706' },
      { name: 'Acessórios', type: 'product', color: '#0f766e' },
      { name: 'Casa Inteligente', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Fone Bluetooth TWS', category: 'Áudio', sku: 'EL001', unit: 'UN', cost_price: 48.0, sale_price: 119.9, stock_qty: 24 },
      { name: 'Caixa de Som Portátil', category: 'Áudio', sku: 'EL002', unit: 'UN', cost_price: 75.0, sale_price: 169.9, stock_qty: 15 },
      { name: 'Headphone Gamer RGB', category: 'Áudio', sku: 'EL003', unit: 'UN', cost_price: 68.0, sale_price: 149.9, stock_qty: 18 },
      { name: 'Carregador Rápido USB-C 20W', category: 'Energia', sku: 'EL004', unit: 'UN', cost_price: 24.0, sale_price: 59.9, stock_qty: 40 },
      { name: 'Power Bank 10.000mAh', category: 'Energia', sku: 'EL005', unit: 'UN', cost_price: 58.0, sale_price: 129.9, stock_qty: 18 },
      { name: 'Filtro de Linha 5 Tomadas', category: 'Energia', sku: 'EL006', unit: 'UN', cost_price: 22.0, sale_price: 49.9, stock_qty: 30 },
      { name: 'Cabo USB-C Reforçado 1,5m', category: 'Acessórios', sku: 'EL007', unit: 'UN', cost_price: 12.0, sale_price: 34.9, stock_qty: 50 },
      { name: 'Suporte Veicular Magnético', category: 'Acessórios', sku: 'EL008', unit: 'UN', cost_price: 14.0, sale_price: 39.9, stock_qty: 35 },
      { name: 'Cabo HDMI 4K 2m', category: 'Acessórios', sku: 'EL009', unit: 'UN', cost_price: 16.0, sale_price: 39.9, stock_qty: 30 },
      { name: 'Lâmpada Inteligente Wi-Fi RGB', category: 'Casa Inteligente', sku: 'EL010', unit: 'UN', cost_price: 28.0, sale_price: 64.9, stock_qty: 28 },
      { name: 'Tomada Inteligente Wi-Fi', category: 'Casa Inteligente', sku: 'EL011', unit: 'UN', cost_price: 34.0, sale_price: 74.9, stock_qty: 22 },
    ],
  },
  loja_celulares: {
    theme_color: '#1d4ed8',
    default_icon: 'smartphone',
    categories: [
      { name: 'Capinhas e Películas', type: 'product', color: '#0f766e' },
      { name: 'Acessórios', type: 'product', color: '#2563eb' },
      { name: 'Áudio e Smartwatch', type: 'product', color: '#d97706' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Película de Vidro 3D', category: 'Capinhas e Películas', sku: 'LCEL01', unit: 'UN', cost_price: 4.5, sale_price: 25.0, stock_qty: 120 },
      { name: 'Película Privacidade Fosca', category: 'Capinhas e Películas', sku: 'LCEL02', unit: 'UN', cost_price: 7.0, sale_price: 35.0, stock_qty: 70 },
      { name: 'Capinha Silicone Premium', category: 'Capinhas e Películas', sku: 'LCEL03', unit: 'UN', cost_price: 9.0, sale_price: 35.0, stock_qty: 80 },
      { name: 'Capinha MagSafe Transparente', category: 'Capinhas e Películas', sku: 'LCEL04', unit: 'UN', cost_price: 15.0, sale_price: 49.9, stock_qty: 50 },
      { name: 'Carregador Turbo Original', category: 'Acessórios', sku: 'LCEL05', unit: 'UN', cost_price: 32.0, sale_price: 79.9, stock_qty: 30 },
      { name: 'Cabo Lightning Reforçado 1m', category: 'Acessórios', sku: 'LCEL06', unit: 'UN', cost_price: 12.0, sale_price: 34.9, stock_qty: 45 },
      { name: 'Carregador Veicular Dual USB', category: 'Acessórios', sku: 'LCEL07', unit: 'UN', cost_price: 14.0, sale_price: 39.9, stock_qty: 32 },
      { name: 'Fone com Fio P2', category: 'Áudio e Smartwatch', sku: 'LCEL08', unit: 'UN', cost_price: 8.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Smartwatch Esportivo Bluetooth', category: 'Áudio e Smartwatch', sku: 'LCEL09', unit: 'UN', cost_price: 78.0, sale_price: 169.9, stock_qty: 15 },
      { name: 'Aplicação de Película', category: 'Serviços', sku: 'LCEL10', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 10.0, stock_qty: 999 },
      { name: 'Configuração Inicial e Migração', category: 'Serviços', sku: 'LCEL11', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 50.0, stock_qty: 999 },
    ],
  },
  informatica: {
    theme_color: '#0369a1',
    default_icon: 'laptop',
    categories: [
      { name: 'Periféricos', type: 'product', color: '#0369a1' },
      { name: 'Armazenamento', type: 'product', color: '#0f766e' },
      { name: 'Redes e Cabos', type: 'product', color: '#d97706' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Mouse Sem Fio Óptico', category: 'Periféricos', sku: 'IN001', unit: 'UN', cost_price: 24.0, sale_price: 54.9, stock_qty: 30 },
      { name: 'Teclado USB ABNT2', category: 'Periféricos', sku: 'IN002', unit: 'UN', cost_price: 32.0, sale_price: 69.9, stock_qty: 24 },
      { name: 'Webcam Full HD 1080p', category: 'Periféricos', sku: 'IN003', unit: 'UN', cost_price: 75.0, sale_price: 159.9, stock_qty: 14 },
      { name: 'Mousepad Gamer Speed G', category: 'Periféricos', sku: 'IN004', unit: 'UN', cost_price: 18.0, sale_price: 44.9, stock_qty: 25 },
      { name: 'SSD SATA 480GB', category: 'Armazenamento', sku: 'IN005', unit: 'UN', cost_price: 145.0, sale_price: 249.0, stock_qty: 14 },
      { name: 'Pen Drive 64GB USB 3.0', category: 'Armazenamento', sku: 'IN006', unit: 'UN', cost_price: 26.0, sale_price: 59.9, stock_qty: 35 },
      { name: 'Memória RAM DDR4 8GB', category: 'Armazenamento', sku: 'IN007', unit: 'UN', cost_price: 98.0, sale_price: 179.0, stock_qty: 16 },
      { name: 'Roteador Wi-Fi Dual Band', category: 'Redes e Cabos', sku: 'IN008', unit: 'UN', cost_price: 115.0, sale_price: 199.0, stock_qty: 12 },
      { name: 'Cabo de Rede Cat6 5m', category: 'Redes e Cabos', sku: 'IN009', unit: 'UN', cost_price: 12.0, sale_price: 29.9, stock_qty: 30 },
      { name: 'Formatação e Backup', category: 'Serviços', sku: 'IN010', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Limpeza Interna e Pasta Térmica', category: 'Serviços', sku: 'IN011', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 100.0, stock_qty: 999 },
    ],
  },
  assistencia_tecnica: {
    theme_color: '#7c3aed',
    default_icon: 'wrench',
    categories: [
      { name: 'Manutenção', type: 'service', color: '#7c3aed' },
      { name: 'Software', type: 'service', color: '#0f766e' },
      { name: 'Peças', type: 'product', color: '#2563eb' },
      { name: 'Acessórios', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Troca de Tela Smartphone', category: 'Manutenção', sku: 'ATEX01', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 260.0, stock_qty: 999 },
      { name: 'Troca de Bateria Smartphone', category: 'Manutenção', sku: 'ATEX02', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 140.0, stock_qty: 999 },
      { name: 'Limpeza de Conector de Carga', category: 'Manutenção', sku: 'ATEX03', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 60.0, stock_qty: 999 },
      { name: 'Desoxidação por Líquido', category: 'Manutenção', sku: 'ATEX04', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 180.0, stock_qty: 999 },
      { name: 'Remoção de Vírus e Otimização', category: 'Software', sku: 'ATEX05', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 90.0, stock_qty: 999 },
      { name: 'Reinstalação de Sistema', category: 'Software', sku: 'ATEX06', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 110.0, stock_qty: 999 },
      { name: 'Conector USB-C Reposição', category: 'Peças', sku: 'ATEX07', unit: 'UN', cost_price: 18.0, sale_price: 45.0, stock_qty: 30 },
      { name: 'Flex Botão Power / Volume', category: 'Peças', sku: 'ATEX08', unit: 'UN', cost_price: 14.0, sale_price: 38.0, stock_qty: 24 },
      { name: 'Bateria Universal Notebook', category: 'Peças', sku: 'ATEX09', unit: 'UN', cost_price: 95.0, sale_price: 189.0, stock_qty: 10 },
      { name: 'Cabo Dados Reforçado', category: 'Acessórios', sku: 'ATEX10', unit: 'UN', cost_price: 10.0, sale_price: 29.9, stock_qty: 40 },
      { name: 'Carregador Notebook Universal', category: 'Acessórios', sku: 'ATEX11', unit: 'UN', cost_price: 42.0, sale_price: 94.9, stock_qty: 16 },
    ],
  },
  pet_shop: {
    theme_color: '#0d9488',
    default_icon: 'paw-print',
    categories: [
      { name: 'Rações', type: 'product', color: '#d97706' },
      { name: 'Petiscos e Brinquedos', type: 'product', color: '#db2777' },
      { name: 'Higiene', type: 'product', color: '#0d9488' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Ração Cães Adultos 10kg', category: 'Rações', sku: 'PT001', unit: 'UN', cost_price: 74.0, sale_price: 119.9, stock_qty: 20 },
      { name: 'Ração Cães Filhotes 3kg', category: 'Rações', sku: 'PT002', unit: 'UN', cost_price: 34.0, sale_price: 58.9, stock_qty: 25 },
      { name: 'Ração Gatos Castrados 3kg', category: 'Rações', sku: 'PT003', unit: 'UN', cost_price: 46.0, sale_price: 74.9, stock_qty: 24 },
      { name: 'Sachê Gatos Carne 85g', category: 'Petiscos e Brinquedos', sku: 'PT004', unit: 'UN', cost_price: 1.9, sale_price: 3.9, stock_qty: 100 },
      { name: 'Biscoito Ossinho 500g', category: 'Petiscos e Brinquedos', sku: 'PT005', unit: 'UN', cost_price: 11.0, sale_price: 22.9, stock_qty: 30 },
      { name: 'Mordedor Corda Colorida', category: 'Petiscos e Brinquedos', sku: 'PT006', unit: 'UN', cost_price: 8.0, sale_price: 19.9, stock_qty: 28 },
      { name: 'Areia Higiênica 4kg', category: 'Higiene', sku: 'PT007', unit: 'UN', cost_price: 11.0, sale_price: 21.9, stock_qty: 40 },
      { name: 'Shampoo Pet Neutro 500ml', category: 'Higiene', sku: 'PT008', unit: 'UN', cost_price: 12.0, sale_price: 26.9, stock_qty: 30 },
      { name: 'Tapete Higiênico 30un', category: 'Higiene', sku: 'PT009', unit: 'PCT', cost_price: 38.0, sale_price: 64.9, stock_qty: 22 },
      { name: 'Banho e Tosa Porte Pequeno', category: 'Serviços', sku: 'PT010', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 65.0, stock_qty: 999 },
      { name: 'Banho Simples Porte Médio', category: 'Serviços', sku: 'PT011', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 55.0, stock_qty: 999 },
    ],
  },
  agropecuaria: {
    theme_color: '#15803d',
    default_icon: 'sprout',
    categories: [
      { name: 'Rações', type: 'product', color: '#d97706' },
      { name: 'Jardinagem', type: 'product', color: '#16a34a' },
      { name: 'Veterinária', type: 'product', color: '#2563eb' },
      { name: 'Ferramentas', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Ração Bovina Balanceada 25kg', category: 'Rações', sku: 'AG001', unit: 'SC', cost_price: 58.0, sale_price: 89.0, stock_qty: 30 },
      { name: 'Milho em Grãos 10kg', category: 'Rações', sku: 'AG002', unit: 'SC', cost_price: 18.0, sale_price: 29.9, stock_qty: 45 },
      { name: 'Ração Aves Postura 20kg', category: 'Rações', sku: 'AG003', unit: 'SC', cost_price: 46.0, sale_price: 72.0, stock_qty: 24 },
      { name: 'Sal Mineral 25kg', category: 'Rações', sku: 'AG004', unit: 'SC', cost_price: 42.0, sale_price: 68.0, stock_qty: 20 },
      { name: 'Adubo Orgânico 5kg', category: 'Jardinagem', sku: 'AG005', unit: 'UN', cost_price: 11.0, sale_price: 22.9, stock_qty: 35 },
      { name: 'Pulverizador Manual 2L', category: 'Jardinagem', sku: 'AG006', unit: 'UN', cost_price: 24.0, sale_price: 49.9, stock_qty: 18 },
      { name: 'Semente Hortaliças Sortidas', category: 'Jardinagem', sku: 'AG007', unit: 'UN', cost_price: 2.5, sale_price: 6.5, stock_qty: 60 },
      { name: 'Carrapaticida Spray 500ml', category: 'Veterinária', sku: 'AG008', unit: 'UN', cost_price: 18.0, sale_price: 36.0, stock_qty: 22 },
      { name: 'Vermífugo Oral Bovino', category: 'Veterinária', sku: 'AG009', unit: 'UN', cost_price: 28.0, sale_price: 54.0, stock_qty: 18 },
      { name: 'Luva de Raspa Couro', category: 'Ferramentas', sku: 'AG010', unit: 'PAR', cost_price: 12.0, sale_price: 24.9, stock_qty: 30 },
      { name: 'Enxada Larga com Cabo', category: 'Ferramentas', sku: 'AG011', unit: 'UN', cost_price: 29.0, sale_price: 58.0, stock_qty: 15 },
    ],
  },
  material_construcao: {
    theme_color: '#ea580c',
    default_icon: 'hammer',
    categories: [
      { name: 'Básicos', type: 'product', color: '#475569' },
      { name: 'Pintura', type: 'product', color: '#0284c7' },
      { name: 'Elétrica e Hidráulica', type: 'product', color: '#7c3aed' },
      { name: 'Ferramentas', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Cimento CP-II 50kg', category: 'Básicos', sku: 'MTC01', unit: 'SC', cost_price: 29.0, sale_price: 38.9, stock_qty: 80 },
      { name: 'Argamassa AC-II 20kg', category: 'Básicos', sku: 'MTC02', unit: 'SC', cost_price: 18.0, sale_price: 27.9, stock_qty: 60 },
      { name: 'Rejunte Flexível 1kg', category: 'Básicos', sku: 'MTC03', unit: 'UN', cost_price: 5.5, sale_price: 11.9, stock_qty: 50 },
      { name: 'Tinta Acrílica Branca 3,6L', category: 'Pintura', sku: 'MTC04', unit: 'UN', cost_price: 68.0, sale_price: 109.9, stock_qty: 24 },
      { name: 'Rolo de Lã 23cm', category: 'Pintura', sku: 'MTC05', unit: 'UN', cost_price: 14.0, sale_price: 28.9, stock_qty: 35 },
      { name: 'Fita Crepe 48mm x 50m', category: 'Pintura', sku: 'MTC06', unit: 'UN', cost_price: 6.5, sale_price: 14.9, stock_qty: 45 },
      { name: 'Cano PVC Soldável 25mm 3m', category: 'Elétrica e Hidráulica', sku: 'MTC07', unit: 'UN', cost_price: 11.0, sale_price: 19.9, stock_qty: 40 },
      { name: 'Fita Isolante 20m', category: 'Elétrica e Hidráulica', sku: 'MTC08', unit: 'UN', cost_price: 4.5, sale_price: 9.9, stock_qty: 60 },
      { name: 'Tomada Dupla 10A Embutir', category: 'Elétrica e Hidráulica', sku: 'MTC09', unit: 'UN', cost_price: 9.0, sale_price: 18.9, stock_qty: 35 },
      { name: 'Trena Emborrachada 5m', category: 'Ferramentas', sku: 'MTC10', unit: 'UN', cost_price: 16.0, sale_price: 32.9, stock_qty: 28 },
      { name: 'Nível de Alumínio 30cm', category: 'Ferramentas', sku: 'MTC11', unit: 'UN', cost_price: 14.0, sale_price: 29.9, stock_qty: 20 },
    ],
  },
  ferragens: {
    theme_color: '#334155',
    default_icon: 'wrench',
    categories: [
      { name: 'Ferramentas', type: 'product', color: '#d97706' },
      { name: 'Fixação', type: 'product', color: '#475569' },
      { name: 'Hidráulica', type: 'product', color: '#0284c7' },
      { name: 'Segurança', type: 'product', color: '#dc2626' },
    ],
    items: [
      { name: 'Martelo Unha 27mm', category: 'Ferramentas', sku: 'FR001', unit: 'UN', cost_price: 24.0, sale_price: 49.9, stock_qty: 20 },
      { name: 'Chave Phillips Média', category: 'Ferramentas', sku: 'FR002', unit: 'UN', cost_price: 9.0, sale_price: 19.9, stock_qty: 35 },
      { name: 'Alicate Universal 8"', category: 'Ferramentas', sku: 'FR003', unit: 'UN', cost_price: 22.0, sale_price: 44.9, stock_qty: 24 },
      { name: 'Jogo Chaves Allen 9pç', category: 'Ferramentas', sku: 'FR004', unit: 'JG', cost_price: 18.0, sale_price: 39.9, stock_qty: 18 },
      { name: 'Caixa Parafuso Bucha 6mm (50un)', category: 'Fixação', sku: 'FR005', unit: 'CX', cost_price: 11.0, sale_price: 24.9, stock_qty: 40 },
      { name: 'Prego com Cabeça 17x21 1kg', category: 'Fixação', sku: 'FR006', unit: 'KG', cost_price: 12.0, sale_price: 24.9, stock_qty: 30 },
      { name: 'Cola Instantânea 20g', category: 'Fixação', sku: 'FR007', unit: 'UN', cost_price: 5.5, sale_price: 12.9, stock_qty: 50 },
      { name: 'Fita Veda Rosca 18mm', category: 'Hidráulica', sku: 'FR008', unit: 'UN', cost_price: 2.8, sale_price: 6.5, stock_qty: 80 },
      { name: 'Torneira Pia Cozinha 1/2"', category: 'Hidráulica', sku: 'FR009', unit: 'UN', cost_price: 24.0, sale_price: 49.9, stock_qty: 18 },
      { name: 'Cadeado Latão 35mm', category: 'Segurança', sku: 'FR010', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 28 },
      { name: 'Óculos de Proteção Transparente', category: 'Segurança', sku: 'FR011', unit: 'UN', cost_price: 5.0, sale_price: 12.9, stock_qty: 40 },
    ],
  },
  floricultura: {
    theme_color: '#16a34a',
    default_icon: 'flower',
    categories: [
      { name: 'Flores', type: 'product', color: '#db2777' },
      { name: 'Plantas', type: 'product', color: '#16a34a' },
      { name: 'Vasos', type: 'product', color: '#d97706' },
      { name: 'Presentes', type: 'product', color: '#7c3aed' },
    ],
    items: [
      { name: 'Buquê de Rosas Vermelhas (12un)', category: 'Flores', sku: 'FL001', unit: 'UN', cost_price: 45.0, sale_price: 99.0, stock_qty: 12 },
      { name: 'Orquídea Phalaenopsis', category: 'Flores', sku: 'FL002', unit: 'UN', cost_price: 32.0, sale_price: 69.9, stock_qty: 16 },
      { name: 'Buquê Girassol Campo', category: 'Flores', sku: 'FL003', unit: 'UN', cost_price: 34.0, sale_price: 75.0, stock_qty: 14 },
      { name: 'Suculenta Mini Pote 6', category: 'Plantas', sku: 'FL004', unit: 'UN', cost_price: 4.5, sale_price: 12.0, stock_qty: 40 },
      { name: 'Cacto Decorativo Vasinho', category: 'Plantas', sku: 'FL005', unit: 'UN', cost_price: 6.0, sale_price: 16.0, stock_qty: 30 },
      { name: 'Samambaia Americana Cuia', category: 'Plantas', sku: 'FL006', unit: 'UN', cost_price: 19.0, sale_price: 44.9, stock_qty: 15 },
      { name: 'Substrato para Flores 2kg', category: 'Plantas', sku: 'FL007', unit: 'UN', cost_price: 7.5, sale_price: 16.9, stock_qty: 30 },
      { name: 'Vaso Cerâmica Médio', category: 'Vasos', sku: 'FL008', unit: 'UN', cost_price: 18.0, sale_price: 42.0, stock_qty: 20 },
      { name: 'Cachepô Fibra Natural', category: 'Vasos', sku: 'FL009', unit: 'UN', cost_price: 15.0, sale_price: 36.0, stock_qty: 20 },
      { name: 'Cesta Café + Flores', category: 'Presentes', sku: 'FL010', unit: 'UN', cost_price: 68.0, sale_price: 159.0, stock_qty: 8 },
      { name: 'Cartão Mensagem Especial', category: 'Presentes', sku: 'FL011', unit: 'UN', cost_price: 2.0, sale_price: 8.0, stock_qty: 80 },
    ],
  },
  variedades: {
    theme_color: '#0f766e',
    default_icon: 'package',
    categories: [
      { name: 'Utilidades', type: 'product', color: '#0f766e' },
      { name: 'Presentes', type: 'product', color: '#db2777' },
      { name: 'Papelaria', type: 'product', color: '#0284c7' },
      { name: 'Organização', type: 'product', color: '#d97706' },
    ],
    items: [
      { name: 'Garrafa Térmica 1L', category: 'Utilidades', sku: 'VR001', unit: 'UN', cost_price: 22.0, sale_price: 44.9, stock_qty: 24 },
      { name: 'Conjunto Potes Herméticos 3pç', category: 'Utilidades', sku: 'VR002', unit: 'JG', cost_price: 14.0, sale_price: 29.9, stock_qty: 30 },
      { name: 'Pilha Alcalina AA 4un', category: 'Utilidades', sku: 'VR003', unit: 'PCT', cost_price: 8.0, sale_price: 17.9, stock_qty: 50 },
      { name: 'Guarda-Chuva Reforçado', category: 'Utilidades', sku: 'VR004', unit: 'UN', cost_price: 16.0, sale_price: 34.9, stock_qty: 28 },
      { name: 'Caneca Porcelana Decorada', category: 'Presentes', sku: 'VR005', unit: 'UN', cost_price: 9.5, sale_price: 24.9, stock_qty: 40 },
      { name: 'Porta-Retrato 15x20', category: 'Presentes', sku: 'VR006', unit: 'UN', cost_price: 8.0, sale_price: 19.9, stock_qty: 35 },
      { name: 'Pelúcia Urso Pequeno', category: 'Presentes', sku: 'VR007', unit: 'UN', cost_price: 15.0, sale_price: 38.0, stock_qty: 20 },
      { name: 'Caderno Espiral 96 Folhas', category: 'Papelaria', sku: 'VR008', unit: 'UN', cost_price: 7.2, sale_price: 15.9, stock_qty: 45 },
      { name: 'Tesoura Multiuso', category: 'Papelaria', sku: 'VR009', unit: 'UN', cost_price: 5.5, sale_price: 12.9, stock_qty: 40 },
      { name: 'Caixa Organizadora 20L', category: 'Organização', sku: 'VR010', unit: 'UN', cost_price: 18.0, sale_price: 39.9, stock_qty: 22 },
      { name: 'Kit 6 Cabides Reforçados', category: 'Organização', sku: 'VR011', unit: 'PCT', cost_price: 9.0, sale_price: 19.9, stock_qty: 30 },
    ],
  },
  papelaria: {
    theme_color: '#0284c7',
    default_icon: 'book-open',
    categories: [
      { name: 'Escolar', type: 'product', color: '#0284c7' },
      { name: 'Escritório', type: 'product', color: '#475569' },
      { name: 'Artes', type: 'product', color: '#db2777' },
      { name: 'Serviços', type: 'service', color: '#7c3aed' },
    ],
    items: [
      { name: 'Caderno Universitário 10 Mat.', category: 'Escolar', sku: 'PP001', unit: 'UN', cost_price: 14.0, sale_price: 28.9, stock_qty: 40 },
      { name: 'Caixa Lápis de Cor 12 cores', category: 'Escolar', sku: 'PP002', unit: 'CX', cost_price: 9.5, sale_price: 21.9, stock_qty: 35 },
      { name: 'Borracha Branca Macia', category: 'Escolar', sku: 'PP003', unit: 'UN', cost_price: 1.0, sale_price: 3.0, stock_qty: 120 },
      { name: 'Apontador com Depósito', category: 'Escolar', sku: 'PP004', unit: 'UN', cost_price: 2.0, sale_price: 5.5, stock_qty: 80 },
      { name: 'Caneta Esferográfica Azul', category: 'Escritório', sku: 'PP005', unit: 'UN', cost_price: 0.9, sale_price: 2.5, stock_qty: 200 },
      { name: 'Resma Papel A4 500 Folhas', category: 'Escritório', sku: 'PP006', unit: 'PCT', cost_price: 22.0, sale_price: 34.9, stock_qty: 30 },
      { name: 'Marca-Texto Amarelo', category: 'Escritório', sku: 'PP007', unit: 'UN', cost_price: 2.5, sale_price: 6.5, stock_qty: 60 },
      { name: 'Bloco Post-it 100 Folhas', category: 'Escritório', sku: 'PP008', unit: 'UN', cost_price: 4.0, sale_price: 9.9, stock_qty: 50 },
      { name: 'Tinta Guache 6 Cores', category: 'Artes', sku: 'PP009', unit: 'CX', cost_price: 5.5, sale_price: 12.9, stock_qty: 32 },
      { name: 'Impressão Colorida A4', category: 'Serviços', sku: 'PP010', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 2.0, stock_qty: 999 },
      { name: 'Encadernação Espiral', category: 'Serviços', sku: 'PP011', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 8.0, stock_qty: 999 },
    ],
  },
  grafica: {
    theme_color: '#4338ca',
    default_icon: 'printer',
    categories: [
      { name: 'Impressões', type: 'service', color: '#0284c7' },
      { name: 'Comunicação Visual', type: 'service', color: '#4338ca' },
      { name: 'Brindes', type: 'product', color: '#db2777' },
      { name: 'Design', type: 'service', color: '#0f766e' },
    ],
    items: [
      { name: 'Cartão de Visita (1000un)', category: 'Impressões', sku: 'GF001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Panfletos A5 (1000un)', category: 'Impressões', sku: 'GF002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 190.0, stock_qty: 999 },
      { name: 'Bloco Receituário (100fl)', category: 'Impressões', sku: 'GF003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 38.0, stock_qty: 999 },
      { name: 'Banner Lona 90x120cm', category: 'Comunicação Visual', sku: 'GF004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 85.0, stock_qty: 999 },
      { name: 'Adesivo Vinil Recorte m²', category: 'Comunicação Visual', sku: 'GF005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Placa ACM Fachada (m²)', category: 'Comunicação Visual', sku: 'GF006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 290.0, stock_qty: 999 },
      { name: 'Caneca Personalizada', category: 'Brindes', sku: 'GF007', unit: 'UN', cost_price: 14.0, sale_price: 38.0, stock_qty: 30 },
      { name: 'Camiseta Estampada Sublimação', category: 'Brindes', sku: 'GF008', unit: 'UN', cost_price: 18.0, sale_price: 45.0, stock_qty: 24 },
      { name: 'Chaveiro Acrílico Personalizado', category: 'Brindes', sku: 'GF009', unit: 'UN', cost_price: 2.5, sale_price: 8.5, stock_qty: 80 },
      { name: 'Arte Final / Criação de Logo', category: 'Design', sku: 'GF010', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 180.0, stock_qty: 999 },
      { name: 'Ajuste de Arte para Impressão', category: 'Design', sku: 'GF011', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 35.0, stock_qty: 999 },
    ],
  },
  tabacaria: {
    theme_color: '#3f3f46',
    default_icon: 'flame',
    categories: [
      { name: 'Essências', type: 'product', color: '#d97706' },
      { name: 'Acessórios', type: 'product', color: '#475569' },
      { name: 'Headshop', type: 'product', color: '#7c3aed' },
      { name: 'Bebidas', type: 'product', color: '#0284c7' },
    ],
    items: [
      { name: 'Essência Menta 50g', category: 'Essências', sku: 'TB001', unit: 'UN', cost_price: 8.5, sale_price: 16.0, stock_qty: 60 },
      { name: 'Essência Frutas Tropicais 50g', category: 'Essências', sku: 'TB002', unit: 'UN', cost_price: 8.5, sale_price: 16.0, stock_qty: 55 },
      { name: 'Essência Limão Siciliano 50g', category: 'Essências', sku: 'TB003', unit: 'UN', cost_price: 8.5, sale_price: 16.0, stock_qty: 50 },
      { name: 'Carvão Coco 1kg', category: 'Acessórios', sku: 'TB004', unit: 'CX', cost_price: 24.0, sale_price: 42.0, stock_qty: 30 },
      { name: 'Isqueiro Recarregável', category: 'Acessórios', sku: 'TB005', unit: 'UN', cost_price: 4.0, sale_price: 10.0, stock_qty: 50 },
      { name: 'Folha Alumínio Narguilé', category: 'Acessórios', sku: 'TB006', unit: 'PCT', cost_price: 6.0, sale_price: 14.0, stock_qty: 40 },
      { name: 'Seda Slim King Size', category: 'Headshop', sku: 'TB007', unit: 'UN', cost_price: 2.5, sale_price: 6.5, stock_qty: 100 },
      { name: 'Piteira de Papel Bloco', category: 'Headshop', sku: 'TB008', unit: 'UN', cost_price: 2.0, sale_price: 5.5, stock_qty: 80 },
      { name: 'Cinzeiro de Silicone', category: 'Headshop', sku: 'TB009', unit: 'UN', cost_price: 11.0, sale_price: 24.9, stock_qty: 25 },
      { name: 'Energético 269ml', category: 'Bebidas', sku: 'TB010', unit: 'UN', cost_price: 4.8, sale_price: 9.0, stock_qty: 48 },
      { name: 'Refrigerante Lata 350ml', category: 'Bebidas', sku: 'TB011', unit: 'UN', cost_price: 2.6, sale_price: 6.0, stock_qty: 60 },
    ],
  },
  lavanderia: {
    theme_color: '#0891b2',
    default_icon: 'shirt',
    categories: [
      { name: 'Lavagem', type: 'service', color: '#0284c7' },
      { name: 'Passadoria', type: 'service', color: '#0f766e' },
      { name: 'Especiais', type: 'service', color: '#7c3aed' },
      { name: 'Produtos', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Lavagem Cesto até 10kg', category: 'Lavagem', sku: 'LV001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 55.0, stock_qty: 999 },
      { name: 'Lavagem Peça Avulsa', category: 'Lavagem', sku: 'LV002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 14.0, stock_qty: 999 },
      { name: 'Secagem Expressa', category: 'Lavagem', sku: 'LV003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 25.0, stock_qty: 999 },
      { name: 'Passadoria de Camisa Social', category: 'Passadoria', sku: 'LV004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 12.0, stock_qty: 999 },
      { name: 'Passadoria Calça Social', category: 'Passadoria', sku: 'LV005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 14.0, stock_qty: 999 },
      { name: 'Pacote Passadoria 10 Peças', category: 'Passadoria', sku: 'LV006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 89.0, stock_qty: 999 },
      { name: 'Lavagem de Edredom Casal', category: 'Especiais', sku: 'LV007', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 48.0, stock_qty: 999 },
      { name: 'Lavagem de Terno Completo', category: 'Especiais', sku: 'LV008', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 65.0, stock_qty: 999 },
      { name: 'Lavagem de Tênis', category: 'Especiais', sku: 'LV009', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 38.0, stock_qty: 999 },
      { name: 'Tira-Manchas Spray 300ml', category: 'Produtos', sku: 'LV010', unit: 'UN', cost_price: 11.0, sale_price: 24.9, stock_qty: 20 },
      { name: 'Água Perfumada Roupas 500ml', category: 'Produtos', sku: 'LV011', unit: 'UN', cost_price: 12.0, sale_price: 26.9, stock_qty: 24 },
    ],
  },
  servicos: {
    theme_color: '#0f766e',
    default_icon: 'briefcase',
    categories: [
      { name: 'Atendimentos', type: 'service', color: '#0f766e' },
      { name: 'Manutenção', type: 'service', color: '#7c3aed' },
      { name: 'Consultoria', type: 'service', color: '#0284c7' },
      { name: 'Materiais', type: 'product', color: '#475569' },
    ],
    items: [
      { name: 'Atendimento Técnico (Hora)', category: 'Atendimentos', sku: 'SR001', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 90.0, stock_qty: 999 },
      { name: 'Visita e Orçamento', category: 'Atendimentos', sku: 'SR002', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 50.0, stock_qty: 999 },
      { name: 'Atendimento Emergencial', category: 'Atendimentos', sku: 'SR003', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 160.0, stock_qty: 999 },
      { name: 'Manutenção Preventiva', category: 'Manutenção', sku: 'SR004', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 150.0, stock_qty: 999 },
      { name: 'Instalação Padrão', category: 'Manutenção', sku: 'SR005', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 120.0, stock_qty: 999 },
      { name: 'Regulagem e Ajustes', category: 'Manutenção', sku: 'SR006', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 75.0, stock_qty: 999 },
      { name: 'Consultoria Técnica (Sessão)', category: 'Consultoria', sku: 'SR007', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 180.0, stock_qty: 999 },
      { name: 'Laudo e Diagnóstico', category: 'Consultoria', sku: 'SR008', item_type: 'service', unit: 'SRV', cost_price: 0, sale_price: 110.0, stock_qty: 999 },
      { name: 'Kit Material Auxiliar', category: 'Materiais', sku: 'SR009', unit: 'UN', cost_price: 22.0, sale_price: 45.0, stock_qty: 25 },
      { name: 'Peça de Reposição Padrão', category: 'Materiais', sku: 'SR010', unit: 'UN', cost_price: 35.0, sale_price: 75.0, stock_qty: 20 },
      { name: 'Embalagem de Proteção', category: 'Materiais', sku: 'SR011', unit: 'UN', cost_price: 6.0, sale_price: 15.0, stock_qty: 40 },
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

export interface CompanyCatalogSeedSummary {
  company_id: string;
  trade_name: string;
  segment: BusinessSegment;
  was_empty: boolean;
  created_categories: number;
  created_products: number;
  skipped_products: number;
  total_catalog_items: number;
}

const ORDERED_SEGMENTS = Object.keys(SEGMENT_LABELS) as BusinessSegment[];

function resolveSegmentIndex(segment: BusinessSegment): number {
  const idx = ORDERED_SEGMENTS.indexOf(segment);
  return idx >= 0 ? idx + 1 : 99;
}

async function seedCatalogIntoTx(
  tx: {
    all: <T = Record<string, unknown>>(sql: string, ...params: unknown[]) => Promise<T[]>;
    run: (sql: string, ...params: unknown[]) => Promise<unknown>;
  },
  companyId: string,
  segment: BusinessSegment,
  nowIso: string
): Promise<{
  createdCategories: number;
  createdProducts: number;
  skippedProducts: number;
  wasEmpty: boolean;
}> {
  const catalog = SAMPLE_CATALOG_BY_SEGMENT[segment] || SAMPLE_CATALOG_BY_SEGMENT.variedades;
  const segNum = resolveSegmentIndex(segment);

  const existingCats = await tx.all<{ id: string; name: string }>(
    'SELECT id, name FROM categories WHERE company_id = ?',
    companyId
  );
  const catIdByLowerName = new Map<string, string>();
  const catColorByLowerName = new Map<string, string>();
  for (const c of existingCats) {
    catIdByLowerName.set(c.name.trim().toLowerCase(), c.id);
  }

  let createdCategories = 0;
  for (let i = 0; i < catalog.categories.length; i += 1) {
    const spec = catalog.categories[i];
    const key = spec.name.trim().toLowerCase();
    catColorByLowerName.set(key, spec.color);
    if (catIdByLowerName.has(key)) continue;

    // Deterministic ID scoped to companyId so repeated runs on real or sample stores stay idempotent
    const safeCompSuffix = companyId.replace(/[^a-zA-Z0-9_]/g, '').slice(-16);
    const catId = `cat_seed_${safeCompSuffix}_${segment}_${i + 1}`;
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

  const existingProds = await tx.all<{ id: string; sku: string; barcode: string; name: string }>(
    'SELECT id, sku, barcode, name FROM products WHERE company_id = ?',
    companyId
  );
  const wasEmpty = existingProds.length === 0;
  const existingIds = new Set(existingProds.map((p) => p.id));
  const existingSkus = new Set(existingProds.map((p) => p.sku.trim().toUpperCase()).filter(Boolean));
  const existingBarcodes = new Set(existingProds.map((p) => p.barcode.trim()).filter(Boolean));
  const existingNames = new Set(existingProds.map((p) => p.name.trim().toLowerCase()).filter(Boolean));

  const isSampleCompany = companyId.startsWith(SAMPLE_COMPANY_PREFIX);
  const safeCompSuffix = companyId.replace(/[^a-zA-Z0-9_]/g, '').slice(-16);

  let createdProducts = 0;
  let skippedProducts = 0;

  for (let i = 0; i < catalog.items.length; i += 1) {
    const item = catalog.items[i];
    const prodId = isSampleCompany
      ? `prd_sample_${segment}_${i + 1}`
      : `prd_seed_${safeCompSuffix}_${segment}_${i + 1}`;
    const legacyProdId = `prd_sample_${segment}_${i + 1}`;
    const skuUpper = item.sku.trim().toUpperCase();
    const nameLower = item.name.trim().toLowerCase();
    const itemType = item.item_type || 'product';
    const barcode = itemType === 'product' ? makeEan13(segNum, i + 1) : '';

    if (
      existingIds.has(prodId) ||
      existingIds.has(legacyProdId) ||
      (skuUpper && existingSkus.has(skuUpper)) ||
      (barcode && existingBarcodes.has(barcode)) ||
      existingNames.has(nameLower)
    ) {
      skippedProducts += 1;
      continue;
    }

    const catKey = item.category.trim().toLowerCase();
    const categoryId = catIdByLowerName.get(catKey) || null;
    const catColor = catColorByLowerName.get(catKey) || catalog.theme_color;
    const attributes = {
      color: catColor,
      brand: item.brand || SEGMENT_LABELS[segment] || 'Padrão',
      fallback_icon: item.icon || catalog.default_icon,
    };

    await tx.run(
      `INSERT OR IGNORE INTO products (
        id, company_id, category_id, sku, barcode, name, item_type, unit,
        cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      prodId,
      companyId,
      categoryId,
      item.sku,
      barcode,
      item.name,
      itemType,
      item.unit,
      item.cost_price,
      item.sale_price,
      item.stock_qty,
      item.min_stock ?? 5,
      JSON.stringify(attributes),
      nowIso
    );
    createdProducts += 1;
  }

  return { createdCategories, createdProducts, skippedProducts, wasEmpty };
}

export async function seedSampleCatalogForCompany(
  companyId: string
): Promise<CompanyCatalogSeedSummary> {
  const companyRow = await db.get<{
    id: string;
    trade_name: string;
    segment: string;
  }>('SELECT id, trade_name, segment FROM companies WHERE id = ? LIMIT 1', companyId);

  if (!companyRow) {
    throw new Error('Empresa não encontrada.');
  }

  const rawSegment = String(companyRow.segment || 'variedades').trim() as BusinessSegment;
  const segment: BusinessSegment = SAMPLE_CATALOG_BY_SEGMENT[rawSegment] ? rawSegment : 'variedades';
  const nowIso = new Date().toISOString();

  const result = await db.transaction((tx) => seedCatalogIntoTx(tx, companyRow.id, segment, nowIso));
  const totalRow = await db.get<{ count: number }>(
    'SELECT COUNT(*) as count FROM products WHERE company_id = ?',
    companyRow.id
  );

  return {
    company_id: companyRow.id,
    trade_name: companyRow.trade_name,
    segment,
    was_empty: result.wasEmpty,
    created_categories: result.createdCategories,
    created_products: result.createdProducts,
    skipped_products: result.skippedProducts,
    total_catalog_items: Number(totalRow?.count ?? 0),
  };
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

  let createdCompanies = 0;
  let existingCompanies = 0;
  let createdCategories = 0;
  let createdProducts = 0;
  const sampleCompanyIds: string[] = [];

  for (const segment of ORDERED_SEGMENTS) {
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

      const catalogResult = await seedCatalogIntoTx(tx, companyId, segment, nowIso);
      createdCategories += catalogResult.createdCategories;
      createdProducts += catalogResult.createdProducts;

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
    total_segments: ORDERED_SEGMENTS.length,
    created_companies: createdCompanies,
    existing_companies: existingCompanies,
    created_categories: createdCategories,
    created_products: createdProducts,
    sample_company_ids: sampleCompanyIds,
  };
}
