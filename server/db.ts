import { createClient as createLibsqlClient, type Client as LibsqlClient, type InValue } from '@libsql/client/web';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  BusinessSegment,
  Company,
  CompanyUser,
  FeatureFlags,
  NicheSettings,
  Plan,
  PlatformTeamMember,
  PlatformTeamPermissions,
  PlatformTeamRole,
  Reseller,
  ResellerBillingMode,
  ResellerCommission,
  ResellerCreditOrder,
  ResellerCreditOrderStatus,
  ResellerCreditPackage,
  ResellerCreditPlanSlug,
  ResellerCreditTransaction,
  ResellerCreditTxType,
  SidebarConfigItem,
  UserPermissions,
} from '../src/types/pos.js';
import {
  DEFAULT_SIDEBAR_ORDER,
  defaultPermissionsForTeamRole,
  resolveResellerCreditPlan,
} from '../src/types/pos.js';
import { UNLIMITED_PLAN_LIMIT } from '../src/lib/planLimits.js';
import { hashPassword, hasEnvSessionSecret, setPersistedSessionSecret } from './auth.js';
import { safeLogInfo, safeLogWarn } from './utils/safeLog.js';

const CURRENT_SCHEMA_VERSION = 13;
let companyLogoColumnReady = false;
let companyInternalNotesColumnReady = false;
let companyPlanOrdersSchemaReady = false;
let companyResellerColumnReady = false;
let resellerCreditsSchemaReady = false;
let masterPanelV13SchemaReady = false;

export class DatabaseConfigError extends Error {
  status: number;
  code: string;
  hint?: string;

  constructor(message: string, status = 503, code = 'DB_CONFIG_ERROR', hint?: string) {
    super(message);
    this.name = 'DatabaseConfigError';
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

export interface ClassifiedDatabaseError {
  status: number;
  code: string;
  message: string;
  hint?: string;
}

export interface DbRunResult {
  changes: number;
  lastInsertRowid?: number | bigint;
}

export interface DbQueryExecutor {
  get<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]>;
  run(sql: string, ...args: unknown[]): Promise<DbRunResult>;
}

export interface DbAdapter extends DbQueryExecutor {
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T>;
  isCloud(): boolean;
}

export function isVercelRuntime(): boolean {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
}

function cleanEnvValue(raw: string | undefined, keyName?: string): string {
  let cleaned = (raw || '').trim();
  if (keyName) {
    cleaned = cleaned.replace(new RegExp(`^${keyName}\\s*=\\s*`, 'i'), '').trim();
  }
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (!cleaned || /^(MY_|undefined|null|none|changeme)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function getTursoConfig(): { url: string; authToken: string } | null {
  const url = cleanEnvValue(
    process.env.TURSO_DATABASE_URL || process.env.LIBSQL_URL,
    process.env.TURSO_DATABASE_URL ? 'TURSO_DATABASE_URL' : 'LIBSQL_URL'
  );
  if (!url) return null;
  const authToken = cleanEnvValue(
    process.env.TURSO_AUTH_TOKEN || process.env.LIBSQL_AUTH_TOKEN,
    process.env.TURSO_AUTH_TOKEN ? 'TURSO_AUTH_TOKEN' : 'LIBSQL_AUTH_TOKEN'
  );
  return { url, authToken };
}

function validateTursoConfig(turso: { url: string; authToken: string }): void {
  let parsed: URL;
  try {
    parsed = new URL(turso.url);
  } catch {
    throw new DatabaseConfigError(
      'A variável TURSO_DATABASE_URL está em formato inválido.',
      503,
      'TURSO_URL_INVALID',
      'Use a URL completa gerada pelo Turso (ex.: libsql://seu-banco-sua-org.turso.io ou https://seu-banco-sua-org.turso.io).'
    );
  }

  const allowedProtocols = new Set(['libsql:', 'https:', 'http:', 'wss:', 'ws:']);
  if (!allowedProtocols.has(parsed.protocol) || !parsed.hostname) {
    throw new DatabaseConfigError(
      'Protocolo de conexão inválido em TURSO_DATABASE_URL.',
      503,
      'TURSO_URL_PROTOCOL_INVALID',
      'TURSO_DATABASE_URL deve iniciar com libsql:// ou https:// (ex.: libsql://seu-banco-sua-org.turso.io).'
    );
  }

  const isLocalHost = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (!isLocalHost && !turso.authToken) {
    throw new DatabaseConfigError(
      'A variável TURSO_AUTH_TOKEN não está configurada para autenticar no banco Turso.',
      503,
      'TURSO_TOKEN_MISSING',
      'Defina TURSO_AUTH_TOKEN nas Environment Variables da Vercel e faça um novo Redeploy.'
    );
  }
}

export function classifyDatabaseError(err: unknown): ClassifiedDatabaseError {
  if (err instanceof DatabaseConfigError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      hint: err.hint,
    };
  }

  const errName =
    err && typeof err === 'object' && 'name' in err && typeof (err as { name?: unknown }).name === 'string'
      ? (err as { name: string }).name
      : '';
  const rawCode =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const causeMsg =
    err && typeof err === 'object' && 'cause' in err && (err as { cause?: unknown }).cause instanceof Error
      ? (err as { cause: Error }).cause.message
      : '';
  const combined = `${errName} ${rawCode} ${rawMessage} ${causeMsg}`.toLowerCase();

  if (
    combined.includes('url_scheme_not_supported') ||
    combined.includes('url_invalid') ||
    combined.includes('err_invalid_url') ||
    combined.includes('invalid url')
  ) {
    return {
      status: 503,
      code: 'TURSO_URL_INVALID',
      message: 'A variável TURSO_DATABASE_URL está inválida ou usa protocolo não suportado.',
      hint: 'Use libsql://seu-banco-sua-org.turso.io ou https://seu-banco-sua-org.turso.io nas Environment Variables da Vercel.',
    };
  }

  if (combined.includes('websockets_not_supported')) {
    return {
      status: 503,
      code: 'TURSO_WEBSOCKET_UNSUPPORTED',
      message: 'O ambiente serverless não suportou WebSocket para a URL configurada no Turso.',
      hint: 'Altere TURSO_DATABASE_URL de wss:// para https:// (ou libsql://) nas Environment Variables da Vercel.',
    };
  }

  if (
    combined.includes('401') ||
    combined.includes('403') ||
    combined.includes('unauthorized') ||
    combined.includes('forbidden') ||
    combined.includes('invalid token') ||
    combined.includes('token expired') ||
    combined.includes('jwt') ||
    combined.includes('authentication')
  ) {
    return {
      status: 503,
      code: 'TURSO_AUTH_FAILED',
      message: 'Falha de autenticação ao conectar ao banco Turso (TURSO_AUTH_TOKEN inválido ou expirado).',
      hint: 'Gere um novo token no painel/CLI do Turso, atualize TURSO_AUTH_TOKEN na Vercel e faça Redeploy.',
    };
  }

  if (
    combined.includes('404') ||
    combined.includes('no such database') ||
    combined.includes('database not found') ||
    combined.includes('tenant not found')
  ) {
    return {
      status: 503,
      code: 'TURSO_DB_NOT_FOUND',
      message: 'Banco Turso não encontrado para a URL informada em TURSO_DATABASE_URL.',
      hint: 'Confirme se TURSO_DATABASE_URL na Vercel corresponde exatamente à URL do banco ativo no Turso.',
    };
  }

  if (
    combined.includes('certificate') ||
    combined.includes('err_tls') ||
    combined.includes('ssl') ||
    combined.includes('tls')
  ) {
    return {
      status: 503,
      code: 'TURSO_TLS_ERROR',
      message: 'Erro TLS/SSL ao conectar ao banco Turso.',
      hint: 'Confirme se TURSO_DATABASE_URL aponta para o domínio oficial *.turso.io via libsql:// ou https://.',
    };
  }

  if (
    combined.includes('fetch failed') ||
    combined.includes('enotfound') ||
    combined.includes('econnrefused') ||
    combined.includes('etimedout') ||
    combined.includes('econnreset') ||
    combined.includes('hrana') ||
    combined.includes('websocket') ||
    combined.includes('network') ||
    combined.includes('socket') ||
    combined.includes('http_status') ||
    combined.includes('http status') ||
    combined.includes('server_error') ||
    combined.includes('proto_error') ||
    errName === 'LibsqlError'
  ) {
    const safeLibsqlSuffix =
      rawCode && /^[A-Z0-9_]{3,32}$/.test(rawCode) ? `TURSO_${rawCode}` : 'TURSO_CONNECTION_FAILED';
    return {
      status: 503,
      code: safeLibsqlSuffix,
      message: 'Não foi possível conectar ao banco Turso a partir da função serverless.',
      hint: 'Verifique TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e se o banco Turso não está pausado ou com restrição de rede.',
    };
  }

  if (
    combined.includes('no such table') ||
    combined.includes('no such column') ||
    combined.includes('sql_input_error') ||
    combined.includes('sqlite_error') ||
    combined.includes('syntax error')
  ) {
    return {
      status: 500,
      code: 'TURSO_SCHEMA_ERROR',
      message: 'Estrutura do banco de dados incompleta ou incompatível ao consultar a configuração inicial.',
      hint: 'Tente novamente em alguns segundos; se persistir, verifique os logs da função na Vercel.',
    };
  }

  if (combined.includes('unique constraint') || combined.includes('constraint failed')) {
    return {
      status: 409,
      code: 'DB_CONSTRAINT_CONFLICT',
      message: 'Registro conflitante já existente no banco de dados.',
    };
  }

  return {
    status: 500,
    code: 'DB_QUERY_FAILED',
    message: 'Falha ao acessar o banco de dados na nuvem.',
    hint: isVercelRuntime()
      ? 'Verifique TURSO_DATABASE_URL, TURSO_AUTH_TOKEN e SESSION_SECRET nas Environment Variables da Vercel.'
      : undefined,
  };
}

function toSqlArg(value: unknown): InValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' || typeof value === 'bigint') return value;
  if (value instanceof Uint8Array) return value;
  return String(value);
}

function normalizeLibsqlRows<T = Record<string, unknown>>(res: {
  columns: string[];
  rows: Array<Record<string, unknown>>;
}): T[] {
  if (!Array.isArray(res.rows) || res.rows.length === 0) return [];
  const cols = Array.isArray(res.columns) ? res.columns : [];
  return res.rows.map((row) => {
    const plain: Record<string, unknown> = {};
    for (const col of cols) {
      plain[col] = row[col];
    }
    return plain as T;
  });
}

// Local SQLite type definition (loaded dynamically only outside cloud/Vercel mode)
interface BetterSqliteLike {
  pragma(str: string): unknown;
  exec(sql: string): unknown;
  prepare(sql: string): {
    get(...args: unknown[]): unknown;
    all(...args: unknown[]): unknown[];
    run(...args: unknown[]): { changes: number; lastInsertRowid?: number | bigint };
  };
}

let libsqlInstance: LibsqlClient | null = null;
let libsqlConfigKey = '';
let localSqliteInstance: BetterSqliteLike | null = null;
let localTxChain: Promise<void> = Promise.resolve();
let initPromise: Promise<void> | null = null;
let resolvedMode: 'turso' | 'sqlite' | null = null;

function withLocalTxLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = localTxChain.then(fn, fn);
  localTxChain = next.then(
    () => undefined,
    () => undefined
  );
  return next;
}

