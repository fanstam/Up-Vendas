import { initializeApp } from 'firebase/app';
import { GoogleAuthProvider, getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const CUSTOM_PROXY_AUTH_DOMAINS = new Set([
  'upvendasapp.com.br',
  'www.upvendasapp.com.br',
]);

function resolveFirebaseAuthDomain(): string {
  const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  if (envAuthDomain) {
    return envAuthDomain;
  }

  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (CUSTOM_PROXY_AUTH_DOMAINS.has(host)) {
      return host;
    }
  }

  return firebaseConfig.authDomain || 'gen-lang-client-0069553992.firebaseapp.com';
}

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  authDomain: resolveFirebaseAuthDomain(),
};

const app = initializeApp(resolvedFirebaseConfig);

export const db = getFirestore(app, resolvedFirebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const FIREBASE_AUTH_DOMAIN = resolvedFirebaseConfig.authDomain;
export const IS_CUSTOM_PROXY_AUTH_DOMAIN = CUSTOM_PROXY_AUTH_DOMAINS.has(
  FIREBASE_AUTH_DOMAIN.toLowerCase()
);

export const FIREBASE_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function assertValidId(value: string, fieldName = 'id'): string {
  const trimmed = String(value || '').trim();
  if (!trimmed || trimmed.length > 128 || !FIREBASE_ID_REGEX.test(trimmed)) {
    throw new Error(`Identificador inválido para ${fieldName}.`);
  }
  return trimmed;
}

export function clampText(value: string | undefined | null, maxLength: number, fallback = ''): string {
  const str = typeof value === 'string' ? value.trim() : fallback;
  return str.slice(0, maxLength);
}

export function generateFirestoreId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 14);
  return assertValidId(`${prefix}_${raw}`);
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export interface ConnectionCheckResult {
  connected: boolean;
  projectId: string;
  databaseId: string;
  code: string;
  message: string;
}

export async function testConnection(): Promise<ConnectionCheckResult> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return {
      connected: true,
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIRESTORE_DATABASE_ID,
      code: 'ok',
      message: 'Conexão validada com o Firestore.',
    };
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code || 'unknown')
        : 'unknown';
    const message = error instanceof Error ? error.message : String(error);

    if (message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return {
        connected: false,
        projectId: FIREBASE_PROJECT_ID,
        databaseId: FIRESTORE_DATABASE_ID,
        code,
        message: 'Cliente offline ou configuração inválida do banco Firestore.',
      };
    }

    // permission-denied on /test/connection confirms the named database responded and rules are active
    const serverResponded = code === 'permission-denied';
    return {
      connected: serverResponded,
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIRESTORE_DATABASE_ID,
      code,
      message: serverResponded
        ? 'Banco nomeado acessível e protegido pelas regras do Firestore.'
        : message,
    };
  }
}

void testConnection();
