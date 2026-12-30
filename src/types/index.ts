export type RepSlot = 'Primary Rep' | 'Co-Rep';

export interface Representative {
  id: string;
  username?: string;
  fullName: string;
  rollNumber: string;
  email: string;
  phone: string;
  slot: RepSlot;
  avatarInitials: string;
  avatarUrl?: string;
  lastActive: string;
  isOnline: boolean;
  authUserId?: string;
}

export interface AdminProfile {
  id: string;
  username: string;
  fullName: string;
  email: string;
  authUserId?: string;
}

export interface ClassProfile {
  id: string;
  classCode: string;
  department: string;
  semester: string;
  section: string;
  academicYear: string;
  totalStudents: number;
  classJoinCode: string;
  representatives: [Representative, Representative];
}

export type AttendanceStatus = 'present' | 'absent';

/**
 * Customizable additional column definition
 */
export interface CustomColumn {
  id: string;
  name: string;
  key: string;
  dataType: 'text' | 'number' | 'select' | 'boolean';
  options?: string[];
}

/**
 * Core student record representation
 */
export interface Student {
  id: string;
  classId?: string;
  registerNumber: string;
  name: string;
  rollNumber?: string;
  email?: string;
  phone?: string;
  umis?: string;
  emis?: string;
  hostelOrDayScholar?: string;
  attendancePercentage?: number;
  classesAttended?: number;
  totalClasses?: number;
  recentStreak?: AttendanceStatus[];
  notes?: string;
  extraData?: Record<string, string | number | boolean | null>;
}

export type DayOfWeek = 'Monday' | 'Tuesday' | 'Wednesday' | 'Thursday' | 'Friday' | 'Saturday';

// ==============================================================================
// SEMESTER & DAY ORDER TIMETABLE DOMAIN MODELS
// ==============================================================================

export interface Semester {
  id: string;
  classId: string;
  name: string;
  academicYear: string;
  startDate: string;
  endDate: string;
  totalPeriodsPerDay: number;
  isActive: boolean;
  sourceFileName?: string;
  sourceFileType?: string;
  sourceFileSize?: number;
  sourceFileUrl?: string;
  sourceStoragePath?: string;
  uploadedAt?: string;
  createdAt?: string;
}

export interface DayOrder {
  id: string;
  semesterId: string;
  code: string;
  name: string;
  description?: string;
  sortOrder: number;
}

export interface Subject {
  id: string;
  semesterId: string;
  code: string;
  name: string;
  color: string;
  sessionType: 'Lecture' | 'Lab' | 'Tutorial';
  facultyName?: string;
}

export interface PeriodAllocation {
  academicPeriod?: string;
  classCode?: string;
  courseAbbreviation?: string;
  courseCode: string;
  courseTitle: string;
  sessionType: 'Theory' | 'Practical' | 'Elective';
  batchGroup?: string;
  facultyInitial?: string;
  facultyFullName?: string;
  notes?: string;
}

export interface PeriodSlot {
  id: string;
  semesterId: string;
  dayOrderId: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectId?: string;
  subjectCode?: string;
  subjectName?: string;
  sessionType?: 'Lecture' | 'Lab' | 'Tutorial';
  facultyName?: string;
  allocations?: PeriodAllocation[];
  room: string;
  notes?: string;
}

export interface DailyDayOrderLog {
  id: string;
  classId: string;
  date: string;
  dayOrderId: string;
  selectedByRepId?: string;
}

export interface TimetablePeriod {
  id: string;
  day?: DayOfWeek;
  dayOrderCode?: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectCode: string;
  subjectName: string;
  room: string;
  sessionType: 'Lecture' | 'Lab' | 'Tutorial';
}

// ==============================================================================
// ATTENDANCE SESSION & RECORD TYPES
// ==============================================================================

export interface AttendanceSessionRecord {
  id: string;
  classId: string;
  semesterId?: string;
  date: string;
  dayOrderId?: string;
  dayOrderCode: string;
  periodNumber: number;
  timeRange: string;
  subjectId?: string;
  subjectCode: string;
  subjectName: string;
  room?: string;
  totalStudents: number;
  presentCount: number;
  absentCount: number;
  markedByRepId: string;
  markedByRepName: string;
  markedAt: string;
  updatedAt: string;
  absentStudentIds: string[];
  presentStudentIds: string[];
  studentStatuses: Record<string, AttendanceStatus>;
  synced: boolean;
}

export interface AttendanceRecordSummary {
  id: string;
  date: string;
  day?: DayOfWeek;
  dayOrderCode?: string;
  periodNumber: number;
  timeRange: string;
  subjectCode: string;
  subjectName: string;
  presentCount: number;
  absentCount: number;
  totalStudents: number;
  markedByRepId: string;
  markedByRepName: string;
  markedAt: string;
  absentStudentIds: string[];
  synced: boolean;
}

// ==============================================================================
// REMINDERS DOMAIN MODEL
// ==============================================================================

export type ReminderCategory =
  | 'Assignments'
  | 'Examinations'
  | 'Submissions'
  | 'College Events';

export type ReminderPriority = 'high' | 'normal';

