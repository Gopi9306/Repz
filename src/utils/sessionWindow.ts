import type { Session } from '@supabase/supabase-js';

// Asia/Kolkata (IST) is fixed at UTC+05:30 with no Daylight Saving Time
export const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
export const IST_CUTOFF_HOUR = 13;
export const IST_CUTOFF_MINUTE = 20;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.';

export const SESSION_STARTED_AT_KEY = 'repz_session_started_at';
export const SESSION_EXPIRES_AT_KEY = 'repz_session_expires_at';
export const SESSION_ID_KEY = 'repz_session_id';
export const SESSION_EXPIRED_NOTICE_KEY = 'repz_session_expired_notice';
export const SESSION_EXPIRED_BROADCAST_KEY = 'repz_session_expired_broadcast';

export interface ServerSessionStatus {
  serverNowUtcMs: number;
  clockOffsetMs: number;
  sessionCreatedAtUtcMs: number | null;
  sessionExpiresAtUtcMs: number | null;
  sessionValid: boolean;
  available: boolean;
}

let cachedServerClockOffsetMs = 0;
let loginInProgressFlag = false;

export function setLoginInProgress(active: boolean): void {
  loginInProgressFlag = active;
}

export function isLoginInProgress(): boolean {
  return loginInProgressFlag;
}

export function setServerClockOffsetMs(offsetMs: number): void {
  if (Number.isFinite(offsetMs)) {
    cachedServerClockOffsetMs = offsetMs;
  }
}

export function getServerClockOffsetMs(): number {
  return cachedServerClockOffsetMs;
}

export function getServerAdjustedNowMs(): number {
  return Date.now() + cachedServerClockOffsetMs;
}

/**
 * Computes the next 1:20 PM Asia/Kolkata (IST) timestamp (in UTC epoch ms)
 * strictly after `loginUtcMs`.
 * - Login before 1:20:00 PM IST -> expires at that same IST day's 1:20:00 PM IST.
 * - Login at or after 1:20:00 PM IST -> expires at the next IST day's 1:20:00 PM IST.
 */
export function getNextDailyCutoffUtcMs(loginUtcMs: number): number {
  const istWall = new Date(loginUtcMs + IST_OFFSET_MS);
  const year = istWall.getUTCFullYear();
  const month = istWall.getUTCMonth();
  const day = istWall.getUTCDate();

  const sameDayCutoffUtcMs =
    Date.UTC(year, month, day, IST_CUTOFF_HOUR, IST_CUTOFF_MINUTE, 0, 0) - IST_OFFSET_MS;

  if (loginUtcMs < sameDayCutoffUtcMs) {
    return sameDayCutoffUtcMs;
  }

  return sameDayCutoffUtcMs + ONE_DAY_MS;
}

export function decodeJwtClaims(accessToken?: string): { sessionId?: string; iatMs?: number } {
  if (!accessToken) return {};
  try {
    const parts = accessToken.split('.');
    if (parts.length < 2) return {};
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { session_id?: string; iat?: number };
    return {
      sessionId: typeof json.session_id === 'string' ? json.session_id : undefined,
      iatMs: typeof json.iat === 'number' ? json.iat * 1000 : undefined,
    };
  } catch {
    return {};
  }
}

export function isSupabaseAuthTokenKey(key: string): boolean {
  return (
    (key.startsWith('sb-') && (key.includes('-auth-token') || key.includes('-code-verifier'))) ||
    key === 'supabase.auth.token'
  );
}

/**
 * Records the login timestamp and its next 1:20 PM IST expiry timestamp
 * ONLY upon fresh successful login.
 * Never call this on refresh, route navigation, new tabs, or token refresh.
 */
export function recordAuthenticatedSessionStart(
  session: Session | null,
  startedAtMs: number = getServerAdjustedNowMs()
): void {
  if (typeof window === 'undefined') return;
  const expiresAtMs = getNextDailyCutoffUtcMs(startedAtMs);
  const { sessionId } = decodeJwtClaims(session?.access_token);

  localStorage.setItem(SESSION_STARTED_AT_KEY, String(startedAtMs));
  localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(expiresAtMs));
  if (sessionId) {
    localStorage.setItem(SESSION_ID_KEY, sessionId);
  } else {
    localStorage.removeItem(SESSION_ID_KEY);
  }
  sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
}

