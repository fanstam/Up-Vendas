import type { User } from 'firebase/auth';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  consumeGoogleRedirectUser,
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

  const inFlightRef = useRef<Map<string, Promise<TenantSession>>>(new Map());
  const resolvedSessionRef = useRef<{ uid: string; session: TenantSession } | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadTenantSession = useCallback(async (user: User | null, options?: { force?: boolean }) => {
    if (!user) {
      resolvedSessionRef.current = null;
      if (mountedRef.current) {
        setTenantSession(null);
      }
      return;
    }

    const force = Boolean(options?.force);
    if (!force && resolvedSessionRef.current?.uid === user.uid) {
      if (mountedRef.current) {
        setTenantSession(resolvedSessionRef.current.session);
      }
      return;
    }

    let pending = !force ? inFlightRef.current.get(user.uid) : undefined;
    if (!pending) {
      pending = resolveTenantSession(user).finally(() => {
        if (inFlightRef.current.get(user.uid) === pending) {
          inFlightRef.current.delete(user.uid);
        }
      });
      inFlightRef.current.set(user.uid, pending);
    }

    if (mountedRef.current) {
      setLoadingSession(true);
    }
    try {
      const resolved = await pending;
      resolvedSessionRef.current = { uid: user.uid, session: resolved };
      if (mountedRef.current) {
        setTenantSession(resolved);
      }
    } catch {
      resolvedSessionRef.current = null;
      if (mountedRef.current) {
        setTenantSession(null);
      }
    } finally {
      if (mountedRef.current) {
        setLoadingSession(false);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;

    void consumeGoogleRedirectUser()
      .then((redirectUser) => {
        if (!active || !redirectUser) return;
        setFirebaseUser(redirectUser);
        setAuthReady(true);
        setAuthError(null);
        void loadTenantSession(redirectUser);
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
      resolvedSessionRef.current = { uid: session.uid, session };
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
    resolvedSessionRef.current = null;
    inFlightRef.current.clear();
    await signOutFirebase();
    setTenantSession(null);
  }, []);

  const refreshSession = useCallback(async () => {
    await loadTenantSession(firebaseUser, { force: true });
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
