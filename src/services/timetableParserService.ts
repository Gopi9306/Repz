import * as XLSX from 'xlsx';
import { PeriodAllocation, Subject } from '../types';
import { DEFAULT_PERIOD_TIMES } from './timetableService';
import { downloadUniversalTimetableTemplate } from './timetableTemplateBuilder';

export interface ParsedCourseMasterItem {
  courseCode: string;
  courseAbbreviation: string;
  courseTitle: string;
  courseType: 'Theory' | 'Practical' | 'Elective';
}

export interface ParsedFacultyMasterItem {
  facultyInitial: string;
  facultyFullName: string;
}

export interface ParsedTimetableSlot {
  dayOrderCode: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectCode: string;
  primaryCourseCode: string;
  subjectName: string;
  sessionType: Subject['sessionType'];
  facultyName: string;
  room: string;
  allocations: PeriodAllocation[];
}

export interface ParsedTimetableSubject {
  code: string;
  name: string;
  sessionType: Subject['sessionType'];
  facultyName: string;
  color: string;
}

export interface TimetableImportPreview {
  fileName: string;
  fileSize: number;
  formatDetected: 'universal-multi-sheet' | 'row-based' | 'matrix';
  detectedAcademicYear?: string;
  detectedSemester?: string;
  detectedClassCode?: string;
  detectedStartDate?: string;
  detectedEndDate?: string;
  coursesCount: number;
  facultyCount: number;
  allocationCount: number;
  dayOrderCodes: string[];
  totalPeriodsPerDay: number;
  subjects: ParsedTimetableSubject[];
  slots: ParsedTimetableSlot[];
  warnings: string[];
  errors: string[];
  isValid: boolean;
}

const SUBJECT_COLORS = ['#0878D1', '#005A9E', '#0284C7', '#0EA5E9', '#0369A1', '#2563EB'];

const MONTH_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function toISODate(year: number, monthIdx: number, day: number): string {
  const m = String(monthIdx + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function lastDayOfMonth(year: number, monthIdx: number): number {
  return new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
}

function inferTermDates(
  semesterLabel?: string,
  academicYear?: string
): { startDate?: string; endDate?: string } {
  const text = `${semesterLabel || ''} ${academicYear || ''}`;
  // Match month-year pairs e.g. "Nov 2026 - Apr 2027" or "November 2026 – April 2027"
  const pairMatch = text.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\s*[-–to]+\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\b/i
  );

  if (pairMatch) {
    const m1 = MONTH_INDEX[pairMatch[1].toLowerCase()];
    const y1 = parseInt(pairMatch[2], 10);
    const m2 = MONTH_INDEX[pairMatch[3].toLowerCase()];
    const y2 = parseInt(pairMatch[4], 10);
    if (m1 !== undefined && m2 !== undefined) {
      return {
        startDate: toISODate(y1, m1, 1),
        endDate: toISODate(y2, m2, lastDayOfMonth(y2, m2)),
      };
    }
  }

  // Fallback to Academic Year "2026-2027"
  const ayMatch = (academicYear || '').match(/^(\d{4})\s*[-–/]\s*(\d{2,4})$/);
  if (ayMatch) {
    const y1 = parseInt(ayMatch[1], 10);
    const rawY2 = ayMatch[2];
    const y2 = rawY2.length === 2 ? Math.floor(y1 / 100) * 100 + parseInt(rawY2, 10) : parseInt(rawY2, 10);
    return {
      startDate: `${y1}-07-01`,
      endDate: `${y2}-05-30`,
    };
  }

  return {};
}

function normalizeDayOrderCode(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim().toUpperCase();
  if (!str) return '';
  const match =
    str.match(/^DAY\s*ORDER\s*[-:]?\s*([A-Z0-9]{1,2})$/i) ||
    str.match(/^DO\s*[-:]?\s*([A-Z0-9]{1,2})$/i) ||
    str.match(/^ORDER\s*[-:]?\s*([A-Z0-9]{1,2})$/i);
  if (match && match[1]) return match[1].toUpperCase();
  if (/^[A-F]$/.test(str)) return str;
  if (/^[A-Z0-9]{1,3}$/.test(str)) return str;
  return '';
}

function normalizeStandardSessionType(raw: unknown): 'Theory' | 'Practical' | 'Elective' {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('pract') || s.includes('lab')) return 'Practical';
  if (s.includes('elect')) return 'Elective';
  return 'Theory';
}

