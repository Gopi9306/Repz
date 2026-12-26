export const HOSTEL_DAY_SCHOLAR_OPTIONS = ['Hostel', 'Day Scholar'] as const;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_ALLOWED_CHARS_REGEX = /^[+\d\s()-]+$/;

/**
 * Validates an optional student email address. Returns error message or null when valid.
 */
export function validateStudentEmail(email?: string): string | null {
  const trimmed = (email || '').trim();
  if (!trimmed) return null;
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Please enter a valid email address (e.g. student@college.edu).';
  }
  return null;
}

/**
 * Validates an optional student phone number (10 to 15 digits). Returns error message or null when valid.
 */
export function validateStudentPhone(phone?: string): string | null {
  const trimmed = (phone || '').trim();
  if (!trimmed) return null;
  if (!PHONE_ALLOWED_CHARS_REGEX.test(trimmed)) {
    return 'Phone number may contain only digits, +, spaces, parentheses, and hyphens.';
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return 'Please enter a valid phone number (10 to 15 digits).';
  }
  return null;
}

/**
 * Normalizes Hostel / Day Scholar labels cleanly while preserving other existing text if present.
 */
export function normalizeHostelOrDayScholar(value?: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (lower === 'hostel' || lower === 'hosteler' || lower === 'hostelite' || lower === 'h') {
    return 'Hostel';
  }
  if (
    lower === 'day scholar' ||
    lower === 'dayscholar' ||
    lower === 'day-scholar' ||
    lower === 'day_scholar' ||
    lower === 'ds' ||
    lower === 'day'
  ) {
    return 'Day Scholar';
  }
  return trimmed;
}
