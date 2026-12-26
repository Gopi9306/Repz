import * as XLSX from 'xlsx';
import { Student } from '../types';
import {
  normalizeHostelOrDayScholar,
  validateStudentEmail,
  validateStudentPhone,
} from './studentValidation';

const MAX_SPREADSHEET_BYTES = 10 * 1024 * 1024;
const MAX_STUDENT_IMPORT_ROWS = 2000;
const ALLOWED_SPREADSHEET_EXT = /\.(xlsx|xls|csv)$/i;
const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function sanitizeSpreadsheetRow(
  row: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(row)) {
    if (!DANGEROUS_OBJECT_KEYS.has(key)) {
      safe[key] = row[key];
    }
  }
  return safe;
}

export interface ImportPreviewRow {
  rowNumber: number;
  registerNumber: string;
  name: string;
  rollNumber?: string;
  email?: string;
  phone?: string;
  umis?: string;
  emis?: string;
  hostelOrDayScholar?: string;
  isValid: boolean;
  validationError?: string;
}

export interface ParseResult {
  validRows: ImportPreviewRow[];
  invalidRows: ImportPreviewRow[];
  detectedColumns: string[];
  totalRows: number;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/**
 * Parses an Excel (.xlsx/.xls) or CSV file into preview rows matching the Student Details structure:
 * Register Number | Student Name | Roll Number | Email | Phone | UMIS | EMIS | Hostel / Day Scholar
 */
export async function parseStudentFile(
  file: File,
  existingRegNos: Set<string>
): Promise<ParseResult> {
  if (!ALLOWED_SPREADSHEET_EXT.test(file.name)) {
    throw new Error('Unsupported file format. Please upload an .xlsx, .xls, or .csv file.');
  }
  if (file.size > MAX_SPREADSHEET_BYTES) {
    throw new Error('File is too large. Please upload a spreadsheet under 10 MB.');
  }

  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];

  if (!worksheet) {
    throw new Error('The uploaded file contains no sheets or data.');
  }

  const rawRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(worksheet, {
      defval: '',
      raw: false,
    })
    .map(sanitizeSpreadsheetRow);

  if (rawRows.length === 0) {
    throw new Error('The uploaded sheet is empty.');
  }
  if (rawRows.length > MAX_STUDENT_IMPORT_ROWS) {
    throw new Error(`Too many rows (${rawRows.length}). Maximum supported per upload is ${MAX_STUDENT_IMPORT_ROWS} students.`);
  }

  const detectedColumns = Object.keys(rawRows[0] || {});

  const findKey = (possibleNames: string[]): string | undefined => {
    return detectedColumns.find((col) =>
      possibleNames.some(
        (p) => col.trim().toLowerCase().replace(/\s+/g, ' ') === p.toLowerCase()
      )
    );
  };

  const regCol = findKey([
    'register number',
    'reg no',
    'reg. no',
    'regno',
    'reg_no',
    'register_number',
    'registration number',
    'reg',
  ]);
  const nameCol = findKey(['student name', 'name', 'full name', 'student_name']);
  const rollCol = findKey(['roll number', 'roll no', 'roll. no', 'rollno', 'roll_number', 'roll']);
  const emailCol = findKey(['email', 'email address', 'college email', 'student email']);
  const phoneCol = findKey(['phone', 'phone number', 'contact', 'mobile', 'mobile number']);
  const umisCol = findKey(['umis', 'umis id', 'umis no', 'umis number', 'umis_id']);
  const emisCol = findKey(['emis', 'emis id', 'emis no', 'emis number', 'emis_id']);
  const hostelCol = findKey([
    'hostel / day scholar',
    'hostel/day scholar',
    'hostel / dayscholar',
    'hostel/dayscholar',
    'hostel or day scholar',
    'hostel_or_day_scholar',
    'hostel_day_scholar',
    'residence',
    'hostel',
  ]);

  const validRows: ImportPreviewRow[] = [];
  const invalidRows: ImportPreviewRow[] = [];
  const seenInBatch = new Set<string>();