async function getBackend(): Promise<
  | { kind: 'turso'; client: LibsqlClient }
  | { kind: 'sqlite'; sqlite: BetterSqliteLike }
> {
  const turso = getTursoConfig();
  if (turso) {
    validateTursoConfig(turso);
    const configKey = `${turso.url}::${turso.authToken}`;
    if (!libsqlInstance || libsqlConfigKey !== configKey) {
      libsqlInstance = createLibsqlClient({
        url: turso.url,
        authToken: turso.authToken || undefined,
      });
      libsqlConfigKey = configKey;
      resolvedMode = 'turso';
    }
    return { kind: 'turso', client: libsqlInstance };
  }

  if (isVercelRuntime()) {
    throw new DatabaseConfigError(
      'Banco de dados Turso não configurado na Vercel (TURSO_DATABASE_URL ausente).',
      503,
      'TURSO_ENV_MISSING',
      'Adicione TURSO_DATABASE_URL e TURSO_AUTH_TOKEN nas Environment Variables da Vercel e faça Redeploy.'
    );
  }

  if (!localSqliteInstance) {
    const sqlitePkg = 'better-sqlite3';
    const sqliteMod = (await import(/* @vite-ignore */ sqlitePkg)) as {
      default?: new (filePath: string) => BetterSqliteLike;
    };
    const BetterSqlite3 =
      typeof sqliteMod.default === 'function'
        ? sqliteMod.default
        : (sqliteMod as unknown as new (filePath: string) => BetterSqliteLike);
    const dataDir = path.resolve(process.cwd(), 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'orbe_pdv.db');
    localSqliteInstance = new BetterSqlite3(dbPath);
    localSqliteInstance.pragma('journal_mode = WAL');
    localSqliteInstance.pragma('foreign_keys = ON');
    resolvedMode = 'sqlite';
  }

  return { kind: 'sqlite', sqlite: localSqliteInstance };
}

export function getDatabaseMode(): 'turso' | 'sqlite' | 'unconfigured' {
  if (resolvedMode) return resolvedMode;
  return getTursoConfig() ? 'turso' : isVercelRuntime() ? 'unconfigured' : 'sqlite';
}

function makeLocalExecutor(sqlite: BetterSqliteLike): DbQueryExecutor {
  return {
    async get<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T | undefined> {
      return sqlite.prepare(sql).get(...args.map(toSqlArg)) as T | undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]> {
      return sqlite.prepare(sql).all(...args.map(toSqlArg)) as T[];
    },
    async run(sql: string, ...args: unknown[]): Promise<DbRunResult> {
      return sqlite.prepare(sql).run(...args.map(toSqlArg));
    },
  };
}

export const db: DbAdapter = {
  isCloud(): boolean {
    return Boolean(getTursoConfig());
  },

  async get<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T | undefined> {
    const backend = await getBackend();
    if (backend.kind === 'turso') {
      const res = await backend.client.execute({ sql, args: args.map(toSqlArg) });
      const rows = normalizeLibsqlRows<T>(res as unknown as { columns: string[]; rows: Array<Record<string, unknown>> });
      return rows[0];
    }
    return backend.sqlite.prepare(sql).get(...args.map(toSqlArg)) as T | undefined;
  },

  async all<T = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<T[]> {
    const backend = await getBackend();
    if (backend.kind === 'turso') {
      const res = await backend.client.execute({ sql, args: args.map(toSqlArg) });
      return normalizeLibsqlRows<T>(res as unknown as { columns: string[]; rows: Array<Record<string, unknown>> });
    }
    return backend.sqlite.prepare(sql).all(...args.map(toSqlArg)) as T[];
  },

  async run(sql: string, ...args: unknown[]): Promise<DbRunResult> {
    const backend = await getBackend();
    if (backend.kind === 'turso') {
      const res = await backend.client.execute({ sql, args: args.map(toSqlArg) });
      return {
        changes: Number(res.rowsAffected || 0),
        lastInsertRowid: res.lastInsertRowid,
      };
    }
    return backend.sqlite.prepare(sql).run(...args.map(toSqlArg));
  },

  async exec(sql: string): Promise<void> {
    const backend = await getBackend();
    if (backend.kind === 'turso') {
      await backend.client.executeMultiple(sql);
      return;
    }
    backend.sqlite.exec(sql);
  },

  async transaction<T>(fn: (tx: DbQueryExecutor) => Promise<T>): Promise<T> {
    const backend = await getBackend();
    if (backend.kind === 'turso') {
      const tx = await backend.client.transaction('write');
      const txExecutor: DbQueryExecutor = {
        async get<R = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<R | undefined> {
          const res = await tx.execute({ sql, args: args.map(toSqlArg) });
          const rows = normalizeLibsqlRows<R>(
            res as unknown as { columns: string[]; rows: Array<Record<string, unknown>> }
          );
          return rows[0];
        },
        async all<R = Record<string, unknown>>(sql: string, ...args: unknown[]): Promise<R[]> {
          const res = await tx.execute({ sql, args: args.map(toSqlArg) });
          return normalizeLibsqlRows<R>(
            res as unknown as { columns: string[]; rows: Array<Record<string, unknown>> }
          );
        },
        async run(sql: string, ...args: unknown[]): Promise<DbRunResult> {
          const res = await tx.execute({ sql, args: args.map(toSqlArg) });
          return {
            changes: Number(res.rowsAffected || 0),
            lastInsertRowid: res.lastInsertRowid,
          };
        },
      };
      try {
        const result = await fn(txExecutor);
        await tx.commit();
        return result;
      } catch (err) {
        try {
          await tx.rollback();
        } catch {
          // Ignore rollback failure when transaction already closed
        }
        throw err;
      } finally {
        tx.close();
      }
    }

    return withLocalTxLock(async () => {
      backend.sqlite.exec('BEGIN IMMEDIATE');
      const executor = makeLocalExecutor(backend.sqlite);
      try {
        const result = await fn(executor);
        backend.sqlite.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          backend.sqlite.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure
        }
        throw err;
      }
    });
  },
};

export const DEFAULT_FEATURES: FeatureFlags = {
  pos: true,
  products: true,
  services: true,
  inventory: true,
  customers: true,
  suppliers: true,
  employees: true,
  cash_register: true,
  reports: true,
  custom_branding: true,
};

export const FULL_PERMISSIONS: UserPermissions = {
  pos: true,
  products: true,
  inventory: true,
  customers: true,
  suppliers: true,
  employees: true,
  cash_register: true,
  reports: true,
  settings: true,
};

export function defaultNicheForSegment(segment: BusinessSegment): NicheSettings {
  return {
    allow_decimal_qty:
      segment === 'acougue' ||
      segment === 'casa_de_carnes' ||
      segment === 'supermercado' ||
      segment === 'mercadinho' ||
      segment === 'hortifruti' ||
      segment === 'peixaria' ||
      segment === 'padaria' ||
      segment === 'confeitaria' ||
      segment === 'doceria' ||
      segment === 'acaiteria' ||
      segment === 'sorveteria' ||
      segment === 'restaurante' ||
      segment === 'lanchonete' ||
      segment === 'marmitaria',
    require_open_register: true,
    track_expiry_batch:
      segment === 'farmacia' ||
      segment === 'drogaria' ||
      segment === 'supermercado' ||
      segment === 'mercadinho' ||
      segment === 'suplementos' ||
      segment === 'pet_shop' ||
      segment === 'agropecuaria',
    track_size_color: segment === 'vestuario' || segment === 'calcados',
    track_warranty_serial:
      segment === 'eletronicos' ||
      segment === 'loja_celulares' ||
      segment === 'informatica' ||
      segment === 'assistencia_tecnica',
    enable_table_reference:
      segment === 'restaurante' ||
      segment === 'lanchonete' ||
      segment === 'acaiteria' ||
      segment === 'sorveteria' ||
      segment === 'cafeteria' ||
      segment === 'hamburgueria' ||
      segment === 'pizzaria' ||
      segment === 'bar',
    default_tax_note: 'Documento sem valor fiscal · Controle interno PDV',
  };
}

async function ensurePersistedSessionSecret(): Promise<void> {
  if (hasEnvSessionSecret()) {
    return;
  }

  if (isVercelRuntime() || process.env.NODE_ENV === 'production') {
    safeLogWarn(
      'AUTH_SESSION_SECRET_FALLBACK',
      'SESSION_SECRET não definido no ambiente; utilizando segredo persistido em platform_config.'
    );
  }

  const now = new Date().toISOString();
  await db.run(
    `INSERT OR IGNORE INTO platform_config (id, master_email, master_password_hash, master_salt, session_secret, schema_version, updated_at)
     VALUES (1, '', '', '', '', 0, ?)`,
    now
  );

  const row = await db.get<{ session_secret?: string }>('SELECT session_secret FROM platform_config WHERE id = 1');
  let secret = typeof row?.session_secret === 'string' ? row.session_secret.trim() : '';

  if (secret.length < 32) {
    secret = crypto.randomBytes(48).toString('hex');
    await db.run(
      `UPDATE platform_config
       SET session_secret = ?, updated_at = ?
       WHERE id = 1 AND (session_secret IS NULL OR TRIM(session_secret) = '')`,
      secret,
      now
    );
    const reloaded = await db.get<{ session_secret?: string }>('SELECT session_secret FROM platform_config WHERE id = 1');
    if (reloaded?.session_secret && reloaded.session_secret.trim().length >= 32) {
      secret = reloaded.session_secret.trim();
    }
  }

  setPersistedSessionSecret(secret);
}

