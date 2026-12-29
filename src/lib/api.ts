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

  constructor(
    message: string,
    status: number,
    data?: Record<string, unknown>,
    fallbackCode?: string,
    fallbackHint?: string
  ) {
    super(message);
    this.status = status;
    this.data = data;

    const nestedErr =
      data?.error && typeof data.error === 'object' && !Array.isArray(data.error)
        ? (data.error as Record<string, unknown>)
        : undefined;

    this.code =
      typeof data?.code === 'string' && data.code.trim()
        ? data.code.trim()
        : typeof nestedErr?.code === 'string' && nestedErr.code.trim()
          ? nestedErr.code.trim()
          : fallbackCode;

    this.hint =
      typeof data?.hint === 'string' && data.hint.trim()
        ? data.hint.trim()
        : fallbackHint;
  }
}

function summarizeNonJsonError(status: number, text: string, contentType: string): {
  message: string;
  code: string;
  hint: string;
} {
  const plain = text
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (/FUNCTION_INVOCATION_FAILED/i.test(plain)) {
    return {
      message: `Falha na execução da função serverless na Vercel (HTTP ${status} — FUNCTION_INVOCATION_FAILED).`,
      code: 'VERCEL_FUNCTION_INVOCATION_FAILED',
      hint: 'Abra Deployments > Logs (Functions /api) na Vercel para ver o stack trace de inicialização e confira TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SESSION_SECRET.',
    };
  }

  if (/ERR_MODULE_NOT_FOUND|Cannot find module|Cannot find package/i.test(plain)) {
    return {
      message: `Erro ao carregar dependência da API na Vercel (HTTP ${status}).`,
      code: 'VERCEL_MODULE_NOT_FOUND',
      hint: 'Verifique os Function Logs de /api na Vercel para confirmar o módulo não encontrado no build.',
    };
  }

  const snippet = plain && !contentType.includes('text/html') ? plain.slice(0, 180) : '';
  return {
    message: snippet
      ? `Falha no servidor (HTTP ${status}): ${snippet}`
      : `Falha no servidor (HTTP ${status}) sem resposta JSON válida.`,
    code: `VERCEL_HTTP_${status}_NON_JSON`,
    hint: 'Verifique os Function Logs de /api na Vercel e confirme TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SESSION_SECRET nas variáveis de ambiente.',
  };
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

  const apiBase = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
  const targetUrl = /^https?:\/\//i.test(path) ? path : `${apiBase}${path}`;

  const res = await fetch(targetUrl, {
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
        const info = summarizeNonJsonError(res.status, text, contentType);
        throw new ApiError(info.message, res.status, undefined, info.code, info.hint);
      }
      throw new ApiError(
        contentType.includes('text/html')
          ? 'O servidor retornou HTML em vez de JSON. Atualize a página e tente novamente.'
          : 'Resposta inválida do servidor (formato JSON esperado).',
        res.status,
        undefined,
        'INVALID_JSON_RESPONSE'
      );
    }
  }

  const parsedRecord =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;

  if (!res.ok) {
    const nestedErr =
      parsedRecord?.error && typeof parsedRecord.error === 'object' && !Array.isArray(parsedRecord.error)
        ? (parsedRecord.error as Record<string, unknown>)
        : undefined;

    const rawErrorString =
      typeof parsedRecord?.error === 'string' && parsedRecord.error.trim()
        ? parsedRecord.error.trim()
        : typeof nestedErr?.message === 'string' && nestedErr.message.trim()
          ? nestedErr.message.trim()
          : typeof parsedRecord?.message === 'string' && parsedRecord.message.trim()
            ? parsedRecord.message.trim()
            : '';

    const rawCode =
      typeof parsedRecord?.code === 'string' && parsedRecord.code.trim()
        ? parsedRecord.code.trim()
        : typeof nestedErr?.code === 'string' && nestedErr.code.trim()
          ? nestedErr.code.trim()
          : !text
            ? `VERCEL_HTTP_${res.status}_EMPTY`
            : `HTTP_${res.status}`;

    const message = rawErrorString
      ? nestedErr
        ? `Falha na plataforma/função serverless (HTTP ${res.status}): ${rawErrorString}`
        : rawErrorString
      : !text
        ? `Falha no servidor (HTTP ${res.status}) com resposta vazia.`
        : `Falha no servidor (HTTP ${res.status}).`;

    const fallbackHint =
      nestedErr || !text || res.status >= 500
        ? 'Verifique os Function Logs de /api na Vercel e confirme TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SESSION_SECRET.'
        : undefined;

    throw new ApiError(message, res.status, parsedRecord, rawCode, fallbackHint);
  }

  if (!text || parsed === undefined) {
    throw new ApiError('Resposta vazia do servidor.', res.status, undefined, 'EMPTY_RESPONSE');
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

export function formatPhoneBR(phone: string | null | undefined): string {
  const raw = (phone || '').trim();
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return raw;
}

export function normalizeInlineBRL(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/R\$\s*(\d+)\.(\d{2})(?!\d)/g, (_match, intPart: string, decPart: string) => {
    const parsed = Number(`${intPart}.${decPart}`);
    return Number.isFinite(parsed) ? formatBRL(parsed) : _match;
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
