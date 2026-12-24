import type ExcelJS from 'exceljs';
import type { DayOrder, PeriodSlot, Semester, Subject } from '../types';
import { DEFAULT_PERIOD_TIMES, getDefaultPeriodTiming } from './timetableService';

export const TIMETABLE_WORKBOOK_FILENAME = 'Repz_Timetable_Sample_Format.xlsx';

/**
 * Single Centralized Excel Template Definition
 * Shared across Sample Format generation, Upload parsing, Validation, and Export.
 */
export const TIMETABLE_SHEET_NAMES = {
  timetable: 'Timetable',
  courseMaster: 'Course Master',
  facultyMaster: 'Faculty Master',
  instructions: 'Instructions',
} as const;

export const TIMETABLE_COLUMNS = [
  'Academic Period',
  'Class',
  'Day Order',
  'Period No.',
  'Timing',
  'Course Abbreviation',
  'Course Code',
  'Course Title',
  'Session Type',
  'Batch / Group',
  'Faculty Initial',
  'Faculty Full Name',
  'Notes',
] as const;

export const COURSE_MASTER_COLUMNS = [
  'Course Abbreviation',
  'Course Code',
  'Course Title',
  'Course Type',
  'Notes',
] as const;

export const FACULTY_MASTER_COLUMNS = [
  'Faculty Initial',
  'Faculty Full Name',
] as const;

export const INSTRUCTIONS_COLUMNS = [
  'Section / Column',
  'Required',
  'How to Fill & Practical Allocation Rules',
  'Example',
] as const;

export const ALLOWED_DAY_ORDERS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export const ALLOWED_PERIODS = ['1', '2', '3', '4', '5'] as const;
export const ALLOWED_TIMINGS = DEFAULT_PERIOD_TIMES.map(
  (t) => `${t.startTime} – ${t.endTime}`
);
export const ALLOWED_SESSION_TYPES = ['Theory', 'Practical', 'Elective'] as const;

const MAX_DATA_ROW = 1000;

function styleHeaderRow(row: ExcelJS.Row, fillHex = '0878D1') {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = {
      name: 'Calibri',
      size: 11,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: `FF${fillHex}` },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD0D7DE' } },
      bottom: { style: 'medium', color: { argb: 'FF005A9E' } },
      left: { style: 'thin', color: { argb: 'FFD0D7DE' } },
      right: { style: 'thin', color: { argb: 'FFD0D7DE' } },
    };
  });
}

function applyRangeValidation(
  ws: ExcelJS.Worksheet,
  sqref: string,
  validation: ExcelJS.DataValidation
) {
  (ws as unknown as { dataValidations: { add: (ref: string, val: ExcelJS.DataValidation) => void } })
    .dataValidations.add(sqref, validation);
}

