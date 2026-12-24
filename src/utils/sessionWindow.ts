import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

// Fixed Asia/Kolkata (IST = UTC+05:30, no DST)
const IST_OFFSET_MS = 330 * 60 * 1000;

export const SESSION_START_LABEL = '8:30 AM';
export const SESSION_END_LABEL = '1:20 PM';
export const SESSION_TIMEZONE_LABEL = 'IST';
export const SESSION_WINDOW_LABEL = '8:30 AM – 1:20 PM IST';

export const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please log in again.';
export const OUTSIDE_SESSION_LOGIN_MESSAGE =
  'Login is currently unavailable. Please try logging in again later.';

export const SESSION_STARTED_AT_KEY = 'repz_session_started_at';
export const SESSION_ID_KEY = 'repz_session_id';
export const SESSION_EXPIRED_NOTICE_KEY = 'repz_session_expired_notice';
export const SESSION_EXPIRED_BROADCAST_KEY = 'repz_session_expired_broadcast';

export interface SessionWindowBounds {
  istDate: string;
  windowStartUtcMs: number;
  windowEndUtcMs: number;
  inWindow: boolean;
  msUntilExpiry: number;
  msUntilStart: number;
}

export interface ServerSessionWindowStatus {
  serverNowUtcMs: number;
  clockOffsetMs: number;
  inWindow: boolean;
  windowStartUtcMs: number;
  windowEndUtcMs: number;
  sessionValid: boolean;
  available: boolean;
}

let cachedServerClockOffsetMs = 0;

export function getServerAdjustedNowMs(): number {
  return Date.now() + cachedServerClockOffsetMs;
}

