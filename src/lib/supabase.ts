import { createClient } from '@supabase/supabase-js';
import {
  isLoginInProgress,
  isPersistedSessionExpiredNow,
  isSupabaseAuthTokenKey,
  purgeExpiredPersistedSessionOnBoot,
} from '../utils/sessionWindow';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const supabaseAnonKey = (
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)
)?.trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-id') &&
    !supabaseAnonKey.includes('your-anon-key') &&
    !supabaseAnonKey.includes('your-supabase-anon-key')
);

// Purge any expired persisted session BEFORE createClient() initializes GoTrueClient,
// preventing automatic refresh-token restoration after the 1:20 PM IST expiry or browser restarts.
if (isSupabaseConfigured && typeof window !== 'undefined') {
  purgeExpiredPersistedSessionOnBoot(supabaseUrl, supabaseAnonKey);
}

const guardedAuthStorage =
  typeof window !== 'undefined'
    ? {
        getItem(key: string): string | null {
          if (isSupabaseAuthTokenKey(key) && isPersistedSessionExpiredNow()) {
            purgeExpiredPersistedSessionOnBoot(supabaseUrl, supabaseAnonKey);
            return null;
          }
          return window.localStorage.getItem(key);
        },
        setItem(key: string, value: string): void {
          if (isSupabaseAuthTokenKey(key) && !isLoginInProgress() && isPersistedSessionExpiredNow()) {
            return;
          }
          window.localStorage.setItem(key, value);
        },
        removeItem(key: string): void {
          window.localStorage.removeItem(key);
        },
      }
    : undefined;

/**
 * Supabase client instance with guarded session persistence enforcing the daily 1:20 PM IST expiry.
 */
export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
        storage: guardedAuthStorage,
      },
    })
  : null;
