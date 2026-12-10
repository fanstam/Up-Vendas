import { Router, type Response } from 'express';
import {
  type AuthenticatedRequest,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signToken,
  timingSafeStringEqual,
  verifyPassword,
} from '../auth.js';
import {
  classifyDatabaseError,
  db,
  ensureMasterSetupReady,
  logAudit,
  mapCompanyRow,
  mapUserRow,
} from '../db.js';
import { createRateLimiter } from '../middleware/security.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidEmail, safeLogError, safeLogInfo, safeLogWarn } from '../utils/safeLog.js';

export const authRouter = Router();

const authRateLimiter = createRateLimiter({
  name: 'auth_login',
  windowMs: 5 * 60_000,
  maxRequests: 20,
});

function normalizeEnvCredential(raw: string | undefined, keyName?: string): string {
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
  if (!cleaned || /^(MY_|undefined|null)$/i.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function respondMasterRouteError(res: Response, err: unknown, logTag: string): void {
  safeLogError(logTag, err);
  if (res.headersSent) return;
  const classified = classifyDatabaseError(err);
  res.status(classified.status).json({
    error: classified.message,
    code: classified.code,
    ...(classified.hint ? { hint: classified.hint } : {}),
  });
}

async function getMasterConfig(): Promise<{
  envPassword: string;
  envEmail: string;
  claimed: boolean;
  storedEmail: string;
  storedHash: string;
  storedSalt: string;
}> {
  const envPassword = normalizeEnvCredential(process.env.SUPER_ADMIN_PASSWORD, 'SUPER_ADMIN_PASSWORD');
  const envEmail = normalizeEnvCredential(process.env.SUPER_ADMIN_EMAIL, 'SUPER_ADMIN_EMAIL').toLowerCase();
  const row = await db.get<{ master_email: string; master_password_hash: string; master_salt: string }>(
    'SELECT master_email, master_password_hash, master_salt FROM platform_config WHERE id = 1'
  );

  const claimed = Boolean(row && row.master_password_hash && row.master_salt);
  return {
    envPassword,
    envEmail,
    claimed,
    storedEmail: row?.master_email || '',
    storedHash: row?.master_password_hash || '',
    storedSalt: row?.master_salt || '',
  };
}

authRouter.get(
  '/master-status',
  asyncHandler(async (_req, res) => {
    try {
      await ensureMasterSetupReady();
      const cfg = await getMasterConfig();
      res.json({
        envConfigured: Boolean(cfg.envPassword),
        requireEmail: Boolean(cfg.envPassword && cfg.envEmail),
        claimed: cfg.claimed || Boolean(cfg.envPassword),
        masterEmail: cfg.storedEmail || '',
      });
    } catch (err) {
      respondMasterRouteError(res, err, 'AUTH_MASTER_STATUS_ERROR');
    }
  })
);

authRouter.post(
  '/master-claim',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({
          error: 'Dados de entrada inválidos. Envie e-mail e senha no corpo JSON da requisição.',
          code: 'INVALID_BODY',
        });
        return;
      }

      const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body.password === 'string' ? req.body.password : '';
      const confirmCandidate =
        typeof req.body.confirmPassword === 'string'
          ? req.body.confirmPassword
          : typeof req.body.passwordConfirm === 'string'
            ? req.body.passwordConfirm
            : undefined;

      if (!email) {
        res.status(400).json({
          error: 'Informe o e-mail do Administrador Master.',
          code: 'EMAIL_REQUIRED',
        });
        return;
      }

      if (!isValidEmail(email)) {
        res.status(400).json({
          error: 'Informe um e-mail válido para o Administrador Master.',
          code: 'INVALID_EMAIL',
        });
        return;
      }

      if (!password || password.length < 6) {
        res.status(400).json({
          error: 'A senha Master deve ter pelo menos 6 caracteres.',
          code: 'PASSWORD_TOO_SHORT',
        });
        return;
      }

      if (password.length > 128) {
        res.status(400).json({
          error: 'A senha Master não pode ultrapassar 128 caracteres.',
          code: 'PASSWORD_TOO_LONG',
        });
        return;
      }

      if (confirmCandidate !== undefined && confirmCandidate !== password) {
        res.status(400).json({
          error: 'A confirmação de senha não confere com a senha Master informada.',
          code: 'PASSWORD_MISMATCH',
        });
        return;
      }

      await ensureMasterSetupReady();

      const cfg = await getMasterConfig();
      if (cfg.envPassword || cfg.claimed) {
        res.status(409).json({
          error: 'O acesso Master Admin já foi configurado. Utilize o login normalmente.',
          code: 'MASTER_ALREADY_CONFIGURED',
        });
        return;
      }

      const { hash, salt } = hashPassword(password);
      const now = new Date().toISOString();

      await db.run(
        `INSERT OR IGNORE INTO platform_config (id, master_email, master_password_hash, master_salt, session_secret, schema_version, updated_at)
         VALUES (1, '', '', '', '', 0, ?)`,
        now
      );

      const result = await db.run(
        `UPDATE platform_config
         SET master_email = ?, master_password_hash = ?, master_salt = ?, updated_at = ?
         WHERE id = 1 AND (master_password_hash = '' OR master_password_hash IS NULL)`,
        email,
        hash,
        salt,
        now
      );

      if (result.changes === 0) {
        res.status(409).json({
          error: 'O acesso Master Admin já foi reivindicado.',
          code: 'MASTER_ALREADY_CLAIMED',
        });
        return;
      }

      try {
        await logAudit(
          null,
          email,
          'master',
          'Configuração Inicial Master',
          'Credencial Master Admin registrada na plataforma.'
        );
      } catch (auditErr) {
        safeLogWarn('AUTH_MASTER_CLAIM_AUDIT_WARN', 'Configuração Master salva, mas falha ao gravar log de auditoria.', {
          reason: auditErr instanceof Error ? auditErr.message : String(auditErr),
        });
      }

      safeLogInfo('AUTH_MASTER_CLAIM', 'Credencial Master Admin configurada.', { email });

      const token = signToken({
        sub: 'master',
        mode: 'master',
        role: 'master',
        email,
      });

      setSessionCookie(res, token);
      res.json({
        mode: 'master',
        token,
        masterEmail: email,
      });
    } catch (err) {
      respondMasterRouteError(res, err, 'AUTH_MASTER_CLAIM_ERROR');
    }
  })
);

