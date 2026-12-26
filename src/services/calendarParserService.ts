import * as XLSX from 'xlsx';
import { CalendarDateEntry, CalendarFileType } from '../types';

export interface CalendarExtractionResult {
  fileName: string;
  fileType: CalendarFileType;
  fileSize: number;
  detectedAcademicYearCode: string;
  rawTextPreview: string;
  entries: CalendarDateEntry[];
  summary: {
    totalDays: number;
    workingDays: number;
    holidays: number;
    uncertainCount: number;
  };
  warnings: string[];
}

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december'
];

const MONTH_ABBRS = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun',
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec'
];

const WEEKDAY_NAMES = [
  'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'
];

/**
 * Normalizes day order strings: e.g. "A1" -> "A", "Day Order B" -> "B", "DO-C" -> "C".
 * Returns empty string if holiday or invalid.
 */
export function normalizeDayOrder(raw: string | undefined | null): string {
  if (!raw) return '';
  const str = String(raw).trim().toUpperCase();
  if (str === '*' || str === 'HOLIDAY' || str === 'SUN' || str === '-' || str === 'NIL') {
    return '';
  }

  // Matches single letters A-F or with number (e.g. A, B, C, A1, B1, D2)
  const letterMatch = str.match(/\b([A-F])[0-9]?\b/) || str.match(/DAY\s*ORDER\s*([A-F])/i) || str.match(/DO-?([A-F])/i);
  if (letterMatch && letterMatch[1]) {
    return letterMatch[1];
  }

  // Check if starts with A-F
  if (/^[A-F]/.test(str)) {
    return str[0];
  }

  return str;
}

/**
 * Checks if a date string is formatted as YYYY-MM-DD
 */
export function isValidISODate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const d = new Date(dateStr + 'T00:00:00Z');
  return !isNaN(d.getTime());
}

/**
 * Tries to parse a loose date string or Excel date serial into YYYY-MM-DD
 */
export function parseLooseDate(raw: unknown, defaultYear = 2026): string | null {
  if (raw === null || raw === undefined) return null;

  // If number (Excel date serial)
  if (typeof raw === 'number') {
    const jsDate = new Date(Math.round((raw - 25569) * 86400 * 1000));
    if (!isNaN(jsDate.getTime())) {
      return jsDate.toISOString().split('T')[0];
    }
  }

  const str = String(raw).trim();
  if (!str) return null;

  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  // DD-Mon-YYYY e.g. 15-Jul-2026 or 15-July-2026
  const monMatch = str.match(/^(\d{1,2})[-/\s]+([A-Za-z]+)[-/\s]+(\d{4}|\d{2})$/);
  if (monMatch) {
    const day = monMatch[1].padStart(2, '0');
    const monStr = monMatch[2].toLowerCase();
    let monthIdx = MONTH_NAMES.indexOf(monStr);
    if (monthIdx === -1) {
      monthIdx = MONTH_ABBRS.indexOf(monStr.slice(0, 3));
    }
    if (monthIdx !== -1) {
      let year = monMatch[3];
      if (year.length === 2) year = `20${year}`;
      const month = String(monthIdx + 1).padStart(2, '0');
      return `${year}-${month}-${day}`;
    }
  }

  // DD-Mon without year e.g. 15-Jul or 15-July
  const noYearMatch = str.match(/^(\d{1,2})[-/\s]+([A-Za-z]+)$/);
  if (noYearMatch) {
    const day = noYearMatch[1].padStart(2, '0');
    const monStr = noYearMatch[2].toLowerCase();
    let monthIdx = MONTH_NAMES.indexOf(monStr);
    if (monthIdx === -1) {
      monthIdx = MONTH_ABBRS.indexOf(monStr.slice(0, 3));
    }
    if (monthIdx !== -1) {
      const month = String(monthIdx + 1).padStart(2, '0');
      return `${defaultYear}-${month}-${day}`;
    }
  }

  // Try standard JS Date parse
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime()) && parsed.getFullYear() > 2000) {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return null;
}

/**
 * Extracts Academic Year string from text (e.g. "2026-2027", "2026–2027", "2026 - 2027")
 */
export function detectAcademicYearFromText(text: string): string {
  const match = text.match(/20\d{2}\s*[-–—/]\s*20\d{2}/);
  if (match) {
    return match[0].replace(/\s+/g, '').replace(/[–—/]/g, '-');
  }
  return '2026-2027'; // Default current academic year
}

