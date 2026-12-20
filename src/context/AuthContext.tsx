import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { queryClient } from '../lib/queryClient';
import {
  fetchRepresentativeClassData,
  requestPasswordReset as apiRequestPasswordReset,
  signInWithUsername,
  signOutFromSupabase,
} from '../services/authService';
import { CLASS_PROFILE } from '../data/mockData';
import { ClassProfile, Representative } from '../types';

interface AuthContextValue {
  isAuthenticated: boolean;
  isLoading: boolean;
  activeRep: Representative;
  coRep: Representative;
  classProfile: ClassProfile;
  user: User | null;
  authError: string | null;
  isConfigured: boolean;
  loginWithUsername: (username: string, password: string, rememberMe?: boolean) => Promise<void>;
  requestPasswordReset: (usernameOrEmail: string) => Promise<{ success: boolean; maskedEmail: string }>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;
  // Fallback demo simulator for development/testing environments
  simulateRepLogin: (usernameOrEmail: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const LOCAL_SESSION_KEY = 'repz_local_session';
const REMEMBERED_USERNAME_KEY = 'repz_remembered_username';

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [_session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [activeRep, setActiveRep] = useState<Representative>(CLASS_PROFILE.representatives[0]);
  const [coRep, setCoRep] = useState<Representative>(CLASS_PROFILE.representatives[1]);
  const [classProfile, setClassProfile] = useState<ClassProfile>(CLASS_PROFILE);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const verifiedUserIdRef = useRef<string | null>(null);
  const verifyingPromiseRef = useRef<{ userId: string; promise: Promise<boolean> } | null>(null);

  // Initialize session & auth listener
  useEffect(() => {
    let isMounted = true;
    let unsubscribeAuth: (() => void) | null = null;

    async function initAuth() {
      // If Supabase is configured, use live Supabase Auth
      if (isSupabaseConfigured && supabase) {
        try {
          const { data: { session: initialSession } } = await supabase.auth.getSession();
          if (initialSession?.user) {
            if (isMounted) {
              setSession(initialSession);
              setUser(initialSession.user);
            }
            await verifyRepresentative(initialSession.user);
          } else {
            if (isMounted) {
              verifiedUserIdRef.current = null;
              setIsAuthenticated(false);
              setIsLoading(false);
            }
          }
        } catch (err: unknown) {
          console.error('Session retrieval error:', err);
          if (isMounted) {
            verifiedUserIdRef.current = null;
            setIsAuthenticated(false);
            setIsLoading(false);
          }
        }

        // Listen for live auth state changes (sign-in, token refresh, sign-out)
        const { data: authListener } = supabase.auth.onAuthStateChange(
          async (event, currentSession) => {
            if (!isMounted) return;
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
              await verifyRepresentative(currentSession.user);
            } else if (event === 'SIGNED_OUT') {
              verifiedUserIdRef.current = null;
              verifyingPromiseRef.current = null;
              queryClient.clear();
              setIsAuthenticated(false);
              setIsLoading(false);
            }
          }
        );

        unsubscribeAuth = () => {
          authListener.subscription.unsubscribe();
        };
        if (!isMounted) {
          unsubscribeAuth();
        }
      } else {
        // In preview/local mode when Supabase is not configured yet
        const savedRepIdentifier = localStorage.getItem(LOCAL_SESSION_KEY);
        if (savedRepIdentifier) {
          await verifyLocalRepresentative(savedRepIdentifier);
        } else {
          setIsAuthenticated(false);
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
  }, []);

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

    // Save or clear remembered username (passwords are NEVER stored in localStorage)
    if (rememberMe) {
      localStorage.setItem(REMEMBERED_USERNAME_KEY, username.trim());
    } else {
      localStorage.removeItem(REMEMBERED_USERNAME_KEY);
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const authData = await signInWithUsername(username, password);
        if (authData.session) {
          setSession(authData.session);
        }
        if (authData.user) {
          setUser(authData.user);
          // Immediately verify using the single nested query before returning to LoginPage
          const authorized = await verifyRepresentative(authData.user);
          if (!authorized) {
            throw new Error(
              'Access restricted: This account is not an authorized class representative for this college portal.'
            );
          }
        }
      } catch (err: unknown) {
        setIsLoading(false);
        const msg = err instanceof Error ? err.message : 'Invalid representative username or password.';
        setAuthError(msg);
        throw err;
      }
    } else {
      // Local preview fallback: validate password and username against mock representatives
      if (password.length < 4) {
        setIsLoading(false);
        const msg = 'Password must be at least 4 characters.';
        setAuthError(msg);
        throw new Error(msg);
      }

      localStorage.setItem(LOCAL_SESSION_KEY, username.trim());
      await verifyLocalRepresentative(username.trim());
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

  const simulateRepLogin = async (usernameOrEmail: string) => {
    setIsLoading(true);
    setAuthError(null);
    localStorage.setItem(LOCAL_SESSION_KEY, usernameOrEmail);
    await verifyLocalRepresentative(usernameOrEmail);
  };

  const signOut = async () => {
    setIsLoading(true);
    localStorage.removeItem(LOCAL_SESSION_KEY);
    // Clear cached domain records while preserving theme and remembered username
    Object.keys(localStorage).forEach((key) => {
      if (
        key.startsWith('repz_students_cache_') ||
        key.startsWith('repz_custom_columns_') ||
        key.startsWith('repz_attendance_sessions_') ||
        key.startsWith('repz_reminders_') ||
        key.startsWith('repz_tt_') ||
        key.startsWith('repz_calendar_')
      ) {
        localStorage.removeItem(key);
      }
    });
    if (isSupabaseConfigured && supabase) {
      await signOutFromSupabase();
    }
    verifiedUserIdRef.current = null;
    queryClient.clear();
    setSession(null);
    setUser(null);
    setIsAuthenticated(false);
    setAuthError(null);
    setIsLoading(false);
  };

  const clearAuthError = () => {
    setAuthError(null);
  };

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        isLoading,
        activeRep,
        coRep,
        classProfile,
        user,
        authError,
        isConfigured: isSupabaseConfigured,
        loginWithUsername,
        requestPasswordReset,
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
