import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  FULL_PLATFORM_TEAM_PERMISSIONS,
  type PlatformTeamMember,
  type PlatformTeamPermissions,
  type PlatformTeamRole,
  type Reseller,
} from '../src/types/pos.js';
import { db, mapPlatformTeamMemberRow, mapResellerRow } from './db.js';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
let persistedFallbackSecret = '';

function normalizeEnvSecret(raw: string | undefined): string {
  const cleaned = (raw || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!cleaned || /^(MY_|undefined|null)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

export function hasEnvSessionSecret(): boolean {
  return Boolean(normalizeEnvSecret(process.env.SESSION_SECRET));
}

export function setPersistedSessionSecret(secret: string): void {
  const cleaned = secret.trim();
  if (cleaned.length >= 32) {
    persistedFallbackSecret = cleaned;
  }
}

function getSigningSecret(): string {
  return normalizeEnvSecret(process.env.SESSION_SECRET) || persistedFallbackSecret || EPHEMERAL_SECRET;
}

export interface TokenPayload {
  sub: string;
  mode: 'master' | 'company' | 'reseller';
  companyId?: string;
  userId?: string;
  resellerId?: string;
  role: string;
  impersonating?: boolean;
  impersonatedBy?: string;
  impersonationReason?: string;
  totpPending?: boolean;
  email?: string;
  isRootMaster?: boolean;
  teamMemberId?: string;
  teamRole?: PlatformTeamRole;
  exp: number;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  if (!password || !storedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const storedBuf = Buffer.from(storedHash, 'hex');
    if (derived.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(derived, storedBuf);
  } catch {
    return false;
  }
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function generateReadablePassword(length = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[crypto.randomInt(0, chars.length)];
  }
  return result;
}

export function signToken(payload: Omit<TokenPayload, 'exp'>, ttlHours = 12): string {
  const fullPayload: TokenPayload = {
    ...payload,
    exp: Date.now() + ttlHours * 60 * 60 * 1000,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifyToken(token: string): TokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  if (!timingSafeStringEqual(signature, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'upvendas_session';
const SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export function setSessionCookie(res: Response, token: string): void {
  const cookieValue = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/api',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ].join('; ');
  res.append('Set-Cookie', cookieValue);
}

export function clearSessionCookie(res: Response): void {
  const cookieValue = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/api',
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Max-Age=0',
  ].join('; ');
  res.append('Set-Cookie', cookieValue);
}

export function readSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw || typeof raw !== 'string') return null;
  for (const part of raw.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name === SESSION_COOKIE_NAME) {
      const value = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(value) || null;
      } catch {
        return value || null;
      }
    }
  }
  return null;
}

function isSameHostRequest(req: Request): boolean {
  const customHeader = req.header('x-requested-with');
  if (customHeader && customHeader.trim().length > 0) {
    return true;
  }
  const expectedHost = (req.header('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
  if (!expectedHost) return false;

  const origin = req.header('origin');
  if (origin) {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = req.header('referer');
  if (referer) {
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }
  return false;
}

export interface MasterSessionContext {
  isRootMaster: boolean;
  actorName: string;
  actorRole: string;
  permissions: PlatformTeamPermissions;
  teamMember?: PlatformTeamMember;
}

export interface AuthenticatedRequest extends Request {
  auth?: TokenPayload;
  authSource?: 'bearer' | 'cookie';
  masterContext?: MasterSessionContext;
  reseller?: Reseller;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let source: 'bearer' | 'cookie' | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice('Bearer '.length).trim();
    source = 'bearer';
  } else {
    const cookieToken = readSessionCookie(req);
    if (cookieToken) {
      token = cookieToken;
      source = 'cookie';
    }
  }

  if (!token || !source) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login para continuar.' });
    return;
  }

  if (source === 'cookie' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!isSameHostRequest(req)) {
      res.status(403).json({ error: 'Requisição bloqueada pela verificação de origem.' });
      return;
    }
  }

  const payload = verifyToken(token);
  if (!payload || payload.totpPending) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
    return;
  }
  req.auth = payload;
  req.authSource = source;
  next();
}

export async function requireMaster(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth || req.auth.mode !== 'master') {
      res.status(403).json({ error: 'Acesso restrito à administração da plataforma.' });
      return;
    }

    if (req.auth.role === 'master' && !req.auth.teamMemberId) {
      req.masterContext = {
        isRootMaster: true,
        actorName: req.auth.email || 'Master',
        actorRole: 'master',
        permissions: { ...FULL_PLATFORM_TEAM_PERMISSIONS },
      };
      next();
      return;
    }

    if (req.auth.role === 'team' && req.auth.teamMemberId) {
      const row = await db.get<Record<string, unknown>>(
        'SELECT * FROM platform_team_members WHERE id = ?',
        req.auth.teamMemberId
      );
      if (!row || !row.active) {
        res.status(403).json({
          error: 'Seu acesso à equipe interna foi desativado ou removido.',
          code: 'TEAM_MEMBER_INACTIVE',
        });
        return;
      }
      const member = mapPlatformTeamMemberRow(row);
      req.masterContext = {
        isRootMaster: false,
        actorName: `${member.name} (${member.email})`,
        actorRole: `team:${member.role}`,
        permissions: member.permissions,
        teamMember: member,
      };
      next();
      return;
    }

    res.status(403).json({ error: 'Acesso restrito à administração da plataforma.' });
  } catch (err) {
    next(err);
  }
}

export function requireMasterPermission(permission: keyof PlatformTeamPermissions) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const ctx = req.masterContext;
    if (!ctx) {
      res.status(403).json({ error: 'Acesso restrito à administração da plataforma.' });
      return;
    }
    if (ctx.isRootMaster || ctx.permissions[permission]) {
      next();
      return;
    }
    res.status(403).json({
      error: 'Seu perfil da equipe interna não possui permissão para esta operação.',
      code: 'TEAM_PERMISSION_DENIED',
    });
  };
}

export async function requireReseller(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth || req.auth.mode !== 'reseller' || !req.auth.resellerId) {
      res.status(403).json({ error: 'Acesso restrito ao painel de revendedores.' });
      return;
    }

    const row = await db.get<Record<string, unknown>>(
      'SELECT * FROM resellers WHERE id = ?',
      req.auth.resellerId
    );
    if (!row) {
      res.status(401).json({ error: 'Conta de revendedor não encontrada.' });
      return;
    }

    const reseller = mapResellerRow(row);
    if (reseller.status === 'bloqueado') {
      res.status(403).json({
        error: 'Sua conta de revendedor está bloqueada. Fale com o suporte da Up Vendas.',
        code: 'RESELLER_BLOCKED',
      });
      return;
    }

    req.reseller = reseller;
    next();
  } catch (err) {
    next(err);
  }
}
