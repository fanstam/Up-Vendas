import type { User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  resolveTenantSession,
  signInWithGoogleFirebase,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../services/firebase/authService';
import type { TenantSession } from '../services/firebase/types';

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  tenantSession: TenantSession | null;
  loadingSession: boolean;
  signInWithGoogle: () => Promise<TenantSession>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [tenantSession, setTenantSession] = useState<TenantSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);

  const loadTenantSession = useCallback(async (user: User | null) => {
    if (!user) {
      setTenantSession(null);
      return;
    }
    setLoadingSession(true);
    try {
      const resolved = await resolveTenantSession(user);
      setTenantSession(resolved);
    } catch {
      setTenantSession(null);
    } finally {
      setLoadingSession(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeFirebaseAuth((user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      void loadTenantSession(user);
    });
    return unsubscribe;
  }, [loadTenantSession]);

  const signInWithGoogle = useCallback(async () => {
    const session = await signInWithGoogleFirebase();
    setTenantSession(session);
    return session;
  }, []);

  const signOut = useCallback(async () => {
    await signOutFirebase();
    setTenantSession(null);
  }, []);

  const refreshSession = useCallback(async () => {
    await loadTenantSession(firebaseUser);
  }, [firebaseUser, loadTenantSession]);

  return (
    <FirebaseContext.Provider
      value={{
        authReady,
        firebaseUser,
        tenantSession,
        loadingSession,
        signInWithGoogle,
        signOut,
        refreshSession,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase deve ser usado dentro de FirebaseProvider.');
  }
  return ctx;
}