function createBaseFourSheets(Excel: typeof ExcelJS) {
  const wb = new Excel.Workbook();
  wb.creator = 'Repz Timetable System';
  wb.created = new Date();
  wb.modified = new Date();

  // Sheet 1: Timetable (exact 13 columns)
  const wsTimetable = wb.addWorksheet(TIMETABLE_SHEET_NAMES.timetable, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const ttWidths = [28, 14, 12, 12, 24, 20, 15, 36, 15, 16, 15, 26, 36];
  wsTimetable.columns = TIMETABLE_COLUMNS.map((header, i) => ({
    header,
    key: `col_${i}`,
    width: ttWidths[i] || 18,
  }));
  styleHeaderRow(wsTimetable.getRow(1), '0878D1');
  wsTimetable.autoFilter = 'A1:M1';

  // Dropdown validations on Sheet 1
  applyRangeValidation(wsTimetable, `C2:C${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${ALLOWED_DAY_ORDERS.join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Day Order',
    error: 'Select A–F or enter custom day order code.',
  });

  applyRangeValidation(wsTimetable, `D2:D${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${ALLOWED_PERIODS.join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Period No.',
    error: 'Select Period 1–5.',
  });

  applyRangeValidation(wsTimetable, `E2:E${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${ALLOWED_TIMINGS.join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Period Timing',
    error: 'Select a valid period timing (automatically assigned from Period No. during upload).',
  });

  applyRangeValidation(wsTimetable, `G2:G${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`'${TIMETABLE_SHEET_NAMES.courseMaster}'!$B$2:$B$${MAX_DATA_ROW}`],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Course Code',
    error: 'Select a Course Code listed in Course Master.',
  });

  applyRangeValidation(wsTimetable, `I2:I${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${ALLOWED_SESSION_TYPES.join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Session Type',
    error: 'Session Type must be Theory, Practical, or Elective.',
  });

  applyRangeValidation(wsTimetable, `K2:K${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`'${TIMETABLE_SHEET_NAMES.facultyMaster}'!$A$2:$A$${MAX_DATA_ROW}`],
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Faculty Initial',
    error: 'Select a Faculty Initial listed in Faculty Master.',
  });

  // Sheet 2: Course Master (exact 5 columns)
  const wsCourses = wb.addWorksheet(TIMETABLE_SHEET_NAMES.courseMaster, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const cmWidths = [22, 16, 40, 15, 34];
  wsCourses.columns = COURSE_MASTER_COLUMNS.map((header, i) => ({
    header,
    key: `cm_${i}`,
    width: cmWidths[i] || 18,
  }));
  styleHeaderRow(wsCourses.getRow(1), '005A9E');
  wsCourses.autoFilter = 'A1:E1';

  applyRangeValidation(wsCourses, `D2:D${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`"${ALLOWED_SESSION_TYPES.join(',')}"`],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Course Type',
    error: 'Course Type must be Theory, Practical, or Elective.',
  });

  // Sheet 3: Faculty Master (exact 2 columns)
  const wsFaculty = wb.addWorksheet(TIMETABLE_SHEET_NAMES.facultyMaster, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsFaculty.columns = FACULTY_MASTER_COLUMNS.map((header, i) => ({
    header,
    key: `fm_${i}`,
    width: i === 0 ? 18 : 38,
  }));
  styleHeaderRow(wsFaculty.getRow(1), '005A9E');
  wsFaculty.autoFilter = 'A1:B1';

  // Sheet 4: Instructions
  const wsHelp = wb.addWorksheet(TIMETABLE_SHEET_NAMES.instructions, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsHelp.columns = INSTRUCTIONS_COLUMNS.map((header, i) => ({
    header,
    key: `help_${i}`,
    width: [30, 12, 64, 34][i] || 20,
  }));
  styleHeaderRow(wsHelp.getRow(1), '0F172A');

  const instructionRows = [
    ['SAMPLE FORMAT NOTICE', 'Info', 'The rows included in Timetable, Course Master, and Faculty Master are clearly marked as [EXAMPLE] rows. Edit or replace them with your actual semester schedule before uploading.', 'EXAMPLE: Nov 2026 - Apr 2027'],
    ['RECOMMENDED ORDER', 'Info', '1) Update Faculty Master -> 2) Update Course Master -> 3) Fill Timetable rows. Dropdowns automatically cover rows 2 to 1000.', '—'],
    ['NO MERGED CELLS', 'Rule', 'Never merge cells in Timetable, Course Master, or Faculty Master. Each row represents one faculty or batch allocation for a period.', '—'],
    ['Timetable -> Academic Period', 'Yes', 'Academic term/semester label (e.g. Nov 2026 - Apr 2027 or 2026-2027 Sem I). Repz auto-detects term name and dates.', 'Nov 2026 - Apr 2027'],
    ['Timetable -> Class', 'Yes', 'Target class code or section.', 'I MCA'],
    ['Timetable -> Day Order', 'Yes', 'Day order letter (A–F dropdown, or custom code).', 'A'],
    ['Timetable -> Period No.', 'Yes', 'Period number (1–5 dropdown).', '1'],
    ['Timetable -> Timing', 'Optional', 'Period timing automatically assigned from Period No. (P1: 8:30 AM – 9:25 AM, P2: 9:25 AM – 10:20 AM, P3: 10:20 AM – 11:15 AM, P4: 11:30 AM – 12:25 PM, P5: 12:25 PM – 1:00 PM).', '8:30 AM – 9:25 AM'],
    ['Timetable -> Course Abbreviation', 'Optional', 'Short subject abbreviation shown on mobile cards & period pills.', 'ADS'],
    ['Timetable -> Course Code', 'Yes', 'Official course code (must match Course Master for validation).', '26MCA101'],
    ['Timetable -> Course Title', 'Yes', 'Full course title (auto-resolved from Course Master if omitted).', 'Advanced Data Structures'],
    ['Timetable -> Session Type', 'Yes', 'Must be Theory, Practical, or Elective.', 'Practical'],
    ['Timetable -> Batch / Group', 'Optional', 'Use for Practical batches (Batch 1, Batch 2) or Elective groups (Elective Group A).', 'Batch 1'],
    ['Timetable -> Faculty Initial', 'Optional', 'Short faculty initial matching Faculty Master.', 'RK'],
    ['Timetable -> Faculty Full Name', 'Optional', 'Full faculty name (auto-resolved from Faculty Master via Faculty Initial if left blank).', 'Dr. R. Karthik'],
    ['Timetable -> Notes', 'Optional', 'Room number or remarks (e.g. Lab-1 / LH-302).', 'MCA Lab-1'],
    ['PRACTICAL ALLOCATION RULE', 'Rule', 'When multiple faculty members handle the same practical period or different batches, add SEPARATE rows with the SAME Day Order and Period No. Repz automatically groups them into one timetable period session without merging batches.', 'DO A, Period 4: Row1 (RK, Batch 1) + Row2 (AK, Batch 2)'],
    ['ELECTIVE ALLOCATION RULE', 'Rule', 'For parallel Elective courses held in the same period, add one row per Elective option with Batch / Group set (e.g. Elective Group A, Elective Group B).', 'DO B, Period 2: 26MCAE1A + 26MCAE1B'],
  ];

  instructionRows.forEach((vals, idx) => {
    const row = wsHelp.addRow(vals);
    row.alignment = { vertical: 'top', wrapText: true };
    if (idx < 3 || idx >= instructionRows.length - 2) {
      row.font = { bold: true, color: { argb: 'FF005A9E' } };
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFEAF4FC' },
      };
    }
  });

  return { wb, wsTimetable, wsCourses, wsFaculty };
}

/**
 * Generates the Sample Format Excel workbook with the exact 4-sheet structure,
 * demonstrating Theory, Practical, Multiple Faculty, Batch/Group, and Elective examples.
 */
export async function buildSampleTimetableWorkbook(): Promise<ExcelJS.Workbook> {
  const ExcelJSModule = await import('exceljs');
  const Excel = ExcelJSModule.default || ExcelJSModule;
  const { wb, wsTimetable, wsCourses, wsFaculty } = createBaseFourSheets(Excel);

  // Sample Faculty Master rows (marked as examples)
  wsFaculty.addRows([
    ['RK', 'Dr. R. Karthik [EXAMPLE]'],
    ['SN', 'Prof. S. Nandhini [EXAMPLE]'],
    ['MP', 'Dr. M. Prakash [EXAMPLE]'],
    ['AK', 'Prof. A. Kavitha [EXAMPLE]'],
    ['VR', 'Prof. V. Ramesh [EXAMPLE]'],
  ]);

  // Sample Course Master rows (Course Abbreviation, Course Code, Course Title, Course Type, Notes)
  wsCourses.addRows([
    ['ADS', '26MCA101', 'Advanced Data Structures [EXAMPLE]', 'Theory', '[EXAMPLE] Core theory subject'],
    ['DBMS', '26MCA102', 'Database Management Systems [EXAMPLE]', 'Theory', '[EXAMPLE] Core theory subject'],
    ['ADS Lab', '26MCA104P', 'Algorithms Practical [EXAMPLE]', 'Practical', '[EXAMPLE] Split across Batch 1 & Batch 2'],
    ['CLOUD', '26MCAE1A', 'Cloud Computing [EXAMPLE]', 'Elective', '[EXAMPLE] Elective Group A option'],
    ['ML', '26MCAE1B', 'Machine Learning [EXAMPLE]', 'Elective', '[EXAMPLE] Elective Group B option'],
  ]);

  // Sample Timetable rows demonstrating Theory, Practical + Multi-Faculty + Batches, Electives, and Period 1–5 Timings
  const samplePeriod = 'EXAMPLE: Nov 2026 - Apr 2027 (Sem I)';
  const sampleClass = 'I MCA';
  wsTimetable.addRows([
    [samplePeriod, sampleClass, 'A', 1, getDefaultPeriodTiming(1).label, 'ADS', '26MCA101', 'Advanced Data Structures [EXAMPLE]', 'Theory', '', 'RK', 'Dr. R. Karthik [EXAMPLE]', '[EXAMPLE] Theory session in LH-301'],
    [samplePeriod, sampleClass, 'A', 2, getDefaultPeriodTiming(2).label, 'DBMS', '26MCA102', 'Database Management Systems [EXAMPLE]', 'Theory', '', 'SN', 'Prof. S. Nandhini [EXAMPLE]', '[EXAMPLE] Theory session in LH-302'],
    [samplePeriod, sampleClass, 'A', 3, getDefaultPeriodTiming(3).label, 'ADS', '26MCA101', 'Advanced Data Structures [EXAMPLE]', 'Theory', '', 'RK', 'Dr. R. Karthik [EXAMPLE]', '[EXAMPLE] Theory session in LH-301'],
    [samplePeriod, sampleClass, 'A', 4, getDefaultPeriodTiming(4).label, 'ADS Lab', '26MCA104P', 'Algorithms Practical [EXAMPLE]', 'Practical', 'Batch 1', 'RK', 'Dr. R. Karthik [EXAMPLE]', '[EXAMPLE] Multi-faculty Practical (Batch 1) • Lab-1'],
    [samplePeriod, sampleClass, 'A', 4, getDefaultPeriodTiming(4).label, 'ADS Lab', '26MCA104P', 'Algorithms Practical [EXAMPLE]', 'Practical', 'Batch 2', 'AK', 'Prof. A. Kavitha [EXAMPLE]', '[EXAMPLE] Multi-faculty Practical (Batch 2) • Lab-2'],
    [samplePeriod, sampleClass, 'A', 5, getDefaultPeriodTiming(5).label, 'DBMS', '26MCA102', 'Database Management Systems [EXAMPLE]', 'Theory', '', 'SN', 'Prof. S. Nandhini [EXAMPLE]', '[EXAMPLE] Period 5 session in LH-302'],
    [samplePeriod, sampleClass, 'B', 1, getDefaultPeriodTiming(1).label, 'DBMS', '26MCA102', 'Database Management Systems [EXAMPLE]', 'Theory', '', 'SN', 'Prof. S. Nandhini [EXAMPLE]', '[EXAMPLE] Theory session in LH-302'],
    [samplePeriod, sampleClass, 'B', 2, getDefaultPeriodTiming(2).label, 'CLOUD', '26MCAE1A', 'Cloud Computing [EXAMPLE]', 'Elective', 'Elective Group A', 'MP', 'Dr. M. Prakash [EXAMPLE]', '[EXAMPLE] Parallel Elective option A • LH-303'],
    [samplePeriod, sampleClass, 'B', 2, getDefaultPeriodTiming(2).label, 'ML', '26MCAE1B', 'Machine Learning [EXAMPLE]', 'Elective', 'Elective Group B', 'VR', 'Prof. V. Ramesh [EXAMPLE]', '[EXAMPLE] Parallel Elective option B • LH-304'],
  ]);

  return wb;
}

/**
 * Exports an existing Repz semester timetable using the exact same centralized 4-sheet schema.
 */
export async function exportSemesterTimetableWorkbook(params: {
  semester: Semester;
  classCode: string;
  dayOrders: DayOrder[];
  subjects: Subject[];
  slots: PeriodSlot[];
}): Promise<ExcelJS.Workbook> {
  const ExcelJSModule = await import('exceljs');
  const Excel = ExcelJSModule.default || ExcelJSModule;
  const { wb, wsTimetable, wsCourses, wsFaculty } = createBaseFourSheets(Excel);

  const academicPeriod = `${params.semester.name} (${params.semester.academicYear})`;
  const facultySeen = new Map<string, string>();

  // Populate Course Master
  params.subjects.forEach((sub) => {
    const cType =
      sub.sessionType === 'Lab' ? 'Practical' : 'Theory';
    wsCourses.addRow([sub.code, sub.code, sub.name, cType, '']);
  });

  // Populate Timetable & Faculty Master from slots (preserving all separate allocations)
  const doById = new Map(params.dayOrders.map((d) => [d.id, d.code]));
  params.slots.forEach((slot) => {
    const doCode = doById.get(slot.dayOrderId) || '';
    if (!doCode) return;
    const timingLabel = getDefaultPeriodTiming(slot.periodNumber).label;

    if (slot.allocations && slot.allocations.length > 0) {
      slot.allocations.forEach((alloc) => {
        if (alloc.facultyInitial || alloc.facultyFullName) {
          const init = (alloc.facultyInitial || alloc.facultyFullName || '').slice(0, 6).toUpperCase();
          if (init && !facultySeen.has(init)) {
            facultySeen.set(init, alloc.facultyFullName || init);
          }
        }
        wsTimetable.addRow([
          alloc.academicPeriod || academicPeriod,
          alloc.classCode || params.classCode,
          doCode,
          slot.periodNumber,
          timingLabel,
          alloc.courseAbbreviation || alloc.courseCode,
          alloc.courseCode,
          alloc.courseTitle,
          alloc.sessionType,
          alloc.batchGroup || '',
          alloc.facultyInitial || '',
          alloc.facultyFullName || '',
          alloc.notes || slot.room || '',
        ]);
      });
    } else if (slot.subjectCode || slot.subjectName) {
      wsTimetable.addRow([
        academicPeriod,
        params.classCode,
        doCode,
        slot.periodNumber,
        timingLabel,
        slot.subjectCode || '',
        slot.subjectCode || '',
        slot.subjectName || '',
        slot.sessionType === 'Lab' ? 'Practical' : 'Theory',
        '',
        '',
        slot.facultyName || '',
        slot.room || '',
      ]);
    }
  });

  facultySeen.forEach((fullName, initial) => {
    wsFaculty.addRow([initial, fullName]);
  });

  return wb;
}

async function triggerWorkbookDownload(wb: ExcelJS.Workbook, fileName: string): Promise<void> {
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Downloads the Sample Format Excel workbook with all 4 sheets & example rows.
 */
export async function downloadTimetableSampleFormat(): Promise<void> {
  const wb = await buildSampleTimetableWorkbook();
  await triggerWorkbookDownload(wb, TIMETABLE_WORKBOOK_FILENAME);
}

export async function downloadExportedTimetable(params: {
  semester: Semester;
  classCode: string;
  dayOrders: DayOrder[];
  subjects: Subject[];
  slots: PeriodSlot[];
}): Promise<void> {
  const wb = await exportSemesterTimetableWorkbook(params);
  const safeName = params.semester.name.replace(/[^a-zA-Z0-9-_]+/g, '_');
  await triggerWorkbookDownload(wb, `Repz_${safeName}_Timetable.xlsx`);
}
