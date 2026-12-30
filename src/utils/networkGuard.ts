const SENSITIVE_DATA_PREFIXES = [
  'repz_students_cache_',
  'repz_custom_columns_',
  'repz_attendance_sessions_',
  'repz_reminders_',
  'repz_tt_',
  'repz_calendar_',
  'repz_tracker_',
];

/**
 * Returns true only when browser explicitly reports offline state.
 */
export function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/**
 * Prevents offline mutations from falsely succeeding locally when Supabase
 * is the live source of truth.
 */
export function assertOnlineForServerAction(actionLabel = 'save changes'): void {
  if (isBrowserOffline()) {
    throw new Error(
      `You are currently offline. Please reconnect to the internet to ${actionLabel}.`
    );
  }
}

/**
 * Removes sensitive student, attendance, reminder, timetable, and calendar
 * records from browser localStorage so shared device storage never retains PII.
 */
export function purgeSensitiveLocalDataCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(window.localStorage);
    for (const key of keys) {
      if (SENSITIVE_DATA_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access errors in restricted privacy contexts
  }
}
