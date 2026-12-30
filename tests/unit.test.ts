import test from 'node:test';
import assert from 'node:assert/strict';

// Setup minimal Web Storage global compatible with Object.keys(localStorage)
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  const target: Record<string, unknown> = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
  return new Proxy(target, {
    ownKeys: () => Array.from(store.keys()),
    getOwnPropertyDescriptor: (_t, prop) =>
      typeof prop === 'string' && store.has(prop)
        ? { enumerable: true, configurable: true, value: store.get(prop) }
        : undefined,
    get: (t, prop) => {
      if (prop in t) return t[prop as string];
      return typeof prop === 'string' && store.has(prop) ? store.get(prop) : undefined;
    },
  }) as unknown as Storage;
}

const localStorageMock = createMemoryStorage();
const sessionStorageMock = createMemoryStorage();
Object.defineProperty(globalThis, 'window', {
  value: {
    localStorage: localStorageMock,
    sessionStorage: sessionStorageMock,
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'localStorage', {
  value: localStorageMock,
  configurable: true,
});
Object.defineProperty(globalThis, 'sessionStorage', {
  value: sessionStorageMock,
  configurable: true,
});

import {
  clearAllPersistedAuthStorage,
  decodeJwtClaims,
  getNextDailyCutoffUtcMs,
  getRemainingSessionMs,
  isClientSessionValid,
  isPersistedSessionExpiredNow,
  isSupabaseAuthTokenKey,
  purgeExpiredPersistedSessionOnBoot,
  recordAuthenticatedSessionStart,
  SESSION_EXPIRES_AT_KEY,
  SESSION_EXPIRED_NOTICE_KEY,
  SESSION_STARTED_AT_KEY,
} from '../src/utils/sessionWindow';
import { validateStrongPassword } from '../src/utils/passwordValidation';
import {
  normalizeHostelOrDayScholar,
  validateStudentEmail,
  validateStudentPhone,
} from '../src/utils/studentValidation';
import {
  formatDateDisplayIST,
  getRetentionCutoffDateIST,
  isWithinRetentionWindow,
} from '../src/utils/retentionUtils';
import {
  assertOnlineForServerAction,
  purgeSensitiveLocalDataCaches,
} from '../src/utils/networkGuard';
import { parseStudentFile, sanitizeSpreadsheetRow } from '../src/utils/excelUtils';
import {
  isValidFourDigitPasscode,
  sanitizeFourDigitInput,
} from '../src/services/secretPasscodeService';
import {
  replaceAdminLiveAttendance,
  sanitizeAdminLiveAttendanceSummary,
} from '../src/utils/adminLiveAttendance';
import * as XLSX from 'xlsx';

test('sessionWindow: computes next 1:20 PM IST cutoff accurately before & after 1:20 PM IST', () => {
  // 2026-12-27 10:00:00 IST = 2026-12-27 04:30:00 UTC -> expires same day 13:20 IST (07:50 UTC)
  const beforeCutoff = Date.UTC(2026, 11, 27, 4, 30, 0);
  const expectedSameDay = Date.UTC(2026, 11, 27, 7, 50, 0);
  assert.equal(getNextDailyCutoffUtcMs(beforeCutoff), expectedSameDay);

  // 2026-12-27 13:20:00 IST = 2026-12-27 07:50:00 UTC -> expires next day 13:20 IST
  const atCutoff = Date.UTC(2026, 11, 27, 7, 50, 0);
  const expectedNextDay = Date.UTC(2026, 11, 28, 7, 50, 0);
  assert.equal(getNextDailyCutoffUtcMs(atCutoff), expectedNextDay);

  // 2026-12-31 23:59:00 IST = 2026-12-31 18:29:00 UTC -> expires 2027-01-01 13:20 IST
  const newYearsEveLate = Date.UTC(2026, 11, 31, 18, 29, 0);
  assert.equal(getNextDailyCutoffUtcMs(newYearsEveLate), Date.UTC(2027, 0, 1, 7, 50, 0));
});

test('sessionWindow: rejects tampered expiry timestamps and purges expired tokens on boot', () => {
  localStorage.clear();
  sessionStorage.clear();

  const loginTime = Date.UTC(2026, 11, 27, 4, 0, 0); // 09:30 AM IST
  recordAuthenticatedSessionStart(null, loginTime);
  assert.equal(isPersistedSessionExpiredNow(loginTime + 60_000), false);
  assert.ok(getRemainingSessionMs(loginTime + 60_000) > 0);

  // Tamper expiry timestamp (+1 day manually) -> must fail validation (0 remaining)
  localStorage.setItem(SESSION_EXPIRES_AT_KEY, String(Date.UTC(2026, 11, 29, 7, 50, 0)));
  assert.equal(getRemainingSessionMs(loginTime + 60_000), 0);
  assert.equal(isPersistedSessionExpiredNow(loginTime + 60_000), true);

  // Re-record clean session, simulate expired auth token on boot after 1:20 PM IST
  recordAuthenticatedSessionStart(null, loginTime);
  localStorage.setItem('sb-testproj-auth-token', JSON.stringify({ access_token: 'old.jwt.token' }));
  localStorage.setItem('repz_students_cache_cls1', JSON.stringify([{ name: 'Student PII' }]));

  const afterExpiry = Date.UTC(2026, 11, 27, 7, 51, 0); // 1:21 PM IST
  const boot = purgeExpiredPersistedSessionOnBoot(undefined, undefined, afterExpiry);
  assert.equal(boot.hadStoredSession, true);
  assert.equal(boot.hadExpiredSession, true);
  assert.equal(localStorage.getItem('sb-testproj-auth-token'), null);
  assert.equal(localStorage.getItem(SESSION_STARTED_AT_KEY), null);
  assert.equal(localStorage.getItem('repz_students_cache_cls1'), null);
  assert.equal(sessionStorage.getItem(SESSION_EXPIRED_NOTICE_KEY), '1');

  clearAllPersistedAuthStorage();
});

test('sessionWindow: validates JWT claims and Supabase auth storage key matching', () => {
  const payload = Buffer.from(JSON.stringify({ session_id: 'sess-123', iat: 1700000000 })).toString('base64url');
  const fakeJwt = `hdr.${payload}.sig`;
  const claims = decodeJwtClaims(fakeJwt);
  assert.equal(claims.sessionId, 'sess-123');
  assert.equal(claims.iatMs, 1700000000 * 1000);

  assert.equal(isSupabaseAuthTokenKey('sb-abcde-auth-token'), true);
  assert.equal(isSupabaseAuthTokenKey('repz_theme'), false);

  localStorage.clear();
  const loginTime = Date.UTC(2026, 11, 27, 4, 0, 0);
  recordAuthenticatedSessionStart({ access_token: fakeJwt } as never, loginTime);
  assert.equal(isClientSessionValid({ access_token: fakeJwt } as never, loginTime + 1000), true);
});

test('passwordValidation: enforces complexity, length, disallowed identifiers, and match', () => {
  assert.match(validateStrongPassword('', '')!, /required/i);
  assert.match(validateStrongPassword('     ', '     ')!, /blank/i);
  assert.match(validateStrongPassword('abc', 'abc')!, /at least 6/i);
  assert.match(validateStrongPassword('a'.repeat(73), 'a'.repeat(73))!, /72/);
  assert.match(validateStrongPassword('aaaaaa', 'aaaaaa')!, /repeating/i);
  assert.match(validateStrongPassword('123456', '123456')!, /common/i);
  assert.match(validateStrongPassword('admin123', 'admin123')!, /common/i);
  assert.match(validateStrongPassword('gopi.rep', 'gopi.rep', ['gopi.rep'])!, /username or email/i);
  assert.match(validateStrongPassword('Strong#2026', 'Mismatch#2026')!, /do not match/i);
  assert.equal(validateStrongPassword('Strong#2026', 'Strong#2026', ['gopi.rep']), null);
});

test('studentValidation: validates email, phone, and Hostel/Day Scholar normalization', () => {
  assert.equal(validateStudentEmail(''), null);
  assert.equal(validateStudentEmail('student@college.edu'), null);
  assert.match(validateStudentEmail('invalid-email')!, /valid email/i);

  assert.equal(validateStudentPhone(''), null);
  assert.equal(validateStudentPhone('+91 98450 11204'), null);
  assert.match(validateStudentPhone('12345')!, /10 to 15 digits/i);
  assert.match(validateStudentPhone('98450abc12')!, /only digits/i);

  assert.equal(normalizeHostelOrDayScholar('h'), 'Hostel');
  assert.equal(normalizeHostelOrDayScholar('dayscholar'), 'Day Scholar');
  assert.equal(normalizeHostelOrDayScholar('DS'), 'Day Scholar');
});

test('secretPasscodeService helpers: sanitize non-digits and validate exact 4 digits', () => {
  assert.equal(sanitizeFourDigitInput('12a3b45'), '1234');
  assert.equal(isValidFourDigitPasscode('0492'), true);
  assert.equal(isValidFourDigitPasscode('123'), false);
  assert.equal(isValidFourDigitPasscode('12a4'), false);
});

test('retentionUtils: computes 7-day IST retention window and formatting accurately', () => {
  const cutoff = getRetentionCutoffDateIST(7);
  assert.match(cutoff, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(isWithinRetentionWindow(cutoff, 7), true);
  assert.equal(isWithinRetentionWindow('2020-01-01', 7), false);
  assert.match(formatDateDisplayIST('2026-12-27'), /Dec 27, 2026/);
});

test('networkGuard: purges sensitive PII caches while keeping non-PII theme & sidebar prefs', () => {
  localStorage.clear();
  localStorage.setItem('repz_students_cache_c1', '[]');
  localStorage.setItem('repz_attendance_sessions_c1', '[]');
  localStorage.setItem('repz_reminders_c1', '[]');
  localStorage.setItem('repz_tt_semesters_c1', '[]');
  localStorage.setItem('repz_calendar_list_c1', '[]');
  localStorage.setItem('repz_theme', 'dark');
  localStorage.setItem('repz-sidebar-collapsed', 'true');

  purgeSensitiveLocalDataCaches();
  assert.equal(localStorage.getItem('repz_students_cache_c1'), null);
  assert.equal(localStorage.getItem('repz_attendance_sessions_c1'), null);
  assert.equal(localStorage.getItem('repz_reminders_c1'), null);
  assert.equal(localStorage.getItem('repz_tt_semesters_c1'), null);
  assert.equal(localStorage.getItem('repz_calendar_list_c1'), null);
  assert.equal(localStorage.getItem('repz_theme'), 'dark');
  assert.equal(localStorage.getItem('repz-sidebar-collapsed'), 'true');

  const origNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: false },
    configurable: true,
  });
  assert.throws(() => assertOnlineForServerAction('save attendance'), /offline/i);
  if (origNav) {
    Object.defineProperty(globalThis, 'navigator', origNav);
  }
});

