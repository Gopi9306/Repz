import * as XLSX from 'xlsx';
import type {
  Student,
  TrackerColumn,
  TrackerColumnCompatibilityReport,
  TrackerColumnConfig,
  TrackerColumnDraft,
  TrackerColumnOption,
  TrackerColumnType,
  TrackerColumnWidth,
  TrackerEntry,
  TrackerOptionTone,
} from '../types';

export const TRACKER_COLUMN_TYPE_META: Record<
  TrackerColumnType,
  { label: string; shortLabel: string; description: string }
> = {
  status_buttons: {
    label: 'Status Buttons',
    shortLabel: 'Status',
    description: 'Custom clickable status pills configured by you',
  },
  amount: {
    label: 'Amount Input',
    shortLabel: 'Amount',
    description: 'Currency / fee amount tracked per student',
  },
  number: {
    label: 'Number Input',
    shortLabel: 'Number',
    description: 'Numeric score, count, or quantity',
  },
  text: {
    label: 'Text Input',
    shortLabel: 'Text',
    description: 'Short notes, topic names, or remarks',
  },
  date: {
    label: 'Date Picker',
    shortLabel: 'Date',
    description: 'Calendar date recorded per student',
  },
  dropdown: {
    label: 'Dropdown',
    shortLabel: 'Select',
    description: 'Pick one option from a custom dropdown list',
  },
  checkbox: {
    label: 'Checkbox',
    shortLabel: 'Check',
    description: 'Single binary tick / confirmation checkbox',
  },
};

export const TRACKER_TONE_CYCLE: TrackerOptionTone[] = [
  'emerald',
  'amber',
  'blue',
  'red',
  'violet',
  'slate',
];

