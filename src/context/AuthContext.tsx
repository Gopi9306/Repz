import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import {
  changeRepresentativePassword,
  fetchAdminProfile,
  fetchRepresentativeClassData,
  fetchServerSessionWindowStatus,
  requestPasswordReset as apiRequestPasswordReset,
  signInAdminWithUsername,
  signInWithUsername,
  signOutFromSupabase,
} from '../services/authService';
import {
  clearAllPersistedAuthStorage,
  clearTrackedSessionMetadata,
  getRemainingSessionMs,
  getServerAdjustedNowMs,
  isClientSessionValid,
  isPersistedSessionExpiredNow,
  purgeExpiredPersistedSessionOnBoot,
  recordAuthenticatedSessionStart,
  SESSION_EXPIRED_BROADCAST_KEY,
  SESSION_EXPIRED_MESSAGE,
  SESSION_EXPIRED_NOTICE_KEY,
  SESSION_STARTED_AT_KEY,
  setLoginInProgress,
  syncSessionTimestampsFromServer,
  updateTrackedSessionFromLoginResponse,
} from '../utils/sessionWindow';
import { CLASS_PROFILE } from '../data/mockData';
import { AdminProfile, ClassProfile, Representative } from '../types';
import { assertOnlineForServerAction, purgeSensitiveLocalDataCaches } from '../utils/networkGuard';

type AuthRole = 'rep' | 'admin' | null;

