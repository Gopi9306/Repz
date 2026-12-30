/**
 * Pure utilities for Admin Module -> View-Only Live Current Period Attendance.
 * Strictly strips student names, register numbers, roll numbers, and student IDs,
 * and enforces single-slot replacement so previous periods are never retained in Admin view.
 */

export const ADMIN_LIVE_ATTENDANCE_CHANNEL = 'repz-admin-live-attendance';
export const ADMIN_LIVE_ATTENDANCE_EVENT = 'period-attendance-live';

export interface AdminLiveAttendanceSummary {
  classId: string;
  classCode: string;
  date: string;
  dayOrderCode: string;
  periodNumber: number;
  timeRange: string;
  subjectCode: string;
  subjectName: string;
  room: string;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  markedByRepName: string;
  updatedAt: string;
}

function toSafeCount(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}

/**
 * Normalizes an incoming attendance payload into a strictly PII-free
 * current-period summary. Returns null when required period metadata is missing.
 */
export function sanitizeAdminLiveAttendanceSummary(
  raw: unknown
): AdminLiveAttendanceSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  const date = typeof record.date === 'string' ? record.date.trim() : '';
  const periodNumber = toSafeCount(record.periodNumber);
  if (!date || periodNumber <= 0) {
    return null;
  }

  const presentCount = toSafeCount(record.presentCount);
  const absentCount = toSafeCount(record.absentCount);
  const totalFromCounts = presentCount + absentCount;
  const rawTotal = toSafeCount(record.totalStudents);
  const totalStudents = rawTotal >= totalFromCounts ? rawTotal : totalFromCounts;

  return {
    classId: typeof record.classId === 'string' ? record.classId.trim() : '',
    classCode: typeof record.classCode === 'string' ? record.classCode.trim() : '',
    date,
    dayOrderCode: typeof record.dayOrderCode === 'string' ? record.dayOrderCode.trim() : '',
    periodNumber,
    timeRange: typeof record.timeRange === 'string' ? record.timeRange.trim() : '',
    subjectCode: typeof record.subjectCode === 'string' ? record.subjectCode.trim() : '',
    subjectName: typeof record.subjectName === 'string' ? record.subjectName.trim() : '',
    room: typeof record.room === 'string' ? record.room.trim() : '',
    totalStudents,
    presentCount,
    absentCount,
    markedByRepName:
      typeof record.markedByRepName === 'string' ? record.markedByRepName.trim() : '',
    updatedAt:
      typeof record.updatedAt === 'string' && record.updatedAt.trim()
        ? record.updatedAt.trim()
        : new Date().toISOString(),
  };
}

/**
 * Replaces the single active Admin live-attendance slot with the incoming period.
 * Automatically clears stale dates outside `activeIstDate` and never retains prior periods.
 */
export function replaceAdminLiveAttendance(
  incoming: unknown,
  activeIstDate: string
): AdminLiveAttendanceSummary | null {
  const sanitized = sanitizeAdminLiveAttendanceSummary(incoming);
  if (!sanitized || sanitized.date !== activeIstDate) {
    return null;
  }
  return sanitized;
}