authRouter.post(
  '/master-login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({
          error: 'Dados de entrada inválidos para autenticação Master.',
          code: 'INVALID_BODY',
        });
        return;
      }

      await ensureMasterSetupReady();
      const cfg = await getMasterConfig();
      if (!cfg.envPassword && !cfg.claimed) {
        res.status(403).json({
          error: 'Acesso Master ainda não configurado. Defina a senha inicial primeiro.',
          code: 'MASTER_NOT_CONFIGURED',
          needsClaim: true,
        });
        return;
      }

      const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body.password === 'string' ? req.body.password : '';

      if (!password) {
        res.status(400).json({
          error: 'Informe a senha de Administrador Master.',
          code: 'PASSWORD_REQUIRED',
        });
        return;
      }

      if (cfg.envPassword && cfg.envEmail && !email) {
        res.status(400).json({
          error: 'Informe o e-mail do Administrador Master.',
          code: 'EMAIL_REQUIRED',
        });
        return;
      }

      let valid = false;
      if (cfg.envPassword) {
        valid = timingSafeStringEqual(password, cfg.envPassword);
        if (valid && cfg.envEmail && email !== cfg.envEmail) {
          valid = false;
        }
      } else {
        valid = verifyPassword(password, cfg.storedHash, cfg.storedSalt);
        if (valid && cfg.storedEmail && email && email !== cfg.storedEmail) {
          valid = false;
        }
      }

      if (!valid) {
        safeLogWarn('AUTH_MASTER_DENIED', 'Tentativa inválida de login Master.');
        res.status(401).json({
          error: 'Credenciais Master inválidas.',
          code: 'INVALID_MASTER_CREDENTIALS',
        });
        return;
      }

      const resolvedEmail = email || cfg.envEmail || cfg.storedEmail || 'master@upvendas.com';
      try {
        await logAudit(null, resolvedEmail, 'master', 'Login Master', 'Acesso autenticado ao Painel Administrativo Master.');
      } catch (auditErr) {
        safeLogWarn('AUTH_MASTER_LOGIN_AUDIT_WARN', 'Login Master realizado, mas falha ao gravar log de auditoria.', {
          reason: auditErr instanceof Error ? auditErr.message : String(auditErr),
        });
      }

      safeLogInfo('AUTH_MASTER_LOGIN', 'Sessão Master iniciada.', { email: resolvedEmail });

      const token = signToken({
        sub: 'master',
        mode: 'master',
        role: 'master',
        email: resolvedEmail,
      });

      setSessionCookie(res, token);
      res.json({
        mode: 'master',
        token,
        masterEmail: resolvedEmail,
      });
    } catch (err) {
      respondMasterRouteError(res, err, 'AUTH_MASTER_LOGIN_ERROR');
    }
  })
);

