import { Router, type Response } from 'express';
import { FULL_PLATFORM_TEAM_PERMISSIONS } from '../../src/types/pos.js';
import {
  type AuthenticatedRequest,
  clearSessionCookie,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signToken,
  timingSafeStringEqual,
  verifyPassword,
  verifyToken,
} from '../auth.js';
import {
  classifyDatabaseError,
  db,
  ensureMasterSetupReady,
  logAudit,
  mapCompanyRow,
  mapPlatformTeamMemberRow,
  mapResellerRow,
  mapUserRow,
} from '../db.js';
import { createRateLimiter } from '../middleware/security.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidEmail, safeLogError, safeLogInfo, safeLogWarn } from '../utils/safeLog.js';
import { verifyAndConsumeRecoveryCode, verifyTotpCode } from '../utils/totp.js';

export const authRouter = Router();

const authRateLimiter = createRateLimiter({
  name: 'auth_login',
  windowMs: 5 * 60_000,
  maxRequests: 20,
});

authRouter.get(
  '/public-plans',
  asyncHandler(async (_req, res) => {
    const rows = await db.all<{
      id: string;
      name: string;
      slug: string;
      price_monthly: number;
      max_users: number;
      max_products: number;
      max_monthly_sales: number;
      description: string;
    }>(
      `SELECT id, name, slug, price_monthly, max_users, max_products, max_monthly_sales, description
       FROM plans
       WHERE id IN ('plan_essencial', 'plan_profissional', 'plan_enterprise')
       ORDER BY price_monthly ASC`
    );
    res.json(
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        price_monthly: Number(r.price_monthly || 0),
        cycle_days: 30,
        max_users: Number(r.max_users || 0),
        max_products: Number(r.max_products || 0),
        max_monthly_sales: Number(r.max_monthly_sales || 0),
        description: r.description || '',
      }))
    );
  })
);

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
        isRootMaster: true,
        email,
      });

      setSessionCookie(res, token);
      res.json({
        mode: 'master',
        token,
        masterEmail: email,
        isRootMaster: true,
        teamMember: null,
        masterPermissions: { ...FULL_PLATFORM_TEAM_PERMISSIONS },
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
          error: 'Informe a senha de acesso.',
          code: 'PASSWORD_REQUIRED',
        });
        return;
      }

      if (cfg.envPassword && cfg.envEmail && !email) {
        res.status(400).json({
          error: 'Informe o e-mail de acesso.',
          code: 'EMAIL_REQUIRED',
        });
        return;
      }

      // Check internal Up Vendas team member when an email is provided and doesn't match the root Master email
      const isExplicitRootEmail = Boolean(
        email && ((cfg.envEmail && email === cfg.envEmail) || (cfg.storedEmail && email === cfg.storedEmail.toLowerCase()))
      );

      if (email && !isExplicitRootEmail) {
        const teamRow = await db.get<Record<string, unknown>>(
          'SELECT * FROM platform_team_members WHERE lower(email) = ?',
          email
        );

        if (teamRow) {
          const passwordMatches = verifyPassword(
            password,
            String(teamRow.password_hash || ''),
            String(teamRow.password_salt || '')
          );
          if (!passwordMatches) {
            safeLogWarn('AUTH_TEAM_DENIED', 'Tentativa inválida de login de membro da equipe.', { email });
            res.status(401).json({
              error: 'Credenciais inválidas.',
              code: 'INVALID_MASTER_CREDENTIALS',
            });
            return;
          }

          if (!teamRow.active) {
            safeLogWarn('AUTH_TEAM_INACTIVE', 'Tentativa de login com conta de equipe desativada.', { email });
            res.status(403).json({
              error: 'Seu acesso à equipe interna está desativado. Contate o Administrador Master.',
              code: 'TEAM_MEMBER_INACTIVE',
            });
            return;
          }

          const teamTotpEnabled = Boolean(Number(teamRow.totp_enabled || 0)) && Boolean(teamRow.totp_secret);
          if (teamTotpEnabled) {
            const challengeToken = signToken(
              {
                sub: String(teamRow.id),
                mode: 'master',
                role: 'team',
                isRootMaster: false,
                teamMemberId: String(teamRow.id),
                teamRole: (String(teamRow.role || 'suporte') as 'suporte' | 'operacao' | 'admin_equipe'),
                email: String(teamRow.email || email).toLowerCase(),
                totpPending: true,
              },
              5 / 60
            );
            res.json({
              requires2FA: true,
              challengeToken,
              masterEmail: String(teamRow.email || email).toLowerCase(),
              isRootMaster: false,
            });
            return;
          }

          const now = new Date().toISOString();
          await db.run('UPDATE platform_team_members SET last_login_at = ? WHERE id = ?', now, String(teamRow.id));
          const teamMember = mapPlatformTeamMemberRow({ ...teamRow, last_login_at: now });

          try {
            await logAudit(
              null,
              `${teamMember.name} (${teamMember.email})`,
              `team:${teamMember.role}`,
              'Login Equipe Up Vendas',
              `Membro da equipe (${teamMember.role}) iniciou sessão no Painel Master.`
            );
          } catch (auditErr) {
            safeLogWarn('AUTH_TEAM_LOGIN_AUDIT_WARN', 'Login da equipe realizado, mas falha ao gravar log de auditoria.', {
              reason: auditErr instanceof Error ? auditErr.message : String(auditErr),
            });
          }

          safeLogInfo('AUTH_TEAM_LOGIN', 'Sessão de membro da equipe iniciada.', {
            teamMemberId: teamMember.id,
            role: teamMember.role,
          });

          const token = signToken({
            sub: teamMember.id,
            mode: 'master',
            role: 'team',
            isRootMaster: false,
            teamMemberId: teamMember.id,
            teamRole: teamMember.role,
            email: teamMember.email,
          });

          setSessionCookie(res, token);
          res.json({
            mode: 'master',
            token,
            masterEmail: teamMember.email,
            isRootMaster: false,
            teamMember,
            masterPermissions: teamMember.permissions,
          });
          return;
        }
      }

      let valid = false;
      if (cfg.envPassword) {
        valid = timingSafeStringEqual(password, cfg.envPassword);
        if (valid && cfg.envEmail && email !== cfg.envEmail) {
          valid = false;
        }
      } else {
        valid = verifyPassword(password, cfg.storedHash, cfg.storedSalt);
        if (valid && cfg.storedEmail && email && email !== cfg.storedEmail.toLowerCase()) {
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

      const root2fa = await db.get<{ master_totp_enabled?: number; master_totp_secret?: string }>(
        'SELECT master_totp_enabled, master_totp_secret FROM platform_config WHERE id = 1'
      );
      if (Boolean(Number(root2fa?.master_totp_enabled || 0)) && Boolean(root2fa?.master_totp_secret)) {
        const challengeToken = signToken(
          {
            sub: 'master',
            mode: 'master',
            role: 'master',
            isRootMaster: true,
            email: resolvedEmail,
            totpPending: true,
          },
          5 / 60
        );
        res.json({
          requires2FA: true,
          challengeToken,
          masterEmail: resolvedEmail,
          isRootMaster: true,
        });
        return;
      }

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
        isRootMaster: true,
        email: resolvedEmail,
      });

      setSessionCookie(res, token);
      res.json({
        mode: 'master',
        token,
        masterEmail: resolvedEmail,
        isRootMaster: true,
        teamMember: null,
        masterPermissions: { ...FULL_PLATFORM_TEAM_PERMISSIONS },
      });
    } catch (err) {
      respondMasterRouteError(res, err, 'AUTH_MASTER_LOGIN_ERROR');
    }
  })
);