export function getISTSessionWindowBounds(nowUtcMs: number = getServerAdjustedNowMs()): SessionWindowBounds {
  const istShifted = new Date(nowUtcMs + IST_OFFSET_MS);
  const year = istShifted.getUTCFullYear();
  const month = istShifted.getUTCMonth();
  const day = istShifted.getUTCDate();

  const istDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const windowStartUtcMs = Date.UTC(year, month, day, 8, 30, 0, 0) - IST_OFFSET_MS;
  const windowEndUtcMs = Date.UTC(year, month, day, 13, 20, 0, 0) - IST_OFFSET_MS;

  const inWindow = nowUtcMs >= windowStartUtcMs && nowUtcMs < windowEndUtcMs;
  const msUntilExpiry = Math.max(0, windowEndUtcMs - nowUtcMs);

  let msUntilStart = 0;
  if (nowUtcMs < windowStartUtcMs) {
    msUntilStart = windowStartUtcMs - nowUtcMs;
  } else if (nowUtcMs >= windowEndUtcMs) {
    const nextStartUtcMs = Date.UTC(year, month, day + 1, 8, 30, 0, 0) - IST_OFFSET_MS;
    msUntilStart = nextStartUtcMs - nowUtcMs;
  }

  return {
    istDate,
    windowStartUtcMs,
    windowEndUtcMs,
    inWindow,
    msUntilExpiry,
    msUntilStart,
  };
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

export function recordAuthenticatedSessionStart(
  session: Session | null,
  fallbackNowMs: number = getServerAdjustedNowMs()
): void {
  const { sessionId } = decodeJwtClaims(session?.access_token);
  localStorage.setItem(SESSION_STARTED_AT_KEY, String(fallbackNowMs));
  if (sessionId) {
    localStorage.setItem(SESSION_ID_KEY, sessionId);
  } else {
    localStorage.removeItem(SESSION_ID_KEY);
  }
  sessionStorage.removeItem(SESSION_EXPIRED_NOTICE_KEY);
}

export function clearTrackedSessionMetadata(): void {
  localStorage.removeItem(SESSION_STARTED_AT_KEY);
  localStorage.removeItem(SESSION_ID_KEY);
}

export function getTrackedSessionStartMs(session: Session | null): number | null {
  const storedRaw = localStorage.getItem(SESSION_STARTED_AT_KEY);
  const storedMs = storedRaw ? Number(storedRaw) : NaN;
  const { sessionId, iatMs } = decodeJwtClaims(session?.access_token);
  const storedSessionId = localStorage.getItem(SESSION_ID_KEY);

  // If JWT session_id matches what we tracked, trust our original sign-in timestamp
  if (Number.isFinite(storedMs) && (!sessionId || !storedSessionId || sessionId === storedSessionId)) {
    return storedMs;
  }

  // Fallback for fresh tabs when localStorage only has JWT iat
  if (Number.isFinite(storedMs)) {
    return storedMs;
  }
  if (typeof iatMs === 'number' && Number.isFinite(iatMs)) {
    return iatMs;
  }
  return null;
}

/**
 * Validates whether a session is currently within the 8:30 AM – 1:20 PM IST window
 * AND was started during today's permitted window (preventing carry-over of old sessions).
 */
export function isClientSessionValid(
  session: Session | null,
  nowUtcMs: number = getServerAdjustedNowMs()
): boolean {
  const bounds = getISTSessionWindowBounds(nowUtcMs);
  if (!bounds.inWindow) {
    return false;
  }

  const startedAtMs = getTrackedSessionStartMs(session);
  if (startedAtMs === null) {
    return false;
  }

  return startedAtMs >= bounds.windowStartUtcMs && startedAtMs < bounds.windowEndUtcMs;
}

/**
 * Queries the Supabase backend for authoritative Asia/Kolkata server time and
 * server-side session validity (`auth.sessions.created_at` & IST clock).
 */
export async function fetchServerSessionWindowStatus(
  timeoutMs = 4500
): Promise<ServerSessionWindowStatus> {
  const fallbackNow = getServerAdjustedNowMs();
  const fallbackBounds = getISTSessionWindowBounds(fallbackNow);

  if (!isSupabaseConfigured || !supabase) {
    return {
      serverNowUtcMs: fallbackNow,
      clockOffsetMs: cachedServerClockOffsetMs,
      inWindow: fallbackBounds.inWindow,
      windowStartUtcMs: fallbackBounds.windowStartUtcMs,
      windowEndUtcMs: fallbackBounds.windowEndUtcMs,
      sessionValid: fallbackBounds.inWindow,
      available: false,
    };
  }

  try {
    const rpcPromise = supabase.rpc('get_session_window_status');
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Session window check timed out')), timeoutMs)
    );

    const { data, error } = await Promise.race([rpcPromise, timeoutPromise]);

    if (error || !data) {
      return {
        serverNowUtcMs: fallbackNow,
        clockOffsetMs: cachedServerClockOffsetMs,
        inWindow: fallbackBounds.inWindow,
        windowStartUtcMs: fallbackBounds.windowStartUtcMs,
        windowEndUtcMs: fallbackBounds.windowEndUtcMs,
        sessionValid: fallbackBounds.inWindow,
        available: false,
      };
    }

    const payload = data as {
      serverNowUtc: string;
      inWindow: boolean;
      windowStartUtc: string;
      windowEndUtc: string;
      sessionValid: boolean;
    };

    const serverNowUtcMs = Date.parse(payload.serverNowUtc);
    const windowStartUtcMs = Date.parse(payload.windowStartUtc);
    const windowEndUtcMs = Date.parse(payload.windowEndUtc);

    if (Number.isFinite(serverNowUtcMs)) {
      cachedServerClockOffsetMs = serverNowUtcMs - Date.now();
    }

    return {
      serverNowUtcMs: Number.isFinite(serverNowUtcMs) ? serverNowUtcMs : fallbackNow,
      clockOffsetMs: cachedServerClockOffsetMs,
      inWindow: Boolean(payload.inWindow),
      windowStartUtcMs: Number.isFinite(windowStartUtcMs)
        ? windowStartUtcMs
        : fallbackBounds.windowStartUtcMs,
      windowEndUtcMs: Number.isFinite(windowEndUtcMs)
        ? windowEndUtcMs
        : fallbackBounds.windowEndUtcMs,
      sessionValid: Boolean(payload.sessionValid),
      available: true,
    };
  } catch {
    return {
      serverNowUtcMs: fallbackNow,
      clockOffsetMs: cachedServerClockOffsetMs,
      inWindow: fallbackBounds.inWindow,
      windowStartUtcMs: fallbackBounds.windowStartUtcMs,
      windowEndUtcMs: fallbackBounds.windowEndUtcMs,
      sessionValid: fallbackBounds.inWindow,
      available: false,
    };
  }
}
