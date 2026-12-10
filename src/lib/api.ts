let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  hint?: string;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
    this.code = typeof data?.code === 'string' ? data.code : undefined;
    this.hint = typeof data?.hint === 'string' ? data.hint : undefined;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { tokenOverride?: string | null } = {}
): Promise<T> {
  const { tokenOverride, headers, ...rest } = options;
  const token = tokenOverride !== undefined ? tokenOverride : memoryToken;

  const mergedHeaders: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-Requested-With': 'UpVendas-SPA',
    ...(headers as Record<string, string> | undefined),
  };

  if (token) {
    mergedHeaders.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...rest,
    credentials: 'include',
    headers: mergedHeaders,
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();

  if (res.status === 204) {
    return undefined as T;
  }

  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) {
        const fallbackMsg =
          res.status >= 500
            ? `Falha no servidor (HTTP ${res.status}). Verifique a conexão com o banco Turso e as variáveis de ambiente na Vercel.`
            : `Erro HTTP ${res.status}`;
        throw new ApiError(fallbackMsg, res.status);
      }
      throw new ApiError(
        contentType.includes('text/html')
          ? 'O servidor retornou HTML em vez de JSON. Atualize a página e tente novamente.'
          : 'Resposta inválida do servidor (formato JSON esperado).',
        res.status
      );
    }
  }

  const parsedRecord =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;

  if (!res.ok) {
    const message =
      typeof parsedRecord?.error === 'string' && parsedRecord.error.trim()
        ? parsedRecord.error
        : res.status >= 500
          ? `Falha no servidor (HTTP ${res.status}). Verifique a conexão com o banco de dados.`
          : `Erro HTTP ${res.status}`;
    throw new ApiError(message, res.status, parsedRecord);
  }

  if (!text || parsed === undefined) {
    throw new ApiError('Resposta vazia do servidor.', res.status);
  }

  return parsed as T;
}

export function formatBRL(value: number | null | undefined): string {
  const num = Number(value || 0);
  return num.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parts = iso.slice(0, 10).split('-');
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}`;
  }
  return iso;
}

export function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