authRouter.post(
  '/master-login-2fa',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const challengeToken = typeof req.body?.challengeToken === 'string' ? req.body.challengeToken.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!challengeToken || !code) {
      res.status(400).json({ error: 'Informe o token de desafio e o código 2FA.' });
      return;
    }

    const payload = verifyToken(challengeToken);
    if (!payload || !payload.totpPending || payload.mode !== 'master') {
      res.status(401).json({ error: 'Desafio 2FA expirado ou inválido. Faça login novamente.' });
      return;
    }

    if (payload.role === 'team' && payload.teamMemberId) {
      const teamRow = await db.get<Record<string, unknown>>(
        'SELECT * FROM platform_team_members WHERE id = ?',
        payload.teamMemberId
      );
      if (!teamRow || !teamRow.active) {
        res.status(403).json({ error: 'Conta da equipe desativada ou não encontrada.' });
        return;
      }

      const secret = String(teamRow.totp_secret || '');
      let valid = verifyTotpCode(secret, code);
      let usedRecovery = false;
      if (!valid) {
        const rec = verifyAndConsumeRecoveryCode(String(teamRow.totp_recovery_json || '[]'), code);
        if (rec.valid) {
          valid = true;
          usedRecovery = true;
          await db.run(
            'UPDATE platform_team_members SET totp_recovery_json = ? WHERE id = ?',
            rec.remainingHashesJson,
            String(teamRow.id)
          );
        }
      }
      if (!valid) {
        res.status(401).json({ error: 'Código 2FA ou código de recuperação inválido.' });
        return;
      }

      const now = new Date().toISOString();
      await db.run('UPDATE platform_team_members SET last_login_at = ? WHERE id = ?', now, String(teamRow.id));
      const teamMember = mapPlatformTeamMemberRow({ ...teamRow, last_login_at: now });

      await logAudit(
        null,
        `${teamMember.name} (${teamMember.email})`,
        `team:${teamMember.role}`,
        'Login Equipe Up Vendas (2FA)',
        usedRecovery
          ? 'Login concluído com código de recuperação 2FA.'
          : 'Login concluído com autenticação em dois fatores (TOTP).'
      );

      const token = signToken({
        sub: teamMember.id,
        mode: 'master',
        role: 'team',
        isRootMaster: false,
        teamMemberId: teamMember.id,
        teamRole: teamMember.role,
        email: teamMember.email,
      });

      setSessionCookie(res, token);
      res.json({
        mode: 'master',
        token,
        masterEmail: teamMember.email,
        isRootMaster: false,
        teamMember,
        masterPermissions: teamMember.permissions,
      });
      return;
    }

    // Root Master 2FA
    const cfg = await db.get<{
      master_totp_secret?: string;
      master_totp_recovery_json?: string;
    }>('SELECT master_totp_secret, master_totp_recovery_json FROM platform_config WHERE id = 1');

    const secret = String(cfg?.master_totp_secret || '');
    let valid = verifyTotpCode(secret, code);
    let usedRecovery = false;
    if (!valid) {
      const rec = verifyAndConsumeRecoveryCode(String(cfg?.master_totp_recovery_json || '[]'), code);
      if (rec.valid) {
        valid = true;
        usedRecovery = true;
        await db.run(
          'UPDATE platform_config SET master_totp_recovery_json = ? WHERE id = 1',
          rec.remainingHashesJson
        );
      }
    }
    if (!valid) {
      res.status(401).json({ error: 'Código 2FA ou código de recuperação inválido.' });
      return;
    }

    const resolvedEmail = payload.email || 'master@upvendas.com';
    await logAudit(
      null,
      resolvedEmail,
      'master',
      'Login Master (2FA)',
      usedRecovery
        ? 'Login Master concluído com código de recuperação 2FA.'
        : 'Login Master concluído com autenticação em dois fatores (TOTP).'
    );

    const token = signToken({
      sub: 'master',
      mode: 'master',
      role: 'master',
      isRootMaster: true,
      email: resolvedEmail,
    });

    setSessionCookie(res, token);
    res.json({
      mode: 'master',
      token,
      masterEmail: resolvedEmail,
      isRootMaster: true,
      teamMember: null,
      masterPermissions: { ...FULL_PLATFORM_TEAM_PERMISSIONS },
    });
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
      const isOverdue =
        companyRow.subscription_status === 'past_due' || Boolean(companyRow.grace_suspended_at);
      res.status(403).json({
        error: isOverdue
          ? 'Acesso suspenso por pendência financeira. Todos os dados da sua loja estão preservados — regularize a assinatura para reativar imediatamente.'
          : 'Acesso temporariamente suspenso. Entre em contato com a administração da plataforma.',
        code: isOverdue ? 'SUBSCRIPTION_SUSPENDED' : 'COMPANY_SUSPENDED',
        hint: isOverdue
          ? 'Fale com o suporte UP Vendas no WhatsApp (92) 99516-2483 para receber o PIX de reativação. Assim que confirmado, sua loja volta ao ar automaticamente.'
          : 'Entre em contato com o suporte UP Vendas para regularizar o acesso.',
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

authRouter.post(
  '/reseller-login',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Informe e-mail e senha do revendedor.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Informe um e-mail válido.' });
      return;
    }

    const row = await db.get<Record<string, unknown>>(
      'SELECT * FROM resellers WHERE lower(email) = ?',
      email
    );
    if (!row) {
      res.status(401).json({ error: 'E-mail ou senha de revendedor inválidos.' });
      return;
    }

    const valid = verifyPassword(
      password,
      String(row.password_hash || ''),
      String(row.password_salt || '')
    );
    if (!valid) {
      res.status(401).json({ error: 'E-mail ou senha de revendedor inválidos.' });
      return;
    }

    const reseller = mapResellerRow(row);
    if (reseller.status === 'bloqueado') {
      res.status(403).json({
        error: 'Sua conta de revendedor está bloqueada. Fale com a equipe Up Vendas.',
        code: 'RESELLER_BLOCKED',
      });
      return;
    }

    const token = signToken({
      sub: reseller.id,
      mode: 'reseller',
      resellerId: reseller.id,
      role: 'reseller',
      email: reseller.email,
    });
    setSessionCookie(res, token);

    await logAudit(
      null,
      `${reseller.name} (${reseller.email})`,
      'reseller',
      'Login Revendedor',
      `Acesso ao painel de revendedores por "${reseller.name}".`
    );

    res.json({
      mode: 'reseller',
      token,
      reseller,
    });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req: AuthenticatedRequest, res) => {
    const auth = req.auth!;
    if (auth.mode === 'master') {
      if (auth.role === 'team' && auth.teamMemberId) {
        const teamRow = await db.get<Record<string, unknown>>(
          'SELECT * FROM platform_team_members WHERE id = ?',
          auth.teamMemberId
        );
        if (!teamRow || !teamRow.active) {
          res.status(401).json({ error: 'Sessão da equipe encerrada ou membro desativado.' });
          return;
        }
        const teamMember = mapPlatformTeamMemberRow(teamRow);
        res.json({
          mode: 'master',
          masterEmail: teamMember.email,
          isRootMaster: false,
          teamMember,
          masterPermissions: teamMember.permissions,
        });
        return;
      }

      res.json({
        mode: 'master',
        masterEmail: auth.email || 'master@upvendas.com',
        isRootMaster: true,
        teamMember: null,
        masterPermissions: { ...FULL_PLATFORM_TEAM_PERMISSIONS },
      });
      return;
    }

    if (auth.mode === 'reseller') {
      if (!auth.resellerId) {
        res.status(401).json({ error: 'Sessão de revendedor inválida.' });
        return;
      }
      const resellerRow = await db.get<Record<string, unknown>>(
        'SELECT * FROM resellers WHERE id = ?',
        auth.resellerId
      );
      if (!resellerRow) {
        res.status(401).json({ error: 'Conta de revendedor não encontrada.' });
        return;
      }
      const reseller = mapResellerRow(resellerRow);
      if (reseller.status === 'bloqueado') {
        res.status(403).json({
          error: 'Sua conta de revendedor está bloqueada.',
          code: 'RESELLER_BLOCKED',
        });
        return;
      }
      res.json({
        mode: 'reseller',
        reseller,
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
      impersonatedBy: auth.impersonatedBy || undefined,
      impersonationReason: auth.impersonationReason || undefined,
      user: mapUserRow(userRow),
      company: mapCompanyRow(companyRow),
    });
  })
);