  rawRows.forEach((row, index) => {
    const rowNumber = index + 2;
    const regValue = formatCellValue(regCol ? row[regCol] : row['Register Number'] || row['Reg No']);
    const nameValue = formatCellValue(
      nameCol ? row[nameCol] : row['Student Name'] || row['Name']
    );
    const rollValue = formatCellValue(rollCol ? row[rollCol] : row['Roll Number'] || row['Roll No']);
    const emailValue = formatCellValue(emailCol ? row[emailCol] : row['Email']);
    const phoneValue = formatCellValue(phoneCol ? row[phoneCol] : row['Phone']);
    const umisValue = formatCellValue(umisCol ? row[umisCol] : row['UMIS']);
    const emisValue = formatCellValue(emisCol ? row[emisCol] : row['EMIS']);
    const hostelValue = normalizeHostelOrDayScholar(
      formatCellValue(
        hostelCol
          ? row[hostelCol]
          : row['Hostel / Day Scholar'] || row['Residence']
      )
    );

    const normalizedReg = regValue.toUpperCase();
    const emailError = validateStudentEmail(emailValue);
    const phoneError = validateStudentPhone(phoneValue);

    let validationError: string | undefined;

    if (!normalizedReg) {
      validationError = 'Missing Register Number';
    } else if (!nameValue) {
      validationError = 'Missing Student Name';
    } else if (existingRegNos.has(normalizedReg)) {
      validationError = `Register No. "${normalizedReg}" already exists in class`;
    } else if (seenInBatch.has(normalizedReg)) {
      validationError = `Duplicate Register No. "${normalizedReg}" within this file`;
    } else if (emailError) {
      validationError = emailError;
    } else if (phoneError) {
      validationError = phoneError;
    }

    const previewRow: ImportPreviewRow = {
      rowNumber,
      registerNumber: normalizedReg,
      name: nameValue,
      rollNumber: rollValue.toUpperCase(),
      email: emailValue,
      phone: phoneValue,
      umis: umisValue,
      emis: emisValue,
      hostelOrDayScholar: hostelValue,
      isValid: !validationError,
      validationError,
    };

    if (previewRow.isValid) {
      seenInBatch.add(normalizedReg);
      validRows.push(previewRow);
    } else {
      invalidRows.push(previewRow);
    }
  });

  return {
    validRows,
    invalidRows,
    detectedColumns,
    totalRows: rawRows.length,
  };
}

/**
 * Exports current student roster to Excel (.xlsx) using the exact Student Details columns:
 * S.No. | Register Number | Student Name | Roll Number | Email | Phone | UMIS | EMIS | Hostel / Day Scholar
 */
export function exportStudentsToExcel(students: Student[], className: string) {
  const exportData = students.map((stu, index) => ({
    'S.No.': index + 1,
    'Register Number': stu.registerNumber,
    'Student Name': stu.name,
    'Roll Number': stu.rollNumber || '',
    Email: stu.email || '',
    Phone: stu.phone || '',
    UMIS: stu.umis || '',
    EMIS: stu.emis || '',
    'Hostel / Day Scholar': stu.hostelOrDayScholar || '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(exportData);

  const headers = [
    'S.No.',
    'Register Number',
    'Student Name',
    'Roll Number',
    'Email',
    'Phone',
    'UMIS',
    'EMIS',
    'Hostel / Day Scholar',
  ];
  worksheet['!cols'] = headers.map((key) => ({
    wch: key === 'S.No.' ? 8 : Math.max(key.length + 6, 16),
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Students Roster');

  const cleanClassName = className.replace(/[^a-zA-Z0-9-_]/g, '_');
  const filename = `${cleanClassName}_Students_Roster_${new Date().toISOString().split('T')[0]}.xlsx`;

  XLSX.writeFile(workbook, filename);
}

/**
 * Downloads a sample Excel template matching the Student Details structure
 */
export function downloadImportTemplate() {
  const sampleRow = {
    'Register Number': 'REG240101',
    'Student Name': 'Sample Student',
    'Roll Number': '24CS001',
    Email: 'student@college.edu',
    Phone: '+91 98450 00000',
    UMIS: '240100123456',
    EMIS: '330100987654',
    'Hostel / Day Scholar': 'Day Scholar',
  };

  const ws = XLSX.utils.json_to_sheet([sampleRow]);
  ws['!cols'] = Object.keys(sampleRow).map((key) => ({
    wch: Math.max(key.length + 6, 18),
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Roster Template');

  XLSX.writeFile(wb, 'Repz_Student_Import_Template.xlsx');
}