export interface ReminderItem {
  id: string;
  classId?: string;
  title: string;
  description: string;
  dueDate: string;              // YYYY-MM-DD
  dueTime: string;              // e.g. "11:30 AM", "05:00 PM"
  dueDateLabel?: string;        // e.g. "Today", "Tomorrow", "Fri, Dec 4"
  category: ReminderCategory;
  priority: ReminderPriority;
  completed: boolean;
  assignedToRepId: string | 'both';
  googleCalendarEventId?: string; // Stored event ID to prevent duplicate calendar events
  googleCalendarSyncedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

// ==============================================================================
// DYNAMIC ACADEMIC CALENDAR & DAY-ORDER IMPORT DOMAIN MODEL
// ==============================================================================

export interface AcademicYear {
  id: string;
  code: string;               // e.g. "2026-2027", "2027-2028"
  name: string;               // e.g. "Academic Year 2026–2027"
  startDate: string;          // YYYY-MM-DD
  endDate: string;            // YYYY-MM-DD
  isCurrent: boolean;
  createdAt?: string;
}

export type CalendarStatus = 'draft' | 'verified' | 'active' | 'archived';
export type CalendarFileType = 'pdf' | 'excel' | 'image';

export interface AcademicCalendar {
  id: string;
  classId: string;
  academicYearId: string;
  academicYearCode: string;
  version: number;
  fileName: string;
  fileType: CalendarFileType;
  fileSize: number;
  fileUrl?: string;
  storagePath?: string;
  status: CalendarStatus;
  uploadedByRepId: string;
  uploadedByRepName: string;
  verifiedAt?: string;
  activatedAt?: string;
  totalDays: number;
  workingDays: number;
  holidays: number;
  uncertainCount: number;
  createdAt: string;
}

export interface CalendarDateEntry {
  id: string;
  calendarId: string;
  date: string;               // YYYY-MM-DD
  weekday: string;            // "Monday", "Tuesday", etc.
  dayOrder: string;           // "A", "B", "C", "D", "E", "F" or empty if holiday
  isHoliday: boolean;
  isSpecialWorkingDay: boolean;
  holidayName?: string;
  remarks?: string;
  isUncertain: boolean;
  uncertainReason?: string;
}

export type CalendarOverrideType =
  | 'holiday'
  | 'rescheduled_working_day'
  | 'day_order_change'
  | 'special_event';

export interface CalendarOverride {
  id: string;
  classId: string;
  date: string;               // YYYY-MM-DD
  overrideType: CalendarOverrideType;
  dayOrder: string;
  isHoliday: boolean;
  reason: string;
  approvedByRepId: string;
  approvedByRepName: string;
  createdAt: string;
  updatedAt: string;
}

export type DateResolutionSource = 'override' | 'calendar' | 'not_found';

export interface ResolvedCalendarDateStatus {
  date: string;
  academicYearCode?: string;
  source: DateResolutionSource;
  isHoliday: boolean;
  holidayName?: string;
  isSpecialWorkingDay: boolean;
  dayOrder: string;           // "A", "B", "C" or normalized code
  remarks?: string;
  override?: CalendarOverride;
  calendarEntry?: CalendarDateEntry;
  canMarkAttendance: boolean;
  statusMessage: string;
}

// ==============================================================================
// STUDENT TRACKER MODULE DOMAIN MODELS
// ==============================================================================

export type TrackerColumnType =
  | 'status_buttons'
  | 'amount'
  | 'number'
  | 'text'
  | 'date'
  | 'dropdown'
  | 'checkbox';

export type TrackerOptionTone = 'blue' | 'emerald' | 'amber' | 'red' | 'violet' | 'slate';
export type TrackerColumnWidth = 'auto' | 'compact' | 'standard' | 'wide';

export interface TrackerColumnOption {
  id: string;
  label: string;
  tone?: TrackerOptionTone;
}

export interface TrackerColumnConfig {
  currencySymbol?: string;
  checkboxLabel?: string;
  placeholder?: string;
  width?: TrackerColumnWidth;
  expectedAmount?: number;
}

export interface TrackerActivity {
  id: string;
  classId: string;
  name: string;
  description: string;
  createdByRepId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerColumn {
  id: string;
  activityId: string;
  classId: string;
  name: string;
  columnType: TrackerColumnType;
  options: TrackerColumnOption[];
  config: TrackerColumnConfig;
  isMandatory: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerEntry {
  id: string;
  activityId: string;
  columnId: string;
  studentId: string;
  classId: string;
  value: string;
  updatedByRepId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerColumnDraft {
  name: string;
  columnType: TrackerColumnType;
  options: TrackerColumnOption[];
  config: TrackerColumnConfig;
  isMandatory: boolean;
  position: number; // 1-indexed target position
}

export interface TrackerColumnCompatibilityReport {
  isCompatible: boolean;
  renamedOptions: Array<{ from: string; to: string }>;
  removedOptionsInUse: string[];
  incompatibleEntries: Array<{
    entryId: string;
    studentId: string;
    oldValue: string;
    reason: string;
  }>;
  preservedCount: number;
  warnings: string[];
}

