import * as XLSX from 'xlsx';
import { Subject } from '../types';
import { DEFAULT_PERIOD_TIMES } from './timetableService';

export interface ParsedTimetableSlot {
  dayOrderCode: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectCode: string;
  subjectName: string;
  sessionType: Subject['sessionType'];
  facultyName: string;
  room: string;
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
  dayOrderCodes: string[];
  totalPeriodsPerDay: number;
  subjects: ParsedTimetableSubject[];
  slots: ParsedTimetableSlot[];
  warnings: string[];
  errors: string[];
  isValid: boolean;
}

const SUBJECT_COLORS = ['#0878D1', '#005A9E', '#0284C7', '#0EA5E9', '#0369A1', '#2563EB'];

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
  if (/^[A-Z]{1,2}$/.test(str)) return str;
  return '';
}

function normalizeSessionType(raw: unknown): Subject['sessionType'] {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('lab')) return 'Lab';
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

  // Extract trailing room in brackets or parentheses e.g. "CS501 - OS (LH-302)" or "[Lab-1]"
  const roomMatch = working.match(/[([]\s*([A-Za-z0-9-/\s]{2,20})\s*[)\]]\s*$/);
  if (roomMatch && roomMatch[1]) {
    room = roomMatch[1].trim();
    working = working.slice(0, roomMatch.index).trim();
  }

  let subjectCode = '';
  let subjectName = working;

  // Split "CS501 - Operating Systems" or "CS501: Operating Systems" or "CS501\nOperating Systems"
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

  const sessionType: Subject['sessionType'] = /lab/i.test(working)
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

/**
 * Parses an Excel (.xlsx/.xls/.csv) Semester Timetable file (A-F day orders)
 * Supports both Row-based format and Matrix grid format.
 */
export async function parseTimetableExcelFile(file: File): Promise<TimetableImportPreview> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];

  if (!worksheet) {
    throw new Error('The uploaded workbook does not contain any readable sheets.');
  }

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });
  if (rows.length === 0) {
    throw new Error('The uploaded timetable sheet is empty.');
  }

  const headers = Object.keys(rows[0] || {});
  const lowerHeaders = headers.map((h) => h.trim().toLowerCase());

  const dayOrderCol = headers.find((h) => /day\s*order|dayorder|^day$|^order$/i.test(h.trim()));
  const periodCol = headers.find((h) => /^period(\s*no|\s*number)?$|^p\.?no$/i.test(h.trim()));
  const matrixPeriodCols = headers.filter((h) => /^(period|p)\s*[-_:]?\s*[1-8]\b/i.test(h.trim()));

  const slots: ParsedTimetableSlot[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  if (periodCol && dayOrderCol) {
    // Format B: Structured row-wise timetable
    const startCol = headers.find((h) => /start/i.test(h));
    const endCol = headers.find((h) => /end/i.test(h));
    const codeCol = headers.find((h) => /sub(ject)?\s*code|^code$/i.test(h.trim()));
    const nameCol = headers.find((h) => /sub(ject)?\s*name|^subject$|^course$/i.test(h.trim()));
    const typeCol = headers.find((h) => /type|session/i.test(h));
    const facultyCol = headers.find((h) => /faculty|teacher|staff/i.test(h));
    const roomCol = headers.find((h) => /room|venue|hall|lab/i.test(h));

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

      if (!rawName && !rawCode) {
        // Free / unassigned period row is permitted
        return;
      }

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

      slots.push({
        dayOrderCode: doCode,
        periodNumber: pNum,
        startTime: (startCol && String(row[startCol] || '').trim()) || defaultTime.startTime,
        endTime: (endCol && String(row[endCol] || '').trim()) || defaultTime.endTime,
        subjectCode,
        subjectName,
        sessionType: typeCol ? normalizeSessionType(row[typeCol]) : 'Lecture',
        facultyName: facultyCol ? String(row[facultyCol] || '').trim() : '',
        room: (roomCol && String(row[roomCol] || '').trim()) || 'LH-302',
      });
    });
  } else if (dayOrderCol && matrixPeriodCols.length > 0) {
    // Format A: Matrix grid (Day Orders A-F as rows, Period 1..N as columns)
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

        slots.push({
          dayOrderCode: doCode,
          periodNumber: pNum,
          startTime: defaultTime.startTime,
          endTime: defaultTime.endTime,
          subjectCode: parsed.subjectCode,
          subjectName: parsed.subjectName,
          sessionType: parsed.sessionType,
          facultyName: '',
          room: parsed.room,
        });
      });
    });
  } else {
    errors.push(
      `Unrecognized Excel columns (${lowerHeaders.join(', ')}). Use either "Day Order" + "Period 1..Period 5" columns (Matrix) or "Day Order", "Period", "Subject Code", "Subject Name" columns.`
    );
  }

  // Deduplicate Day Orders preserving A-F order first
  const seenDos = Array.from(new Set(slots.map((s) => s.dayOrderCode)));
  const dayOrderCodes =
    seenDos.length > 0
      ? seenDos.sort((a, b) => a.localeCompare(b))
      : ['A', 'B', 'C', 'D', 'E', 'F'];

  const maxPeriod = slots.reduce((max, s) => Math.max(max, s.periodNumber), 0);
  const totalPeriodsPerDay = Math.min(Math.max(maxPeriod || 5, 4), 8);

  // Deduplicate subjects
  const subjectMap = new Map<string, ParsedTimetableSubject>();
  slots.forEach((s) => {
    if (!subjectMap.has(s.subjectCode)) {
      subjectMap.set(s.subjectCode, {
        code: s.subjectCode,
        name: s.subjectName,
        sessionType: s.sessionType,
        facultyName: s.facultyName,
        color: SUBJECT_COLORS[subjectMap.size % SUBJECT_COLORS.length],
      });
    }
  });

  if (slots.length === 0 && errors.length === 0) {
    errors.push('No valid period slots were found in the uploaded Excel file.');
  }

  return {
    fileName: file.name,
    fileSize: file.size,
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
 * Downloads a blank Day Order A-F Excel timetable template
 */
export function downloadTimetableTemplate() {
  const rows = ['A', 'B', 'C', 'D', 'E', 'F'].map((code) => ({
    'Day Order': `Day Order ${code}`,
    'Period 1': 'CS501 - Operating Systems (LH-302)',
    'Period 2': 'CS502 - Database Systems (LH-302)',
    'Period 3': 'CS503 - Computer Networks (LH-305)',
    'Period 4': 'CS504 - Software Engineering (LH-302)',
    'Period 5': 'CS505L - Systems Lab (Lab-1)',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 16 },
    { wch: 36 },
    { wch: 36 },
    { wch: 36 },
    { wch: 36 },
    { wch: 36 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Semester Timetable');
  XLSX.writeFile(wb, 'Repz_Semester_Timetable_Template.xlsx');
}