export async function ensureMasterConfigTables(): Promise<void> {
  await getBackend();
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      master_email TEXT NOT NULL DEFAULT '',
      master_password_hash TEXT NOT NULL DEFAULT '',
      master_salt TEXT NOT NULL DEFAULT '',
      session_secret TEXT NOT NULL DEFAULT '',
      schema_version INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      company_id TEXT,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_team_members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'suporte',
      permissions_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  await ensurePlatformColumns();
  await db.run(
    `INSERT OR IGNORE INTO platform_config (id, master_email, master_password_hash, master_salt, session_secret, schema_version, updated_at)
     VALUES (1, '', '', '', '', 0, ?)`,
    new Date().toISOString()
  );
  await ensurePersistedSessionSecret();
}

export async function ensureMasterSetupReady(): Promise<void> {
  await initSchema();
  await ensureMasterConfigTables();
}

export async function initSchema(): Promise<void> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    await getBackend();

    // Fast path for warm/subsequent serverless cold starts after initial schema migration
    try {
      const fastCheck = await db.get<{ schema_version?: number; session_secret?: string }>(
        'SELECT schema_version, session_secret FROM platform_config WHERE id = 1'
      );
      if (fastCheck && Number(fastCheck.schema_version || 0) >= CURRENT_SCHEMA_VERSION) {
        if (!hasEnvSessionSecret()) {
          if (fastCheck.session_secret && fastCheck.session_secret.trim().length >= 32) {
            setPersistedSessionSecret(fastCheck.session_secret.trim());
          } else {
            await ensurePersistedSessionSecret();
          }
        }
        await ensureCompanyLogoColumn();
        return;
      }
    } catch {
      // Table or column does not exist yet — run full initialization/migration
    }

    try {
      await db.run('PRAGMA foreign_keys = ON');
    } catch {
      // Remote libSQL HTTP endpoints may reject connection-scoped PRAGMA; DDL remains safe
    }

    await db.exec(`
      CREATE TABLE IF NOT EXISTS platform_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        master_email TEXT NOT NULL DEFAULT '',
        master_password_hash TEXT NOT NULL DEFAULT '',
        master_salt TEXT NOT NULL DEFAULT '',
        session_secret TEXT NOT NULL DEFAULT '',
        schema_version INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS plans (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        price_monthly REAL NOT NULL DEFAULT 0,
        max_users INTEGER NOT NULL DEFAULT 5,
        max_products INTEGER NOT NULL DEFAULT 500,
        max_monthly_sales INTEGER NOT NULL DEFAULT 2000,
        default_features_json TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS companies (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        trade_name TEXT NOT NULL,
        document TEXT NOT NULL DEFAULT '',
        segment TEXT NOT NULL DEFAULT 'variedades',
        email TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active',
        plan_id TEXT NOT NULL,
        max_users INTEGER NOT NULL DEFAULT 5,
        max_products INTEGER NOT NULL DEFAULT 500,
        features_json TEXT NOT NULL,
        theme_color TEXT NOT NULL DEFAULT '#0f766e',
        logo_initials TEXT NOT NULL DEFAULT 'PD',
        logo_url TEXT NOT NULL DEFAULT '',
        payment_methods_json TEXT NOT NULL,
        receipt_footer TEXT NOT NULL DEFAULT 'Obrigado pela preferência!',
        sidebar_order_json TEXT NOT NULL,
        niche_settings_json TEXT NOT NULL,
        internal_notes TEXT NOT NULL DEFAULT '',
        last_access_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (plan_id) REFERENCES plans(id)
      );

      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'cashier',
        permissions_json TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'product',
        color TEXT NOT NULL DEFAULT '#475569',
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        category_id TEXT,
        sku TEXT NOT NULL DEFAULT '',
        barcode TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL,
        item_type TEXT NOT NULL DEFAULT 'product',
        unit TEXT NOT NULL DEFAULT 'UN',
        cost_price REAL NOT NULL DEFAULT 0,
        sale_price REAL NOT NULL DEFAULT 0,
        stock_qty REAL NOT NULL DEFAULT 0,
        min_stock REAL NOT NULL DEFAULT 5,
        attributes_json TEXT NOT NULL DEFAULT '{}',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        type TEXT NOT NULL,
        quantity REAL NOT NULL,
        previous_qty REAL NOT NULL,
        new_qty REAL NOT NULL,
        reason TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        document TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        total_spent REAL NOT NULL DEFAULT 0,
        visits_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS suppliers (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        name TEXT NOT NULL,
        document TEXT NOT NULL DEFAULT '',
        contact_name TEXT NOT NULL DEFAULT '',
        phone TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS cash_registers (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        opening_amount REAL NOT NULL DEFAULT 0,
        closing_amount REAL,
        expected_amount REAL NOT NULL DEFAULT 0,
        total_sales_cash REAL NOT NULL DEFAULT 0,
        total_sales_card REAL NOT NULL DEFAULT 0,
        total_sales_pix REAL NOT NULL DEFAULT 0,
        total_bleeds REAL NOT NULL DEFAULT 0,
        total_supplies REAL NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        opened_at TEXT NOT NULL,
        closed_at TEXT,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS cash_movements (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        register_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        type TEXT NOT NULL,
        amount REAL NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (register_id) REFERENCES cash_registers(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        register_id TEXT,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        customer_id TEXT,
        customer_name TEXT,
        sale_number INTEGER NOT NULL,
        subtotal REAL NOT NULL,
        discount REAL NOT NULL DEFAULT 0,
        total REAL NOT NULL,
        payment_method TEXT NOT NULL,
        payment_details_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL DEFAULT 'completed',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        sale_id TEXT NOT NULL,
        product_id TEXT,
        product_name TEXT NOT NULL,
        unit TEXT NOT NULL DEFAULT 'UN',
        quantity REAL NOT NULL,
        unit_price REAL NOT NULL,
        total_price REAL NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        company_id TEXT,
        actor_name TEXT NOT NULL,
        actor_role TEXT NOT NULL,
        action TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subscription_invoices (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        plan_name TEXT NOT NULL,
        amount REAL NOT NULL,
        billing_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        mp_payment_id TEXT NOT NULL DEFAULT '',
        mp_preference_id TEXT NOT NULL DEFAULT '',
        mp_preapproval_id TEXT NOT NULL DEFAULT '',
        external_reference TEXT NOT NULL,
        checkout_url TEXT NOT NULL DEFAULT '',
        pix_qr_code TEXT NOT NULL DEFAULT '',
        pix_qr_code_base64 TEXT NOT NULL DEFAULT '',
        pix_expiration TEXT,
        period_start TEXT,
        period_end TEXT,
        firestore_synced INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS mp_webhook_events (
        event_key TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        resource_id TEXT NOT NULL,
        action TEXT NOT NULL DEFAULT '',
        status_applied TEXT NOT NULL DEFAULT '',
        company_id TEXT,
        invoice_id TEXT,
        processed_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS customer_credit_payments (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL,
        customer_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        amount REAL NOT NULL,
        payment_method TEXT NOT NULL DEFAULT 'Dinheiro',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
        FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS platform_team_members (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'suporte',
        permissions_json TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS resellers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        codigo_indicacao TEXT NOT NULL UNIQUE,
        percentual_comissao REAL NOT NULL DEFAULT 15,
        status TEXT NOT NULL DEFAULT 'ativo',
        pix_key TEXT NOT NULL DEFAULT '',
        pix_holder_name TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reseller_commissions (
        id TEXT PRIMARY KEY,
        reseller_id TEXT NOT NULL,
        company_id TEXT NOT NULL,
        competencia TEXT NOT NULL,
        valor_base REAL NOT NULL DEFAULT 0,
        percentual REAL NOT NULL DEFAULT 0,
        valor_comissao REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pendente',
        paid_at TEXT,
        obs TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (reseller_id) REFERENCES resellers(id) ON DELETE CASCADE,
        FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_users_company ON users(company_id);
      CREATE INDEX IF NOT EXISTS idx_categories_company ON categories(company_id);
      CREATE INDEX IF NOT EXISTS idx_products_company ON products(company_id);
      CREATE INDEX IF NOT EXISTS idx_stock_company ON stock_movements(company_id);
      CREATE INDEX IF NOT EXISTS idx_customers_company ON customers(company_id);
      CREATE INDEX IF NOT EXISTS idx_credit_payments_customer ON customer_credit_payments(company_id, customer_id);
      CREATE INDEX IF NOT EXISTS idx_suppliers_company ON suppliers(company_id);
      CREATE INDEX IF NOT EXISTS idx_registers_company ON cash_registers(company_id);
      CREATE INDEX IF NOT EXISTS idx_sales_company ON sales(company_id);
      CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
      CREATE INDEX IF NOT EXISTS idx_sub_invoices_company ON subscription_invoices(company_id);
      CREATE INDEX IF NOT EXISTS idx_sub_invoices_extref ON subscription_invoices(external_reference);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_team_email_lower ON platform_team_members(lower(email));
      CREATE UNIQUE INDEX IF NOT EXISTS idx_resellers_email_lower ON resellers(lower(email));
      CREATE UNIQUE INDEX IF NOT EXISTS idx_resellers_code_upper ON resellers(upper(codigo_indicacao));
      CREATE INDEX IF NOT EXISTS idx_reseller_comm_reseller ON reseller_commissions(reseller_id);
      CREATE INDEX IF NOT EXISTS idx_reseller_comm_company ON reseller_commissions(company_id);
    `);

    await ensurePlatformColumns();
    await ensureSubscriptionColumns();
    await ensureOperationalColumns();
    await ensureCompanyResellerColumn();
    await ensureResellerCreditsSchema();
    await ensureCompanyPlanOrdersSchema();
    await ensureMasterPanelV13Schema();
    await seedInitialData();
    await ensurePlanCatalogV4();
    await ensurePersistedSessionSecret();

    await db.run('UPDATE platform_config SET schema_version = ? WHERE id = 1', CURRENT_SCHEMA_VERSION);
    safeLogInfo('DB_READY', 'Banco de dados inicializado com sucesso.', {
      mode: getDatabaseMode(),
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

async function ensurePlatformColumns(): Promise<void> {
  const cols = await db.all<{ name: string }>("PRAGMA table_info('platform_config')");
  const existing = new Set(cols.map((c) => c.name));
  if (!existing.has('session_secret')) {
    await db.exec("ALTER TABLE platform_config ADD COLUMN session_secret TEXT NOT NULL DEFAULT ''");
  }
  if (!existing.has('schema_version')) {
    await db.exec('ALTER TABLE platform_config ADD COLUMN schema_version INTEGER NOT NULL DEFAULT 0');
  }
}

export async function ensureMasterPanelV13Schema(): Promise<void> {
  if (masterPanelV13SchemaReady) return;

  const safeAddColumn = async (table: string, colSet: Set<string>, colName: string, definition: string) => {
    if (colSet.has(colName)) return;
    try {
      await db.exec(`ALTER TABLE ${table} ADD COLUMN ${colName} ${definition}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/duplicate column|already exists/i.test(msg)) throw err;
    }
  };

  // companies columns
  const compCols = await db.all<{ name: string }>("PRAGMA table_info('companies')");
  const compSet = new Set(compCols.map((c) => c.name));
  await safeAddColumn('companies', compSet, 'is_sample', 'INTEGER NOT NULL DEFAULT 0');
  await safeAddColumn('companies', compSet, 'grace_suspended_at', 'TEXT');
  await safeAddColumn('companies', compSet, 'limit_override_reason', "TEXT NOT NULL DEFAULT ''");
  await safeAddColumn('companies', compSet, 'last_billing_notice_stage', "TEXT NOT NULL DEFAULT ''");
  await safeAddColumn('companies', compSet, 'last_billing_notice_at', 'TEXT');
  await safeAddColumn('companies', compSet, 'last_billing_notice_for_expiry', 'TEXT');

  // platform_config columns (billing grace period, sync metadata, root Master 2FA)
  const platCols = await db.all<{ name: string }>("PRAGMA table_info('platform_config')");
  const platSet = new Set(platCols.map((c) => c.name));
  await safeAddColumn('platform_config', platSet, 'billing_grace_days', 'INTEGER NOT NULL DEFAULT 5');
  await safeAddColumn('platform_config', platSet, 'last_sync_at', 'TEXT');
  await safeAddColumn('platform_config', platSet, 'last_sync_error', "TEXT NOT NULL DEFAULT ''");
  await safeAddColumn('platform_config', platSet, 'master_totp_secret', "TEXT NOT NULL DEFAULT ''");
  await safeAddColumn('platform_config', platSet, 'master_totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
  await safeAddColumn('platform_config', platSet, 'master_totp_recovery_json', "TEXT NOT NULL DEFAULT '[]'");

  // platform_team_members columns (team 2FA)
  const teamCols = await db.all<{ name: string }>("PRAGMA table_info('platform_team_members')");
  const teamSet = new Set(teamCols.map((c) => c.name));
  await safeAddColumn('platform_team_members', teamSet, 'totp_secret', "TEXT NOT NULL DEFAULT ''");
  await safeAddColumn('platform_team_members', teamSet, 'totp_enabled', 'INTEGER NOT NULL DEFAULT 0');
  await safeAddColumn('platform_team_members', teamSet, 'totp_recovery_json', "TEXT NOT NULL DEFAULT '[]'");

  // Flag existing sample/example companies WITHOUT deleting any records
  await db.run(
    `UPDATE companies
     SET is_sample = 1
     WHERE is_sample = 0 AND (
       id LIKE 'comp_sample_%'
       OR internal_notes LIKE '%[SEED_EXEMPLO]%'
       OR name LIKE '[Exemplo]%'
       OR trade_name LIKE '[Exemplo]%'
       OR id IN ('comp_bompreco', 'comp_villanova', 'comp_vidaplena')
     )`
  );

  // Useful indexes for Master queries & audit filters
  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_companies_is_sample ON companies(is_sample);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs(action);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_company ON audit_logs(company_id);
  `);

  masterPanelV13SchemaReady = true;
}

export async function ensureCompanyResellerColumn(): Promise<void> {
  if (companyResellerColumnReady) return;
  const cols = await db.all<{ name: string }>("PRAGMA table_info('companies')");
  const existing = new Set(cols.map((c) => c.name));
  if (!existing.has('reseller_id')) {
    await db.exec('ALTER TABLE companies ADD COLUMN reseller_id TEXT');
  }
  if (!existing.has('created_by_reseller_id')) {
    await db.exec('ALTER TABLE companies ADD COLUMN created_by_reseller_id TEXT');
  }
  await db.exec('CREATE INDEX IF NOT EXISTS idx_companies_reseller ON companies(reseller_id)');
  companyResellerColumnReady = true;
}

export async function ensureResellerCreditsSchema(): Promise<void> {
  if (resellerCreditsSchemaReady) return;

  const compCols = await db.all<{ name: string }>("PRAGMA table_info('companies')");
  const compSet = new Set(compCols.map((c) => c.name));
  if (!compSet.has('credit_plan')) {
    await db.exec('ALTER TABLE companies ADD COLUMN credit_plan TEXT');
  }

  const resCols = await db.all<{ name: string }>("PRAGMA table_info('resellers')");
  const resSet = new Set(resCols.map((c) => c.name));
  if (!resSet.has('credit_balance')) {
    await db.exec('ALTER TABLE resellers ADD COLUMN credit_balance INTEGER NOT NULL DEFAULT 0');
  }
  if (!resSet.has('billing_mode')) {
    await db.exec("ALTER TABLE resellers ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'commission'");
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS reseller_credit_packages (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      credits INTEGER NOT NULL,
      price_brl REAL NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS reseller_credit_transactions (
      id TEXT PRIMARY KEY,
      reseller_id TEXT NOT NULL,
      company_id TEXT,
      package_id TEXT,
      type TEXT NOT NULL,
      amount INTEGER NOT NULL,
      amount_paid REAL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      FOREIGN KEY (reseller_id) REFERENCES resellers(id) ON DELETE CASCADE,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE SET NULL,
      FOREIGN KEY (package_id) REFERENCES reseller_credit_packages(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS reseller_credit_orders (
      id TEXT PRIMARY KEY,
      reseller_id TEXT NOT NULL,
      package_id TEXT NOT NULL,
      credits_amount INTEGER NOT NULL,
      amount_brl REAL NOT NULL,
      mp_payment_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      qr_code TEXT NOT NULL DEFAULT '',
      qr_code_base64 TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      approved_at TEXT,
      FOREIGN KEY (reseller_id) REFERENCES resellers(id) ON DELETE CASCADE,
      FOREIGN KEY (package_id) REFERENCES reseller_credit_packages(id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_reseller_credit_tx_reseller ON reseller_credit_transactions(reseller_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reseller_credit_tx_company ON reseller_credit_transactions(company_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_reseller_credit_orders_mp_payment ON reseller_credit_orders(mp_payment_id) WHERE mp_payment_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_reseller_credit_orders_reseller ON reseller_credit_orders(reseller_id, created_at DESC);
  `);

  const pkgCountRow = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM reseller_credit_packages');
  if (Number(pkgCountRow?.c || 0) === 0) {
    const now = new Date().toISOString();
    const defaults = [
      { id: 'pkg_teste', name: 'Pacote Teste', credits: 20, price_brl: 9.9, sort_order: 1 },
      { id: 'pkg_parceiro', name: 'Pacote Parceiro', credits: 50, price_brl: 21.9, sort_order: 2 },
      { id: 'pkg_atacado', name: 'Pacote Atacado', credits: 100, price_brl: 39.9, sort_order: 3 },
    ];
    for (const pkg of defaults) {
      await db.run(
        `INSERT OR IGNORE INTO reseller_credit_packages (id, name, credits, price_brl, active, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
        pkg.id,
        pkg.name,
        pkg.credits,
        pkg.price_brl,
        pkg.sort_order,
        now,
        now
      );
    }
  }
  resellerCreditsSchemaReady = true;
}

export async function ensureCompanyPlanOrdersSchema(): Promise<void> {
  if (companyPlanOrdersSchemaReady) return;
  await db.exec(`
    CREATE TABLE IF NOT EXISTS company_plan_orders (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      action TEXT NOT NULL DEFAULT 'subscribe',
      amount_brl REAL NOT NULL,
      mp_payment_id TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      qr_code TEXT NOT NULL DEFAULT '',
      qr_code_base64 TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      created_at TEXT NOT NULL,
      approved_at TEXT,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
      FOREIGN KEY (plan_id) REFERENCES plans(id) ON DELETE RESTRICT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_company_plan_orders_mp_payment ON company_plan_orders(mp_payment_id) WHERE mp_payment_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_company_plan_orders_company ON company_plan_orders(company_id, created_at DESC);
  `);
  companyPlanOrdersSchemaReady = true;
}

async function ensureOperationalColumns(): Promise<void> {
  const custCols = await db.all<{ name: string }>("PRAGMA table_info('customers')");
  const custSet = new Set(custCols.map((c) => c.name));
  if (!custSet.has('credit_balance')) {
    await db.exec('ALTER TABLE customers ADD COLUMN credit_balance REAL NOT NULL DEFAULT 0');
  }
  if (!custSet.has('credit_limit')) {
    await db.exec('ALTER TABLE customers ADD COLUMN credit_limit REAL NOT NULL DEFAULT 0');
  }

  const regCols = await db.all<{ name: string }>("PRAGMA table_info('cash_registers')");
  const regSet = new Set(regCols.map((c) => c.name));
  if (!regSet.has('total_sales_debit')) {
    await db.exec('ALTER TABLE cash_registers ADD COLUMN total_sales_debit REAL NOT NULL DEFAULT 0');
  }
  if (!regSet.has('total_sales_credit')) {
    await db.exec('ALTER TABLE cash_registers ADD COLUMN total_sales_credit REAL NOT NULL DEFAULT 0');
  }
  if (!regSet.has('total_sales_crediario')) {
    await db.exec('ALTER TABLE cash_registers ADD COLUMN total_sales_crediario REAL NOT NULL DEFAULT 0');
  }
  if (!regSet.has('closing_breakdown_json')) {
    await db.exec("ALTER TABLE cash_registers ADD COLUMN closing_breakdown_json TEXT NOT NULL DEFAULT '{}'");
  }

  const saleCols = await db.all<{ name: string }>("PRAGMA table_info('sales')");
  const saleSet = new Set(saleCols.map((c) => c.name));
  if (!saleSet.has('client_sale_id')) {
    await db.exec('ALTER TABLE sales ADD COLUMN client_sale_id TEXT');
  }
  await db.exec(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_company_client_id ON sales(company_id, client_sale_id) WHERE client_sale_id IS NOT NULL'
  );
}

async function ensureSubscriptionColumns(): Promise<void> {
  const cols = await db.all<{ name: string }>("PRAGMA table_info('companies')");
  const existing = new Set(cols.map((c) => c.name));
  const defaultExpiry = new Date(Date.now() + 30 * 86400_000).toISOString();

  if (!existing.has('subscription_status')) {
    await db.exec("ALTER TABLE companies ADD COLUMN subscription_status TEXT NOT NULL DEFAULT 'active'");
  }
  if (!existing.has('subscription_expires_at')) {
    await db.exec('ALTER TABLE companies ADD COLUMN subscription_expires_at TEXT');
  }
  if (!existing.has('mp_preapproval_id')) {
    await db.exec("ALTER TABLE companies ADD COLUMN mp_preapproval_id TEXT NOT NULL DEFAULT ''");
  }
  if (!existing.has('mp_last_payment_id')) {
    await db.exec("ALTER TABLE companies ADD COLUMN mp_last_payment_id TEXT NOT NULL DEFAULT ''");
  }
  if (!existing.has('subscription_synced_at')) {
    await db.exec('ALTER TABLE companies ADD COLUMN subscription_synced_at TEXT');
  }
  await ensureCompanyLogoColumn();
  await ensureCompanyInternalNotesColumn();

  await db.run(
    `UPDATE companies
     SET subscription_expires_at = ?, subscription_synced_at = NULL
     WHERE subscription_status IN ('active', 'trial')
       AND (subscription_expires_at IS NULL OR TRIM(subscription_expires_at) = '')`,
    defaultExpiry
  );

  const invCols = await db.all<{ name: string }>("PRAGMA table_info('subscription_invoices')");
  const existingInv = new Set(invCols.map((c) => c.name));
  if (!existingInv.has('pix_qr_code_base64')) {
    await db.exec("ALTER TABLE subscription_invoices ADD COLUMN pix_qr_code_base64 TEXT NOT NULL DEFAULT ''");
  }
}

export async function ensureCompanyLogoColumn(): Promise<void> {
  if (companyLogoColumnReady) return;
  try {
    const cols = await db.all<{ name: string }>("PRAGMA table_info('companies')");
    if (!cols.some((c) => c.name === 'logo_url')) {
      await db.exec("ALTER TABLE companies ADD COLUMN logo_url TEXT NOT NULL DEFAULT ''");
    }
    companyLogoColumnReady = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/duplicate column|already exists/i.test(msg)) {
      companyLogoColumnReady = true;
      return;
    }
    try {
      await db.exec("ALTER TABLE companies ADD COLUMN logo_url TEXT NOT NULL DEFAULT ''");
      companyLogoColumnReady = true;
    } catch (alterErr) {
      const alterMsg = alterErr instanceof Error ? alterErr.message : String(alterErr);
      if (/duplicate column|already exists/i.test(alterMsg)) {
        companyLogoColumnReady = true;
        return;
      }
      throw alterErr;
    }
  }
}

export async function ensureCompanyInternalNotesColumn(): Promise<void> {
  if (companyInternalNotesColumnReady) return;
  try {
    const cols = await db.all<{ name: string }>("PRAGMA table_info('companies')");
    if (!cols.some((c) => c.name === 'internal_notes')) {
      await db.exec("ALTER TABLE companies ADD COLUMN internal_notes TEXT NOT NULL DEFAULT ''");
    }
    companyInternalNotesColumnReady = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/duplicate column|already exists/i.test(msg)) {
      companyInternalNotesColumnReady = true;
      return;
    }
    try {
      await db.exec("ALTER TABLE companies ADD COLUMN internal_notes TEXT NOT NULL DEFAULT ''");
      companyInternalNotesColumnReady = true;
    } catch (alterErr) {
      const alterMsg = alterErr instanceof Error ? alterErr.message : String(alterErr);
      if (/duplicate column|already exists/i.test(alterMsg)) {
        companyInternalNotesColumnReady = true;
        return;
      }
      throw alterErr;
    }
  }
}

function daysAgoIso(days: number, hourOffset = 10): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hourOffset, 15, 0, 0);
  return d.toISOString();
}

async function seedInitialData(): Promise<void> {
  const now = new Date().toISOString();

  await db.run(
    `INSERT OR IGNORE INTO platform_config (id, master_email, master_password_hash, master_salt, session_secret, schema_version, updated_at)
     VALUES (1, '', '', '', '', 0, ?)`,
    now
  );

  const planCountRow = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM plans');
  const planCount = Number(planCountRow?.c || 0);
  if (planCount === 0) {
    const plansData = [
      {
        id: 'plan_essencial',
        name: 'Essencial',
        slug: 'essencial',
        price_monthly: 39.9,
        max_users: 1,
        max_products: 200,
        max_monthly_sales: 500,
        default_features: { ...DEFAULT_FEATURES, suppliers: false, custom_branding: false, services: false },
        description: 'Ideal para pequenos comércios, bancas e mercadinhos em início de operação.',
      },
      {
        id: 'plan_profissional',
        name: 'Profissional',
        slug: 'profissional',
        price_monthly: 79.9,
        max_users: 3,
        max_products: 1000,
        max_monthly_sales: 2500,
        default_features: { ...DEFAULT_FEATURES },
        description: 'Operação completa com múltiplos caixas, serviços, relatórios e identidade própria.',
      },
      {
        id: 'plan_enterprise',
        name: 'Master / Empresarial',
        slug: 'enterprise',
        price_monthly: 129.9,
        max_users: UNLIMITED_PLAN_LIMIT,
        max_products: UNLIMITED_PLAN_LIMIT,
        max_monthly_sales: UNLIMITED_PLAN_LIMIT,
        default_features: { ...DEFAULT_FEATURES },
        description: 'Escala ilimitada para redes, supermercados, farmácias e operações multi-turnos.',
      },
    ];

    for (const p of plansData) {
      await db.run(
        `INSERT OR IGNORE INTO plans (id, name, slug, price_monthly, max_users, max_products, max_monthly_sales, default_features_json, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id,
        p.name,
        p.slug,
        p.price_monthly,
        p.max_users,
        p.max_products,
        p.max_monthly_sales,
        JSON.stringify(p.default_features),
        p.description
      );
    }
  }

  const compCountRow = await db.get<{ c: number }>('SELECT COUNT(*) as c FROM companies');
  const compCount = Number(compCountRow?.c || 0);
  if (compCount === 0) {
    try {
      await seedSampleCompanies();
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (!msg.includes('unique constraint')) {
        throw err;
      }
    }
  }
}

async function ensurePlanCatalogV4(): Promise<void> {
  const cfg = await db.get<{ schema_version: number }>('SELECT schema_version FROM platform_config WHERE id = 1');
  if (Number(cfg?.schema_version || 0) >= 4) {
    return;
  }

  const updates = [
    {
      id: 'plan_essencial',
      name: 'Essencial',
      price_monthly: 39.9,
      max_users: 1,
      max_products: 200,
      max_monthly_sales: 500,
      description: 'Ideal para pequenos comércios, bancas e mercadinhos em início de operação.',
    },
    {
      id: 'plan_profissional',
      name: 'Profissional',
      price_monthly: 79.9,
      max_users: 3,
      max_products: 1000,
      max_monthly_sales: 2500,
      description: 'Operação completa com múltiplos caixas, serviços, relatórios e identidade própria.',
    },
    {
      id: 'plan_enterprise',
      name: 'Master / Empresarial',
      price_monthly: 129.9,
      max_users: UNLIMITED_PLAN_LIMIT,
      max_products: UNLIMITED_PLAN_LIMIT,
      max_monthly_sales: UNLIMITED_PLAN_LIMIT,
      description: 'Escala ilimitada para redes, supermercados, farmácias e operações multi-turnos.',
    },
  ];

  for (const plan of updates) {
    await db.run(
      `UPDATE plans
       SET name = ?, price_monthly = ?, max_users = ?, max_products = ?, max_monthly_sales = ?, description = ?
       WHERE id = ?`,
      plan.name,
      plan.price_monthly,
      plan.max_users,
      plan.max_products,
      plan.max_monthly_sales,
      plan.description,
      plan.id
    );
  }

  await db.run(
    `UPDATE companies
     SET max_users = 1, max_products = 200, subscription_synced_at = NULL
     WHERE plan_id = 'plan_essencial'
       AND ((max_users = 3 AND max_products = 300) OR (max_users = 5 AND max_products = 500))`
  );
  await db.run(
    `UPDATE companies
     SET max_users = 3, max_products = 1000, subscription_synced_at = NULL
     WHERE plan_id = 'plan_profissional' AND max_users = 12 AND max_products = 3000`
  );
  await db.run(
    `UPDATE companies
     SET max_users = ?, max_products = ?, subscription_synced_at = NULL
     WHERE plan_id = 'plan_enterprise' AND max_users = 50 AND max_products = 25000`,
    UNLIMITED_PLAN_LIMIT,
    UNLIMITED_PLAN_LIMIT
  );
}

async function seedSampleCompanies(): Promise<void> {
  const companiesSeed: Array<{
    id: string;
    name: string;
    trade_name: string;
    document: string;
    segment: BusinessSegment;
    email: string;
    phone: string;
    address: string;
    plan_id: string;
    max_users: number;
    max_products: number;
    theme_color: string;
    logo_initials: string;
    ownerName: string;
    ownerUsername: string;
    categories: Array<{ id: string; name: string; type: 'product' | 'service'; color: string }>;
    products: Array<{
      sku: string;
      barcode: string;
      name: string;
      catIdx: number;
      item_type: 'product' | 'service';
      unit: string;
      cost: number;
      sale: number;
      stock: number;
      min: number;
    }>;
    customers: Array<{ name: string; doc: string; phone: string; email: string }>;
    suppliers: Array<{ name: string; doc: string; contact: string; phone: string; category: string }>;
  }> = [
    {
      id: 'comp_bompreco',
      name: 'Mercado Bom Preço Ltda',
      trade_name: 'Mercado Bom Preço',
      document: '12.345.678/0001-90',
      segment: 'supermercado',
      email: 'contato@mercadobompreco.com.br',
      phone: '(11) 3456-7890',
      address: 'Av. Brasil, 1240 - Centro',
      plan_id: 'plan_profissional',
      max_users: 3,
      max_products: 1000,
      theme_color: '#0f766e',
      logo_initials: 'BP',
      ownerName: 'Carlos Eduardo',
      ownerUsername: 'bompreco.admin',
      categories: [
        { id: 'cat_bp_1', name: 'Mercearia', type: 'product', color: '#0f766e' },
        { id: 'cat_bp_2', name: 'Bebidas', type: 'product', color: '#0284c7' },
        { id: 'cat_bp_3', name: 'Hortifruti', type: 'product', color: '#16a34a' },
        { id: 'cat_bp_4', name: 'Limpeza', type: 'product', color: '#7c3aed' },
      ],
      products: [
        { sku: 'MER-001', barcode: '7891000100011', name: 'Arroz Branco Tipo 1 (5kg)', catIdx: 0, item_type: 'product', unit: 'UN', cost: 21.5, sale: 28.9, stock: 48, min: 15 },
        { sku: 'MER-002', barcode: '7891000100028', name: 'Feijão Carioca Selecionado (1kg)', catIdx: 0, item_type: 'product', unit: 'UN', cost: 5.9, sale: 8.5, stock: 62, min: 20 },
        { sku: 'MER-003', barcode: '7891000100035', name: 'Café Torrado e Moído (500g)', catIdx: 0, item_type: 'product', unit: 'UN', cost: 13.2, sale: 18.9, stock: 8, min: 12 },
        { sku: 'BEB-001', barcode: '7894900011517', name: 'Refrigerante Cola 2L', catIdx: 1, item_type: 'product', unit: 'UN', cost: 6.4, sale: 9.9, stock: 74, min: 24 },
        { sku: 'BEB-002', barcode: '7891991010856', name: 'Água Mineral Sem Gás 500ml', catIdx: 1, item_type: 'product', unit: 'UN', cost: 1.1, sale: 2.5, stock: 120, min: 30 },
        { sku: 'HOR-001', barcode: '2000000000101', name: 'Tomate Italiano Selecionado', catIdx: 2, item_type: 'product', unit: 'KG', cost: 4.8, sale: 8.9, stock: 32.5, min: 10 },
        { sku: 'LIM-001', barcode: '7891150036888', name: 'Detergente Líquido Neutro 500ml', catIdx: 3, item_type: 'product', unit: 'UN', cost: 1.85, sale: 3.29, stock: 55, min: 15 },
      ],
      customers: [
        { name: 'Ana Paula Ferreira', doc: '321.654.987-00', phone: '(11) 99123-4567', email: 'ana.ferreira@email.com' },
        { name: 'Roberto Almeida', doc: '456.789.123-11', phone: '(11) 98234-5678', email: 'roberto@email.com' },
      ],
      suppliers: [
        { name: 'Distribuidora Paulista Alimentos', doc: '23.456.789/0001-12', contact: 'Marcos Silva', phone: '(11) 3222-1100', category: 'Mercearia e Bebidas' },
      ],
    },
    {
      id: 'comp_villanova',
      name: 'Bistrô Villa Nova Gastronomia ME',
      trade_name: 'Bistrô Villa Nova',
      document: '34.567.890/0001-44',
      segment: 'restaurante',
      email: 'gerencia@bistrovillanova.com.br',
      phone: '(21) 2541-9900',
      address: 'Rua das Palmeiras, 88 - Jardim',
      plan_id: 'plan_profissional',
      max_users: 3,
      max_products: 1000,
      theme_color: '#d97706',
      logo_initials: 'VN',
      ownerName: 'Juliana Costa',
      ownerUsername: 'villanova.admin',
      categories: [
        { id: 'cat_vn_1', name: 'Pratos Principais', type: 'product', color: '#d97706' },
        { id: 'cat_vn_2', name: 'Bebidas e Drinks', type: 'product', color: '#0284c7' },
        { id: 'cat_vn_3', name: 'Sobremesas', type: 'product', color: '#db2777' },
        { id: 'cat_vn_4', name: 'Taxas e Serviços', type: 'service', color: '#475569' },
      ],
      products: [
        { sku: 'PRT-001', barcode: '1001', name: 'Filé Mignon ao Molho Madeira', catIdx: 0, item_type: 'product', unit: 'UN', cost: 28.0, sale: 68.0, stock: 35, min: 10 },
        { sku: 'PRT-002', barcode: '1002', name: 'Risoto de Cogumelos Frescos', catIdx: 0, item_type: 'product', unit: 'UN', cost: 19.5, sale: 54.0, stock: 28, min: 8 },
        { sku: 'PRT-003', barcode: '1003', name: 'Hambúrguer Artesanal da Casa', catIdx: 0, item_type: 'product', unit: 'UN', cost: 14.0, sale: 38.9, stock: 45, min: 12 },
        { sku: 'BEB-101', barcode: '2001', name: 'Suco Natural de Laranja 400ml', catIdx: 1, item_type: 'product', unit: 'UN', cost: 3.5, sale: 12.0, stock: 60, min: 15 },
        { sku: 'SOB-001', barcode: '3001', name: 'Petit Gâteau com Sorvete', catIdx: 2, item_type: 'product', unit: 'UN', cost: 7.5, sale: 26.0, stock: 22, min: 6 },
        { sku: 'SRV-001', barcode: '9001', name: 'Taxa de Entrega Local', catIdx: 3, item_type: 'service', unit: 'SRV', cost: 0, sale: 10.0, stock: 0, min: 0 },
      ],
      customers: [
        { name: 'Lucas Mendes', doc: '112.233.445-55', phone: '(21) 99876-5432', email: 'lucas.mendes@email.com' },
      ],
      suppliers: [
        { name: 'Frigorífico Serra Noble', doc: '45.678.901/0001-33', contact: 'Fernanda Lima', phone: '(21) 3399-4400', category: 'Carnes e Frios' },
      ],
    },
    {
      id: 'comp_vidaplena',
      name: 'Farmácia Vida Plena Ltda',
      trade_name: 'Farmácia Vida Plena',
      document: '56.789.012/0001-77',
      segment: 'farmacia',
      email: 'atendimento@vidaplena.far.br',
      phone: '(31) 3291-8800',
      address: 'Av. Afonso Pena, 910 - Loja 2',
      plan_id: 'plan_enterprise',
      max_users: UNLIMITED_PLAN_LIMIT,
      max_products: UNLIMITED_PLAN_LIMIT,
      theme_color: '#2563eb',
      logo_initials: 'VP',
      ownerName: 'Dra. Beatriz Santos',
      ownerUsername: 'vidaplena.admin',
      categories: [
        { id: 'cat_vp_1', name: 'Medicamentos', type: 'product', color: '#2563eb' },
        { id: 'cat_vp_2', name: 'Higiene e Beleza', type: 'product', color: '#0d9488' },
        { id: 'cat_vp_3', name: 'Serviços Farmacêuticos', type: 'service', color: '#7c3aed' },
      ],
      products: [
        { sku: 'MED-001', barcode: '7896004700014', name: 'Dipirona Sódica 500mg (10 comp)', catIdx: 0, item_type: 'product', unit: 'CX', cost: 3.2, sale: 8.9, stock: 95, min: 20 },
        { sku: 'MED-002', barcode: '7896181900123', name: 'Vitamina C Efervescente 1g', catIdx: 0, item_type: 'product', unit: 'CX', cost: 11.0, sale: 24.9, stock: 34, min: 10 },
        { sku: 'HIG-001', barcode: '7891150056789', name: 'Protetor Solar FPS 50 (120ml)', catIdx: 1, item_type: 'product', unit: 'UN', cost: 28.5, sale: 59.9, stock: 7, min: 10 },
        { sku: 'SRV-101', barcode: '9101', name: 'Aferição de Pressão Arterial', catIdx: 2, item_type: 'service', unit: 'SRV', cost: 0, sale: 15.0, stock: 0, min: 0 },
        { sku: 'SRV-102', barcode: '9102', name: 'Aplicação de Injetáveis', catIdx: 2, item_type: 'service', unit: 'SRV', cost: 2.0, sale: 20.0, stock: 0, min: 0 },
      ],
      customers: [
        { name: 'Mariana Oliveira', doc: '778.899.001-22', phone: '(31) 99111-2233', email: 'mariana@email.com' },
      ],
      suppliers: [
        { name: 'MedDistribuidora Nacional', doc: '67.890.123/0001-55', contact: 'Ricardo Nunes', phone: '(31) 3000-2200', category: 'Medicamentos' },
      ],
    },
  ];

  const initialExpiresAt = new Date(Date.now() + 30 * 86400_000).toISOString();

  await db.transaction(async (tx) => {
    const existingCheck = await tx.get<{ c: number }>('SELECT COUNT(*) as c FROM companies');
    if (Number(existingCheck?.c || 0) > 0) {
      return;
    }

    for (const c of companiesSeed) {
      const createdAt = daysAgoIso(18, 9);
      const lastAccess = daysAgoIso(0, 14);

      await tx.run(
        `INSERT INTO companies (
          id, name, trade_name, document, segment, email, phone, address, status, plan_id,
          subscription_status, subscription_expires_at,
          max_users, max_products, features_json, theme_color, logo_initials,
          payment_methods_json, receipt_footer, sidebar_order_json, niche_settings_json, last_access_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        c.id,
        c.name,
        c.trade_name,
        c.document,
        c.segment,
        c.email,
        c.phone,
        c.address,
        c.plan_id,
        initialExpiresAt,
        c.max_users,
        c.max_products,
        JSON.stringify(DEFAULT_FEATURES),
        c.theme_color,
        c.logo_initials,
        JSON.stringify(['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito']),
        `${c.trade_name} · Obrigado pela preferência!`,
        JSON.stringify(DEFAULT_SIDEBAR_ORDER),
        JSON.stringify(defaultNicheForSegment(c.segment)),
        lastAccess,
        createdAt
      );

      const ownerPass = hashPassword(crypto.randomBytes(24).toString('hex'));
      const ownerId = `usr_${c.id}_owner`;
      await tx.run(
        `INSERT INTO users (id, company_id, name, username, password_hash, password_salt, role, permissions_json, active, last_login_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        ownerId,
        c.id,
        c.ownerName,
        c.ownerUsername,
        ownerPass.hash,
        ownerPass.salt,
        'owner',
        JSON.stringify(FULL_PERMISSIONS),
        lastAccess,
        createdAt
      );

      for (const cat of c.categories) {
        await tx.run(
          'INSERT INTO categories (id, company_id, name, type, color) VALUES (?, ?, ?, ?, ?)',
          cat.id,
          c.id,
          cat.name,
          cat.type,
          cat.color
        );
      }

      const prodIds: string[] = [];
      for (let idx = 0; idx < c.products.length; idx++) {
        const p = c.products[idx];
        const pid = `prd_${c.id}_${idx + 1}`;
        prodIds.push(pid);
        await tx.run(
          `INSERT INTO products (id, company_id, category_id, sku, barcode, name, item_type, unit, cost_price, sale_price, stock_qty, min_stock, attributes_json, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 1, ?)`,
          pid,
          c.id,
          c.categories[p.catIdx]?.id || null,
          p.sku,
          p.barcode,
          p.name,
          p.item_type,
          p.unit,
          p.cost,
          p.sale,
          p.stock,
          p.min,
          createdAt
        );
      }

      const custIds: string[] = [];
      for (let idx = 0; idx < c.customers.length; idx++) {
        const cu = c.customers[idx];
        const cid = `cst_${c.id}_${idx + 1}`;
        custIds.push(cid);
        await tx.run(
          `INSERT INTO customers (id, company_id, name, document, phone, email, address, notes, total_spent, visits_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?)`,
          cid,
          c.id,
          cu.name,
          cu.doc,
          cu.phone,
          cu.email,
          185.4,
          3,
          createdAt
        );
      }

      for (let idx = 0; idx < c.suppliers.length; idx++) {
        const su = c.suppliers[idx];
        await tx.run(
          `INSERT INTO suppliers (id, company_id, name, document, contact_name, phone, email, category, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, '', ?, '', ?)`,
          `sup_${c.id}_${idx + 1}`,
          c.id,
          su.name,
          su.doc,
          su.contact,
          su.phone,
          su.category,
          createdAt
        );
      }

      const regId = `reg_${c.id}_1`;
      await tx.run(
        `INSERT INTO cash_registers (id, company_id, user_id, user_name, status, opening_amount, closing_amount, expected_amount, total_sales_cash, total_sales_card, total_sales_pix, total_bleeds, total_supplies, notes, opened_at, closed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`,
        regId,
        c.id,
        ownerId,
        c.ownerName,
        'open',
        250.0,
        null,
        412.5,
        162.5,
        248.0,
        194.2,
        'Turno Manhã / Tarde',
        daysAgoIso(0, 8),
        null
      );

      const paymentMethods = ['PIX', 'Cartão de Crédito', 'Dinheiro', 'Cartão de Débito', 'PIX', 'Cartão de Crédito'];
      for (let sIdx = 0; sIdx < 6; sIdx++) {
        const saleId = `sal_${c.id}_${sIdx + 1}`;
        const p1 = c.products[sIdx % c.products.length];
        const p2 = c.products[(sIdx + 1) % c.products.length];
        const q1 = sIdx % 2 === 0 ? 2 : 1;
        const q2 = 1;
        const t1 = Number((p1.sale * q1).toFixed(2));
        const t2 = Number((p2.sale * q2).toFixed(2));
        const total = Number((t1 + t2).toFixed(2));
        const saleDate = daysAgoIso(5 - sIdx, 10 + sIdx);

        await tx.run(
          `INSERT INTO sales (id, company_id, register_id, user_id, user_name, customer_id, customer_name, sale_number, subtotal, discount, total, payment_method, payment_details_json, status, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, '{}', 'completed', '', ?)`,
          saleId,
          c.id,
          sIdx === 5 ? regId : null,
          ownerId,
          c.ownerName,
          custIds[0] || null,
          c.customers[0]?.name || null,
          100 + sIdx + 1,
          total,
          total,
          paymentMethods[sIdx],
          saleDate
        );

        await tx.run(
          `INSERT INTO sale_items (id, company_id, sale_id, product_id, product_name, unit, quantity, unit_price, total_price)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          `si_${saleId}_1`,
          c.id,
          saleId,
          prodIds[sIdx % prodIds.length],
          p1.name,
          p1.unit,
          q1,
          p1.sale,
          t1
        );
        await tx.run(
          `INSERT INTO sale_items (id, company_id, sale_id, product_id, product_name, unit, quantity, unit_price, total_price)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          `si_${saleId}_2`,
          c.id,
          saleId,
          prodIds[(sIdx + 1) % prodIds.length],
          p2.name,
          p2.unit,
          q2,
          p2.sale,
          t2
        );
      }
    }

    await tx.run(
      `INSERT INTO audit_logs (id, company_id, actor_name, actor_role, action, details, created_at)
       VALUES (?, NULL, 'Sistema', 'system', 'Inicialização da Plataforma', 'Ambiente SaaS inicializado com 3 planos e 3 empresas de demonstração.', ?)`,
      `aud_${Date.now()}`,
      new Date().toISOString()
    );
  });
}

export function mapCompanyRow(row: Record<string, unknown>): Company {
  let features: FeatureFlags = { ...DEFAULT_FEATURES };
  let paymentMethods: string[] = ['Dinheiro', 'PIX', 'Cartão de Crédito', 'Cartão de Débito'];
  let sidebarOrder: SidebarConfigItem[] = [...DEFAULT_SIDEBAR_ORDER];
  let nicheSettings: NicheSettings = defaultNicheForSegment((row.segment as BusinessSegment) || 'variedades');

  try {
    features = { ...DEFAULT_FEATURES, ...JSON.parse(String(row.features_json || '{}')) };
  } catch {}
  try {
    const parsedPaymentMethods = JSON.parse(String(row.payment_methods_json || '[]'));
    if (Array.isArray(parsedPaymentMethods) && parsedPaymentMethods.length > 0) {
      paymentMethods = parsedPaymentMethods.filter((m): m is string => typeof m === 'string' && m.trim().length > 0);
    }
  } catch {}
  try {
    const parsedSidebar = JSON.parse(String(row.sidebar_order_json || '[]'));
    if (Array.isArray(parsedSidebar) && parsedSidebar.length > 0) {
      sidebarOrder = parsedSidebar;
    }
  } catch {}
  try {
    nicheSettings = { ...nicheSettings, ...JSON.parse(String(row.niche_settings_json || '{}')) };
  } catch {}

  return {
    id: String(row.id),
    name: String(row.name),
    trade_name: String(row.trade_name),
    document: String(row.document || ''),
    segment: (row.segment as BusinessSegment) || 'variedades',
    email: String(row.email || ''),
    phone: String(row.phone || ''),
    address: String(row.address || ''),
    status: (row.status as Company['status']) || 'active',
    plan_id: String(row.plan_id),
    plan_name: row.plan_name ? String(row.plan_name) : undefined,
    subscription_status: (row.subscription_status as Company['subscription_status']) || 'active',
    subscription_expires_at: row.subscription_expires_at ? String(row.subscription_expires_at) : null,
    mp_preapproval_id: row.mp_preapproval_id ? String(row.mp_preapproval_id) : '',
    mp_last_payment_id: row.mp_last_payment_id ? String(row.mp_last_payment_id) : '',
    subscription_synced_at: row.subscription_synced_at ? String(row.subscription_synced_at) : null,
    max_users: Number(row.max_users || 3),
    max_products: Number(row.max_products || 1000),
    max_monthly_sales: row.max_monthly_sales !== undefined ? Number(row.max_monthly_sales) : undefined,
    features,
    theme_color: String(row.theme_color || '#0f766e'),
    logo_initials: String(row.logo_initials || 'PD'),
    logo_url: typeof row.logo_url === 'string' ? row.logo_url : '',
    payment_methods: paymentMethods,
    receipt_footer: String(row.receipt_footer || ''),
    sidebar_order: sidebarOrder,
    niche_settings: nicheSettings,
    internal_notes: typeof row.internal_notes === 'string' ? row.internal_notes : '',
    is_sample: Boolean(Number(row.is_sample || 0)),
    grace_suspended_at: row.grace_suspended_at ? String(row.grace_suspended_at) : null,
    limit_override_reason: typeof row.limit_override_reason === 'string' ? row.limit_override_reason : '',
    last_billing_notice_stage: typeof row.last_billing_notice_stage === 'string' ? row.last_billing_notice_stage : '',
    last_billing_notice_at: row.last_billing_notice_at ? String(row.last_billing_notice_at) : null,
    last_billing_notice_for_expiry: row.last_billing_notice_for_expiry ? String(row.last_billing_notice_for_expiry) : null,
    reseller_id: row.reseller_id ? String(row.reseller_id) : null,
    reseller_name: row.reseller_name ? String(row.reseller_name) : null,
    created_by_reseller_id: row.created_by_reseller_id ? String(row.created_by_reseller_id) : null,
    credit_plan: row.credit_plan ? (resolveResellerCreditPlan(String(row.credit_plan)).slug as ResellerCreditPlanSlug) : null,
    last_access_at: row.last_access_at ? String(row.last_access_at) : null,
    last_sale_at: row.last_sale_at ? String(row.last_sale_at) : null,
    created_at: String(row.created_at),
    users_count: row.users_count !== undefined ? Number(row.users_count) : undefined,
    products_count: row.products_count !== undefined ? Number(row.products_count) : undefined,
    sales_count: row.sales_count !== undefined ? Number(row.sales_count) : undefined,
    total_revenue: row.total_revenue !== undefined ? Number(row.total_revenue) : undefined,
  };
}

export function mapUserRow(row: Record<string, unknown>): CompanyUser {
  let permissions: UserPermissions = { ...FULL_PERMISSIONS };
  try {
    permissions = { ...FULL_PERMISSIONS, ...JSON.parse(String(row.permissions_json || '{}')) };
  } catch {}

  return {
    id: String(row.id),
    company_id: String(row.company_id),
    company_name: row.company_name ? String(row.company_name) : undefined,
    name: String(row.name),
    username: String(row.username),
    role: (row.role as CompanyUser['role']) || 'cashier',
    permissions,
    active: Boolean(row.active),
    last_login_at: row.last_login_at ? String(row.last_login_at) : null,
    created_at: String(row.created_at),
  };
}

export function mapPlanRow(row: Record<string, unknown>): Plan {
  let defaultFeatures: FeatureFlags = { ...DEFAULT_FEATURES };
  try {
    defaultFeatures = { ...DEFAULT_FEATURES, ...JSON.parse(String(row.default_features_json || '{}')) };
  } catch {}

  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    price_monthly: Number(row.price_monthly || 0),
    max_users: Number(row.max_users || 3),
    max_products: Number(row.max_products || 1000),
    max_monthly_sales: Number(row.max_monthly_sales || 2500),
    default_features: defaultFeatures,
    description: String(row.description || ''),
    company_count: row.company_count !== undefined ? Number(row.company_count) : undefined,
  };
}

export function mapPlatformTeamMemberRow(row: Record<string, unknown>): PlatformTeamMember {
  const rawRole = String(row.role || 'suporte');
  const role: PlatformTeamRole =
    rawRole === 'admin_equipe' || rawRole === 'operacao' || rawRole === 'suporte' ? rawRole : 'suporte';
  const basePermissions = defaultPermissionsForTeamRole(role);
  let permissions: PlatformTeamPermissions = { ...basePermissions };
  try {
    const parsed = JSON.parse(String(row.permissions_json || '{}')) as Partial<PlatformTeamPermissions>;
    permissions = {
      overview: typeof parsed.overview === 'boolean' ? parsed.overview : basePermissions.overview,
      companies_read: typeof parsed.companies_read === 'boolean' ? parsed.companies_read : basePermissions.companies_read,
      companies_write:
        typeof parsed.companies_write === 'boolean' ? parsed.companies_write : basePermissions.companies_write,
      companies_impersonate:
        typeof parsed.companies_impersonate === 'boolean'
          ? parsed.companies_impersonate
          : basePermissions.companies_impersonate,
      companies_delete:
        typeof parsed.companies_delete === 'boolean' ? parsed.companies_delete : basePermissions.companies_delete,
      users_read: typeof parsed.users_read === 'boolean' ? parsed.users_read : basePermissions.users_read,
      users_write: typeof parsed.users_write === 'boolean' ? parsed.users_write : basePermissions.users_write,
      users_reset_password:
        typeof parsed.users_reset_password === 'boolean'
          ? parsed.users_reset_password
          : basePermissions.users_reset_password,
      plans_read: typeof parsed.plans_read === 'boolean' ? parsed.plans_read : basePermissions.plans_read,
      plans_write: typeof parsed.plans_write === 'boolean' ? parsed.plans_write : basePermissions.plans_write,
      billing_read: typeof parsed.billing_read === 'boolean' ? parsed.billing_read : basePermissions.billing_read,
      billing_sync: typeof parsed.billing_sync === 'boolean' ? parsed.billing_sync : basePermissions.billing_sync,
      audit_read: typeof parsed.audit_read === 'boolean' ? parsed.audit_read : basePermissions.audit_read,
      team_manage: typeof parsed.team_manage === 'boolean' ? parsed.team_manage : basePermissions.team_manage,
    };
  } catch {
    permissions = { ...basePermissions };
  }

  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email).toLowerCase(),
    role,
    permissions,
    active: Boolean(row.active),
    totp_enabled: Boolean(Number(row.totp_enabled || 0)),
    last_login_at: row.last_login_at ? String(row.last_login_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at || row.created_at),
  };
}

export function mapResellerRow(row: Record<string, unknown>): Reseller {
  const rawStatus = String(row.status || 'ativo');
  const status: Reseller['status'] =
    rawStatus === 'pendente' || rawStatus === 'bloqueado' ? rawStatus : 'ativo';
  const rawBilling = String(row.billing_mode || 'commission');
  const billing_mode: ResellerBillingMode = rawBilling === 'credits' ? 'credits' : 'commission';
  const rawBalance = Number(row.credit_balance ?? 0);
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email).toLowerCase(),
    phone: String(row.phone || ''),
    codigo_indicacao: String(row.codigo_indicacao || '').toUpperCase(),
    percentual_comissao: Number(row.percentual_comissao ?? 0),
    billing_mode,
    credit_balance: Number.isFinite(rawBalance) ? Math.max(0, Math.trunc(rawBalance)) : 0,
    status,
    pix_key: String(row.pix_key || ''),
    pix_holder_name: String(row.pix_holder_name || ''),
    notes: String(row.notes || ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at || row.created_at),
    companies_count: row.companies_count !== undefined ? Number(row.companies_count) : undefined,
    active_companies_count:
      row.active_companies_count !== undefined ? Number(row.active_companies_count) : undefined,
    pending_commission_total:
      row.pending_commission_total !== undefined ? Number(row.pending_commission_total) : undefined,
    paid_commission_total:
      row.paid_commission_total !== undefined ? Number(row.paid_commission_total) : undefined,
  };
}

export function mapResellerCreditPackageRow(row: Record<string, unknown>): ResellerCreditPackage {
  return {
    id: String(row.id),
    name: String(row.name || ''),
    credits: Math.max(0, Math.trunc(Number(row.credits ?? 0))),
    price_brl: Number(Number(row.price_brl ?? 0).toFixed(2)),
    active: Boolean(row.active),
    sort_order: Math.trunc(Number(row.sort_order ?? 0)),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at || row.created_at),
  };
}

export function mapResellerCreditOrderRow(row: Record<string, unknown>): ResellerCreditOrder {
  const rawStatus = String(row.status || 'pending');
  const status: ResellerCreditOrderStatus =
    rawStatus === 'approved' ||
    rawStatus === 'rejected' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'expired'
      ? rawStatus
      : 'pending';
  return {
    id: String(row.id),
    reseller_id: String(row.reseller_id),
    package_id: String(row.package_id),
    package_name: row.package_name ? String(row.package_name) : null,
    credits_amount: Math.max(0, Math.trunc(Number(row.credits_amount ?? 0))),
    amount_brl: Number(Number(row.amount_brl ?? 0).toFixed(2)),
    mp_payment_id: row.mp_payment_id ? String(row.mp_payment_id) : null,
    status,
    qr_code: String(row.qr_code || ''),
    qr_code_base64: String(row.qr_code_base64 || ''),
    created_at: String(row.created_at),
    approved_at: row.approved_at ? String(row.approved_at) : null,
  };
}

export function mapCompanyPlanOrderRow(row: Record<string, unknown>): import('../src/types/pos.js').CompanyPlanOrder {
  const rawStatus = String(row.status || 'pending');
  const status: import('../src/types/pos.js').CompanyPlanOrderStatus =
    rawStatus === 'approved' ||
    rawStatus === 'rejected' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'expired'
      ? rawStatus
      : 'pending';
  const rawAction = String(row.action || 'subscribe');
  const action: import('../src/types/pos.js').CompanyPlanOrderAction =
    rawAction === 'renew' ? 'renew' : 'subscribe';
  return {
    id: String(row.id),
    company_id: String(row.company_id),
    plan_id: String(row.plan_id),
    plan_name: row.plan_name ? String(row.plan_name) : null,
    action,
    amount_brl: Number(Number(row.amount_brl ?? 0).toFixed(2)),
    mp_payment_id: row.mp_payment_id ? String(row.mp_payment_id) : null,
    status,
    qr_code: String(row.qr_code || ''),
    qr_code_base64: String(row.qr_code_base64 || ''),
    expires_at: row.expires_at ? String(row.expires_at) : null,
    created_at: String(row.created_at),
    approved_at: row.approved_at ? String(row.approved_at) : null,
  };
}

export function mapResellerCreditTransactionRow(row: Record<string, unknown>): ResellerCreditTransaction {
  const rawType = String(row.type || 'ajuste');
  const type: ResellerCreditTxType =
    rawType === 'recarga' || rawType === 'consumo' ? rawType : 'ajuste';
  const rawPaid = row.amount_paid;
  return {
    id: String(row.id),
    reseller_id: String(row.reseller_id),
    reseller_name: row.reseller_name ? String(row.reseller_name) : undefined,
    company_id: row.company_id ? String(row.company_id) : null,
    company_name: row.company_name ? String(row.company_name) : null,
    package_id: row.package_id ? String(row.package_id) : null,
    package_name: row.package_name ? String(row.package_name) : null,
    type,
    amount: Math.trunc(Number(row.amount ?? 0)),
    amount_paid:
      rawPaid !== null && rawPaid !== undefined && Number.isFinite(Number(rawPaid))
        ? Number(Number(rawPaid).toFixed(2))
        : null,
    description: String(row.description || ''),
    created_at: String(row.created_at),
  };
}

export function mapResellerCommissionRow(row: Record<string, unknown>): ResellerCommission {
  const rawStatus = String(row.status || 'pendente');
  const status: ResellerCommission['status'] = rawStatus === 'pago' ? 'pago' : 'pendente';
  return {
    id: String(row.id),
    reseller_id: String(row.reseller_id),
    reseller_name: row.reseller_name ? String(row.reseller_name) : undefined,
    company_id: String(row.company_id),
    company_name: row.company_name ? String(row.company_name) : undefined,
    competencia: String(row.competencia || ''),
    valor_base: Number(row.valor_base ?? 0),
    percentual: Number(row.percentual ?? 0),
    valor_comissao: Number(row.valor_comissao ?? 0),
    status,
    paid_at: row.paid_at ? String(row.paid_at) : null,
    obs: String(row.obs || ''),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at || row.created_at),
  };
}

export async function logAudit(
  companyId: string | null,
  actorName: string,
  actorRole: string,
  action: string,
  details: string,
  executor: DbQueryExecutor = db
): Promise<void> {
  await executor.run(
    `INSERT INTO audit_logs (id, company_id, actor_name, actor_role, action, details, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    `aud_${crypto.randomUUID()}`,
    companyId,
    actorName,
    actorRole,
    action,
    details,
    new Date().toISOString()
  );
}