authRouter.post(
  '/company-login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Informe usuário e senha da empresa.' });
      return;
    }

    const userRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM users WHERE lower(username) = ?',
      username
    );

    if (!userRow) {
      safeLogWarn('AUTH_COMPANY_DENIED', 'Tentativa de login com usuário inexistente.', { username });
      res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      return;
    }

    if (!verifyPassword(password, String(userRow.password_hash), String(userRow.password_salt))) {
      safeLogWarn('AUTH_COMPANY_DENIED', 'Tentativa de login com senha inválida.', { username });
      res.status(401).json({ error: 'Usuário ou senha inválidos.' });
      return;
    }

    if (!userRow.active) {
      res.status(403).json({ error: 'Este usuário está desativado. Contate o gestor da empresa.' });
      return;
    }

    const companyRow = await db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, p.max_monthly_sales as max_monthly_sales
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       WHERE c.id = ?`,
      String(userRow.company_id)
    );

    if (!companyRow) {
      res.status(404).json({ error: 'Empresa vinculada não encontrada.' });
      return;
    }

    if (companyRow.status === 'suspended') {
      res.status(403).json({
        error: 'Acesso temporariamente suspenso. Entre em contato com a administração da plataforma.',
      });
      return;
    }

    if (companyRow.status === 'blocked') {
      res.status(403).json({
        error: 'Esta empresa encontra-se bloqueada pela administração da plataforma.',
      });
      return;
    }

    const now = new Date().toISOString();
    await db.run('UPDATE users SET last_login_at = ? WHERE id = ?', now, String(userRow.id));
    await db.run('UPDATE companies SET last_access_at = ? WHERE id = ?', now, String(companyRow.id));

    const user = mapUserRow({ ...userRow, last_login_at: now });
    const company = mapCompanyRow({ ...companyRow, last_access_at: now });

    await logAudit(company.id, user.name, user.role, 'Login na Empresa', `Usuário @${user.username} iniciou sessão.`);

    const token = signToken({
      sub: user.id,
      mode: 'company',
      companyId: company.id,
      userId: user.id,
      role: user.role,
    });

    setSessionCookie(res, token);
    safeLogInfo('AUTH_COMPANY_LOGIN', 'Sessão de empresa iniciada.', {
      companyId: company.id,
      userId: user.id,
      role: user.role,
    });

    res.json({
      mode: 'company',
      token,
      user,
      company,
    });
  })
);

authRouter.post('/refresh-cookie', requireAuth, (req: AuthenticatedRequest, res) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice('Bearer '.length).trim();
    if (bearer) {
      setSessionCookie(res, bearer);
    }
  }
  res.json({ ok: true });
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.mode === 'master') {
      res.json({
        mode: 'master',
        masterEmail: auth.email || 'master@upvendas.com',
      });
      return;
    }

    const userRow = await db.get<Record<string, unknown>>(
      'SELECT * FROM users WHERE id = ? AND company_id = ?',
      auth.userId,
      auth.companyId
    );
    const companyRow = await db.get<Record<string, unknown>>(
      `SELECT c.*, p.name as plan_name, p.max_monthly_sales as max_monthly_sales
       FROM companies c
       LEFT JOIN plans p ON c.plan_id = p.id
       WHERE c.id = ?`,
      auth.companyId
    );

    if (!userRow || !companyRow) {
      res.status(401).json({ error: 'Sessão inválida ou empresa removida.' });
      return;
    }

    if (!auth.impersonating && (companyRow.status !== 'active' || !userRow.active)) {
      res.status(403).json({ error: 'Acesso bloqueado ou suspenso.' });
      return;
    }

    res.json({
      mode: 'company',
      impersonating: Boolean(auth.impersonating),
      user: mapUserRow(userRow),
      company: mapCompanyRow(companyRow),
    });
  })
);