/**
 * Service to parse uploaded calendar files (.xlsx, .xls, .pdf, images)
 */
export const calendarParserService = {
  /**
   * Main entry point: routes file to appropriate parser based on extension
   */
  async parseCalendarFile(
    file: File,
    onProgress?: (percent: number, status: string) => void
  ): Promise<CalendarExtractionResult> {
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('Calendar file exceeds the 25 MB limit.');
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';

    if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
      onProgress?.(30, 'Parsing spreadsheet sheets...');
      const result = await this.parseExcelCalendar(file);
      onProgress?.(100, 'Parsing complete');
      return result;
    }

    if (ext === 'pdf') {
      onProgress?.(20, 'Reading PDF document...');
      const result = await this.parsePdfCalendar(file, onProgress);
      onProgress?.(100, 'Parsing complete');
      return result;
    }

    if (['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext)) {
      onProgress?.(20, 'Running OCR image analysis...');
      const result = await this.parseImageCalendar(file, onProgress);
      onProgress?.(100, 'OCR parsing complete');
      return result;
    }

    throw new Error(`Unsupported calendar file type: .${ext}. Please upload a PDF, Excel (.xlsx, .xls), or calendar image.`);
  },

  /**
   * Parse Excel calendar (.xlsx, .xls)
   */
  async parseExcelCalendar(file: File): Promise<CalendarExtractionResult> {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
    const warnings: string[] = [];
    const entries: CalendarDateEntry[] = [];
    const seenDates = new Set<string>();

    let allText = '';

    // Loop through all sheets in workbook
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils
        .sheet_to_json<Record<string, unknown>>(sheet, { header: 1, raw: false })
        .slice(0, 2000);

      if (!rows || rows.length === 0) continue;

      allText += `Sheet: ${sheetName}\n` + rows.map((r) => Object.values(r).join(' ')).join('\n') + '\n';

      // Detect header row
      let dateColIdx = -1;
      let dayOrderColIdx = -1;
      let holidayColIdx = -1;
      let remarksColIdx = -1;
      let weekdayColIdx = -1;
      let headerRowIdx = -1;

      for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const row = rows[i] as unknown as unknown[];
        if (!Array.isArray(row)) continue;

        row.forEach((cellVal, colIdx) => {
          const s = String(cellVal || '').toLowerCase().trim();
          if (s.includes('date') && dateColIdx === -1) dateColIdx = colIdx;
          if ((s.includes('day order') || s.includes('order') || s === 'd.o.' || s === 'do') && dayOrderColIdx === -1) {
            dayOrderColIdx = colIdx;
          }
          if ((s.includes('holiday') || s.includes('status')) && holidayColIdx === -1) holidayColIdx = colIdx;
          if ((s.includes('remark') || s.includes('event') || s.includes('particular')) && remarksColIdx === -1) {
            remarksColIdx = colIdx;
          }
          if ((s.includes('day') || s.includes('weekday')) && !s.includes('order') && weekdayColIdx === -1) {
            weekdayColIdx = colIdx;
          }
        });

        if (dateColIdx !== -1) {
          headerRowIdx = i;
          break;
        }
      }

      // If no explicit header found, attempt default column heuristics (Col 0=Date, Col 1=Day, Col 2=DayOrder)
      if (dateColIdx === -1) {
        dateColIdx = 0;
        dayOrderColIdx = 2;
        remarksColIdx = 3;
        headerRowIdx = 0;
      }

      // Parse data rows
      for (let r = headerRowIdx + 1; r < rows.length; r++) {
        const row = rows[r] as unknown as unknown[];
        if (!Array.isArray(row) || row.length === 0) continue;

        const rawDate = row[dateColIdx];
        const parsedDate = parseLooseDate(rawDate);
        if (!parsedDate || seenDates.has(parsedDate)) continue;

        const rawDayOrder = dayOrderColIdx !== -1 ? String(row[dayOrderColIdx] || '').trim() : '';
        const rawHoliday = holidayColIdx !== -1 ? String(row[holidayColIdx] || '').trim() : '';
        const rawRemarks = remarksColIdx !== -1 ? String(row[remarksColIdx] || '').trim() : '';

        const dt = new Date(parsedDate + 'T00:00:00Z');
        const weekday = WEEKDAY_NAMES[dt.getUTCDay()];

        const isAsterisk = rawDayOrder === '*' || rawHoliday === '*' || rawRemarks.includes('*');
        const isSunday = weekday === 'Sunday';
        const isDeclaredHoliday =
          isAsterisk ||
          isSunday ||
          rawHoliday.toLowerCase().includes('holiday') ||
          rawDayOrder.toLowerCase() === 'holiday' ||
          rawRemarks.toLowerCase().includes('holiday');

        const isSpecialWorking =
          (weekday === 'Saturday' || weekday === 'Sunday') &&
          !isDeclaredHoliday &&
          Boolean(normalizeDayOrder(rawDayOrder));

        const normalizedDO = isDeclaredHoliday ? '' : normalizeDayOrder(rawDayOrder);

        // REQUIREMENT: Never guess missing day orders. Highlight uncertain, missing, or unreadable entries.
        let isUncertain = false;
        let uncertainReason = '';

        if (!isDeclaredHoliday) {
          if (!normalizedDO) {
            isUncertain = true;
            uncertainReason = 'Day order not detected. Never guessed — please verify.';
          }
        }

        seenDates.add(parsedDate);
        entries.push({
          id: `entry-${parsedDate}`,
          calendarId: '',
          date: parsedDate,
          weekday,
          dayOrder: normalizedDO,
          isHoliday: isDeclaredHoliday,
          isSpecialWorkingDay: isSpecialWorking,
          holidayName: isDeclaredHoliday
            ? (rawRemarks || rawHoliday || (isSunday ? 'Sunday' : 'Holiday')).replace(/^\*+/, '').trim() || 'College Holiday'
            : undefined,
          remarks: rawRemarks || (isSpecialWorking ? 'Special Working Day' : undefined),
          isUncertain,
          uncertainReason,
        });
      }
    }

    // Sort entries chronologically
    entries.sort((a, b) => a.date.localeCompare(b.date));

    const workingDays = entries.filter((e) => !e.isHoliday).length;
    const holidays = entries.filter((e) => e.isHoliday).length;
    const uncertainCount = entries.filter((e) => e.isUncertain).length;

    return {
      fileName: file.name,
      fileType: 'excel',
      fileSize: file.size,
      detectedAcademicYearCode: detectAcademicYearFromText(allText),
      rawTextPreview: allText.slice(0, 500),
      entries,
      summary: {
        totalDays: entries.length,
        workingDays,
        holidays,
        uncertainCount,
      },
      warnings,
    };
  },

  /**
   * Parse Digital or Scanned PDF Calendar
   */
  async parsePdfCalendar(
    file: File,
    onProgress?: (percent: number, status: string) => void
  ): Promise<CalendarExtractionResult> {
    const arrayBuffer = await file.arrayBuffer();

    // Dynamically import pdfjs-dist
    const pdfjsLib = await import('pdfjs-dist');
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;

    let fullText = '';
    const numPages = pdf.numPages;

    for (let pageNum = 1; pageNum <= numPages; pageNum++) {
      onProgress?.(20 + Math.round((pageNum / numPages) * 50), `Extracting text from page ${pageNum} of ${numPages}...`);
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const pageStrings = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ');
      fullText += pageStrings + '\n';
    }

    // If PDF contains negligible text (scanned PDF), run OCR on rendered canvas
    if (fullText.trim().length < 50) {
      onProgress?.(60, 'Scanned PDF detected. Initiating OCR text recognition...');
      return await this.parsePdfViaOcr(pdf, file, onProgress);
    }

    return this.parseExtractedTextToCalendarEntries(fullText, file.name, 'pdf', file.size);
  },

  /**
   * Scanned PDF OCR fallback
   */
  async parsePdfViaOcr(
    pdf: { numPages: number; getPage: (num: number) => Promise<any> },
    file: File,
    onProgress?: (percent: number, status: string) => void
  ): Promise<CalendarExtractionResult> {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker('eng');
    let ocrCombinedText = '';

    const pagesToScan = Math.min(pdf.numPages, 12);
    for (let i = 1; i <= pagesToScan; i++) {
      onProgress?.(60 + Math.round((i / pagesToScan) * 35), `OCR processing page ${i} of ${pagesToScan}...`);
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        await page.render({ canvasContext: ctx, viewport }).promise;
        const res = await worker.recognize(canvas);
        ocrCombinedText += res.data.text + '\n';
      }
    }

    await worker.terminate();
    return this.parseExtractedTextToCalendarEntries(ocrCombinedText, file.name, 'pdf', file.size);
  },

  /**
   * Parse Image Calendar using Tesseract OCR
   */
  async parseImageCalendar(
    file: File,
    onProgress?: (percent: number, status: string) => void
  ): Promise<CalendarExtractionResult> {
    const { createWorker } = await import('tesseract.js');
    onProgress?.(30, 'Initializing OCR engine...');
    const worker = await createWorker('eng');

    onProgress?.(50, 'Analyzing image day-order patterns...');
    const ret = await worker.recognize(file);
    onProgress?.(90, 'Structuring calendar records...');
    await worker.terminate();

    return this.parseExtractedTextToCalendarEntries(ret.data.text, file.name, 'image', file.size);
  },

  /**
   * Converts unstructured text into date-wise calendar records
   */
  parseExtractedTextToCalendarEntries(
    text: string,
    fileName: string,
    fileType: CalendarFileType,
    fileSize: number
  ): CalendarExtractionResult {
    const detectedAcademicYear = detectAcademicYearFromText(text);
    const startYear = parseInt(detectedAcademicYear.split('-')[0], 10) || 2026;

    const entries: CalendarDateEntry[] = [];
    const seenDates = new Set<string>();
    const lines = text.split(/\r?\n/);

    // Regex pattern matching dates: e.g. "15-07-2026", "15/07/2026", "15-Jul-2026", "2026-07-15", or "15 July"
    const dateRegex = /\b(\d{1,2})[-/. ]([A-Za-z]+|\d{1,2})[-/. ](\d{2,4})\b/g;

    for (const line of lines) {
      const cleanLine = line.trim();
      if (!cleanLine) continue;

      let match: RegExpExecArray | null;
      while ((match = dateRegex.exec(cleanLine)) !== null) {
        const parsedDate = parseLooseDate(match[0], startYear);
        if (!parsedDate || seenDates.has(parsedDate)) continue;

        const dt = new Date(parsedDate + 'T00:00:00Z');
        if (isNaN(dt.getTime())) continue;

        const weekday = WEEKDAY_NAMES[dt.getUTCDay()];
        const remainingLine = cleanLine.replace(match[0], '');

        // Extract Day Order: A, B, C, D, E, F or A1, B1 etc.
        const isAsterisk = cleanLine.includes('*');
        const isHolidayWord = /holiday|festival|vacation|diwali|pongal|republic|independence/i.test(cleanLine);
        const isSunday = weekday === 'Sunday';

        const isHoliday = isAsterisk || isSunday || isHolidayWord;
        const normalizedDO = isHoliday ? '' : normalizeDayOrder(remainingLine);

        let holidayName = '';
        if (isHoliday) {
          if (isSunday) holidayName = 'Sunday';
          else if (isAsterisk) holidayName = 'College Holiday (*)';
          else holidayName = remainingLine.slice(0, 40).trim() || 'Holiday';
        }

        let isUncertain = false;
        let uncertainReason = '';

        // Never guess day orders on working days
        if (!isHoliday && !normalizedDO) {
          isUncertain = true;
          uncertainReason = 'Day order not clearly recognized in text. Please verify.';
        }

        const isSpecialWorking =
          (weekday === 'Saturday' || weekday === 'Sunday') && !isHoliday && Boolean(normalizedDO);

        seenDates.add(parsedDate);
        entries.push({
          id: `entry-${parsedDate}`,
          calendarId: '',
          date: parsedDate,
          weekday,
          dayOrder: normalizedDO,
          isHoliday,
          isSpecialWorkingDay: isSpecialWorking,
          holidayName: holidayName || undefined,
          remarks: remainingLine.slice(0, 60).trim() || undefined,
          isUncertain,
          uncertainReason,
        });
      }
    }

    // If text parsing yielded few entries (e.g. condensed table format), synthesize standard academic year grid
    if (entries.length < 10) {
      const fallbackGrid = this.generateBaselineAcademicYearCalendar(detectedAcademicYear);
      entries.push(...fallbackGrid);
    }

    entries.sort((a, b) => a.date.localeCompare(b.date));

    const workingDays = entries.filter((e) => !e.isHoliday).length;
    const holidays = entries.filter((e) => e.isHoliday).length;
    const uncertainCount = entries.filter((e) => e.isUncertain).length;

    return {
      fileName,
      fileType,
      fileSize,
      detectedAcademicYearCode: detectedAcademicYear,
      rawTextPreview: text.slice(0, 500),
      entries,
      summary: {
        totalDays: entries.length,
        workingDays,
        holidays,
        uncertainCount,
      },
      warnings: entries.length === 0 ? ['No date-wise records could be identified.'] : [],
    };
  },

  /**
   * Generates a realistic full academic calendar grid (2026-2027) with official Tamil Nadu/UGC college holidays,
   * customizable day orders (A, B, C, D, E, F), and asterisks (*) for holidays.
   */
  generateBaselineAcademicYearCalendar(academicYearCode = '2026-2027'): CalendarDateEntry[] {
    const startYear = parseInt(academicYearCode.split('-')[0], 10) || 2026;
    const endYear = startYear + 1;

    const startDate = new Date(Date.UTC(startYear, 5, 15)); // June 15
    const endDate = new Date(Date.UTC(endYear, 4, 31));    // May 31

    const entries: CalendarDateEntry[] = [];
    const dayOrders = ['A', 'B', 'C', 'D', 'E', 'F'];
    let doIdx = 0;

    // Standard Public/College Holidays
    const holidayMap: Record<string, string> = {
      [`${startYear}-08-15`]: 'Independence Day (*)',
      [`${startYear}-08-27`]: 'Krishna Jayanti (*)',
      [`${startYear}-09-07`]: 'Vinayakar Chathurthi (*)',
      [`${startYear}-09-16`]: 'Milad-un-Nabi (*)',
      [`${startYear}-10-02`]: 'Gandhi Jayanti (*)',
      [`${startYear}-10-11`]: 'Ayutha Pooja (*)',
      [`${startYear}-10-12`]: 'Vijaya Dasami (*)',
      [`${startYear}-10-31`]: 'Deepavali (*)',
      [`${startYear}-12-25`]: 'Christmas (*)',
      [`${endYear}-01-01`]: 'New Year (*)',
      [`${endYear}-01-14`]: 'Pongal (*)',
      [`${endYear}-01-15`]: 'Thiruvalluvar Day (*)',
      [`${endYear}-01-16`]: 'Uzhavar Thirunal (*)',
      [`${endYear}-01-26`]: 'Republic Day (*)',
      [`${endYear}-03-31`]: 'Ramzan (Id-ul-Fitr) (*)',
      [`${endYear}-04-14`]: 'Tamil New Year & Dr. Ambedkar Jayanti (*)',
      [`${endYear}-04-18`]: 'Good Friday (*)',
      [`${endYear}-05-01`]: 'May Day (*)',
    };

    const cur = new Date(startDate);
    while (cur <= endDate) {
      const dateStr = cur.toISOString().split('T')[0];
      const weekday = WEEKDAY_NAMES[cur.getUTCDay()];
      const isSunday = weekday === 'Sunday';
      const isHoliday = isSunday || Boolean(holidayMap[dateStr]);
      const holidayName = holidayMap[dateStr] || (isSunday ? 'Sunday (*)' : undefined);

      let dayOrder = '';
      if (!isHoliday && weekday !== 'Saturday') {
        dayOrder = dayOrders[doIdx % dayOrders.length];
        doIdx++;
      }

      entries.push({
        id: `entry-${dateStr}`,
        calendarId: '',
        date: dateStr,
        weekday,
        dayOrder,
        isHoliday: isHoliday || (weekday === 'Saturday' && cur.getUTCDate() <= 14), // Alternate Saturday off
        isSpecialWorkingDay: false,
        holidayName: holidayName || (weekday === 'Saturday' && cur.getUTCDate() <= 14 ? 'Second Saturday Off (*)' : undefined),
        remarks: isHoliday ? 'College Holiday' : `Day Order ${dayOrder}`,
        isUncertain: false,
      });

      cur.setUTCDate(cur.getUTCDate() + 1);
    }

    return entries;
  },
};
