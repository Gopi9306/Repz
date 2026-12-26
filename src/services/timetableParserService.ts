import * as XLSX from 'xlsx';
import { PeriodAllocation, Subject } from '../types';
import { sanitizeSpreadsheetRow } from '../utils/excelUtils';
import { getDefaultPeriodTiming, TIMETABLE_PERIOD_COUNT } from './timetableService';
import {
  COURSE_MASTER_COLUMNS,
  FACULTY_MASTER_COLUMNS,
  TIMETABLE_COLUMNS,
  TIMETABLE_SHEET_NAMES,
  downloadTimetableSampleFormat,
} from './timetableTemplateBuilder';

export interface CourseMasterRecord {
  courseAbbreviation: string;
  courseCode: string;
  courseTitle: string;
  courseType: 'Theory' | 'Practical' | 'Elective';
  notes: string;
}

export interface FacultyMasterRecord {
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
  detectedAcademicPeriod?: string;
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
  courseMaster: CourseMasterRecord[];
  facultyMaster: FacultyMasterRecord[];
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

function cleanExampleTag(value: string): string {
  return value.replace(/\[EXAMPLE\]/gi, '').replace(/^EXAMPLE:\s*/i, '').trim();
}

function inferMetadataFromAcademicPeriod(academicPeriod?: string): {
  academicYear?: string;
  semesterName?: string;
  startDate?: string;
  endDate?: string;
} {
  const cleaned = cleanExampleTag(academicPeriod || '');
  if (!cleaned) return {};

  // Match month-year spans like "Nov 2026 - Apr 2027"
  const pairMatch = cleaned.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\s*[-–to]+\s*(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})\b/i
  );

  let startDate: string | undefined;
  let endDate: string | undefined;
  let academicYear: string | undefined;

  if (pairMatch) {
    const m1 = MONTH_INDEX[pairMatch[1].toLowerCase()];
    const y1 = parseInt(pairMatch[2], 10);
    const m2 = MONTH_INDEX[pairMatch[3].toLowerCase()];
    const y2 = parseInt(pairMatch[4], 10);
    if (m1 !== undefined && m2 !== undefined) {
      startDate = toISODate(y1, m1, 1);
      endDate = toISODate(y2, m2, lastDayOfMonth(y2, m2));
      academicYear = y1 === y2 ? `${y1}-${y1 + 1}` : `${y1}-${y2}`;
    }
  }

  const ayExplicit = cleaned.match(/\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b/);
  if (ayExplicit && !academicYear) {
    const y1 = parseInt(ayExplicit[1], 10);
    const rawY2 = ayExplicit[2];
    const y2 = rawY2.length === 2 ? Math.floor(y1 / 100) * 100 + parseInt(rawY2, 10) : parseInt(rawY2, 10);
    academicYear = `${y1}-${y2}`;
    startDate = `${y1}-07-01`;
    endDate = `${y2}-05-30`;
  }

  return {
    academicYear,
    semesterName: cleaned,
    startDate,
    endDate,
  };
}

function normalizeDayOrderCode(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim().toUpperCase();
  if (!str) return '';
  const match =
    str.match(/^DAY\s*ORDER\s*[-:]?\s*([A-Z0-9]{1,3})$/i) ||
    str.match(/^DO\s*[-:]?\s*([A-Z0-9]{1,3})$/i) ||
    str.match(/^ORDER\s*[-:]?\s*([A-Z0-9]{1,3})$/i);
  if (match && match[1]) return match[1].toUpperCase();
  if (/^[A-Z0-9]{1,3}$/.test(str)) return str;
  return '';
}

function parseSessionType(raw: unknown): 'Theory' | 'Practical' | 'Elective' | null {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s === 'theory' || s === 'lecture') return 'Theory';
  if (s === 'practical' || s === 'lab') return 'Practical';
  if (s === 'elective') return 'Elective';
  return null;
}