export function createTrackerOptionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `opt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function normalizeTrackerOptions(raw: unknown): TrackerColumnOption[] {
  if (!Array.isArray(raw)) return [];
  const seenLabels = new Set<string>();
  const result: TrackerColumnOption[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    let id = '';
    let label = '';
    let tone: TrackerOptionTone | undefined;

    if (typeof item === 'string') {
      label = item.trim();
      id = `opt-${i}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      label = typeof obj.label === 'string' ? obj.label.trim() : '';
      id =
        typeof obj.id === 'string' && obj.id.trim()
          ? obj.id.trim()
          : `opt-${i}-${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
      if (
        typeof obj.tone === 'string' &&
        (TRACKER_TONE_CYCLE as string[]).includes(obj.tone)
      ) {
        tone = obj.tone as TrackerOptionTone;
      }
    }

    if (!label) continue;
    const lower = label.toLowerCase();
    if (seenLabels.has(lower)) continue;
    seenLabels.add(lower);

    result.push({
      id,
      label,
      tone: tone ?? TRACKER_TONE_CYCLE[result.length % TRACKER_TONE_CYCLE.length],
    });
  }

  return result;
}

export function normalizeTrackerConfig(raw: unknown): TrackerColumnConfig {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const config: TrackerColumnConfig = {};
  if (typeof obj.currencySymbol === 'string' && obj.currencySymbol.trim()) {
    config.currencySymbol = obj.currencySymbol.trim().slice(0, 6);
  }
  if (typeof obj.checkboxLabel === 'string' && obj.checkboxLabel.trim()) {
    config.checkboxLabel = obj.checkboxLabel.trim().slice(0, 40);
  }
  if (typeof obj.placeholder === 'string' && obj.placeholder.trim()) {
    config.placeholder = obj.placeholder.trim().slice(0, 60);
  }
  if (
    typeof obj.width === 'string' &&
    (['auto', 'compact', 'standard', 'wide'] as TrackerColumnWidth[]).includes(
      obj.width as TrackerColumnWidth
    )
  ) {
    config.width = obj.width as TrackerColumnWidth;
  }
  if (typeof obj.expectedAmount === 'number' && Number.isFinite(obj.expectedAmount) && obj.expectedAmount > 0) {
    config.expectedAmount = Math.round(obj.expectedAmount * 100) / 100;
  }
  return config;
}

function getColumnAllocationWeight(col: TrackerColumn): number {
  const widthSetting = col.config.width || 'auto';
  const multiplier =
    widthSetting === 'compact' ? 0.72 : widthSetting === 'wide' ? 1.45 : 1.0;

  let base = 1.0;
  if (col.columnType === 'status_buttons') {
    base = Math.max(1.35, Math.min(2.3, col.options.length * 0.65));
  } else if (col.columnType === 'text') {
    base = 1.4;
  } else if (col.columnType === 'dropdown') {
    base = 1.15;
  } else if (col.columnType === 'date') {
    base = 1.1;
  } else if (col.columnType === 'amount') {
    base = 0.95;
  } else if (col.columnType === 'number') {
    base = 0.85;
  } else if (col.columnType === 'checkbox') {
    base = col.config.checkboxLabel ? 0.95 : 0.75;
  }
  return base * multiplier;
}

function distributeRemainingPercentages(
  columns: TrackerColumn[],
  remainingPercent: number
): number[] {
  if (columns.length === 0) return [];
  const weights = columns.map(getColumnAllocationWeight);
  const weightSum = weights.reduce((a, b) => a + b, 0) || columns.length;
  const raw = weights.map((w) => Number(((w / weightSum) * remainingPercent).toFixed(2)));
  const diff = Number((remainingPercent - raw.reduce((a, b) => a + b, 0)).toFixed(2));
  if (raw.length > 0 && Math.abs(diff) > 0) {
    raw[raw.length - 1] = Number((raw[raw.length - 1] + diff).toFixed(2));
  }
  return raw;
}

/**
 * Computes mobile percentage widths (Register Number + all custom columns; Student Name
 * is hidden on mobile) summing to 100% so the complete worksheet always fits without horizontal scroll.
 */
export function computeMobileWorksheetColumnPercentages(columns: TrackerColumn[]): {
  regPercent: number;
  customPercents: number[];
} {
  if (columns.length === 0) {
    return {
      regPercent: 100,
      customPercents: [],
    };
  }

  const regPercent =
    columns.length === 1
      ? 31
      : columns.length === 2
        ? 26
        : columns.length === 3
          ? 23
          : Math.max(17, 24 - columns.length * 1.5);

  const remaining = 100 - regPercent;
  return {
    regPercent,
    customPercents: distributeRemainingPercentages(columns, remaining),
  };
}

/**
 * Computes full-width desktop/tablet percentage widths across Register Number,
 * Student Name, and all custom columns so the table fills 100% of available width
 * without horizontal scrolling or unused right-side space.
 */
export function computeDesktopWorksheetColumnPercentages(columns: TrackerColumn[]): {
  regPercent: number;
  namePercent: number;
  customPercents: number[];
} {
  if (columns.length === 0) {
    return {
      regPercent: 32,
      namePercent: 68,
      customPercents: [],
    };
  }

  const regPercent =
    columns.length === 1
      ? 14
      : columns.length === 2
        ? 13
        : columns.length === 3
          ? 12
          : Math.max(10, 14 - columns.length);

  const namePercent =
    columns.length === 1
      ? 26
      : columns.length === 2
        ? 24
        : columns.length === 3
          ? 21
          : Math.max(16, 26 - columns.length * 2);

  const remaining = 100 - regPercent - namePercent;
  return {
    regPercent,
    namePercent,
    customPercents: distributeRemainingPercentages(columns, remaining),
  };
}

/**
 * Validates and normalizes an entry value for a specific column type.
 */
export function normalizeEntryValueForColumn(
  column: Pick<TrackerColumn, 'columnType' | 'options'>,
  rawValue: unknown
): { valid: boolean; value: string; error?: string } {
  const str = rawValue === null || rawValue === undefined ? '' : String(rawValue).trim();
  if (!str) {
    return { valid: true, value: '' };
  }

  switch (column.columnType) {
    case 'status_buttons':
    case 'dropdown': {
      const matched = column.options.find(
        (opt) => opt.label.toLowerCase() === str.toLowerCase()
      );
      if (!matched) {
        return {
          valid: false,
          value: '',
          error: `Value "${str}" is not one of the configured options.`,
        };
      }
      return { valid: true, value: matched.label };
    }

    case 'amount':
    case 'number': {
      const cleaned = str.replace(/[,₹$\s]/g, '');
      const num = Number(cleaned);
      if (!Number.isFinite(num)) {
        return {
          valid: false,
          value: '',
          error: `Invalid numeric value "${str}".`,
        };
      }
      if (column.columnType === 'amount' && num < 0) {
        return {
          valid: false,
          value: '',
          error: 'Amount cannot be negative.',
        };
      }
      // Preserve clean decimal representation without trailing zeroes noise
      return { valid: true, value: String(num) };
    }

    case 'date': {
      if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        const parsed = new Date(`${str}T00:00:00Z`);
        if (!Number.isNaN(parsed.getTime())) {
          return { valid: true, value: str };
        }
      }
      return {
        valid: false,
        value: '',
        error: `Invalid date "${str}". Expected YYYY-MM-DD.`,
      };
    }

    case 'checkbox': {
      const lower = str.toLowerCase();
      if (lower === 'true' || lower === 'yes' || lower === '1' || lower === 'checked') {
        return { valid: true, value: 'true' };
      }
      if (lower === 'false' || lower === 'no' || lower === '0' || lower === 'unchecked') {
        return { valid: true, value: 'false' };
      }
      return {
        valid: false,
        value: '',
        error: `Invalid checkbox value "${str}".`,
      };
    }

    case 'text':
    default:
      return { valid: true, value: str };
  }
}

/**
 * Analyzes whether editing a column's type or options preserves existing entries,
 * which option labels were renamed (by option id), and which existing values are incompatible.
 */
export function analyzeColumnEditCompatibility(
  previousColumn: TrackerColumn,
  nextDraft: TrackerColumnDraft,
  existingEntries: TrackerEntry[]
): TrackerColumnCompatibilityReport {
  const columnEntries = existingEntries.filter(
    (e) => e.columnId === previousColumn.id && e.value.trim() !== ''
  );

  // Detect option renames by matching stable option.id
  const renamedOptions: Array<{ from: string; to: string }> = [];
  const prevById = new Map(previousColumn.options.map((o) => [o.id, o]));
  const nextOptionMapById = new Map(nextDraft.options.map((o) => [o.id, o]));

  if (
    (previousColumn.columnType === 'status_buttons' || previousColumn.columnType === 'dropdown') &&
    (nextDraft.columnType === 'status_buttons' || nextDraft.columnType === 'dropdown')
  ) {
    for (const [id, prevOpt] of prevById.entries()) {
      const nextOpt = nextOptionMapById.get(id);
      if (nextOpt && nextOpt.label !== prevOpt.label) {
        renamedOptions.push({ from: prevOpt.label, to: nextOpt.label });
      }
    }
  }

  const renameLookup = new Map(
    renamedOptions.map((r) => [r.from.toLowerCase(), r.to])
  );

  const removedOptionsSet = new Set<string>();
  const incompatibleEntries: TrackerColumnCompatibilityReport['incompatibleEntries'] = [];
  let preservedCount = 0;

  for (const entry of columnEntries) {
    const remapped = renameLookup.get(entry.value.trim().toLowerCase()) ?? entry.value;
    const check = normalizeEntryValueForColumn(
      { columnType: nextDraft.columnType, options: nextDraft.options },
      remapped
    );
    if (check.valid) {
      preservedCount++;
    } else {
      if (
        previousColumn.columnType === 'status_buttons' ||
        previousColumn.columnType === 'dropdown'
      ) {
        removedOptionsSet.add(entry.value);
      }
      incompatibleEntries.push({
        entryId: entry.id,
        studentId: entry.studentId,
        oldValue: entry.value,
        reason: check.error || 'Incompatible with new column configuration',
      });
    }
  }

  const warnings: string[] = [];
  if (removedOptionsSet.size > 0) {
    warnings.push(
      `Removed option(s) still used by students: ${Array.from(removedOptionsSet).join(', ')}.`
    );
  }
  if (incompatibleEntries.length > 0) {
    warnings.push(
      `${incompatibleEntries.length} existing student ${
        incompatibleEntries.length === 1 ? 'entry is' : 'entries are'
      } incompatible with "${TRACKER_COLUMN_TYPE_META[nextDraft.columnType].label}" and will be cleared if you proceed.`
    );
  }

  return {
    isCompatible: incompatibleEntries.length === 0,
    renamedOptions,
    removedOptionsInUse: Array.from(removedOptionsSet),
    incompatibleEntries,
    preservedCount,
    warnings,
  };
}

export interface TrackerColumnSummary {
  columnId: string;
  columnName: string;
  columnType: TrackerColumnType;
  totalStudents: number;
  filledCount: number;
  emptyCount: number;
  completionRate: number;
  currencySymbol?: string;
  totalAmount?: number;
  expectedAmount?: number;
  remainingAmount?: number;
  paidCount?: number;
  numericSum?: number;
  numericAverage?: number;
  checkedCount?: number;
  uncheckedCount?: number;
  optionCounts?: Array<{
    id: string;
    label: string;
    tone: TrackerOptionTone;
    count: number;
    percentage: number;
  }>;
}

export interface TrackerActivitySummary {
  totalStudents: number;
  totalColumns: number;
  mandatoryColumnsCount: number;
  studentsMissingMandatoryCount: number;
  overallCompletionRate: number;
  columnSummaries: TrackerColumnSummary[];
}

export function buildEntryLookup(entries: TrackerEntry[]): Map<string, TrackerEntry> {
  const map = new Map<string, TrackerEntry>();
  for (const entry of entries) {
    map.set(`${entry.studentId}::${entry.columnId}`, entry);
  }
  return map;
}

/**
 * Computes automatic activity summary metrics derived strictly from configured columns and recorded entries.
 */
export function computeActivitySummary(
  students: Pick<Student, 'id'>[],
  columns: TrackerColumn[],
  entries: TrackerEntry[]
): TrackerActivitySummary {
  const totalStudents = students.length;
  const sortedCols = [...columns].sort((a, b) => a.sortOrder - b.sortOrder);
  const entryLookup = buildEntryLookup(entries);

  const mandatoryCols = sortedCols.filter((c) => c.isMandatory);
  let studentsMissingMandatoryCount = 0;
  if (mandatoryCols.length > 0 && totalStudents > 0) {
    for (const stu of students) {
      const hasMissing = mandatoryCols.some((col) => {
        const val = entryLookup.get(`${stu.id}::${col.id}`)?.value?.trim() ?? '';
        return val === '';
      });
      if (hasMissing) studentsMissingMandatoryCount++;
    }
  }

  let totalCellsFilled = 0;
  const totalPossibleCells = totalStudents * sortedCols.length;

  const columnSummaries: TrackerColumnSummary[] = sortedCols.map((col) => {
    let filledCount = 0;
    let totalAmount = 0;
    let paidCount = 0;
    let numericSum = 0;
    let numericCount = 0;
    let checkedCount = 0;
    let uncheckedCount = 0;
    const optionCountMap = new Map<string, number>();

    for (const opt of col.options) {
      optionCountMap.set(opt.label.toLowerCase(), 0);
    }

    for (const stu of students) {
      const raw = entryLookup.get(`${stu.id}::${col.id}`)?.value?.trim() ?? '';
      if (!raw) continue;

      if (col.columnType === 'checkbox') {
        if (raw === 'true') {
          checkedCount++;
          filledCount++;
        } else if (raw === 'false') {
          uncheckedCount++;
          filledCount++;
        }
        continue;
      }

      filledCount++;

      if (col.columnType === 'amount') {
        const num = Number(raw);
        if (Number.isFinite(num)) {
          totalAmount += num;
          if (num > 0) paidCount++;
        }
      } else if (col.columnType === 'number') {
        const num = Number(raw);
        if (Number.isFinite(num)) {
          numericSum += num;
          numericCount++;
        }
      } else if (col.columnType === 'status_buttons' || col.columnType === 'dropdown') {
        const key = raw.toLowerCase();
        optionCountMap.set(key, (optionCountMap.get(key) ?? 0) + 1);
      }
    }

    totalCellsFilled += col.columnType === 'checkbox' ? checkedCount : filledCount;

    const emptyCount = Math.max(0, totalStudents - filledCount);
    const completionRate =
      totalStudents > 0
        ? Math.round(
            ((col.columnType === 'checkbox' ? checkedCount : filledCount) / totalStudents) * 100
          )
        : 0;

    const summary: TrackerColumnSummary = {
      columnId: col.id,
      columnName: col.name,
      columnType: col.columnType,
      totalStudents,
      filledCount,
      emptyCount,
      completionRate,
    };

    if (col.columnType === 'amount') {
      summary.currencySymbol = col.config.currencySymbol || '₹';
      summary.totalAmount = Math.round(totalAmount * 100) / 100;
      summary.paidCount = paidCount;
      if (col.config.expectedAmount && col.config.expectedAmount > 0) {
        summary.expectedAmount = col.config.expectedAmount;
        summary.remainingAmount =
          Math.round(Math.max(0, col.config.expectedAmount - summary.totalAmount) * 100) / 100;
      }
    } else if (col.columnType === 'number') {
      summary.numericSum = Math.round(numericSum * 100) / 100;
      summary.numericAverage =
        numericCount > 0 ? Math.round((numericSum / numericCount) * 100) / 100 : 0;
    } else if (col.columnType === 'checkbox') {
      summary.checkedCount = checkedCount;
      summary.uncheckedCount = Math.max(0, totalStudents - checkedCount);
    } else if (col.columnType === 'status_buttons' || col.columnType === 'dropdown') {
      summary.optionCounts = col.options.map((opt) => {
        const count = optionCountMap.get(opt.label.toLowerCase()) ?? 0;
        return {
          id: opt.id,
          label: opt.label,
          tone: opt.tone ?? 'blue',
          count,
          percentage: totalStudents > 0 ? Math.round((count / totalStudents) * 100) : 0,
        };
      });
    }

    return summary;
  });

  const overallCompletionRate =
    totalPossibleCells > 0 ? Math.round((totalCellsFilled / totalPossibleCells) * 100) : 0;

  return {
    totalStudents,
    totalColumns: sortedCols.length,
    mandatoryColumnsCount: mandatoryCols.length,
    studentsMissingMandatoryCount,
    overallCompletionRate,
    columnSummaries,
  };
}

export const TRACKER_EMPTY_FILTER_TOKEN = '__EMPTY__';
export const TRACKER_FILLED_FILTER_TOKEN = '__FILLED__';
export const TRACKER_MISSING_MANDATORY_FILTER_TOKEN = '__MISSING_MANDATORY__';

/**
 * Filters students by search query (registerNumber / name) and per-column filter map.
 */
export function filterTrackerStudents<T extends Pick<Student, 'id' | 'registerNumber' | 'name'>>(
  students: T[],
  columns: TrackerColumn[],
  entryLookup: Map<string, TrackerEntry>,
  searchQuery: string,
  columnFilters: Record<string, string>,
  onlyMissingMandatory = false
): T[] {
  const q = searchQuery.trim().toLowerCase();
  const activeFilterEntries = Object.entries(columnFilters).filter(([, v]) => v.trim() !== '');
  const colMap = new Map(columns.map((c) => [c.id, c]));
  const mandatoryCols = columns.filter((c) => c.isMandatory);

  return students.filter((stu) => {
    if (q) {
      const matchReg = stu.registerNumber.toLowerCase().includes(q);
      const matchName = stu.name.toLowerCase().includes(q);
      if (!matchReg && !matchName) return false;
    }

    if (onlyMissingMandatory && mandatoryCols.length > 0) {
      const hasMissing = mandatoryCols.some(
        (c) => (entryLookup.get(`${stu.id}::${c.id}`)?.value?.trim() ?? '') === ''
      );
      if (!hasMissing) return false;
    }

    for (const [colId, filterVal] of activeFilterEntries) {
      const col = colMap.get(colId);
      if (!col) continue;
      const cellVal = entryLookup.get(`${stu.id}::${colId}`)?.value?.trim() ?? '';

      if (filterVal === TRACKER_EMPTY_FILTER_TOKEN) {
        if (col.columnType === 'checkbox') {
          if (cellVal === 'true') return false;
        } else if (cellVal !== '') {
          return false;
        }
        continue;
      }

      if (filterVal === TRACKER_FILLED_FILTER_TOKEN) {
        if (col.columnType === 'checkbox') {
          if (cellVal !== 'true') return false;
        } else if (cellVal === '') {
          return false;
        }
        continue;
      }

      if (
        col.columnType === 'status_buttons' ||
        col.columnType === 'dropdown' ||
        col.columnType === 'checkbox' ||
        col.columnType === 'date'
      ) {
        if (cellVal.toLowerCase() !== filterVal.toLowerCase()) return false;
      } else {
        if (!cellVal.toLowerCase().includes(filterVal.trim().toLowerCase())) return false;
      }
    }

    return true;
  });
}

export function formatTrackerCellForExport(
  col: TrackerColumn,
  rawValue: string
): string | number {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  if (col.columnType === 'checkbox') {
    return trimmed === 'true' ? 'Yes' : trimmed === 'false' ? 'No' : '';
  }
  if (col.columnType === 'amount' || col.columnType === 'number') {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : trimmed;
  }
  return trimmed;
}

/**
 * Exports a Student Tracker activity worksheet to Excel (.xlsx) with S.No.,
 * Register Number, Student Name, and all configured activity columns.
 */
export function exportTrackerToExcel(
  activityName: string,
  className: string,
  students: Pick<Student, 'id' | 'registerNumber' | 'name'>[],
  columns: TrackerColumn[],
  entries: TrackerEntry[]
): void {
  const sortedCols = [...columns].sort((a, b) => a.sortOrder - b.sortOrder);
  const lookup = buildEntryLookup(entries);

  const headers = [
    'S.No.',
    'Register Number',
    'Student Name',
    ...sortedCols.map((c) =>
      c.columnType === 'amount'
        ? `${c.name} (${c.config.currencySymbol || '₹'})`
        : c.name
    ),
  ];

  const rows = students.map((stu, idx) => {
    const row: Record<string, string | number> = {
      'S.No.': idx + 1,
      'Register Number': stu.registerNumber,
      'Student Name': stu.name,
    };
    sortedCols.forEach((col) => {
      const headerName =
        col.columnType === 'amount'
          ? `${col.name} (${col.config.currencySymbol || '₹'})`
          : col.name;
      const raw = lookup.get(`${stu.id}::${col.id}`)?.value ?? '';
      row[headerName] = formatTrackerCellForExport(col, raw);
    });
    return row;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
  worksheet['!cols'] = headers.map((h, i) => ({
    wch: i === 0 ? 7 : i === 1 ? 18 : i === 2 ? 26 : Math.max(h.length + 4, 16),
  }));

  const workbook = XLSX.utils.book_new();
  const safeSheetName =
    activityName.replace(/[\\/?*[\]:]/g, ' ').trim().slice(0, 31) || 'Student Tracker';
  XLSX.utils.book_append_sheet(workbook, worksheet, safeSheetName);

  const cleanClass = className.replace(/[^a-zA-Z0-9-_]/g, '_') || 'Class';
  const cleanActivity = activityName.replace(/[^a-zA-Z0-9-_]/g, '_') || 'Activity';
  const dateStr = new Date().toISOString().split('T')[0];
  XLSX.writeFile(workbook, `${cleanClass}_${cleanActivity}_${dateStr}.xlsx`);
}
