# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Browser Session Storage | `src/App.tsx` | 71 | Session tokens were persisted in browser `localStorage`, making them readable by any script executing in the page context. | High | Fixed | Removed `localStorage` persistence and switched session restoration across redirects/reloads to server-issued `HttpOnly; Secure; SameSite=None; Partitioned` cookies signed with `SESSION_SECRET`, backed by anti-origin CSRF checks in `server/auth.ts`. |
| Catalog Price Tampering | `server/routes/companyRoutes.ts` | 1049 | POS sale creation accepted `unit_price` from the client even when a catalog `product_id` was supplied. | High | Fixed | Enforced server-side lookup of `prod.sale_price` from SQLite whenever `product_id` is present, ignoring client-supplied unit prices. |
| Role Privilege Escalation | `server/routes/companyRoutes.ts` | 574 | Managers with `employees` permission could create or promote accounts to `owner` and edit/delete existing `owner` users. | Medium | Fixed | Restricted creating, updating, and deleting `owner` accounts solely to existing company owners or active Master support sessions. |
| Missing HTTP Headers, Strict CORS & Rate Limiting | `server.ts`, `server/middleware/security.ts`, `server/routes/authRoutes.ts`, `server/routes/mercadoPagoRoutes.ts` | 22 | Express exposed `X-Powered-By`, omitted security headers (`nosniff`, `Referrer-Policy`, `Permissions-Policy`), lacked an explicit CORS origin allowlist, and had no request throttling on login, checkout, verification, or webhook routes. | Medium | Fixed | Added `securityHeaders`, strict origin-allowlist `strictCors` (allowing `APP_URL`, `ALLOWED_ORIGINS`, same host, and local dev), `x-powered-by` removal, and per-IP/user rate limiters on auth and payment endpoints. |
| Stale Company Token & Webhook Replay Window | `server/routes/mercadoPagoRoutes.ts`, `server/services/mercadoPagoService.ts` | 54, 174 | Billing routes relied on token claims without re-checking active database status/role, and webhook HMAC validation accepted arbitrarily old `ts` timestamps or mismatched query/body IDs. | Medium | Fixed | Re-verified active `companies.status` and `users.active`/`users.role` in SQLite on billing requests, rejected missing/stale `ts` values outside a 15-minute window, verified query/body `data.id` consistency, and enforced strict ID/email sanitization. |
| Unredacted Error Logging | `server.ts`, `server/utils/safeLog.ts` | 54 | Raw error objects could be written directly to server logs, and third-party API errors were not masked. | Low | Fixed | Routed server/auth/payment logging through `safeLog*` helpers that strip bearer tokens, Mercado Pago credentials, HMAC signatures, and secrets. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Subscription Pricing | `server/routes/mercadoPagoRoutes.ts`, `server/services/mercadoPagoService.ts` | `/api/mercadopago/create-checkout` ignores any client-submitted `amount`/`price` and charges only the server-stored monthly price from SQLite (`subscriptionStore.getPlanById`). |
| Billing Authentication & Isolation | `server/routes/mercadoPagoRoutes.ts` | Both `/create-checkout` and `/verify-invoice/:invoiceId` require a valid signed session, active user/company status in SQLite, owner/manager role, and matching `companyId`. |
| Webhook Signature & Idempotency | `server/services/mercadoPagoService.ts`, `server/services/subscriptionStore.ts` | `/api/mercadopago/webhook` verifies `x-signature` HMAC-SHA256 via `MP_WEBHOOK_SECRET` with `crypto.timingSafeEqual`, fetches authoritative payment status directly from Mercado Pago API, and records `mp_webhook_events` atomically to block duplicates. |
| Secrets & Environment Handling | `vite.config.ts`, `src/firebase.ts`, `.env.example` | `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, and `SESSION_SECRET` are read strictly in server-side modules; zero private credentials are bundled into frontend files. |
| Password Hashing & SQL Queries | `server/auth.ts`, `server/db.ts` | Passwords use per-user salted `crypto.scryptSync` with constant-time comparison; all SQLite statements use parameterized `.prepare(...).get/all/run` bindings. |
| Firestore Access Rules | `firestore.rules`, `firestore.rules.test.ts` | Company users are isolated by `empresaId` and blocked from modifying `/planos`, subscription billing fields (`planoId`, `statusAssinatura`, `assinaturaAtualAte`, limits), or `/faturas`. |
| Third-Party Dependency Advisory Note | `package.json`, `bun.lock` | `bun audit` reports two transitive advisories in `@grpc/grpc-js@1.9.16` nested under `firebase > @firebase/firestore`. Up Vendas uses only the browser Firestore SDK and SQLite backend without exposing a server gRPC endpoint. |

## PoC Verification

### 1. Client Session Token Storage & CSRF Protection
#### Summary
| Field | Value |
|---|---|
| Issue Type | Token stored in `localStorage` |
| Impact | High |
| Affected File | `src/App.tsx:71`, `server/auth.ts:93` |
| Test Scenario | `POST /api/auth/company-login` followed by cookie-authenticated `POST /api/mercadopago/create-checkout` with and without `X-Requested-With` / same-host `Origin` |

#### How It Was Fixed
Login responses now emit an `HttpOnly; Secure; SameSite=None; Partitioned` cookie (`upvendas_session`), `src/App.tsx` restores sessions via `/api/auth/me` without reading or writing `localStorage`, and `requireAuth` rejects cookie-authenticated state-changing requests missing the custom `X-Requested-With` header or matching host origin.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User submits credentials to `POST /api/auth/company-login` | `authRoutes.ts:239` calls `setSessionCookie(res, token)` setting `HttpOnly; Secure; SameSite=None; Partitioned` |
| 2 | A cross-site form submits `POST /api/mercadopago/create-checkout` carrying only the cookie (no `X-Requested-With` and no matching `Origin`) | Enters `requireAuth` at `server/auth.ts:171` |
| 3 | `server/auth.ts:192` detects `source === 'cookie'` with `POST` and checks `isSameHostRequest(req)` | Returns `403 Requisição bloqueada pela verificação de origem.` |

#### Conclusion
**Fix Verified** - Session persistence across reloads/redirects no longer exposes tokens in `localStorage`, and cookie-based mutations require same-origin or explicit SPA header verification.

---

### 2. Server-Side Catalog Price Enforcement in POS Sales
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-supplied item price override |
| Impact | High |
| Affected File | `server/routes/companyRoutes.ts:1049` |
| Test Scenario | `POST /api/company/sales` with `{ items: [{ product_id: "prod_sec_test_a", quantity: 2, unit_price: 0.01 }] }` where catalog `sale_price` is `25.50` |

#### How It Was Fixed
When `product_id` is included in a sale item, the server ignores any `unit_price` provided in the JSON payload and computes line totals solely from `products.sale_price` in SQLite.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Authenticated request hits `POST /api/company/sales` with `unit_price: 0.01` | Enters loop at `server/routes/companyRoutes.ts:1033` |
| 2 | Server loads product row scoped by `company_id` at `companyRoutes.ts:1041` | Reads authoritative `prod.sale_price = 25.5` |
| 3 | `companyRoutes.ts:1049` sets `unitPrice = Math.max(0, Number(prod.sale_price || 0))` | Persists sale item at `unit_price: 25.5` and `total: 51` |

#### Conclusion
**Fix Verified** - Tampered client prices on catalog products cannot alter recorded POS sale totals.

---

### 3. Webhook Replay Window, Strict Input Checks & CORS/Rate Limiting
#### Summary
| Field | Value |
|---|---|
| Issue Type | Webhook replay window, missing rate limits, permissive CORS |
| Impact | Medium |
| Affected File | `server/services/mercadoPagoService.ts:169`, `server/routes/mercadoPagoRoutes.ts:155`, `server/middleware/security.ts:65` |
| Test Scenario | Expired webhook `ts` (1 hour old), disallowed `Origin: https://evil.attacker`, invalid `planId: "bad;plan"`, cross-tenant `companyId`, and >20 failed logins |

#### How It Was Fixed
Added a 15-minute timestamp window and query/body ID match check in `verifyMercadoPagoWebhookSignature`, strict alphanumeric/ID/email validators in `server/utils/safeLog.ts`, origin-allowlist `strictCors`, `securityHeaders`, and sliding-window rate limiters.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request from `Origin: https://evil.attacker` hits `/api/*` | `strictCors` at `server/middleware/security.ts:80` returns `403` |
| 2 | Signed webhook with `ts` 3600s old hits `POST /api/mercadopago/webhook` | `verifyMercadoPagoWebhookSignature` at `mercadoPagoService.ts:176` returns `401` |
| 3 | `create-checkout` receives `planId: "bad;plan"` or mismatched `companyId` | `mercadoPagoRoutes.ts:164` / `:176` rejects with `400` / `403` |
| 4 | >20 requests hit `POST /api/auth/company-login` within 5 minutes | `createRateLimiter` at `security.ts:155` responds `429` with `Retry-After` |

#### Conclusion
**Fix Verified** - Disallowed browser origins, replayed webhook timestamps, malformed IDs, cross-tenant billing calls, and brute-force bursts are all rejected before reaching business logic.
