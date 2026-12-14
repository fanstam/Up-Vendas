const ALLOWED_DATA_URI_RE = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/i;

// Keep persisted base64 data URIs compact so Turso/libSQL rows remain lightweight
const MAX_DATA_URI_BYTES = 350 * 1024;
const MAX_URL_LENGTH = 2048;

export type LogoValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export function sanitizeCompanyLogoInput(raw: unknown): LogoValidationResult {
  if (raw === null || raw === undefined) {
    return { ok: true, value: '' };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Formato inválido para a logo da empresa.' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: '' };
  }

  if (trimmed.toLowerCase().startsWith('data:')) {
    const match = ALLOWED_DATA_URI_RE.exec(trimmed);
    if (!match) {
      return {
        ok: false,
        error: 'Formato de imagem não suportado. Envie uma imagem PNG, JPG ou WebP.',
      };
    }

    const mimeSubtype = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
    const base64Clean = match[2].replace(/\s+/g, '');
    if (!base64Clean || base64Clean.length % 4 === 1) {
      return { ok: false, error: 'Dados da imagem inválidos.' };
    }

    const approxBytes = Math.floor((base64Clean.length * 3) / 4);
    if (approxBytes > MAX_DATA_URI_BYTES) {
      return {
        ok: false,
        error: 'A imagem da logo excede o limite de 350 KB após otimização. Escolha uma imagem menor.',
      };
    }

    return {
      ok: true,
      value: `data:image/${mimeSubtype};base64,${base64Clean}`,
    };
  }

  if (trimmed.length > MAX_URL_LENGTH) {
    return { ok: false, error: 'A URL da logo é muito longa (máximo 2.048 caracteres).' };
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        ok: false,
        error: 'A URL da logo deve começar com https:// ou http://.',
      };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return {
      ok: false,
      error: 'Informe uma URL válida (https://...) ou envie um arquivo PNG, JPG ou WebP.',
    };
  }
}
