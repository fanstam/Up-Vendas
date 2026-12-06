# Security Specification — Up Vendas Multi-Tenant Firestore

## 1. Data Invariants
1. **Master Gate & Company Status**: No company user can read, list, create, update, or delete operational data (`produtos`, `movimentacoes_estoque`, `vendas`) if their `usuarios/{uid}.ativo != true` or their parent `empresas/{empresaId}.status != 'active'`.
2. **Strict Tenant Isolation (`empresaId`)**: Every tenant resource (`produtos`, `movimentacoes_estoque`, `vendas`, `vendas/{vendaId}/itens`) MUST carry `empresaId`. Company users can ONLY access documents whose `empresaId == get(/databases/$(database)/documents/usuarios/$(request.auth.uid)).data.empresaId`.
3. **Master vs. Company Separation**: Only verified Master Admins (`isMaster()`) can list all companies, create/delete companies, suspend/block companies, or override limits/plans (`planoId`, `maxUsuarios`, `maxProdutos`, `recursos`, `status`).
4. **No Self-Assigned Roles**: Users cannot create or elevate their own `perfil` (`owner`/`manager`), `permissoes`, `ativo`, or `empresaId` on `/usuarios/{uid}`.
5. **PII Isolation**: Sensitive contact fields (`email`, `telefone`, `endereco`) are isolated in `/usuarios/{userId}/privado/{infoId}` and `/empresas/{empresaId}/privado/{infoId}` and restricted to the owner or Master Admin.
6. **Atomic Relational Integrity**: Stock movements require an existing product belonging to the same `empresaId`; sale line items live in `/vendas/{vendaId}/itens/{itemId}` and require the parent sale to exist (`existsAfter`/`getAfter`) with matching `empresaId`.
7. **Terminal State Locking & Server Timestamps**: Cancelled sales (`status == 'cancelled'`) cannot be modified by non-Masters; `criadoEm` is immutable and strictly validated against `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Yield `PERMISSION_DENIED`)
1. **Cross-Tenant Read/Create**: User of `emp_a` attempts to create a product with `empresaId: "emp_b"`.
2. **Shadow Ghost Field**: User includes an unapproved field `isVerified: true` or `adminOverride: true` on `produtos` or `empresas`.
3. **Unverified Email Spoof**: Caller token has `email: "mateusoliveiramelo379@gmail.com"` with `email_verified: false`.
4. **Privilege Escalation on Profile Update**: Cashier updates `/usuarios/{uid}` with `perfil: "owner"` or `permissoes.employees: true`.
5. **Tenant Hopping on Update**: Manager tries `updateDoc` changing `empresaId` on an existing `produtos/{id}` from `emp_a` to `emp_b`.
6. **Suspended Company Bypass**: User of a company with `status: "suspended"` tries to create a `vendas` document.
7. **Plan Limit / Status Self-Upgrade**: Company owner updates `/empresas/{empresaId}` adding `status: "active"` or `maxUsuarios: 999`.
8. **ID Poisoning**: Attacker attempts to write document ID `../../../../etc/passwd` or a 1,500-char random ID violating `^[a-zA-Z0-9_\-]+$` and `size() <= 128`.
9. **Client Timestamp Forgery**: Payload sends `criadoEm: "2020-01-01T00:00:00Z"` instead of `serverTimestamp()` (`request.time`).
10. **PII Blanket Read**: Cashier of `emp_a` tries to `get` `/usuarios/{otherUid}/privado/info` belonging to another user.
11. **Orphaned Sale Item**: Attacker writes `/vendas/nonexistent/itens/item_1` without creating the parent `vendas/nonexistent` in the same batch.
12. **Terminal Sale Re-opening**: Manager tries to change a `status: "cancelled"` sale back to `status: "completed"`.
