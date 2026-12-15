import type { User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  consumeGoogleRedirectResult,
  formatFirebaseAuthError,
  resolveTenantSession,
  signInWithGoogleFirebase,
  signInWithGoogleRedirect as triggerGoogleRedirect,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../services/firebase/authService';
import type { TenantSession } from '../services/firebase/types';

interface FirebaseContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  tenantSession: TenantSession | null;
  loadingSession: boolean;
  authError: string | null;
  clearAuthError: () => void;
  signInWithGoogle: () => Promise<TenantSession | null>;
  signInWithGoogleRedirect: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [tenantSession, setTenantSession] = useState<TenantSession | null>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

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
    let active = true;

    void consumeGoogleRedirectResult()
      .then((redirectSession) => {
        if (active && redirectSession) {
          setTenantSession(redirectSession);
          setAuthError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setAuthError(formatFirebaseAuthError(err));
        }
      });

    const unsubscribe = subscribeFirebaseAuth((user) => {
      if (!active) return;
      setFirebaseUser(user);
      setAuthReady(true);
      void loadTenantSession(user);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadTenantSession]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    const session = await signInWithGoogleFirebase();
    if (session) {
      setTenantSession(session);
    }
    return session;
  }, []);

  const signInWithGoogleRedirect = useCallback(async () => {
    setAuthError(null);
    await triggerGoogleRedirect();
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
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
        authError,
        clearAuthError,
        signInWithGoogle,
        signInWithGoogleRedirect,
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