function mapToSubjectSessionType(raw: string): Subject['sessionType'] {
  const s = raw.toLowerCase();
  if (s.includes('pract') || s.includes('lab')) return 'Lab';
  if (s.includes('tut')) return 'Tutorial';
  return 'Lecture';
}

function parseCellSubjectString(rawCell: string): {
  subjectCode: string;
  subjectName: string;
  sessionType: Subject['sessionType'];
  room: string;
} {
  const trimmed = rawCell.trim();
  let room = 'LH-302';
  let working = trimmed;

  const roomMatch = working.match(/[([]\s*([A-Za-z0-9-/\s]{2,20})\s*[)\]]\s*$/);
  if (roomMatch && roomMatch[1]) {
    room = roomMatch[1].trim();
    working = working.slice(0, roomMatch.index).trim();
  }

  let subjectCode = '';
  let subjectName = working;

  const splitMatch = working.match(/^([A-Z]{2,6}\s*-?\s*\d{2,4}[A-Z]?)\s*[-:|/\n]+\s*(.+)$/i);
  if (splitMatch) {
    subjectCode = splitMatch[1].replace(/\s+/g, '').toUpperCase();
    subjectName = splitMatch[2].trim();
  } else {
    const cleanWords = working.replace(/[^A-Za-z0-9\s]/g, '').trim().split(/\s+/);
    subjectCode =
      cleanWords.length === 1
        ? cleanWords[0].slice(0, 8).toUpperCase()
        : cleanWords.map((w) => w[0]).join('').slice(0, 6).toUpperCase();
    subjectName = working;
  }

  const sessionType: Subject['sessionType'] = /lab|pract/i.test(working)
    ? 'Lab'
    : /tut/i.test(working)
      ? 'Tutorial'
      : 'Lecture';

  return {
    subjectCode: subjectCode || 'SUB',
    subjectName: subjectName || trimmed,
    sessionType,
    room,
  };
}

function findHeader(headers: string[], pattern: RegExp): string | undefined {
  return headers.find((h) => pattern.test(h.trim()));
}

function formatFacultyAssignment(a: PeriodAllocation): string {
  const name = a.facultyFullName || a.facultyInitial || '';
  const tags: string[] = [];
  if (a.batch) tags.push(a.batch);
  if (a.electiveGroup) tags.push(a.courseAbbreviation || a.courseCode);
  if (!name && tags.length === 0) return '';
  if (!name) return tags.join(' • ');
  return tags.length > 0 ? `${name} (${tags.join(', ')})` : name;
}

/**
 * Parses an Excel (.xlsx/.xls/.csv) Semester Timetable workbook.
 * Supports:
 * 1. Universal 4-sheet Repz Template (Timetable, Course Master, Faculty Master, Instructions)
 *    with multi-faculty practicals, batch allocations, and elective groups.
 * 2. Legacy single-sheet Row-based timetables.
 * 3. Legacy Matrix grid (Day Order x Period 1..8) timetables.
 */
