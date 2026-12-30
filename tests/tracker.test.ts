import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeColumnEditCompatibility,
  buildEntryLookup,
  computeActivitySummary,
  computeDesktopWorksheetColumnPercentages,
  computeMobileWorksheetColumnPercentages,
  filterTrackerStudents,
  formatTrackerCellForExport,
  normalizeEntryValueForColumn,
  normalizeTrackerConfig,
  normalizeTrackerOptions,
  TRACKER_EMPTY_FILTER_TOKEN,
  TRACKER_FILLED_FILTER_TOKEN,
} from '../src/utils/trackerUtils';
import type { Student, TrackerColumn, TrackerColumnDraft, TrackerEntry } from '../src/types';

function makeColumn(overrides: Partial<TrackerColumn> = {}): TrackerColumn {
  const now = '2026-12-30T10:00:00.000Z';
  return {
    id: 'col-1',
    activityId: 'act-1',
    classId: 'cls-1',
    name: 'Submission Status',
    columnType: 'status_buttons',
    options: [
      { id: 'opt-1', label: 'Completed', tone: 'emerald' },
      { id: 'opt-2', label: 'Not Completed', tone: 'amber' },
    ],
    config: {},
    isMandatory: false,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeEntry(studentId: string, columnId: string, value: string, id = ''): TrackerEntry {
  const now = '2026-12-30T10:00:00.000Z';
  return {
    id: id || `ent-${studentId}-${columnId}`,
    activityId: 'act-1',
    columnId,
    studentId,
    classId: 'cls-1',
    value,
    createdAt: now,
    updatedAt: now,
  };
}

test('trackerUtils: normalizeEntryValueForColumn validates all 7 column types', () => {
  const statusCol = makeColumn();
  assert.deepEqual(normalizeEntryValueForColumn(statusCol, 'completed'), {
    valid: true,
    value: 'Completed',
  });
  assert.equal(normalizeEntryValueForColumn(statusCol, 'Unknown').valid, false);

  const amountCol = makeColumn({ columnType: 'amount', options: [] });
  assert.deepEqual(normalizeEntryValueForColumn(amountCol, '₹ 150.50'), {
    valid: true,
    value: '150.5',
  });
  assert.equal(normalizeEntryValueForColumn(amountCol, '-10').valid, false);
  assert.equal(normalizeEntryValueForColumn(amountCol, 'abc').valid, false);

  const numberCol = makeColumn({ columnType: 'number', options: [] });
  assert.deepEqual(normalizeEntryValueForColumn(numberCol, '42'), { valid: true, value: '42' });
  assert.equal(normalizeEntryValueForColumn(numberCol, 'NaN').valid, false);

  const dateCol = makeColumn({ columnType: 'date', options: [] });
  assert.deepEqual(normalizeEntryValueForColumn(dateCol, '2026-12-30'), {
    valid: true,
    value: '2026-12-30',
  });
  assert.equal(normalizeEntryValueForColumn(dateCol, '30/12/2026').valid, false);

  const checkboxCol = makeColumn({ columnType: 'checkbox', options: [] });
  assert.deepEqual(normalizeEntryValueForColumn(checkboxCol, 'yes'), {
    valid: true,
    value: 'true',
  });
  assert.deepEqual(normalizeEntryValueForColumn(checkboxCol, 'false'), {
    valid: true,
    value: 'false',
  });

  const textCol = makeColumn({ columnType: 'text', options: [] });
  assert.deepEqual(normalizeEntryValueForColumn(textCol, '  Topic finalized  '), {
    valid: true,
    value: 'Topic finalized',
  });
});

test('trackerUtils: analyzeColumnEditCompatibility detects renamed options & warns on incompatible changes', () => {
  const prevCol = makeColumn();
  const entries = [
    makeEntry('stu-1', 'col-1', 'Completed', 'e1'),
    makeEntry('stu-2', 'col-1', 'Not Completed', 'e2'),
  ];

  // Renaming "Not Completed" -> "Pending" via same option id preserves compatibility
  const compatibleDraft: TrackerColumnDraft = {
    name: 'Submission Status',
    columnType: 'status_buttons',
    options: [
      { id: 'opt-1', label: 'Completed', tone: 'emerald' },
      { id: 'opt-2', label: 'Pending', tone: 'amber' },
    ],
    config: {},
    isMandatory: true,
    position: 1,
  };
  const compatReport = analyzeColumnEditCompatibility(prevCol, compatibleDraft, entries);
  assert.equal(compatReport.isCompatible, true);
  assert.deepEqual(compatReport.renamedOptions, [{ from: 'Not Completed', to: 'Pending' }]);
  assert.equal(compatReport.preservedCount, 2);

  // Removing "Not Completed" while a student uses it flags an incompatible warning
  const removingOptionDraft: TrackerColumnDraft = {
    name: 'Submission Status',
    columnType: 'status_buttons',
    options: [{ id: 'opt-1', label: 'Completed', tone: 'emerald' }],
    config: {},
    isMandatory: false,
    position: 1,
  };
  const incompatibleReport = analyzeColumnEditCompatibility(prevCol, removingOptionDraft, entries);
  assert.equal(incompatibleReport.isCompatible, false);
  assert.deepEqual(incompatibleReport.removedOptionsInUse, ['Not Completed']);
  assert.equal(incompatibleReport.incompatibleEntries.length, 1);
  assert.equal(incompatibleReport.preservedCount, 1);

  // Switching status_buttons -> amount detects incompatible non-numeric labels
  const switchToAmount: TrackerColumnDraft = {
    name: 'Amount',
    columnType: 'amount',
    options: [],
    config: { currencySymbol: '₹' },
    isMandatory: false,
    position: 1,
  };
  const amountReport = analyzeColumnEditCompatibility(prevCol, switchToAmount, entries);
  assert.equal(amountReport.isCompatible, false);
  assert.equal(amountReport.incompatibleEntries.length, 2);
});

test('trackerUtils: computeActivitySummary calculates custom status counts, totals, and missing mandatory accurately', () => {
  const students: Pick<Student, 'id' | 'registerNumber' | 'name'>[] = [
    { id: 's1', registerNumber: '101', name: 'Student A' },
    { id: 's2', registerNumber: '102', name: 'Student B' },
    { id: 's3', registerNumber: '103', name: 'Student C' },
  ];

  const colStatus = makeColumn({
    id: 'c-status',
    name: 'Assignment',
    isMandatory: true,
    sortOrder: 0,
  });
  const colAmount = makeColumn({
    id: 'c-amt',
    name: 'Collection',
    columnType: 'amount',
    options: [],
    config: { currencySymbol: '₹', expectedAmount: 500 },
    sortOrder: 1,
  });
  const colCheck = makeColumn({
    id: 'c-chk',
    name: 'Verified',
    columnType: 'checkbox',
    options: [],
    sortOrder: 2,
  });

  const entries: TrackerEntry[] = [
    makeEntry('s1', 'c-status', 'Completed'),
    makeEntry('s2', 'c-status', 'Not Completed'),
    // s3 missing mandatory c-status
    makeEntry('s1', 'c-amt', '100'),
    makeEntry('s2', 'c-amt', '250.5'),
    makeEntry('s3', 'c-amt', '0'),
    makeEntry('s1', 'c-chk', 'true'),
  ];

  const summary = computeActivitySummary(students, [colStatus, colAmount, colCheck], entries);
  assert.equal(summary.totalStudents, 3);
  assert.equal(summary.totalColumns, 3);
  assert.equal(summary.mandatoryColumnsCount, 1);
  assert.equal(summary.studentsMissingMandatoryCount, 1);

  const statusSum = summary.columnSummaries.find((s) => s.columnId === 'c-status')!;
  assert.equal(statusSum.filledCount, 2);
  assert.equal(statusSum.emptyCount, 1);
  assert.equal(statusSum.optionCounts?.[0].count, 1);
  assert.equal(statusSum.optionCounts?.[1].count, 1);

  const amountSum = summary.columnSummaries.find((s) => s.columnId === 'c-amt')!;
  assert.equal(amountSum.totalAmount, 350.5);
  assert.equal(amountSum.expectedAmount, 500);
  assert.equal(amountSum.remainingAmount, 149.5);
  assert.equal(amountSum.paidCount, 2);

  const chkSum = summary.columnSummaries.find((s) => s.columnId === 'c-chk')!;
  assert.equal(chkSum.checkedCount, 1);
  assert.equal(chkSum.uncheckedCount, 2);
});

test('trackerUtils: filterTrackerStudents & export formatting support multi-column filtering and Excel export', () => {
  const students: Pick<Student, 'id' | 'registerNumber' | 'name'>[] = [
    { id: 's1', registerNumber: '24MCA01', name: 'Aarav' },
    { id: 's2', registerNumber: '24MCA02', name: 'Bhavana' },
    { id: 's3', registerNumber: '24MCA03', name: 'Charan' },
  ];

  const colStatus = makeColumn({ id: 'c1', name: 'Fee', isMandatory: true });
  const colAmount = makeColumn({ id: 'c2', name: 'Amount', columnType: 'amount', options: [] });
  const colCheck = makeColumn({ id: 'c3', name: 'Verified', columnType: 'checkbox', options: [] });

  const entries: TrackerEntry[] = [
    makeEntry('s1', 'c1', 'Completed'),
    makeEntry('s2', 'c1', 'Not Completed'),
    makeEntry('s1', 'c2', '200'),
    makeEntry('s1', 'c3', 'true'),
  ];
  const lookup = buildEntryLookup(entries);

  assert.equal(
    filterTrackerStudents(students, [colStatus, colAmount, colCheck], lookup, 'bha', {}).length,
    1
  );
  assert.deepEqual(
    filterTrackerStudents(students, [colStatus, colAmount, colCheck], lookup, '', {
      c1: TRACKER_EMPTY_FILTER_TOKEN,
    }).map((s) => s.id),
    ['s3']
  );
  assert.deepEqual(
    filterTrackerStudents(students, [colStatus, colAmount, colCheck], lookup, '', {
      c1: TRACKER_FILLED_FILTER_TOKEN,
    }).map((s) => s.id),
    ['s1', 's2']
  );
  assert.deepEqual(
    filterTrackerStudents(students, [colStatus, colAmount, colCheck], lookup, '', {}, true).map(
      (s) => s.id
    ),
    ['s3']
  );

  assert.equal(formatTrackerCellForExport(colAmount, '250.5'), 250.5);
  assert.equal(formatTrackerCellForExport(colCheck, 'true'), 'Yes');
  assert.equal(formatTrackerCellForExport(colStatus, ''), '');
  assert.equal(normalizeTrackerOptions(['Paid', 'paid', 'Unpaid']).length, 2);

  assert.deepEqual(normalizeTrackerConfig({ width: 'compact', currencySymbol: '$' }), {
    width: 'compact',
    currencySymbol: '$',
  });

  const mobileLayout2Cols = computeMobileWorksheetColumnPercentages([colStatus, colAmount]);
  assert.equal(
    Math.round(
      mobileLayout2Cols.regPercent +
        mobileLayout2Cols.customPercents.reduce((a, b) => a + b, 0)
    ),
    100
  );
  const mobileLayout4Cols = computeMobileWorksheetColumnPercentages([
    colStatus,
    colAmount,
    colCheck,
    makeColumn({ id: 'c4', name: 'Notes', columnType: 'text', options: [] }),
  ]);
  assert.equal(
    Math.round(
      mobileLayout4Cols.regPercent +
        mobileLayout4Cols.customPercents.reduce((a, b) => a + b, 0)
    ),
    100
  );

  const desktopLayout1Col = computeDesktopWorksheetColumnPercentages([colStatus]);
  assert.equal(desktopLayout1Col.regPercent + desktopLayout1Col.namePercent + desktopLayout1Col.customPercents[0], 100);
  assert.ok(desktopLayout1Col.customPercents[0] >= 50);
  const desktopLayout3Cols = computeDesktopWorksheetColumnPercentages([colStatus, colAmount, colCheck]);
  assert.equal(
    Math.round(
      desktopLayout3Cols.regPercent +
        desktopLayout3Cols.namePercent +
        desktopLayout3Cols.customPercents.reduce((a, b) => a + b, 0)
    ),
    100
  );
});