/**
 * Synchronizes tracked start/expiry timestamps with authoritative server timestamps
 * for an already-valid active session without extending an expired local session.
 */
export function syncSessionTimestampsFromServer(
  sessionCreatedAtUtcMs: number | null,
  sessionExpiresAtUtcMs: number | null,
  nowUtcMs: number = getServerAdjustedNowMs()
): void {
  if (typeof window === 'undefined') return;
  if (
    sessionCreatedAtUtcMs === null ||
    sessionExpiresAtUtcMs === null ||
    !Number.isFinite(sessionCreatedAtUtcMs) ||
    !Number.isFinite(sessionExpiresAtUtcMs)
  ) {
    return;
  }

  // Only align if the session is currently valid on both client and server
  if (nowUtcMs >= sessionExpiresAtUtcMs || isPersistedSessionExpiredNow(nowUtcMs)) {
    return;
  }

  const expectedExpiry = getNextDailyCutoffUtcMs(sessionCreatedAtUtcMs);
  if (Math.abs(expectedExpiry - sessionExpiresAtUtcMs) > 1000) {
    return;
  }

  localStorage.setItem(SESSION_STARTED_AT_KEY, String(sessionCreatedAtUtcMs));
  localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(sessionExpiresAtUtcMs));
}

/**
 * Updates tracked Supabase session metadata immediately after signInWithPassword completes,
 * using the minted JWT timestamp if available to avoid 1:20:00.000 boundary drift.
 */
export function updateTrackedSessionFromLoginResponse(
  session: Session | null,
  fallbackStartMs: number
): void {
  if (typeof window === 'undefined') return;
  const { sessionId, iatMs } = decodeJwtClaims(session?.access_token);
  const effectiveStartMs =
    typeof iatMs === 'number' && Number.isFinite(iatMs) && Math.abs(iatMs - fallbackStartMs) < 120_000
      ? iatMs
      : fallbackStartMs;

  const expiresAtMs = getNextDailyCutoffUtcMs(effectiveStartMs);
  localStorage.setItem(SESSION_STARTED_AT_KEY, String(effectiveStartMs));
  localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(expiresAtMs));
  if (sessionId) {
    localStorage.setItem(SESSION_ID_KEY, sessionId);
  }
}

export function clearTrackedSessionMetadata(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(SESSION_STARTED_AT_KEY);
  localStorage.removeItem(SESSION_EXPIRES_AT_KEY);
  localStorage.removeItem(SESSION_ID_KEY);
}

/**
 * Synchronously removes all persisted Supabase access/refresh tokens and Repz
 * session/domain caches from browser storage (Chrome, Edge, Mobile, PWA).
 */
export function clearAllPersistedAuthStorage(): boolean {
  if (typeof window === 'undefined') return false;

  let removedAuthArtifact = false;

  const localKeys = Object.keys(localStorage);
  for (const key of localKeys) {
    if (
      isSupabaseAuthTokenKey(key) ||
      key === 'repz_local_session' ||
      key === 'repz_auth_role' ||
      key === SESSION_STARTED_AT_KEY ||
      key === SESSION_EXPIRES_AT_KEY ||
      key === SESSION_ID_KEY
    ) {
      if (isSupabaseAuthTokenKey(key) || key === 'repz_local_session') {
        removedAuthArtifact = true;
      }
      localStorage.removeItem(key);
    } else if (
      key.startsWith('repz_students_cache_') ||
      key.startsWith('repz_custom_columns_') ||
      key.startsWith('repz_attendance_sessions_') ||
      key.startsWith('repz_reminders_') ||
      key.startsWith('repz_tt_') ||
      key.startsWith('repz_calendar_')
    ) {
      localStorage.removeItem(key);
    }
  }

  const sessionKeys = Object.keys(sessionStorage);
  for (const key of sessionKeys) {
    if (isSupabaseAuthTokenKey(key)) {
      removedAuthArtifact = true;
      sessionStorage.removeItem(key);
    }
  }

  return removedAuthArtifact;
}

function readStoredSupabaseAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith('sb-') || !key.endsWith('-auth-token')) continue;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as {
        access_token?: string;
        currentSession?: { access_token?: string };
      };
      const token = parsed?.access_token || parsed?.currentSession?.access_token;
      if (typeof token === 'string' && token.length > 0) {
        return token;
      }
    } catch {
      // ignore malformed stored payload
    }
  }
  return null;
}

function hasPersistedAuthSessionInStorage(): boolean {
  if (typeof window === 'undefined') return false;
  if (localStorage.getItem('repz_local_session')) return true;
  return Object.keys(localStorage).some(
    (key) => key.startsWith('sb-') && key.endsWith('-auth-token') && Boolean(localStorage.getItem(key))
  );
}

/**
 * Returns remaining milliseconds until the session's scheduled 1:20 PM IST expiry
 * (0 if missing, tampered, or already past its scheduled 1:20 PM IST cutoff).
 */
export function getRemainingSessionMs(nowUtcMs: number = getServerAdjustedNowMs()): number {
  if (typeof window === 'undefined') return 0;

  const startedRaw = localStorage.getItem(SESSION_STARTED_AT_KEY);
  const expiresRaw = localStorage.getItem(SESSION_EXPIRES_AT_KEY);
  const startedAtMs = startedRaw ? Number(startedRaw) : NaN;
  const expiresAtMs = expiresRaw ? Number(expiresRaw) : NaN;

  if (!Number.isFinite(startedAtMs) || !Number.isFinite(expiresAtMs)) {
    return 0;
  }

  // Reject any tampered or legacy expiry timestamp that does not match the next 1:20 PM IST cutoff
  if (expiresAtMs !== getNextDailyCutoffUtcMs(startedAtMs)) {
    return 0;
  }

  return Math.max(0, expiresAtMs - nowUtcMs);
}

/**
 * Checks synchronously whether the persisted session is expired, missing, or tampered.
 */
export function isPersistedSessionExpiredNow(
  nowUtcMs: number = getServerAdjustedNowMs()
): boolean {
  return getRemainingSessionMs(nowUtcMs) <= 0;
}

/**
 * Runs synchronously at application boot BEFORE Supabase Auth restores or refreshes tokens.
 * Clears expired access/refresh tokens immediately and fires best-effort server revocation
 * without ever calling refresh_token.
 */
export function purgeExpiredPersistedSessionOnBoot(
  supabaseUrl?: string,
  supabaseAnonKey?: string,
  nowUtcMs: number = getServerAdjustedNowMs()
): { hadStoredSession: boolean; hadExpiredSession: boolean } {
  if (typeof window === 'undefined') {
    return { hadStoredSession: false, hadExpiredSession: false };
  }

  const hadStoredSession = hasPersistedAuthSessionInStorage();
  if (!hadStoredSession) {
    clearTrackedSessionMetadata();
    return { hadStoredSession: false, hadExpiredSession: false };
  }

  if (!isPersistedSessionExpiredNow(nowUtcMs)) {
    return { hadStoredSession: true, hadExpiredSession: false };
  }

  // Capture existing access token before deleting storage so we can revoke server-side cleanly
  const accessToken = readStoredSupabaseAccessToken();
  if (accessToken && supabaseUrl && supabaseAnonKey && typeof fetch === 'function') {
    try {
      void fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/logout?scope=global`, {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      }).catch(() => {
        // Ignore offline errors; local tokens are removed synchronously below
      });
    } catch {
      // ignore fetch construction errors
    }
  }

  clearAllPersistedAuthStorage();
  sessionStorage.setItem(SESSION_EXPIRED_NOTICE_KEY, '1');

  return { hadStoredSession: true, hadExpiredSession: true };
}

/**
 * Validates whether the active client session is still valid (before its scheduled 1:20 PM IST expiry).
 */
export function isClientSessionValid(
  session: Session | null,
  nowUtcMs: number = getServerAdjustedNowMs()
): boolean {
  if (isPersistedSessionExpiredNow(nowUtcMs)) {
    return false;
  }

  if (typeof window !== 'undefined' && session?.access_token) {
    const storedSessionId = localStorage.getItem(SESSION_ID_KEY);
    const { sessionId } = decodeJwtClaims(session.access_token);
    if (storedSessionId && sessionId && storedSessionId !== sessionId) {
      return false;
    }
  }

  return true;
}
