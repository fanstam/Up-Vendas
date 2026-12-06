import {
  type User,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  OperationType,
  auth,
  clampText,
  db,
  googleProvider,
  handleFirestoreError,
} from '../../firebase';
import type { EmpresaDoc, MasterAdminDoc, TenantSession, UsuarioEmpresaDoc } from './types';

export const BOOTSTRAP_MASTER_EMAIL = 'mateusoliveiramelo379@gmail.com';

export async function signInWithGoogleFirebase(): Promise<TenantSession> {
  const credential = await signInWithPopup(auth, googleProvider);
  return resolveTenantSession(credential.user);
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
