import type ExcelJS from 'exceljs';

export const UNIVERSAL_TIMETABLE_TEMPLATE_FILENAME = 'Repz_I_MCA_Timetable_Import_Template.xlsx';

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
  // ExcelJS exposes internal dataValidations map by range ref
  (ws as unknown as { dataValidations: { add: (ref: string, val: ExcelJS.DataValidation) => void } })
    .dataValidations.add(sqref, validation);
}

/**
 * Builds a clean, reusable, universal 4-sheet Excel Timetable workbook
 * with zero hardcoded semester data and dynamic cross-sheet dropdowns.
 */
export async function buildUniversalTimetableWorkbook(): Promise<ExcelJS.Workbook> {
  const ExcelJSModule = await import('exceljs');
  const Excel = ExcelJSModule.default || ExcelJSModule;
  const wb = new Excel.Workbook();

  wb.creator = 'Repz Timetable System';
  wb.created = new Date();
  wb.modified = new Date();

  // =========================================================================
  // SHEET 1: Timetable (Blank Reusable Data Entry Sheet — Zero Merged Cells)
  // =========================================================================
  const wsTimetable = wb.addWorksheet('Timetable', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  wsTimetable.columns = [
    { header: 'Academic Year', key: 'academicYear', width: 16 },
    { header: 'Semester', key: 'semester', width: 26 },
    { header: 'Class', key: 'classCode', width: 14 },
    { header: 'Day Order', key: 'dayOrder', width: 12 },
    { header: 'Period', key: 'period', width: 10 },
    { header: 'Course Code', key: 'courseCode', width: 16 },
    { header: 'Faculty Initial', key: 'facultyInitial', width: 16 },
    { header: 'Session Type', key: 'sessionType', width: 15 },
    { header: 'Batch', key: 'batch', width: 14 },
    { header: 'Elective Group', key: 'electiveGroup', width: 16 },
  ];
  styleHeaderRow(wsTimetable.getRow(1), '0878D1');
  wsTimetable.autoFilter = 'A1:J1';

  // Dropdown validations spanning rows 2..1000 so new records never hit hard limits
  applyRangeValidation(wsTimetable, `D2:D${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"A,B,C,D,E,F"'],
    showInputMessage: true,
    promptTitle: 'Day Order',
    prompt: 'Select A–F or enter custom day-order pattern code.',
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Day Order Check',
    error: 'Standard Day Orders are A–F. Confirm if using a custom pattern.',
  });

  applyRangeValidation(wsTimetable, `E2:E${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"1,2,3,4,5"'],
    showInputMessage: true,
    promptTitle: 'Period',
    prompt: 'Select Period 1–5 (or enter 6–8 if applicable).',
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Period Check',
    error: 'Standard periods are 1–5. Confirm if entering an extra period.',
  });

  applyRangeValidation(wsTimetable, `F2:F${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`'Course Master'!$A$2:$A$${MAX_DATA_ROW}`],
    showInputMessage: true,
    promptTitle: 'Course Code',
    prompt: 'Select a Course Code defined in the Course Master sheet.',
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Course Master Reference',
    error: 'Course Code should exist on the Course Master sheet.',
  });

  applyRangeValidation(wsTimetable, `G2:G${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: [`'Faculty Master'!$A$2:$A$${MAX_DATA_ROW}`],
    showInputMessage: true,
    promptTitle: 'Faculty Initial',
    prompt: 'Select a Faculty Initial defined in the Faculty Master sheet.',
    showErrorMessage: true,
    errorStyle: 'warning',
    errorTitle: 'Faculty Master Reference',
    error: 'Faculty Initial should exist on the Faculty Master sheet.',
  });

  applyRangeValidation(wsTimetable, `H2:H${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"Theory,Practical,Elective"'],
    showInputMessage: true,
    promptTitle: 'Session Type',
    prompt: 'Select Theory, Practical, or Elective.',
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Session Type',
    error: 'Please select Theory, Practical, or Elective from the dropdown.',
  });

  // =========================================================================
  // SHEET 2: Course Master (Blank Reusable Master Sheet — Zero Merged Cells)
  // =========================================================================
  const wsCourses = wb.addWorksheet('Course Master', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  wsCourses.columns = [
    { header: 'Course Code', key: 'courseCode', width: 18 },
    { header: 'Course Abbreviation', key: 'courseAbbreviation', width: 22 },
    { header: 'Course Title', key: 'courseTitle', width: 44 },
    { header: 'Course Type', key: 'courseType', width: 16 },
  ];
  styleHeaderRow(wsCourses.getRow(1), '005A9E');
  wsCourses.autoFilter = 'A1:D1';

  applyRangeValidation(wsCourses, `D2:D${MAX_DATA_ROW}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"Theory,Practical,Elective"'],
    showErrorMessage: true,
    errorStyle: 'stop',
    errorTitle: 'Invalid Course Type',
    error: 'Select Theory, Practical, or Elective.',
  });

  // =========================================================================
  // SHEET 3: Faculty Master (Blank Reusable Master Sheet — Zero Merged Cells)
  // =========================================================================
  const wsFaculty = wb.addWorksheet('Faculty Master', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  wsFaculty.columns = [
    { header: 'Faculty Initial', key: 'facultyInitial', width: 18 },
    { header: 'Faculty Full Name', key: 'facultyFullName', width: 40 },
  ];
  styleHeaderRow(wsFaculty.getRow(1), '005A9E');
  wsFaculty.autoFilter = 'A1:B1';

  // =========================================================================
  // SHEET 4: Instructions (How to fill columns + Generic Examples)
  // =========================================================================
  const wsHelp = wb.addWorksheet('Instructions', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  wsHelp.columns = [
    { header: 'Sheet / Column', key: 'field', width: 28 },
    { header: 'Required', key: 'required', width: 12 },
    { header: 'Description & Rules', key: 'description', width: 62 },
    { header: 'Example Value', key: 'example', width: 32 },
  ];
  styleHeaderRow(wsHelp.getRow(1), '0F172A');

  const instructionRows = [
    ['SETUP ORDER', 'Info', '1) Fill Faculty Master -> 2) Fill Course Master -> 3) Fill Timetable rows. Dropdowns update automatically as you add rows up to row 1000.', '—'],
    ['DATA INTEGRITY', 'Rule', 'Do NOT merge cells in Timetable, Course Master, or Faculty Master sheets. Each row in Timetable represents one faculty allocation for one period.', '—'],
    ['Course Master -> Course Code', 'Yes', 'Unique course identifier used in Timetable dropdowns.', '24MCA101'],
    ['Course Master -> Course Abbreviation', 'Optional', 'Short code/abbreviation shown in compact period pills.', 'ADS'],
    ['Course Master -> Course Title', 'Yes', 'Full official subject title.', 'Advanced Data Structures'],
    ['Course Master -> Course Type', 'Yes', 'Choose Theory, Practical, or Elective from the dropdown.', 'Theory'],
    ['Faculty Master -> Faculty Initial', 'Yes', 'Short unique initial used in Timetable dropdowns.', 'RK'],
    ['Faculty Master -> Faculty Full Name', 'Yes', 'Full name of the faculty member.', 'Dr. R. Karthik'],
    ['Timetable -> Academic Year', 'Yes', 'Academic year span for this timetable.', '2026-2027'],
    ['Timetable -> Semester', 'Yes', 'Semester name or term duration.', 'Semester I (Nov 2026 - Apr 2027)'],
    ['Timetable -> Class', 'Yes', 'Class or section code.', 'I MCA'],
    ['Timetable -> Day Order', 'Yes', 'Select Day Order A–F from dropdown (supports custom day orders too).', 'A'],
    ['Timetable -> Period', 'Yes', 'Select Period 1–5 from dropdown (or 6–8 if applicable).', '1'],
    ['Timetable -> Course Code', 'Yes', 'Select from Course Master dropdown.', '24MCA101'],
    ['Timetable -> Faculty Initial', 'Yes', 'Select from Faculty Master dropdown.', 'RK'],
    ['Timetable -> Session Type', 'Yes', 'Select Theory, Practical, or Elective.', 'Theory'],
    ['Timetable -> Batch', 'Optional', 'For Practical splits (e.g. Batch 1, Batch 2), add one row per faculty/batch with the SAME Day Order and Period. Repz keeps them in one session.', 'Batch 1'],
    ['Timetable -> Elective Group', 'Optional', 'For parallel Elective courses in the same period, add one row per elective option with its group name.', 'Elective-1'],
    ['MULTI-FACULTY PRACTICALS', 'Example', 'Day Order B, Period 4, 24MCA106L: Row 1 has Faculty AA (Batch 1), Row 2 has Faculty BB (Batch 2). Both rows appear under one Period 4 session in Repz.', '2 rows for same (DO, Period)'],
  ];

  instructionRows.forEach((vals, idx) => {
    const row = wsHelp.addRow(vals);
    row.alignment = { vertical: 'top', wrapText: true };
    if (idx < 2 || idx === instructionRows.length - 1) {
      row.font = { bold: true, color: { argb: 'FF005A9E' } };
      row.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFEAF4FC' },
      };
    }
  });

  return wb;
}

/**
 * Generates and downloads the latest universal blank Excel timetable template in the browser.
 */
export async function downloadUniversalTimetableTemplate(): Promise<void> {
  const wb = await buildUniversalTimetableWorkbook();
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = UNIVERSAL_TIMETABLE_TEMPLATE_FILENAME;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