export async function parseTimetableExcelFile(file: File): Promise<TimetableImportPreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The uploaded workbook does not contain any readable sheets.');
  }

  const warnings: string[] = [];
  const errors: string[] = [];

  // 1. Parse Course Master sheet if present
  const courseMasterMap = new Map<string, ParsedCourseMasterItem>();
  const courseSheetName = workbook.SheetNames.find((n) =>
    /course\s*master|^courses$/i.test(n.trim())
  );
  if (courseSheetName) {
    const courseRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[courseSheetName],
      { defval: '' }
    );
    if (courseRows.length > 0) {
      const cHeaders = Object.keys(courseRows[0] || {});
      const codeCol = findHeader(cHeaders, /^course\s*code$|^code$/i);
      const abbrCol = findHeader(cHeaders, /abbr|short/i);
      const titleCol = findHeader(cHeaders, /title|name/i);
      const typeCol = findHeader(cHeaders, /type/i);

      courseRows.forEach((row) => {
        const code = codeCol ? String(row[codeCol] || '').trim().toUpperCase() : '';
        if (!code) return;
        const abbr = abbrCol ? String(row[abbrCol] || '').trim() : '';
        const title = titleCol ? String(row[titleCol] || '').trim() : '';
        const courseType = normalizeStandardSessionType(typeCol ? row[typeCol] : 'Theory');
        courseMasterMap.set(code, {
          courseCode: code,
          courseAbbreviation: abbr || code,
          courseTitle: title || abbr || code,
          courseType,
        });
      });
    }
  }

  // 2. Parse Faculty Master sheet if present
  const facultyMasterMap = new Map<string, string>();
  const facultySheetName = workbook.SheetNames.find((n) =>
    /faculty\s*master|^faculty$/i.test(n.trim())
  );
  if (facultySheetName) {
    const facultyRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      workbook.Sheets[facultySheetName],
      { defval: '' }
    );
    if (facultyRows.length > 0) {
      const fHeaders = Object.keys(facultyRows[0] || {});
      const initCol = findHeader(fHeaders, /initial|code|short/i);
      const fullCol = findHeader(fHeaders, /full\s*name|name/i);

      facultyRows.forEach((row) => {
        const init = initCol ? String(row[initCol] || '').trim().toUpperCase() : '';
        const full = fullCol ? String(row[fullCol] || '').trim() : '';
        if (!init) return;
        facultyMasterMap.set(init, full || init);
      });
    }
  }

  // 3. Locate main Timetable sheet
  const timetableSheetName =
    workbook.SheetNames.find((n) => /^timetable$/i.test(n.trim())) ||
    workbook.SheetNames.find(
      (n) =>
        !/course\s*master|^courses$|faculty\s*master|^faculty$|instructions|help|readme/i.test(
          n.trim()
        )
    ) ||
    workbook.SheetNames[0];

  const worksheet = workbook.Sheets[timetableSheetName];
  if (!worksheet) {
    throw new Error('Could not locate a readable Timetable sheet in the workbook.');
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });
  if (rows.length === 0) {
    throw new Error(`The "${timetableSheetName}" sheet does not contain any timetable rows.`);
  }

  const headers = Object.keys(rows[0] || {});
  const lowerHeaders = headers.map((h) => h.trim().toLowerCase());

  const dayOrderCol = findHeader(headers, /day\s*order|dayorder|^day$|^order$/i);
  const periodCol = findHeader(headers, /^period(\s*no|\s*number)?$|^p\.?no$/i);
  const courseCodeCol = findHeader(headers, /^(course|sub(ject)?)\s*code$|^code$/i);
  const matrixPeriodCols = headers.filter((h) => /^(period|p)\s*[-_:]?\s*[1-8]\b/i.test(h.trim()));

  let formatDetected: TimetableImportPreview['formatDetected'] = 'row-based';
  const rawAcademicYears = new Set<string>();
  const rawSemesters = new Set<string>();
  const rawClasses = new Set<string>();
  let allocationCount = 0;

  // Group allocations by `${dayOrderCode}::${periodNumber}` so multiple faculty/batches stay in one period session
  interface SessionBucket {
    dayOrderCode: string;
    periodNumber: number;
    startTime: string;
    endTime: string;
    room: string;
    allocations: PeriodAllocation[];
  }
  const sessionBuckets = new Map<string, SessionBucket>();

  const addAllocation = (
    doCode: string,
    pNum: number,
    startTime: string,
    endTime: string,
    room: string,
    allocation: PeriodAllocation
  ) => {
    allocationCount += 1;
    const key = `${doCode}::${pNum}`;
    const existing = sessionBuckets.get(key);
    if (!existing) {
      sessionBuckets.set(key, {
        dayOrderCode: doCode,
        periodNumber: pNum,
        startTime,
        endTime,
        room,
        allocations: [allocation],
      });
    } else {
      existing.allocations.push(allocation);
      if (room && room !== 'LH-302' && existing.room === 'LH-302') {
        existing.room = room;
      }
    }
  };

  if (dayOrderCol && periodCol && courseCodeCol) {
    // Universal Multi-Sheet / Structured Template Format
    formatDetected = 'universal-multi-sheet';
    const ayCol = findHeader(headers, /academic\s*year|^ay$/i);
    const semCol = findHeader(headers, /^semester$|^term$/i);
    const classCol = findHeader(headers, /^class(\s*code)?$|^section$/i);
    const facultyCol = findHeader(headers, /faculty(\s*initial|\s*name)?|staff/i);
    const sessionTypeCol = findHeader(headers, /session\s*type|^type$/i);
    const batchCol = findHeader(headers, /^batch$/i);
    const electiveCol = findHeader(headers, /elective(\s*group)?/i);
    const roomCol = findHeader(headers, /room|venue|hall|lab/i);
    const startCol = findHeader(headers, /start/i);
    const endCol = findHeader(headers, /end/i);
    const courseTitleCol = findHeader(headers, /(course|sub(ject)?)\s*(title|name)/i);

    rows.forEach((row, idx) => {
      const rowNum = idx + 2;
      const ayVal = ayCol ? String(row[ayCol] || '').trim() : '';
      const semVal = semCol ? String(row[semCol] || '').trim() : '';
      const classVal = classCol ? String(row[classCol] || '').trim() : '';
      const rawDo = row[dayOrderCol];
      const rawPeriod = row[periodCol];
      const rawCourse = String(row[courseCodeCol] || '').trim().toUpperCase();
      const rawFac = facultyCol ? String(row[facultyCol] || '').trim() : '';
      const rawSessionType = sessionTypeCol ? String(row[sessionTypeCol] || '').trim() : '';
      const rawBatch = batchCol ? String(row[batchCol] || '').trim() : '';
      const rawElective = electiveCol ? String(row[electiveCol] || '').trim() : '';

      // Skip completely empty trailing rows
      if (!ayVal && !semVal && !rawDo && !rawPeriod && !rawCourse && !rawFac) {
        return;
      }

      if (ayVal) rawAcademicYears.add(ayVal);
      if (semVal) rawSemesters.add(semVal);
      if (classVal) rawClasses.add(classVal);

      const doCode = normalizeDayOrderCode(rawDo);
      const pNum = parseInt(String(rawPeriod || '').replace(/\D/g, ''), 10);

      if (!doCode) {
        errors.push(`Row ${rowNum}: Missing or invalid Day Order ("${String(rawDo)}").`);
        return;
      }
      if (!pNum || pNum < 1 || pNum > 8) {
        errors.push(`Row ${rowNum}: Invalid Period number ("${String(rawPeriod)}").`);
        return;
      }
      if (!rawCourse) {
        // Blank Course Code row acts as unassigned/free period without error
        return;
      }

      const masterCourse = courseMasterMap.get(rawCourse);
      if (courseMasterMap.size > 0 && !masterCourse) {
        warnings.push(
          `Row ${rowNum}: Course Code "${rawCourse}" is not listed in Course Master.`
        );
      }

      const facKey = rawFac.toUpperCase();
      const resolvedFacultyName =
        (facKey && facultyMasterMap.get(facKey)) || rawFac;
      if (facultyMasterMap.size > 0 && facKey && !facultyMasterMap.has(facKey)) {
        warnings.push(
          `Row ${rowNum}: Faculty Initial "${rawFac}" is not listed in Faculty Master.`
        );
      }

      const sessionTypeLabel = rawSessionType
        ? normalizeStandardSessionType(rawSessionType)
        : masterCourse?.courseType || 'Theory';

      const inlineTitle = courseTitleCol ? String(row[courseTitleCol] || '').trim() : '';
      const defaultTime = DEFAULT_PERIOD_TIMES[pNum - 1] || DEFAULT_PERIOD_TIMES[0];
      const defaultRoom = sessionTypeLabel === 'Practical' ? 'MCA Lab' : 'LH-302';

      addAllocation(
        doCode,
        pNum,
        (startCol && String(row[startCol] || '').trim()) || defaultTime.startTime,
        (endCol && String(row[endCol] || '').trim()) || defaultTime.endTime,
        (roomCol && String(row[roomCol] || '').trim()) || defaultRoom,
        {
          courseCode: rawCourse,
          courseAbbreviation: masterCourse?.courseAbbreviation || rawCourse,
          courseTitle: masterCourse?.courseTitle || inlineTitle || rawCourse,
          sessionType: sessionTypeLabel,
          facultyInitial: rawFac ? facKey : undefined,
          facultyFullName: resolvedFacultyName || undefined,
          batch: rawBatch || undefined,
          electiveGroup: rawElective || undefined,
          room: (roomCol && String(row[roomCol] || '').trim()) || defaultRoom,
        }
      );
    });
  } else if (periodCol && dayOrderCol) {
    // Legacy Format B: Structured row-wise timetable
    formatDetected = 'row-based';
    const startCol = findHeader(headers, /start/i);
    const endCol = findHeader(headers, /end/i);
    const codeCol = findHeader(headers, /sub(ject)?\s*code|^code$/i);
    const nameCol = findHeader(headers, /sub(ject)?\s*name|^subject$|^course$/i);
    const typeCol = findHeader(headers, /type|session/i);
    const facultyCol = findHeader(headers, /faculty|teacher|staff/i);
    const roomCol = findHeader(headers, /room|venue|hall|lab/i);

    rows.forEach((row, idx) => {
      const doCode = normalizeDayOrderCode(row[dayOrderCol]);
      const pNum = parseInt(String(row[periodCol] || '').replace(/\D/g, ''), 10);
      if (!doCode || !pNum || pNum < 1 || pNum > 8) {
        warnings.push(`Row ${idx + 2}: Skipped invalid Day Order or Period number.`);
        return;
      }

      const defaultTime = DEFAULT_PERIOD_TIMES[pNum - 1] || DEFAULT_PERIOD_TIMES[0];
      const rawName = nameCol ? String(row[nameCol] || '').trim() : '';
      const rawCode = codeCol ? String(row[codeCol] || '').trim().toUpperCase() : '';
      if (!rawName && !rawCode) return;

      const subjectName = rawName || rawCode;
      const subjectCode =
        rawCode ||
        subjectName
          .replace(/[^A-Za-z0-9\s]/g, '')
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .slice(0, 6)
          .toUpperCase();

      const legacyType = typeCol ? normalizeStandardSessionType(row[typeCol]) : 'Theory';
      const fac = facultyCol ? String(row[facultyCol] || '').trim() : '';
      const room = (roomCol && String(row[roomCol] || '').trim()) || 'LH-302';

      addAllocation(
        doCode,
        pNum,
        (startCol && String(row[startCol] || '').trim()) || defaultTime.startTime,
        (endCol && String(row[endCol] || '').trim()) || defaultTime.endTime,
        room,
        {
          courseCode: subjectCode,
          courseAbbreviation: subjectCode,
          courseTitle: subjectName,
          sessionType: legacyType,
          facultyFullName: fac || undefined,
          room,
        }
      );
    });
  } else if (dayOrderCol && matrixPeriodCols.length > 0) {
    // Legacy Format A: Matrix grid (Day Orders A-F as rows, Period 1..N as columns)
    formatDetected = 'matrix';
    rows.forEach((row, idx) => {
      const doCode = normalizeDayOrderCode(row[dayOrderCol]);
      if (!doCode) {
        warnings.push(`Row ${idx + 2}: Could not identify a Day Order code (A–F).`);
        return;
      }

      matrixPeriodCols.forEach((colKey) => {
        const pMatch = colKey.match(/([1-8])/);
        if (!pMatch) return;
        const pNum = parseInt(pMatch[1], 10);
        const rawCell = String(row[colKey] || '').trim();
        if (!rawCell || rawCell === '-' || /^free$/i.test(rawCell)) return;

        const defaultTime = DEFAULT_PERIOD_TIMES[pNum - 1] || DEFAULT_PERIOD_TIMES[0];
        const parsed = parseCellSubjectString(rawCell);

        addAllocation(
          doCode,
          pNum,
          defaultTime.startTime,
          defaultTime.endTime,
          parsed.room,
          {
            courseCode: parsed.subjectCode,
            courseAbbreviation: parsed.subjectCode,
            courseTitle: parsed.subjectName,
            sessionType:
              parsed.sessionType === 'Lab'
                ? 'Practical'
                : 'Theory',
            room: parsed.room,
          }
        );
      });
    });
  } else {
    errors.push(
      `Unrecognized Excel columns (${lowerHeaders.join(', ')}). Please use the Standard Universal Timetable Template (sheets: Timetable, Course Master, Faculty Master).`
    );
  }

  if (rawAcademicYears.size > 1) {
    warnings.push(
      `Multiple Academic Years found (${Array.from(rawAcademicYears).join(', ')}). Using "${Array.from(rawAcademicYears)[0]}".`
    );
  }

  // Convert grouped sessionBuckets into ParsedTimetableSlot sessions
  const slots: ParsedTimetableSlot[] = [];
  sessionBuckets.forEach((bucket) => {
    const uniqueCourses = Array.from(
      new Map(bucket.allocations.map((a) => [a.courseCode, a])).values()
    );
    const hasPractical = bucket.allocations.some((a) =>
      String(a.sessionType).toLowerCase().includes('pract') ||
      String(a.sessionType).toLowerCase().includes('lab')
    );
    const electiveGroups = Array.from(
      new Set(bucket.allocations.map((a) => a.electiveGroup).filter(Boolean))
    );

    const primaryCourse = uniqueCourses[0];
    const combinedCode =
      uniqueCourses.length > 1
        ? uniqueCourses.map((c) => c.courseAbbreviation || c.courseCode).join(' / ')
        : primaryCourse.courseCode;

    const combinedTitle =
      uniqueCourses.length > 1
        ? electiveGroups.length > 0
          ? `${electiveGroups.join(' / ')}: ${uniqueCourses.map((c) => c.courseTitle).join(' | ')}`
          : uniqueCourses.map((c) => c.courseTitle).join(' / ')
        : primaryCourse.courseTitle;

    const facultyLabels = Array.from(
      new Set(bucket.allocations.map(formatFacultyAssignment).filter(Boolean))
    );

    slots.push({
      dayOrderCode: bucket.dayOrderCode,
      periodNumber: bucket.periodNumber,
      startTime: bucket.startTime,
      endTime: bucket.endTime,
      subjectCode: combinedCode,
      primaryCourseCode: primaryCourse.courseCode,
      subjectName: combinedTitle,
      sessionType: hasPractical
        ? 'Lab'
        : mapToSubjectSessionType(String(primaryCourse.sessionType)),
      facultyName: facultyLabels.join(', '),
      room: bucket.room,
      allocations: bucket.allocations,
    });
  });

  slots.sort((a, b) =>
    a.dayOrderCode !== b.dayOrderCode
      ? a.dayOrderCode.localeCompare(b.dayOrderCode)
      : a.periodNumber - b.periodNumber
  );

  // Build unique Subject Master records from Course Master + Timetable allocations
  const subjectMap = new Map<string, ParsedTimetableSubject>();

  // First preserve faculty assignments aggregated per course
  const courseFacultyMap = new Map<string, Set<string>>();
  slots.forEach((slot) => {
    slot.allocations.forEach((alloc) => {
      const fName = alloc.facultyFullName || alloc.facultyInitial;
      if (!fName) return;
      if (!courseFacultyMap.has(alloc.courseCode)) {
        courseFacultyMap.set(alloc.courseCode, new Set());
      }
      courseFacultyMap.get(alloc.courseCode)!.add(fName);
    });
  });

  // Include courses referenced in Timetable (plus any additional courses in Course Master)
  slots.forEach((slot) => {
    slot.allocations.forEach((alloc) => {
      if (!subjectMap.has(alloc.courseCode)) {
        const faculties = Array.from(courseFacultyMap.get(alloc.courseCode) || []);
        subjectMap.set(alloc.courseCode, {
          code: alloc.courseCode,
          name: alloc.courseTitle,
          sessionType: mapToSubjectSessionType(String(alloc.sessionType)),
          facultyName: faculties.join(', '),
          color: SUBJECT_COLORS[subjectMap.size % SUBJECT_COLORS.length],
        });
      }
    });
  });

  courseMasterMap.forEach((cm) => {
    if (!subjectMap.has(cm.courseCode)) {
      const faculties = Array.from(courseFacultyMap.get(cm.courseCode) || []);
      subjectMap.set(cm.courseCode, {
        code: cm.courseCode,
        name: cm.courseTitle,
        sessionType: mapToSubjectSessionType(cm.courseType),
        facultyName: faculties.join(', '),
        color: SUBJECT_COLORS[subjectMap.size % SUBJECT_COLORS.length],
      });
    }
  });

  const seenDos = Array.from(new Set(slots.map((s) => s.dayOrderCode)));
  const dayOrderCodes =
    seenDos.length > 0
      ? seenDos.sort((a, b) => a.localeCompare(b))
      : ['A', 'B', 'C', 'D', 'E', 'F'];

  const maxPeriod = slots.reduce((max, s) => Math.max(max, s.periodNumber), 0);
  const totalPeriodsPerDay = Math.min(Math.max(maxPeriod || 5, 4), 8);

  if (slots.length === 0 && errors.length === 0) {
    errors.push('No valid timetable allocations were found in the uploaded Excel file.');
  }

  const detectedAcademicYear = Array.from(rawAcademicYears)[0];
  const detectedSemester = Array.from(rawSemesters)[0];
  const detectedClassCode = Array.from(rawClasses)[0];
  const inferredDates = inferTermDates(detectedSemester, detectedAcademicYear);

  return {
    fileName: file.name,
    fileSize: file.size,
    formatDetected,
    detectedAcademicYear,
    detectedSemester,
    detectedClassCode,
    detectedStartDate: inferredDates.startDate,
    detectedEndDate: inferredDates.endDate,
    coursesCount: subjectMap.size,
    facultyCount: facultyMasterMap.size || new Set(
      slots.flatMap((s) => s.allocations.map((a) => a.facultyInitial || a.facultyFullName).filter(Boolean))
    ).size,
    allocationCount,
    dayOrderCodes,
    totalPeriodsPerDay,
    subjects: Array.from(subjectMap.values()),
    slots,
    warnings,
    errors,
    isValid: errors.length === 0 && slots.length > 0,
  };
}

/**
 * Downloads the universal 4-sheet Excel timetable template with dynamic dropdowns
 */
export async function downloadTimetableTemplate(): Promise<void> {
  await downloadUniversalTimetableTemplate();
}