function toSubjectSessionType(sessionType: 'Theory' | 'Practical' | 'Elective'): Subject['sessionType'] {
  if (sessionType === 'Practical') return 'Lab';
  return 'Lecture';
}

function getHeaderMap(sheet: XLSX.WorkSheet): string[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
  const headerRow = (matrix[0] || []) as unknown[];
  return headerRow.map((h) => String(h || '').trim());
}

function extractRoomFromNotes(notes: string, fallbackRoom: string): string {
  const roomMatch = notes.match(/\b((?:LH|Lab|CR|Room|Hall)[-\s]?[A-Za-z0-9]+)\b/i);
  return roomMatch ? roomMatch[1] : fallbackRoom;
}

function formatFacultyAssignment(a: PeriodAllocation): string {
  const name = a.facultyFullName || a.facultyInitial || '';
  const tags: string[] = [];
  if (a.batchGroup) tags.push(a.batchGroup);
  if (a.sessionType === 'Elective' && (a.courseAbbreviation || a.courseCode)) {
    tags.push(a.courseAbbreviation || a.courseCode);
  }
  if (!name && tags.length === 0) return '';
  if (!name) return tags.join(' • ');
  return tags.length > 0 ? `${name} (${tags.join(', ')})` : name;
}

/**
 * Centralized Parser & Validator for the 4-sheet Standard Timetable Excel format:
 * Sheets: Timetable, Course Master, Faculty Master, Instructions.
 */
