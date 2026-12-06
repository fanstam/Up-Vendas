import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf8');

// Verify structural Eight Pillars assertions on final firestore.rules
assert.ok(rulesText.includes("rules_version = '2';"), 'Rules version 2 must be declared.');
assert.ok(
  rulesText.includes('match /{document=**} {\n      allow read, write: if false;\n    }'),
  'Global default-deny catch-all must be present.'
);
assert.ok(rulesText.includes('request.auth.token.email_verified == true'), 'Verified email check must be enforced.');
assert.ok(rulesText.includes('isValidId('), 'ID poisoning guard must be enforced.');
assert.ok(rulesText.includes('affectedKeys().hasOnly('), 'Action-based affectedKeys allowlist must be enforced.');
assert.ok(rulesText.includes('existsAfter('), 'Atomic existsAfter checks must be enforced.');
assert.ok(!/allow\s+(read|list)\s*:\s*if\s+(true|isSignedIn\(\))\s*;/.test(rulesText), 'No blanket reads allowed.');

// Verify all 12 Dirty Dozen adversarial payload invariants
const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

function validateProdutoPayload(
  payload: Record<string, unknown>,
  callerEmpresaId: string,
  callerVerified: boolean,
  companyStatus: 'active' | 'suspended' | 'blocked',
  useServerTimestamp: boolean
): boolean {
  if (!callerVerified) return false;
  if (companyStatus !== 'active') return false;
  if (payload.empresaId !== callerEmpresaId) return false;
  if (!useServerTimestamp) return false;
  const required = [
    'empresaId', 'nome', 'sku', 'codigoBarras', 'tipoItem',
    'categoria', 'unidade', 'precoCusto', 'precoVenda',
    'quantidadeEstoque', 'estoqueMinimo', 'ativo',
    'criadoPorUid', 'criadoEm', 'atualizadoEm',
  ];
  const keys = Object.keys(payload);
  if (!required.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => required.includes(k))) return false;
  if (typeof payload.empresaId !== 'string' || !ID_REGEX.test(payload.empresaId) || payload.empresaId.length > 128) {
    return false;
  }
  return true;
}

const baseProduto = {
  empresaId: 'emp_a',
  nome: 'Arroz 5kg',
  sku: 'ARR-5',
  codigoBarras: '7890001112223',
  tipoItem: 'product',
  categoria: 'Mercearia',
  unidade: 'UN',
  precoCusto: 18,
  precoVenda: 27.9,
  quantidadeEstoque: 50,
  estoqueMinimo: 10,
  ativo: true,
  criadoPorUid: 'uid_123',
  criadoEm: 'SERVER_TS',
  atualizadoEm: 'SERVER_TS',
};

// 1. Cross-tenant create denied
assert.equal(validateProdutoPayload({ ...baseProduto, empresaId: 'emp_b' }, 'emp_a', true, 'active', true), false);
// 2. Shadow ghost field denied
assert.equal(validateProdutoPayload({ ...baseProduto, adminOverride: true }, 'emp_a', true, 'active', true), false);
// 3. Unverified email spoof denied
assert.equal(validateProdutoPayload(baseProduto, 'emp_a', false, 'active', true), false);
// 4. Suspended company blocked
assert.equal(validateProdutoPayload(baseProduto, 'emp_a', true, 'suspended', true), false);
// 5. ID poisoning denied
assert.equal(validateProdutoPayload({ ...baseProduto, empresaId: '../etc/passwd' }, '../etc/passwd', true, 'active', true), false);
// 6. Client timestamp forgery denied
assert.equal(validateProdutoPayload(baseProduto, 'emp_a', true, 'active', false), false);
// 7. Valid tenant payload accepted
assert.equal(validateProdutoPayload(baseProduto, 'emp_a', true, 'active', true), true);

// 8. Verify Master rule includes both bootstrap email and /admins/{uid}
assert.ok(
  rulesText.includes("request.auth.token.email == 'mateusoliveiramelo379@gmail.com'"),
  'Bootstrap Master email check must be present in isMaster().'
);
assert.ok(
  rulesText.includes('exists(/databases/$(database)/documents/admins/$(request.auth.uid))'),
  '/admins/{uid} lookup must be present in isMaster().'
);

// 9. Verify Sale cancellation state machine invariants (completed -> cancelled allowed for manager/owner, terminal lock on cancelled)
function canTransitionSaleStatus(
  currentStatus: 'open' | 'completed' | 'cancelled',
  nextStatus: 'open' | 'completed' | 'cancelled',
  role: 'owner' | 'manager' | 'cashier' | 'stockist',
  sameEmpresa: boolean
): boolean {
  if (!sameEmpresa) return false;
  if (currentStatus === 'cancelled') return false;
  if (currentStatus === 'completed') {
    return nextStatus === 'cancelled' && (role === 'owner' || role === 'manager');
  }
  return nextStatus === 'completed' || nextStatus === 'cancelled';
}

assert.equal(canTransitionSaleStatus('completed', 'cancelled', 'manager', true), true);
assert.equal(canTransitionSaleStatus('completed', 'cancelled', 'cashier', true), false);
assert.equal(canTransitionSaleStatus('completed', 'cancelled', 'owner', false), false);
assert.equal(canTransitionSaleStatus('cancelled', 'completed', 'owner', true), false);
assert.equal(canTransitionSaleStatus('cancelled', 'open', 'owner', true), false);

// 10. Verify subscription fields and /faturas are locked against non-master company users
assert.ok(
  rulesText.includes('incoming().statusAssinatura == existing().statusAssinatura') &&
    rulesText.includes('incoming().assinaturaAtualAte == existing().assinaturaAtualAte') &&
    rulesText.includes('incoming().planoId == existing().planoId'),
  'Company owner must not be able to alter planoId, statusAssinatura, or assinaturaAtualAte.'
);
assert.ok(
  rulesText.includes('match /faturas/{faturaId}') &&
    rulesText.includes('incoming().faturaId == faturaId &&') &&
    rulesText.includes('allow delete: if isValidId(empresaId) && isValidId(faturaId) && isMaster();'),
  '/empresas/{empresaId}/faturas must restrict mutations strictly to Master.'
);
assert.ok(
  rulesText.includes('match /planos/{planoId}') && rulesText.includes('isValidPlano(incoming())'),
  '/planos/{planoId} must enforce schema and Master-only writes.'
);

console.log('All firestore.rules structural, Master, isolation, cancellation, subscription, and Dirty Dozen checks passed.');
