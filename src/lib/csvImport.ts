export function normalizeDigits(value: string): string {
  return String(value || '').replace(/\D+/g, '');
}

export function normalizeBarcode(value: string): string {
  return String(value || '').trim().toLowerCase();
}

export function normalizeHeaderKey(header: string): string {
  return String(header || '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseBrNumber(raw: string, fallback = 0): number {
  const cleaned = String(raw || '')
    .trim()
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '');
  if (!cleaned) return fallback;

  // Handle Brazilian decimal formatting (e.g. 1.234,56) vs US (1234.56)
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function detectCsvDelimiter(content: string): ',' | ';' {
  const firstLine = content.replace(/^\uFEFF/, '').split(/\r?\n/).find((line) => line.trim().length > 0) || '';
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      if (ch === ';') semicolons++;
    }
  }
  return semicolons >= commas ? ';' : ',';
}

export function parseCsvMatrix(rawContent: string): string[][] {
  const content = rawContent.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(content);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const ch = content[i];
    const next = content[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

export interface ParsedCsvProductRow {
  row: number;
  name: string;
  item_type: 'product' | 'service';
  category_name: string;
  sku: string;
  barcode: string;
  unit: string;
  cost_price: number;
  sale_price: number;
  stock_qty: number;
  min_stock: number;
  error?: string;
}

export interface ParsedCsvCustomerRow {
  row: number;
  name: string;
  phone: string;
  document: string;
  email: string;
  address: string;
  credit_limit: number;
  notes: string;
  error?: string;
}

const PRODUCT_ALIASES: Record<string, keyof ParsedCsvProductRow | 'type'> = {
  nome: 'name',
  produto: 'name',
  descricao: 'name',
  name: 'name',
  tipo: 'type',
  item_type: 'type',
  categoria: 'category_name',
  category: 'category_name',
  category_name: 'category_name',
  sku: 'sku',
  codigo: 'sku',
  codigo_interno: 'sku',
  codigo_de_barras: 'barcode',
  codigo_barras: 'barcode',
  cod_barras: 'barcode',
  ean: 'barcode',
  barcode: 'barcode',
  unidade: 'unit',
  un: 'unit',
  unit: 'unit',
  preco_custo: 'cost_price',
  custo: 'cost_price',
  cost_price: 'cost_price',
  preco_venda: 'sale_price',
  preco: 'sale_price',
  valor: 'sale_price',
  sale_price: 'sale_price',
  estoque: 'stock_qty',
  estoque_atual: 'stock_qty',
  quantidade: 'stock_qty',
  stock_qty: 'stock_qty',
  estoque_minimo: 'min_stock',
  estoque_min: 'min_stock',
  min_stock: 'min_stock',
};

const CUSTOMER_ALIASES: Record<string, keyof ParsedCsvCustomerRow> = {
  nome: 'name',
  cliente: 'name',
  name: 'name',
  telefone: 'phone',
  whatsapp: 'phone',
  celular: 'phone',
  phone: 'phone',
  cpf: 'document',
  cnpj: 'document',
  cpf_cnpj: 'document',
  documento: 'document',
  document: 'document',
  email: 'email',
  e_mail: 'email',
  endereco: 'address',
  address: 'address',
  limite_fiado: 'credit_limit',
  limite_crediario: 'credit_limit',
  limite: 'credit_limit',
  credit_limit: 'credit_limit',
  observacoes: 'notes',
  observacao: 'notes',
  notas: 'notes',
  notes: 'notes',
};

export function parseProductsCsv(rawContent: string): ParsedCsvProductRow[] {
  const matrix = parseCsvMatrix(rawContent);
  if (matrix.length < 2) return [];
  const headerKeys = matrix[0].map(normalizeHeaderKey);

  return matrix.slice(1).map((cols, idx) => {
    const get = (target: keyof ParsedCsvProductRow | 'type') => {
      const colIdx = headerKeys.findIndex((k) => PRODUCT_ALIASES[k] === target);
      return colIdx >= 0 ? String(cols[colIdx] || '').trim() : '';
    };

    const name = get('name');
    const rawType = get('type').toLowerCase();
    const item_type: 'product' | 'service' =
      rawType.includes('serv') ? 'service' : 'product';
    const unit = (get('unit') || (item_type === 'service' ? 'SRV' : 'UN')).toUpperCase().slice(0, 10);
    const sale_price = Math.max(0, Number(parseBrNumber(get('sale_price'), 0).toFixed(2)));
    const cost_price = Math.max(0, Number(parseBrNumber(get('cost_price'), 0).toFixed(2)));
    const stock_qty = item_type === 'service' ? 0 : Math.max(0, parseBrNumber(get('stock_qty'), 0));
    const min_stock = item_type === 'service' ? 0 : Math.max(0, parseBrNumber(get('min_stock'), 5));

    return {
      row: idx + 2,
      name,
      item_type,
      category_name: get('category_name'),
      sku: get('sku'),
      barcode: get('barcode'),
      unit,
      cost_price,
      sale_price,
      stock_qty,
      min_stock,
      error: !name ? 'Nome obrigatório' : undefined,
    };
  });
}

export function parseCustomersCsv(rawContent: string): ParsedCsvCustomerRow[] {
  const matrix = parseCsvMatrix(rawContent);
  if (matrix.length < 2) return [];
  const headerKeys = matrix[0].map(normalizeHeaderKey);

  return matrix.slice(1).map((cols, idx) => {
    const get = (target: keyof ParsedCsvCustomerRow) => {
      const colIdx = headerKeys.findIndex((k) => CUSTOMER_ALIASES[k] === target);
      return colIdx >= 0 ? String(cols[colIdx] || '').trim() : '';
    };

    const name = get('name');
    const credit_limit = Math.max(0, Number(parseBrNumber(get('credit_limit'), 0).toFixed(2)));

    return {
      row: idx + 2,
      name,
      phone: get('phone'),
      document: get('document'),
      email: get('email'),
      address: get('address'),
      credit_limit,
      notes: get('notes'),
      error: !name ? 'Nome obrigatório' : undefined,
    };
  });
}

export const PRODUCT_CSV_TEMPLATE_HEADERS = [
  'Nome',
  'Tipo',
  'Categoria',
  'SKU',
  'Codigo de Barras',
  'Unidade',
  'Preco de Custo',
  'Preco de Venda',
  'Estoque',
  'Estoque Minimo',
];

export const PRODUCT_CSV_TEMPLATE_ROWS = [
  ['Refrigerante Cola 2L', 'produto', 'Bebidas', 'BEB-001', '7894900011517', 'UN', '6,50', '9,90', '24', '6'],
  ['Troca de oleo simples', 'servico', 'Servicos', 'SRV-001', '', 'SRV', '0,00', '79,90', '0', '0'],
];

export const CUSTOMER_CSV_TEMPLATE_HEADERS = [
  'Nome',
  'Telefone',
  'CPF/CNPJ',
  'Email',
  'Endereco',
  'Limite Fiado',
  'Observacoes',
];

export const CUSTOMER_CSV_TEMPLATE_ROWS = [
  ['Maria Silva', '(11) 99999-1234', '123.456.789-00', 'maria@exemplo.com', 'Rua das Flores, 100', '300,00', 'Cliente frequente'],
  ['João Souza', '(11) 98888-5678', '', '', 'Av. Central, 50', '0,00', ''],
];
