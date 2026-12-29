import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i += 1) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < cleaned.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(output);
}

export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(crypto.randomBytes(byteLength));
}

export function computeHotp(secretBase32: string, counter: number, digits = 6): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  let remaining = Math.floor(counter);
  for (let i = 7; i >= 0; i -= 1) {
    counterBuf[i] = remaining & 0xff;
    remaining = Math.floor(remaining / 256);
  }
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 10 ** digits).padStart(digits, '0');
}

export function verifyTotpCode(secretBase32: string, code: string, window = 1, stepSeconds = 30): boolean {
  const normalized = (code || '').replace(/\s+/g, '');
  if (!secretBase32 || !/^\d{6}$/.test(normalized)) return false;

  const counter = Math.floor(Date.now() / 1000 / stepSeconds);
  const targetBuf = Buffer.from(normalized, 'utf8');

  for (let offset = -window; offset <= window; offset += 1) {
    const candidate = computeHotp(secretBase32, counter + offset, 6);
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (candidateBuf.length === targetBuf.length && crypto.timingSafeEqual(candidateBuf, targetBuf)) {
      return true;
    }
  }

  return false;
}

export function buildOtpauthUri(params: {
  secret: string;
  accountName: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || 'UP Vendas';
  const label = `${issuer}:${params.accountName}`;
  const query = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${query.toString()}`;
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

export function hashRecoveryCode(code: string): string {
  const normalized = (code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.scryptSync(normalized, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyAndConsumeRecoveryCode(
  storedHashesJson: string,
  candidateCode: string
): { valid: boolean; remainingHashesJson: string } {
  const normalized = (candidateCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) {
    return { valid: false, remainingHashesJson: storedHashesJson || '[]' };
  }

  let list: string[] = [];
  try {
    const parsed = JSON.parse(storedHashesJson || '[]');
    if (Array.isArray(parsed)) {
      list = parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    list = [];
  }

  let matchedIdx = -1;
  for (let i = 0; i < list.length; i += 1) {
    const [salt, storedHash] = list[i].split(':');
    if (!salt || !storedHash) continue;
    try {
      const derived = crypto.scryptSync(normalized, salt, 32);
      const expected = Buffer.from(storedHash, 'hex');
      if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
        matchedIdx = i;
        break;
      }
    } catch {
      // ignore malformed entry
    }
  }

  if (matchedIdx === -1) {
    return { valid: false, remainingHashesJson: JSON.stringify(list) };
  }

  const next = list.filter((_, idx) => idx !== matchedIdx);
  return { valid: true, remainingHashesJson: JSON.stringify(next) };
}