test('excelUtils: strips prototype pollution keys and validates duplicate/invalid student imports', async () => {
  const polluted = JSON.parse('{"__proto__":{"polluted":true},"Register Number":"REG01","Student Name":"Alice"}');
  const sanitized = sanitizeSpreadsheetRow(polluted);
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(sanitized, '__proto__'), false);
  assert.equal(sanitized['Register Number'], 'REG01');

  const ws = XLSX.utils.json_to_sheet([
    {
      'Register Number': '26MCA001',
      'Student Name': 'Valid Student',
      'Roll Number': '01',
      Email: 'valid@college.edu',
      Phone: '9876543210',
      UMIS: '1001',
      EMIS: '2001',
      'Hostel / Day Scholar': 'DS',
    },
    {
      'Register Number': '26MCA001',
      'Student Name': 'Duplicate In File',
      Email: 'dup@college.edu',
      Phone: '9876543211',
    },
    {
      'Register Number': '26MCA099',
      'Student Name': 'Already Existing',
      Email: 'exists@college.edu',
      Phone: '9876543212',
    },
    {
      'Register Number': '26MCA003',
      'Student Name': 'Bad Email',
      Email: 'not-an-email',
      Phone: '9876543213',
    },
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Roster');
  const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  const file = new File([buffer], 'roster.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const parsed = await parseStudentFile(file, new Set(['26MCA099']));
  assert.equal(parsed.validRows.length, 1);
  assert.equal(parsed.validRows[0].hostelOrDayScholar, 'Day Scholar');
  assert.equal(parsed.invalidRows.length, 3);

  const badExt = new File([buffer], 'payload.exe', { type: 'application/octet-stream' });
  await assert.rejects(() => parseStudentFile(badExt, new Set()), /Unsupported file format/i);
});

test('adminLiveAttendance: strips student names/register numbers & replaces prior period only', () => {
  const pollutedPayload = {
    classId: 'cls-1',
    classCode: 'I MCA',
    date: '2026-12-30',
    dayOrderCode: 'A',
    periodNumber: 2,
    timeRange: '9:25 AM – 10:20 AM',
    subjectCode: '25PCA2CC01',
    subjectName: 'Database Management Systems',
    room: 'LH-302',
    totalStudents: 62,
    presentCount: 59,
    absentCount: 3,
    markedByRepName: 'Gopinath R',
    updatedAt: '2026-12-30T04:10:00.000Z',
    // Sensitive fields that MUST be stripped:
    studentName: 'Arun Kumar',
    registerNumber: '26MCA001',
    rollNumber: '01',
    absentRegisterNumbers: ['26MCA001', '26MCA002'],
    absentStudentIds: ['stu-1', 'stu-2'],
    studentStatuses: { 'stu-1': 'absent' },
    entries: [{ status: 'absent', student: { name: 'Arun Kumar' } }],
  };

  const sanitized = sanitizeAdminLiveAttendanceSummary(pollutedPayload);
  assert.ok(sanitized);
  assert.equal(sanitized.periodNumber, 2);
  assert.equal(sanitized.presentCount, 59);
  assert.equal(sanitized.absentCount, 3);
  assert.equal(sanitized.totalStudents, 62);
  assert.equal('studentName' in sanitized, false);
  assert.equal('registerNumber' in sanitized, false);
  assert.equal('rollNumber' in sanitized, false);
  assert.equal('absentRegisterNumbers' in sanitized, false);
  assert.equal('absentStudentIds' in sanitized, false);
  assert.equal('studentStatuses' in sanitized, false);
  assert.equal('entries' in sanitized, false);

  // Replacing with Period 3 for active IST date discards Period 2 cleanly
  const period3 = replaceAdminLiveAttendance(
    {
      ...pollutedPayload,
      periodNumber: 3,
      presentCount: 60,
      absentCount: 2,
    },
    '2026-12-30'
  );
  assert.ok(period3);
  assert.equal(period3.periodNumber, 3);
  assert.equal(period3.presentCount, 60);
  assert.equal(period3.absentCount, 2);

  // Rejects submissions from a different date
  assert.equal(replaceAdminLiveAttendance(pollutedPayload, '2026-12-31'), null);
  assert.equal(sanitizeAdminLiveAttendanceSummary({ date: '2026-12-30', periodNumber: 0 }), null);
});
