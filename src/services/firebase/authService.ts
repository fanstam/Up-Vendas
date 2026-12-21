import {
  type User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  FIREBASE_AUTH_DOMAIN,
  IS_CUSTOM_PROXY_AUTH_DOMAIN,
  OperationType,
  auth,
  clampText,
  db,
  googleProvider,
  handleFirestoreError,
} from '../../firebase';
import type { EmpresaDoc, MasterAdminDoc, TenantSession, UsuarioEmpresaDoc } from './types';

export const BOOTSTRAP_MASTER_EMAIL = 'mateusoliveiramelo379@gmail.com';

const POPUP_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/network-request-failed',
  'auth/timeout',
  'auth/internal-error',
]);

export class FirebaseGoogleAuthError extends Error {
  code: string;
  canRetryWithRedirect: boolean;

  constructor(message: string, code: string, canRetryWithRedirect = false) {
    super(message);
    this.name = 'FirebaseGoogleAuthError';
    this.code = code;
    this.canRetryWithRedirect = canRetryWithRedirect;
  }
}

export function getFirebaseAuthErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    return String((error as { code?: unknown }).code || '');
  }
  return '';
}

export function formatFirebaseAuthError(error: unknown): string {
  const code = getFirebaseAuthErrorCode(error);
  const rawMessage = error instanceof Error ? error.message : String(error || '');
  const domainTag = `[authDomain: ${FIREBASE_AUTH_DOMAIN}]`;

  if (code === 'auth/popup-blocked') {
    return `O navegador bloqueou a janela popup do Google ${domainTag}. Libere os popups para este site ou use o login por redirecionamento.`;
  }
  if (code === 'auth/popup-closed-by-user') {
    return `A janela de login Google foi fechada antes de concluir ${domainTag}. Se a janela não carregou ou exibiu erro, tente novamente via redirecionamento.`;
  }
  if (code === 'auth/cancelled-popup-request') {
    return `Outra tentativa de login Google já estava aberta e cancelou a janela anterior ${domainTag}. Tente novamente.`;
  }
  if (code === 'auth/unauthorized-domain') {
    return `Domínio não autorizado no Firebase Authentication ${domainTag}. Adicione o domínio atual em Authentication > Settings > Authorized domains no Console do Firebase.`;
  }
  if (code === 'auth/requests-from-referer-blocked') {
    return `Requisição bloqueada pela restrição de Referer da chave de API do Google Cloud ${domainTag}. Libere este domínio nas restrições da API Key.`;
  }
  if (code === 'auth/missing-initial-state') {
    return `Estado inicial da autenticação perdido no redirecionamento ${domainTag}. Limpe os dados/cache do site e tente novamente fora de aba anônima restrita.`;
  }
  if (
    code === 'auth/network-request-failed' ||
    code === 'auth/timeout' ||
    /ERR_CONNECTION_TIMED_OUT|timed?\s*out|timeout|failed to fetch|network/i.test(rawMessage)
  ) {
    return `Tempo limite ou falha de rede ao conectar com a autenticação Google ${domainTag}. Verifique sua conexão ou tente via redirecionamento.`;
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return `Este navegador ou janela incorporada não suporta popup do Google ${domainTag}. Utilize o login por redirecionamento.`;
  }

  const baseMessage = rawMessage || 'Não foi possível autenticar com a conta Google no Firebase.';
  return baseMessage.includes(FIREBASE_AUTH_DOMAIN) ? baseMessage : `${baseMessage} ${domainTag}`;
}

function shouldAutoFallbackToRedirect(error: unknown): boolean {
  const code = getFirebaseAuthErrorCode(error);
  if (POPUP_FALLBACK_CODES.has(code)) {
    return true;
  }
  const msg = error instanceof Error ? error.message : String(error || '');
  return /ERR_CONNECTION_TIMED_OUT|timed?\s*out|timeout|failed to fetch|network/i.test(msg);
}

export async function signInWithGoogleRedirect(): Promise<void> {
  try {
    await signInWithRedirect(auth, googleProvider);
  } catch (error) {
    const code = getFirebaseAuthErrorCode(error);
    throw new FirebaseGoogleAuthError(formatFirebaseAuthError(error), code, false);
  }
}