export async function parseTimetableExcelFile(file: File): Promise<TimetableImportPreview> {
  if (!/\.(xlsx|xls)$/i.test(file.name)) {
    throw new Error('Unsupported timetable file type. Please upload an .xlsx or .xls workbook.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Timetable workbook exceeds the 10 MB limit.');
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });

  const warnings: string[] = [];
  const errors: string[] = [];

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The uploaded workbook does not contain any readable sheets.');
  }

  const findSheetByName = (expectedName: string) =>
    workbook.SheetNames.find((n) => n.trim().toLowerCase() === expectedName.toLowerCase());

  const ttSheetName = findSheetByName(TIMETABLE_SHEET_NAMES.timetable);
  const cmSheetName = findSheetByName(TIMETABLE_SHEET_NAMES.courseMaster);
  const fmSheetName = findSheetByName(TIMETABLE_SHEET_NAMES.facultyMaster);
  const instSheetName = findSheetByName(TIMETABLE_SHEET_NAMES.instructions);

  if (!ttSheetName) {
    errors.push(`Missing required sheet "${TIMETABLE_SHEET_NAMES.timetable}". Use Download Sample Format for the exact 4-sheet template.`);
  }
  if (!cmSheetName) {
    errors.push(`Missing required sheet "${TIMETABLE_SHEET_NAMES.courseMaster}".`);
  }
  if (!fmSheetName) {
    errors.push(`Missing required sheet "${TIMETABLE_SHEET_NAMES.facultyMaster}".`);
  }
  if (!instSheetName) {
    warnings.push(`Optional reference sheet "${TIMETABLE_SHEET_NAMES.instructions}" was not found in the workbook.`);
  }

  if (errors.length > 0) {
    return {
      fileName: file.name,
      fileSize: file.size,
      coursesCount: 0,
      facultyCount: 0,
      allocationCount: 0,
      dayOrderCodes: [],
      totalPeriodsPerDay: 5,
      courseMaster: [],
      facultyMaster: [],
      subjects: [],
      slots: [],
      warnings,
      errors,
      isValid: false,
    };
  }

  // Validate exact headers using centralized column definitions
  const ttSheet = workbook.Sheets[ttSheetName!];
  const cmSheet = workbook.Sheets[cmSheetName!];
  const fmSheet = workbook.Sheets[fmSheetName!];

  const ttHeaders = getHeaderMap(ttSheet);
  const cmHeaders = getHeaderMap(cmSheet);
  const fmHeaders = getHeaderMap(fmSheet);

  TIMETABLE_COLUMNS.forEach((col) => {
    if (!ttHeaders.some((h) => h.toLowerCase() === col.toLowerCase())) {
      errors.push(`Sheet "${TIMETABLE_SHEET_NAMES.timetable}" is missing required column "${col}".`);
    }
  });
  COURSE_MASTER_COLUMNS.forEach((col) => {
    if (!cmHeaders.some((h) => h.toLowerCase() === col.toLowerCase())) {
      errors.push(`Sheet "${TIMETABLE_SHEET_NAMES.courseMaster}" is missing required column "${col}".`);
    }
  });
  FACULTY_MASTER_COLUMNS.forEach((col) => {
    if (!fmHeaders.some((h) => h.toLowerCase() === col.toLowerCase())) {
      errors.push(`Sheet "${TIMETABLE_SHEET_NAMES.facultyMaster}" is missing required column "${col}".`);
    }
  });

  if (errors.length > 0) {
    return {
      fileName: file.name,
      fileSize: file.size,
      coursesCount: 0,
      facultyCount: 0,
      allocationCount: 0,
      dayOrderCodes: [],
      totalPeriodsPerDay: 5,
      courseMaster: [],
      facultyMaster: [],
      subjects: [],
      slots: [],
      warnings,
      errors,
      isValid: false,
    };
  }

  // 1. Parse Course Master
  const courseMaster: CourseMasterRecord[] = [];
  const courseByCode = new Map<string, CourseMasterRecord>();
  const cmRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(cmSheet, { defval: '' })
    .slice(0, 1000)
    .map(sanitizeSpreadsheetRow);

  cmRows.forEach((row, idx) => {
    const abbr = String(row['Course Abbreviation'] || '').trim();
    const code = String(row['Course Code'] || '').trim().toUpperCase();
    const title = cleanExampleTag(String(row['Course Title'] || '').trim());
    const rawType = String(row['Course Type'] || '').trim();
    const notes = String(row['Notes'] || '').trim();

    if (!abbr && !code && !title && !rawType && !notes) return;

    if (!code) {
      warnings.push(`Course Master Row ${idx + 2}: Skipped row without Course Code.`);
      return;
    }

    const parsedType = parseSessionType(rawType) || 'Theory';
    if (rawType && !parseSessionType(rawType)) {
      warnings.push(`Course Master Row ${idx + 2}: Unknown Course Type "${rawType}", defaulted to Theory.`);
    }

    const record: CourseMasterRecord = {
      courseAbbreviation: abbr || code,
      courseCode: code,
      courseTitle: title || abbr || code,
      courseType: parsedType,
      notes,
    };

    courseMaster.push(record);
    courseByCode.set(code, record);
  });

  // 2. Parse Faculty Master
  const facultyMaster: FacultyMasterRecord[] = [];
  const facultyByInitial = new Map<string, string>();
  const fmRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(fmSheet, { defval: '' })
    .slice(0, 1000)
    .map(sanitizeSpreadsheetRow);

  fmRows.forEach((row, idx) => {
    const initial = String(row['Faculty Initial'] || '').trim().toUpperCase();
    const fullName = cleanExampleTag(String(row['Faculty Full Name'] || '').trim());
    if (!initial && !fullName) return;

    if (!initial) {
      warnings.push(`Faculty Master Row ${idx + 2}: Missing Faculty Initial for "${fullName}".`);
      return;
    }

    const record: FacultyMasterRecord = {
      facultyInitial: initial,
      facultyFullName: fullName || initial,
    };
    facultyMaster.push(record);
    facultyByInitial.set(initial, record.facultyFullName);
  });

  // 3. Parse Timetable sheet
  const ttRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(ttSheet, { defval: '' })
    .slice(0, 2000)
    .map(sanitizeSpreadsheetRow);
  if (ttRows.length === 0) {
    errors.push(`The "${TIMETABLE_SHEET_NAMES.timetable}" sheet has no timetable rows.`);
  }

  const academicPeriods = new Set<string>();
  const classCodes = new Set<string>();
  const seenAllocationFingerprints = new Set<string>();
  let allocationCount = 0;

  interface SessionBucket {
    dayOrderCode: string;
    periodNumber: number;
    startTime: string;
    endTime: string;
    room: string;
    allocations: PeriodAllocation[];
  }
  const sessionBuckets = new Map<string, SessionBucket>();

  ttRows.forEach((row, idx) => {
    const rowNum = idx + 2;
    const rawAcademicPeriod = String(row['Academic Period'] || '').trim();
    const rawClass = String(row['Class'] || '').trim();
    const rawDayOrder = row['Day Order'];
    const rawPeriodNo = row['Period No.'];
    const rawTiming = String(row['Timing'] || '').trim();
    const rawAbbr = String(row['Course Abbreviation'] || '').trim();
    const rawCode = String(row['Course Code'] || '').trim().toUpperCase();
    const rawTitle = cleanExampleTag(String(row['Course Title'] || '').trim());
    const rawSessionType = String(row['Session Type'] || '').trim();
    const rawBatchGroup = String(row['Batch / Group'] || '').trim();
    const rawFacultyInitial = String(row['Faculty Initial'] || '').trim().toUpperCase();
    const rawFacultyFullName = cleanExampleTag(String(row['Faculty Full Name'] || '').trim());
    const rawNotes = String(row['Notes'] || '').trim();

    // Skip blank trailing rows
    if (
      !rawAcademicPeriod &&
      !rawClass &&
      !rawDayOrder &&
      !rawPeriodNo &&
      !rawTiming &&
      !rawAbbr &&
      !rawCode &&
      !rawTitle &&
      !rawSessionType &&
      !rawBatchGroup &&
      !rawFacultyInitial &&
      !rawFacultyFullName &&
      !rawNotes
    ) {
      return;
    }

    if (rawAcademicPeriod) academicPeriods.add(cleanExampleTag(rawAcademicPeriod));
    if (rawClass) classCodes.add(rawClass);

    const doCode = normalizeDayOrderCode(rawDayOrder);
    const pNum = parseInt(String(rawPeriodNo || '').replace(/\D/g, ''), 10);

    if (!rawAcademicPeriod) {
      warnings.push(`Timetable Row ${rowNum}: Missing Academic Period.`);
    }
    if (!doCode) {
      errors.push(`Timetable Row ${rowNum}: Missing or invalid Day Order ("${String(rawDayOrder)}").`);
      return;
    }
    if (!pNum || pNum < 1 || pNum > TIMETABLE_PERIOD_COUNT) {
      errors.push(
        `Timetable Row ${rowNum}: Invalid Period No. ("${String(rawPeriodNo)}"). Must be 1–${TIMETABLE_PERIOD_COUNT}.`
      );
      return;
    }
    if (!rawCode && !rawTitle) {
      errors.push(`Timetable Row ${rowNum}: Both Course Code and Course Title are empty.`);
      return;
    }

    const effectiveCode =
      rawCode ||
      rawAbbr.toUpperCase() ||
      rawTitle.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase();

    const masterCourse = courseByCode.get(effectiveCode);
    if (courseByCode.size > 0 && !masterCourse) {
      warnings.push(`Timetable Row ${rowNum}: Course Code "${effectiveCode}" is not defined in Course Master.`);
    }

    const resolvedFacultyFromMaster = rawFacultyInitial
      ? facultyByInitial.get(rawFacultyInitial)
      : undefined;
    if (facultyByInitial.size > 0 && rawFacultyInitial && !resolvedFacultyFromMaster) {
      warnings.push(
        `Timetable Row ${rowNum}: Faculty Initial "${rawFacultyInitial}" is not defined in Faculty Master.`
      );
    }

    const parsedType = parseSessionType(rawSessionType);
    if (rawSessionType && !parsedType) {
      errors.push(
        `Timetable Row ${rowNum}: Invalid Session Type "${rawSessionType}". Allowed: Theory, Practical, Elective.`
      );
      return;
    }
    const effectiveSessionType = parsedType || masterCourse?.courseType || 'Theory';

    // Duplicate allocation row protection
    const fingerprint = `${doCode}::${pNum}::${effectiveCode}::${rawFacultyInitial}::${rawBatchGroup.toUpperCase()}`;
    if (seenAllocationFingerprints.has(fingerprint)) {
      warnings.push(
        `Timetable Row ${rowNum}: Duplicate allocation skipped (DO ${doCode}, P${pNum}, ${effectiveCode}, ${rawFacultyInitial || 'No Faculty'}, ${rawBatchGroup || 'All'}).`
      );
      return;
    }
    seenAllocationFingerprints.add(fingerprint);

    const allocation: PeriodAllocation = {
      academicPeriod: cleanExampleTag(rawAcademicPeriod),
      classCode: rawClass || undefined,
      courseAbbreviation: rawAbbr || masterCourse?.courseAbbreviation || effectiveCode,
      courseCode: effectiveCode,
      courseTitle: rawTitle || masterCourse?.courseTitle || rawAbbr || effectiveCode,
      sessionType: effectiveSessionType,
      batchGroup: rawBatchGroup || undefined,
      facultyInitial: rawFacultyInitial || undefined,
      facultyFullName: rawFacultyFullName || resolvedFacultyFromMaster || rawFacultyInitial || undefined,
      notes: rawNotes || undefined,
    };

    allocationCount += 1;
    const defaultTime = getDefaultPeriodTiming(pNum);
    if (rawTiming) {
      const normalizedRawTiming = rawTiming.replace(/[-–—]+/g, '-').replace(/\s+/g, ' ').toLowerCase();
      const normalizedCanonical = defaultTime.label.replace(/[-–—]+/g, '-').replace(/\s+/g, ' ').toLowerCase();
      if (normalizedRawTiming !== normalizedCanonical) {
        warnings.push(
          `Timetable Row ${rowNum}: Timing "${rawTiming}" standardized to "${defaultTime.label}" for Period ${pNum}.`
        );
      }
    }
    const fallbackRoom = effectiveSessionType === 'Practical' ? 'Lab-1' : 'LH-302';
    const room = extractRoomFromNotes(rawNotes, fallbackRoom);

    const bucketKey = `${doCode}::${pNum}`;
    const existingBucket = sessionBuckets.get(bucketKey);
    if (!existingBucket) {
      sessionBuckets.set(bucketKey, {
        dayOrderCode: doCode,
        periodNumber: pNum,
        startTime: defaultTime.startTime,
        endTime: defaultTime.endTime,
        room,
        allocations: [allocation],
      });
    } else {
      existingBucket.allocations.push(allocation);
      if (room !== fallbackRoom && existingBucket.room === fallbackRoom) {
        existingBucket.room = room;
      }
    }
  });

  if (academicPeriods.size > 1) {
    warnings.push(
      `Multiple Academic Period labels detected (${Array.from(academicPeriods).join(', ')}). Using "${Array.from(academicPeriods)[0]}".`
    );
  }

  // Group allocations into period sessions
  const slots: ParsedTimetableSlot[] = [];
  sessionBuckets.forEach((bucket) => {
    const uniqueCourses = Array.from(
      new Map(bucket.allocations.map((a) => [a.courseCode, a])).values()
    );
    const hasPractical = bucket.allocations.some((a) => a.sessionType === 'Practical');
    const primary = uniqueCourses[0];

    const combinedCode =
      uniqueCourses.length > 1
        ? uniqueCourses.map((c) => c.courseAbbreviation || c.courseCode).join(' / ')
        : primary.courseCode;

    const combinedTitle =
      uniqueCourses.length > 1
        ? uniqueCourses.map((c) => c.courseTitle).join(' / ')
        : primary.courseTitle;

    const facultyLabels = Array.from(
      new Set(bucket.allocations.map(formatFacultyAssignment).filter(Boolean))
    );

    slots.push({
      dayOrderCode: bucket.dayOrderCode,
      periodNumber: bucket.periodNumber,
      startTime: bucket.startTime,
      endTime: bucket.endTime,
      subjectCode: combinedCode,
      primaryCourseCode: primary.courseCode,
      subjectName: combinedTitle,
      sessionType: hasPractical ? 'Lab' : toSubjectSessionType(primary.sessionType),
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

  // Build deduplicated Subject Master records for Supabase persistence
  const subjectMap = new Map<string, ParsedTimetableSubject>();
  const facultyByCourse = new Map<string, Set<string>>();

  slots.forEach((slot) => {
    slot.allocations.forEach((alloc) => {
      const fName = alloc.facultyFullName || alloc.facultyInitial;
      if (!fName) return;
      if (!facultyByCourse.has(alloc.courseCode)) {
        facultyByCourse.set(alloc.courseCode, new Set());
      }
      facultyByCourse.get(alloc.courseCode)!.add(fName);
    });
  });

  slots.forEach((slot) => {
    slot.allocations.forEach((alloc) => {
      if (!subjectMap.has(alloc.courseCode)) {
        subjectMap.set(alloc.courseCode, {
          code: alloc.courseCode,
          name: alloc.courseTitle,
          sessionType: toSubjectSessionType(alloc.sessionType),
          facultyName: Array.from(facultyByCourse.get(alloc.courseCode) || []).join(', '),
          color: SUBJECT_COLORS[subjectMap.size % SUBJECT_COLORS.length],
        });
      }
    });
  });

  courseMaster.forEach((cm) => {
    if (!subjectMap.has(cm.courseCode)) {
      subjectMap.set(cm.courseCode, {
        code: cm.courseCode,
        name: cm.courseTitle,
        sessionType: toSubjectSessionType(cm.courseType),
        facultyName: Array.from(facultyByCourse.get(cm.courseCode) || []).join(', '),
        color: SUBJECT_COLORS[subjectMap.size % SUBJECT_COLORS.length],
      });
    }
  });

  const seenDos = Array.from(new Set(slots.map((s) => s.dayOrderCode)));
  const dayOrderCodes =
    seenDos.length > 0 ? seenDos.sort((a, b) => a.localeCompare(b)) : ['A', 'B', 'C', 'D', 'E', 'F'];

  const totalPeriodsPerDay = TIMETABLE_PERIOD_COUNT;

  if (slots.length === 0 && errors.length === 0) {
    errors.push('No valid timetable allocations were found in the Timetable sheet.');
  }

  const detectedAcademicPeriod = Array.from(academicPeriods)[0];
  const detectedClassCode = Array.from(classCodes)[0];
  const inferred = inferMetadataFromAcademicPeriod(detectedAcademicPeriod);

  return {
    fileName: file.name,
    fileSize: file.size,
    detectedAcademicPeriod,
    detectedAcademicYear: inferred.academicYear,
    detectedSemester: inferred.semesterName,
    detectedClassCode,
    detectedStartDate: inferred.startDate,
    detectedEndDate: inferred.endDate,
    coursesCount: subjectMap.size,
    facultyCount:
      facultyMaster.length ||
      new Set(slots.flatMap((s) => s.allocations.map((a) => a.facultyInitial || a.facultyFullName).filter(Boolean))).size,
    allocationCount,
    dayOrderCodes,
    totalPeriodsPerDay,
    courseMaster,
    facultyMaster,
    subjects: Array.from(subjectMap.values()),
    slots,
    warnings,
    errors,
    isValid: errors.length === 0 && slots.length > 0,
  };
}

/**
 * Downloads the centralized Sample Format Excel workbook (Timetable, Course Master, Faculty Master, Instructions).
 */
export async function downloadTimetableTemplate(): Promise<void> {
  await downloadTimetableSampleFormat();
}