interface AuthContextValue {
  isAuthenticated: boolean;
  isRepAuthenticated: boolean;
  isAdminAuthenticated: boolean;
  authRole: AuthRole;
  isLoading: boolean;
  activeRep: Representative;
  coRep: Representative;
  classProfile: ClassProfile;
  adminProfile: AdminProfile | null;
  user: User | null;
  authError: string | null;
  isConfigured: boolean;
  loginWithUsername: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
  loginAdminWithUsername: (username: string, password: string) => Promise<void>;
  requestPasswordReset: (usernameOrEmail: string) => Promise<{ success: boolean; maskedEmail: string }>;
  changeOwnPassword: (newPassword: string) => Promise<void>;
  checkSessionExpiry: () => boolean;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
  // Fallback demo simulator for development/testing environments
  simulateRepLogin: (usernameOrEmail: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const LOCAL_SESSION_KEY = 'repz_local_session';
const REMEMBERED_USERNAME_KEY = 'repz_remembered_username';
const AUTH_ROLE_KEY = 'repz_auth_role';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authRole, setAuthRole] = useState<AuthRole>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [activeRep, setActiveRep] = useState<Representative>(CLASS_PROFILE.representatives[0]);
  const [coRep, setCoRep] = useState<Representative>(CLASS_PROFILE.representatives[1]);
  const [classProfile, setClassProfile] = useState<ClassProfile>(CLASS_PROFILE);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(() => {
    return sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY) === '1'
      ? SESSION_EXPIRED_MESSAGE
      : null;
  });
  const verifiedUserIdRef = useRef<string | null>(null);
  const verifyingPromiseRef = useRef<{ userId: string; promise: Promise<boolean> } | null>(null);
  const isExpiringRef = useRef<boolean>(false);

  const clearCachedClientSession = useCallback(() => {
    clearAllPersistedAuthStorage();
    verifiedUserIdRef.current = null;
    verifyingPromiseRef.current = null;
    queryClient.clear();
  }, []);

  const expireSession = useCallback(
    async (broadcast = true) => {
      if (isExpiringRef.current) return;
      isExpiringRef.current = true;
      try {
        sessionStorage.setItem(SESSION_EXPIRED_NOTICE_KEY, '1');
        if (broadcast) {
          localStorage.setItem(SESSION_EXPIRED_BROADCAST_KEY, String(Date.now()));
        }
        setSession(null);
        setUser(null);
        setAuthRole(null);
        setAdminProfile(null);
        setIsAuthenticated(false);
        setAuthError(SESSION_EXPIRED_MESSAGE);
        setIsLoading(false);

        if (isSupabaseConfigured && supabase) {
          await signOutFromSupabase();
        }
        clearCachedClientSession();
      } finally {
        isExpiringRef.current = false;
      }
    },
    [clearCachedClientSession]
  );

  // Initialize session & auth listener
  useEffect(() => {
    let isMounted = true;
    let unsubscribeAuth: (() => void) | null = null;

    async function initAuth() {
      const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
      const supabaseAnonKey = (
        (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
        (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)
      )?.trim();

      // Step 1: Purge any expired daily 1:20 PM IST persisted session BEFORE restoring tokens
      if (isSupabaseConfigured) {
        purgeSensitiveLocalDataCaches();
      }
      const bootCheck = purgeExpiredPersistedSessionOnBoot(supabaseUrl, supabaseAnonKey);

      const registerAuthListener = () => {
        if (!supabase) return;
        const { data: authListener } = supabase.auth.onAuthStateChange(
          async (event, currentSession) => {
            if (!isMounted) return;

            if (event === 'SIGNED_OUT') {
              const expiredFlag = sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY) === '1';
              clearCachedClientSession();
              setSession(null);
              setUser(null);
              setAuthRole(null);
              setAdminProfile(null);
              setIsAuthenticated(false);
              if (expiredFlag) {
                setAuthError(SESSION_EXPIRED_MESSAGE);
              }
              setIsLoading(false);
              return;
            }

            if (currentSession?.user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
              if (!isClientSessionValid(currentSession)) {
                await expireSession(true);
                return;
              }
            }

            setSession(currentSession);
            setUser(currentSession?.user ?? null);

            if (event === 'SIGNED_IN' && currentSession?.user) {
              // Avoid duplicate checks or full-screen unmounts when already verified/verifying
              if (
                verifiedUserIdRef.current === currentSession.user.id ||
                verifyingPromiseRef.current?.userId === currentSession.user.id
              ) {
                return;
              }
              const storedRole = localStorage.getItem(AUTH_ROLE_KEY);
              if (storedRole === 'admin') {
                await verifyAdmin(currentSession.user);
              } else {
                await verifyRepresentative(currentSession.user);
              }
            }
          }
        );

        unsubscribeAuth = () => {
          authListener.subscription.unsubscribe();
        };
        if (!isMounted) {
          unsubscribeAuth();
        }
      };

      // If Supabase is configured, use live Supabase Auth
      if (isSupabaseConfigured && supabase) {
        if (bootCheck.hadExpiredSession) {
          // Do NOT call getSession() or restore expired sessions
          clearCachedClientSession();
          if (isMounted) {
            setSession(null);
            setUser(null);
            setAuthRole(null);
            setAdminProfile(null);
            setIsAuthenticated(false);
            setAuthError(SESSION_EXPIRED_MESSAGE);
            setIsLoading(false);
          }
          registerAuthListener();
          return;
        }

        try {
          const {
            data: { session: initialSession },
          } = await supabase.auth.getSession();

          if (initialSession?.user) {
            const storedRole = localStorage.getItem(AUTH_ROLE_KEY);
            // Run server session check and profile/class lookup in parallel
            const [serverStatus, verified] = await Promise.all([
              fetchServerSessionWindowStatus(3500),
              storedRole === 'admin'
                ? verifyAdmin(initialSession.user)
                : verifyRepresentative(initialSession.user),
            ]);

            const clientValid = isClientSessionValid(initialSession, serverStatus.serverNowUtcMs);
            const backendValid = serverStatus.available ? serverStatus.sessionValid : clientValid;

            if (!backendValid || !clientValid) {
              if (isMounted) {
                await expireSession(false);
              }
              registerAuthListener();
              return;
            }

            if (serverStatus.available) {
              syncSessionTimestampsFromServer(
                serverStatus.sessionCreatedAtUtcMs,
                serverStatus.sessionExpiresAtUtcMs,
                serverStatus.serverNowUtcMs
              );
            }

            if (isMounted && verified) {
              setSession(initialSession);
              setUser(initialSession.user);
            }
          } else {
            if (isMounted) {
              verifiedUserIdRef.current = null;
              setAuthRole(null);
              setAdminProfile(null);
              setIsAuthenticated(false);
              if (sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY) === '1') {
                setAuthError(SESSION_EXPIRED_MESSAGE);
              }
              setIsLoading(false);
            }
          }
        } catch (err: unknown) {
          console.error('Session retrieval error:', err);
          if (isMounted) {
            verifiedUserIdRef.current = null;
            setAuthRole(null);
            setAdminProfile(null);
            setIsAuthenticated(false);
            setIsLoading(false);
          }
        }

        registerAuthListener();
      } else if (import.meta.env.PROD) {
        // Fail closed in production builds if Supabase environment variables are missing
        clearCachedClientSession();
        if (isMounted) {
          setIsAuthenticated(false);
          setAuthError('Application configuration error: Supabase environment variables are missing.');
          setIsLoading(false);
        }
      } else {
        // In local development preview when Supabase is not configured yet
        const savedRepIdentifier = localStorage.getItem(LOCAL_SESSION_KEY);
        if (savedRepIdentifier) {
          if (bootCheck.hadExpiredSession || !isClientSessionValid(null)) {
            if (isMounted) {
              await expireSession(false);
            }
          } else {
            await verifyLocalRepresentative(savedRepIdentifier);
          }
        } else {
          setIsAuthenticated(false);
          if (bootCheck.hadExpiredSession || sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY) === '1') {
            setAuthError(SESSION_EXPIRED_MESSAGE);
          }
          setIsLoading(false);
        }
      }
    }

    initAuth();

    return () => {
      isMounted = false;
      if (unsubscribeAuth) {
        unsubscribeAuth();
      }
    };
  }, [clearCachedClientSession, expireSession]);

  // Continuous daily 1:20 PM IST session enforcement (exact timeout + sleep/wake/visibility/reconnect/multi-tab)
  useEffect(() => {
    if (!isAuthenticated) return;

    let cancelled = false;

    const verifyActiveSession = async (checkServer = false) => {
      if (cancelled) return;

      if (!isClientSessionValid(session)) {
        await expireSession(true);
        return;
      }

      if (checkServer && isSupabaseConfigured && supabase) {
        const status = await fetchServerSessionWindowStatus();
        if (cancelled) return;
        const backendValid = status.available ? status.sessionValid : true;
        if (!backendValid || !isClientSessionValid(session, status.serverNowUtcMs)) {
          await expireSession(true);
          return;
        }
        if (status.available) {
          syncSessionTimestampsFromServer(
            status.sessionCreatedAtUtcMs,
            status.sessionExpiresAtUtcMs,
            status.serverNowUtcMs
          );
        }
      }
    };

    const remainingMs = getRemainingSessionMs(getServerAdjustedNowMs());
    if (remainingMs <= 0 || !isClientSessionValid(session)) {
      void expireSession(true);
      return;
    }

    // Schedule exact automatic sign-out at the next 1:20 PM IST cutoff
    const exactDelay = Math.min(Math.max(remainingMs + 50, 50), 2_147_483_647);
    const expiryTimer = window.setTimeout(() => {
      void verifyActiveSession(true);
    }, exactDelay);

    // Heartbeat handles browser sleep / OS suspend where setTimeout pauses
    const heartbeatInterval = window.setInterval(() => {
      void verifyActiveSession(false);
    }, 15_000);

    const handleVisibilityOrWake = () => {
      if (document.visibilityState === 'visible') {
        void verifyActiveSession(true);
      }
    };

    const handleFocus = () => {
      void verifyActiveSession(false);
    };

    const handleOnline = () => {
      void verifyActiveSession(true);
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === SESSION_EXPIRED_BROADCAST_KEY) {
        void expireSession(false);
        return;
      }

      if (e.key === SESSION_STARTED_AT_KEY && e.newValue === null) {
        if (isPersistedSessionExpiredNow()) {
          void expireSession(false);
        } else {
          // Signed out manually in another tab
          setSession(null);
          setUser(null);
          setAuthRole(null);
          setAdminProfile(null);
          setIsAuthenticated(false);
          setIsLoading(false);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrWake);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('pageshow', handleVisibilityOrWake);
    window.addEventListener('online', handleOnline);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      cancelled = true;
      window.clearTimeout(expiryTimer);
      window.clearInterval(heartbeatInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrWake);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('pageshow', handleVisibilityOrWake);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [isAuthenticated, session, expireSession]);

  /**
   * Validates Supabase Auth User against the representative database.
   * Deduplicates concurrent calls for the same authUser.id.
   */
  async function verifyRepresentative(authUser: User): Promise<boolean> {
    if (verifyingPromiseRef.current?.userId === authUser.id) {
      return verifyingPromiseRef.current.promise;
    }

    const promise = (async () => {
      try {
        const email = authUser.email;
        if (!email) {
          setAuthError('User profile does not provide a valid email address.');
          verifiedUserIdRef.current = null;
          setIsAuthenticated(false);
          setIsLoading(false);
          await signOutFromSupabase();
          return false;
        }

        const result = await fetchRepresentativeClassData(email, authUser.id);
        if (!result.authorized || !result.representative || !result.classProfile) {
          setAuthError(
            result.error ||
              `Unauthorized: ${email} is not an authorized class representative. Only appointed representatives can log in.`
          );
          verifiedUserIdRef.current = null;
          setIsAuthenticated(false);
          setIsLoading(false);
          await signOutFromSupabase();
          return false;
        }

        verifiedUserIdRef.current = authUser.id;
        localStorage.setItem(AUTH_ROLE_KEY, 'rep');
        setAuthRole('rep');
        setAdminProfile(null);
        setActiveRep(result.representative);
        if (result.coRepresentative) {
          setCoRep(result.coRepresentative);
        }
        setClassProfile(result.classProfile);
        setIsAuthenticated(true);
        setAuthError(null);
        setIsLoading(false);
        return true;
      } finally {
        verifyingPromiseRef.current = null;
      }
    })();

    verifyingPromiseRef.current = { userId: authUser.id, promise };
    return promise;
  }

  /**
   * Validates Supabase Auth User against public.admins (RLS enforced).
   */
  async function verifyAdmin(authUser: User): Promise<boolean> {
    if (verifyingPromiseRef.current?.userId === authUser.id) {
      return verifyingPromiseRef.current.promise;
    }

    const promise = (async () => {
      try {
        const email = authUser.email;
        if (!email) {
          setAuthError('Admin account does not provide a valid email address.');
          verifiedUserIdRef.current = null;
          localStorage.removeItem(AUTH_ROLE_KEY);
          setAuthRole(null);
          setAdminProfile(null);
          setIsAuthenticated(false);
          setIsLoading(false);
          await signOutFromSupabase();
          return false;
        }

        const result = await fetchAdminProfile(email, authUser.id);
        if (!result.authorized || !result.adminProfile) {
          setAuthError(
            result.error ||
              'Access restricted: This account is not an authorized Repz administrator.'
          );
          verifiedUserIdRef.current = null;
          localStorage.removeItem(AUTH_ROLE_KEY);
          setAuthRole(null);
          setAdminProfile(null);
          setIsAuthenticated(false);
          setIsLoading(false);
          await signOutFromSupabase();
          return false;
        }

        verifiedUserIdRef.current = authUser.id;
        localStorage.setItem(AUTH_ROLE_KEY, 'admin');
        setAuthRole('admin');
        setAdminProfile(result.adminProfile);
        setIsAuthenticated(true);
        setAuthError(null);
        setIsLoading(false);
        return true;
      } finally {
        verifyingPromiseRef.current = null;
      }
    })();

    verifyingPromiseRef.current = { userId: authUser.id, promise };
    return promise;
  }

  /**
   * Local verification for development/preview matching representative username or email
   */
  async function verifyLocalRepresentative(usernameOrEmail: string) {
    const normalized = usernameOrEmail.toLowerCase().trim();
    const reps = CLASS_PROFILE.representatives;
    const match = reps.find(
      (r) =>
        r.email.toLowerCase() === normalized ||
        (r.username && r.username.toLowerCase() === normalized)
    );

    if (!match) {
      setAuthError(
        `Unauthorized: '${usernameOrEmail}' is not an authorized representative for ${CLASS_PROFILE.classCode}.`
      );
      localStorage.removeItem(LOCAL_SESSION_KEY);
      setIsAuthenticated(false);
      setIsLoading(false);
      return;
    }

    const co = reps.find((r) => r.id !== match.id) ?? reps[0];
    setActiveRep(match);
    setCoRep(co);
    setClassProfile(CLASS_PROFILE);
    setIsAuthenticated(true);
    setAuthError(null);
    setIsLoading(false);
  }

  /**
   * Username and Password Login handler
   */
  const loginWithUsername = async (username: string, password: string, rememberMe = false) => {
    setAuthError(null);
    sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);

    // Save or clear remembered username (passwords are NEVER stored in localStorage)
    if (rememberMe) {
      localStorage.setItem(REMEMBERED_USERNAME_KEY, username.trim());
    } else {
      localStorage.removeItem(REMEMBERED_USERNAME_KEY);
    }

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('sign in');
      setLoginInProgress(true);
      try {
        localStorage.setItem(AUTH_ROLE_KEY, 'rep');
        // Record session timestamp synchronously before signInWithPassword fires onAuthStateChange
        recordAuthenticatedSessionStart(null, getServerAdjustedNowMs());

        // Start server clock sync in parallel so it never adds a sequential RTT before sign-in
        const serverStatusPromise = fetchServerSessionWindowStatus(3000);
        const authData = await signInWithUsername(username, password);

        if (authData.session) {
          setSession(authData.session);
        }
        if (authData.user) {
          setUser(authData.user);
          const [serverStatus, authorized] = await Promise.all([
            serverStatusPromise,
            verifyRepresentative(authData.user),
          ]);
          updateTrackedSessionFromLoginResponse(
            authData.session ?? null,
            serverStatus.serverNowUtcMs
          );
          if (!authorized) {
            clearTrackedSessionMetadata();
            throw new Error(
              'Access restricted: This account is not an authorized class representative for this college portal.'
            );
          }
        } else {
          const serverStatus = await serverStatusPromise;
          updateTrackedSessionFromLoginResponse(
            authData.session ?? null,
            serverStatus.serverNowUtcMs
          );
        }
      } catch (err: unknown) {
        localStorage.removeItem(AUTH_ROLE_KEY);
        clearTrackedSessionMetadata();
        setIsLoading(false);
        const msg = err instanceof Error ? err.message : 'Invalid representative username or password.';
        setAuthError(msg);
        throw err;
      } finally {
        setLoginInProgress(false);
      }
    } else if (import.meta.env.PROD) {
      const msg = 'Supabase is not configured. Sign in requires an active backend connection.';
      setAuthError(msg);
      throw new Error(msg);
    } else {
      // Local preview fallback: validate password and username against mock representatives
      if (password.length < 4) {
        setIsLoading(false);
        const msg = 'Password must be at least 4 characters.';
        setAuthError(msg);
        throw new Error(msg);
      }

      localStorage.setItem(LOCAL_SESSION_KEY, username.trim());
      recordAuthenticatedSessionStart(null);
      await verifyLocalRepresentative(username.trim());
    }
  };

  /**
   * Separate Admin Username and Password Login handler (strictly verified via Supabase Auth & public.admins)
   */
  const loginAdminWithUsername = async (username: string, password: string) => {
    setAuthError(null);
    sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);

    if (!isSupabaseConfigured || !supabase) {
      const msg = 'Supabase is not configured. Admin login requires a live Supabase connection.';
      setAuthError(msg);
      throw new Error(msg);
    }

    assertOnlineForServerAction('sign in as administrator');
    setLoginInProgress(true);
    try {
      localStorage.setItem(AUTH_ROLE_KEY, 'admin');
      recordAuthenticatedSessionStart(null, getServerAdjustedNowMs());

      const serverStatusPromise = fetchServerSessionWindowStatus(3000);
      const authData = await signInAdminWithUsername(username, password);

      if (authData.session) {
        setSession(authData.session);
      }
      if (authData.user) {
        setUser(authData.user);
        const [serverStatus, authorized] = await Promise.all([
          serverStatusPromise,
          verifyAdmin(authData.user),
        ]);
        updateTrackedSessionFromLoginResponse(
          authData.session ?? null,
          serverStatus.serverNowUtcMs
        );
        if (!authorized) {
          clearTrackedSessionMetadata();
          throw new Error(
            'Access restricted: This account is not an authorized Repz administrator.'
          );
        }
      } else {
        const serverStatus = await serverStatusPromise;
        updateTrackedSessionFromLoginResponse(
          authData.session ?? null,
          serverStatus.serverNowUtcMs
        );
      }
    } catch (err: unknown) {
      localStorage.removeItem(AUTH_ROLE_KEY);
      clearTrackedSessionMetadata();
      setIsLoading(false);
      const msg = err instanceof Error ? err.message : 'Invalid admin username or password.';
      setAuthError(msg);
      throw err;
    } finally {
      setLoginInProgress(false);
    }
  };

  /**
   * Request password reset link for username or registered recovery email
   */
  const requestPasswordReset = async (usernameOrEmail: string) => {
    if (isSupabaseConfigured && supabase) {
      return await apiRequestPasswordReset(usernameOrEmail);
    } else {
      // Local preview mock
      return {
        success: true,
        maskedEmail: 're****@college.edu',
      };
    }
  };

  /**
   * Updates only the currently authenticated representative's own login password.
   */
  const changeOwnPassword = async (newPassword: string) => {
    if (!isAuthenticated || authRole === 'admin') {
      throw new Error('Unauthorized: Only an authenticated representative can update their password.');
    }
    await changeRepresentativePassword(newPassword);
  };

  const simulateRepLogin = async (usernameOrEmail: string) => {
    if (isSupabaseConfigured || import.meta.env.PROD) {
      throw new Error('Demo login simulation is disabled in production.');
    }
    setIsLoading(true);
    setAuthError(null);
    sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
    localStorage.setItem(LOCAL_SESSION_KEY, usernameOrEmail);
    recordAuthenticatedSessionStart(null);
    await verifyLocalRepresentative(usernameOrEmail);
  };

  /**
   * Synchronous route-level guard: expires immediately once the scheduled 1:20 PM IST cutoff passes.
   */
  const checkSessionExpiry = useCallback(() => {
    if (!isAuthenticated) return false;
    if (isPersistedSessionExpiredNow() || !isClientSessionValid(session)) {
      void expireSession(true);
      return false;
    }
    return true;
  }, [isAuthenticated, session, expireSession]);

  const signOut = async () => {
    setIsLoading(true);
    sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
    clearCachedClientSession();
    if (isSupabaseConfigured && supabase) {
      await signOutFromSupabase();
    }
    setSession(null);
    setUser(null);
    setAuthRole(null);
    setAdminProfile(null);
    setIsAuthenticated(false);
    setAuthError(null);
    setIsLoading(false);
  };

  const clearAuthError = () => {
    sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
    setAuthError(null);
  };

  const isRepAuthenticated = isAuthenticated && authRole !== 'admin';
  const isAdminAuthenticated = isAuthenticated && authRole === 'admin';

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isRepAuthenticated,
        isAdminAuthenticated,
        authRole,
        isLoading,
        activeRep,
        coRep,
        classProfile,
        adminProfile,
        user,
        authError,
        isConfigured: isSupabaseConfigured,
        loginWithUsername,
        loginAdminWithUsername,
        requestPasswordReset,
        changeOwnPassword,
        checkSessionExpiry,
        signOut,
        clearAuthError,
        simulateRepLogin,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