export async function signInWithGoogleFirebase(): Promise<TenantSession | null> {
  // Nos domínios oficiais com proxy /__/auth/* (first-party), usa redirect direto
  // para evitar bloqueios de popup, timeouts e auth/popup-closed-by-user (ex.: Edge).
  if (IS_CUSTOM_PROXY_AUTH_DOMAIN) {
    await signInWithGoogleRedirect();
    return null;
  }

  try {
    const credential = await signInWithPopup(auth, googleProvider);
    return resolveTenantSession(credential.user);
  } catch (error) {
    const code = getFirebaseAuthErrorCode(error);

    if (shouldAutoFallbackToRedirect(error)) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return null;
      } catch (redirectError) {
        const redirectCode = getFirebaseAuthErrorCode(redirectError);
        throw new FirebaseGoogleAuthError(
          formatFirebaseAuthError(redirectError),
          redirectCode || code,
          false
        );
      }
    }

    const canRetryWithRedirect =
      code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
    throw new FirebaseGoogleAuthError(formatFirebaseAuthError(error), code, canRetryWithRedirect);
  }
}

export async function consumeGoogleRedirectUser(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch (error) {
    const code = getFirebaseAuthErrorCode(error);
    throw new FirebaseGoogleAuthError(formatFirebaseAuthError(error), code, false);
  }
}

export async function consumeGoogleRedirectResult(): Promise<TenantSession | null> {
  const user = await consumeGoogleRedirectUser();
  if (!user) {
    return null;
  }
  return resolveTenantSession(user);
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function ensureMasterAdminDoc(user: User): Promise<MasterAdminDoc> {
  const uid = user.uid;
  const email = (user.email || '').toLowerCase();
  const path = `admins/${uid}`;

  try {
    const ref = doc(db, 'admins', uid);
    const existing = await getDocFromServer(ref);
    if (existing.exists()) {
      const data = existing.data() as MasterAdminDoc;
      if (!data.ativo) {
        await updateDoc(ref, {
          ativo: true,
          nome: clampText(user.displayName || data.nome || 'Master Admin', 120),
          email: clampText(email, 200),
        });
        const updated = await getDocFromServer(ref);
        return updated.data() as MasterAdminDoc;
      }
      return data;
    }

    await setDoc(ref, {
      uid,
      email: clampText(email, 200),
      nome: clampText(user.displayName || 'Master Admin', 120) || 'Master Admin',
      ativo: true,
      criadoEm: serverTimestamp(),
    });
    const created = await getDocFromServer(ref);
    return created.data() as MasterAdminDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function resolveTenantSession(user: User): Promise<TenantSession> {
  const uid = user.uid;
  const email = (user.email || '').toLowerCase();
  const emailVerified = Boolean(user.emailVerified);

  let isMaster = emailVerified && email === BOOTSTRAP_MASTER_EMAIL;
  if (!isMaster && emailVerified) {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists() && adminSnap.data()?.ativo === true) {
        isMaster = true;
      }
    } catch {
      // Non-master users receive permission-denied on /admins/{uid}; treat as regular user
      isMaster = false;
    }
  }

  let usuario: UsuarioEmpresaDoc | null = null;
  let empresa: EmpresaDoc | null = null;

  const userDocPath = `usuarios/${uid}`;
  try {
    const userSnap = await getDoc(doc(db, 'usuarios', uid));
    if (userSnap.exists()) {
      usuario = userSnap.data() as UsuarioEmpresaDoc;
    }
  } catch (error) {
    if (!isMaster) {
      handleFirestoreError(error, OperationType.GET, userDocPath);
    }
  }

  if (usuario && usuario.ativo && usuario.empresaId) {
    const empresaPath = `empresas/${usuario.empresaId}`;
    try {
      const empresaSnap = await getDoc(doc(db, 'empresas', usuario.empresaId));
      if (empresaSnap.exists()) {
        empresa = empresaSnap.data() as EmpresaDoc;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, empresaPath);
    }

    if (empresa && empresa.status === 'active' && emailVerified) {
      try {
        await updateDoc(doc(db, 'usuarios', uid), {
          ultimoLoginEm: serverTimestamp(),
          atualizadoEm: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userDocPath);
      }
    }
  }

  return {
    uid,
    email,
    emailVerified,
    isMaster,
    usuario,
    empresa,
  };
}
