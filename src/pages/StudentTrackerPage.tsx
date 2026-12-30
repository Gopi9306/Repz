import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Columns3,
  Download,
  Edit2,
  Filter,
  GripVertical,
  Loader2,
  MoreVertical,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Table2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repzKeys } from '../lib/queryClient';
import {
  useStudentsQuery,
  useTrackerActivitiesQuery,
  useTrackerColumnsQuery,
  useTrackerEntriesQuery,
} from '../hooks/useRepzQueries';
import { trackerService } from '../services/trackerService';
import type {
  TrackerActivity,
  TrackerColumn,
  TrackerColumnDraft,
  TrackerEntry,
  TrackerOptionTone,
} from '../types';
import {
  buildEntryLookup,
  computeActivitySummary,
  computeDesktopWorksheetColumnPercentages,
  computeMobileWorksheetColumnPercentages,
  exportTrackerToExcel,
  filterTrackerStudents,
  TRACKER_EMPTY_FILTER_TOKEN,
  TRACKER_FILLED_FILTER_TOKEN,
} from '../utils/trackerUtils';
import { TrackerActivityModal } from '../components/tracker/TrackerActivityModal';
import { TrackerCell } from '../components/tracker/TrackerCell';
import {
  TrackerColumnActionModal,
  TrackerManageColumnsModal,
} from '../components/tracker/TrackerColumnManagerModals';
import { TrackerColumnModal } from '../components/tracker/TrackerColumnModal';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { Toast } from '../components/ui/Toast';

const SUMMARY_BADGE_TONE: Record<TrackerOptionTone, string> = {
  emerald:
    'bg-emerald-50 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/50',
  amber:
    'bg-amber-50 text-amber-700 border-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/50',
  blue:
    'bg-[#EAF4FC] text-[#005A9E] border-[#0878D1]/20 dark:bg-[#0878D1]/20 dark:text-[#7CC4FA] dark:border-[#0878D1]/35',
  red:
    'bg-red-50 text-red-700 border-red-200/80 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/50',
  violet:
    'bg-violet-50 text-violet-700 border-violet-200/80 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/50',
  slate:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};

export const StudentTrackerPage: React.FC = () => {
  const { activeRep, classProfile } = useAuth();
  const classId = classProfile.id;
  const qc = useQueryClient();

  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(
    null
  );
  const showToast = useCallback(
    (message: string, type: 'success' | 'info' | 'error' = 'success') => {
      setToast({ message, type });
    },
    []
  );

  // Roster & Activities
  const { data: rawStudents = [], isLoading: isStudentsLoading } = useStudentsQuery(classId);
  const students = useMemo(
    () =>
      [...rawStudents].sort((a, b) =>
        a.registerNumber.localeCompare(b.registerNumber, undefined, { numeric: true })
      ),
    [rawStudents]
  );

  const {
    data: activities = [],
    isLoading: isActivitiesLoading,
    refetch: refetchActivities,
  } = useTrackerActivitiesQuery(classId);

  const [selectedActivityId, setSelectedActivityId] = useState<string>('');

  useEffect(() => {
    if (activities.length === 0) {
      if (selectedActivityId) setSelectedActivityId('');
      return;
    }
    if (!selectedActivityId || !activities.some((a) => a.id === selectedActivityId)) {
      setSelectedActivityId(activities[0].id);
    }
  }, [activities, selectedActivityId]);

  const activeActivity = useMemo(
    () => activities.find((a) => a.id === selectedActivityId) || null,
    [activities, selectedActivityId]
  );

  const {
    data: columns = [],
    isLoading: isColumnsLoading,
    isFetching: isColumnsFetching,
    refetch: refetchColumns,
  } = useTrackerColumnsQuery(classId, activeActivity?.id);

  const {
    data: entries = [],
    isLoading: isEntriesLoading,
    isFetching: isEntriesFetching,
    refetch: refetchEntries,
  } = useTrackerEntriesQuery(classId, activeActivity?.id);

  // Search & Custom Column Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [filterColumnId, setFilterColumnId] = useState<string>('');
  const [onlyMissingMandatory, setOnlyMissingMandatory] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  useEffect(() => {
    setSearchQuery('');
    setColumnFilters({});
    setFilterColumnId('');
    setOnlyMissingMandatory(false);
    setMobileFiltersOpen(false);
  }, [activeActivity?.id]);

  // Modals & Action Sheets
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<TrackerActivity | null>(null);
  const [deleteActivityModalOpen, setDeleteActivityModalOpen] = useState(false);
  const [isDeletingActivity, setIsDeletingActivity] = useState(false);

  const [columnModalOpen, setColumnModalOpen] = useState(false);
  const [editingColumn, setEditingColumn] = useState<TrackerColumn | null>(null);
  const [deleteColumnTarget, setDeleteColumnTarget] = useState<TrackerColumn | null>(null);
  const [isDeletingColumn, setIsDeletingColumn] = useState(false);

  const [manageColumnsOpen, setManageColumnsOpen] = useState(false);
  const [mobileActionColumn, setMobileActionColumn] = useState<TrackerColumn | null>(null);

  // Drag & Drop column reorder state & saving indicator
  const [draggedColumnId, setDraggedColumnId] = useState<string | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [pendingSavesCount, setPendingSavesCount] = useState(0);

  const sortedColumns = useMemo(
    () => [...columns].sort((a, b) => a.sortOrder - b.sortOrder),
    [columns]
  );

  const entryLookup = useMemo(() => buildEntryLookup(entries), [entries]);

  const filteredStudents = useMemo(
    () =>
      filterTrackerStudents(
        students,
        sortedColumns,
        entryLookup,
        searchQuery,
        columnFilters,
        onlyMissingMandatory
      ),
    [students, sortedColumns, entryLookup, searchQuery, columnFilters, onlyMissingMandatory]
  );

  const summary = useMemo(
    () => computeActivitySummary(students, sortedColumns, entries),
    [students, sortedColumns, entries]
  );

  const mobileLayout = useMemo(
    () => computeMobileWorksheetColumnPercentages(sortedColumns),
    [sortedColumns]
  );

  const desktopLayout = useMemo(
    () => computeDesktopWorksheetColumnPercentages(sortedColumns),
    [sortedColumns]
  );

  const activeFilterCount = useMemo(
    () =>
      Object.values(columnFilters).filter((v) => v.trim() !== '').length +
      (onlyMissingMandatory ? 1 : 0),
    [columnFilters, onlyMissingMandatory]
  );

  const selectedFilterColumn = useMemo(
    () => sortedColumns.find((c) => c.id === filterColumnId) || sortedColumns[0] || null,
    [sortedColumns, filterColumnId]
  );

  const handleRefreshAll = async () => {
    await Promise.all([refetchActivities(), refetchColumns(), refetchEntries()]);
    showToast('Tracker synced with latest class records.', 'info');
  };

  // Activity Save / Delete Handlers
  const handleSaveActivity = async (payload: { name: string; description: string }) => {
    if (editingActivity) {
      const updated = await trackerService.updateActivity(classId, editingActivity.id, payload);
      qc.setQueryData<TrackerActivity[]>(repzKeys.trackerActivities(classId), (prev = []) =>
        prev.map((a) => (a.id === updated.id ? updated : a))
      );
      showToast(`Updated activity "${updated.name}".`);
    } else {
      const created = await trackerService.createActivity(classId, {
        ...payload,
        createdByRepId: activeRep.id,
      });
      qc.setQueryData<TrackerActivity[]>(repzKeys.trackerActivities(classId), (prev = []) => [
        created,
        ...prev,
      ]);
      setSelectedActivityId(created.id);
      showToast(`Created activity "${created.name}". Now add the columns you need.`);
    }
  };

  const handleConfirmDeleteActivity = async () => {
    if (!activeActivity) return;
    setIsDeletingActivity(true);
    try {
      const deletedName = activeActivity.name;
      const deletedId = activeActivity.id;
      await trackerService.deleteActivity(classId, deletedId);
      qc.setQueryData<TrackerActivity[]>(repzKeys.trackerActivities(classId), (prev = []) =>
        prev.filter((a) => a.id !== deletedId)
      );
      qc.removeQueries({ queryKey: repzKeys.trackerColumns(classId, deletedId) });
      qc.removeQueries({ queryKey: repzKeys.trackerEntries(classId, deletedId) });
      setDeleteActivityModalOpen(false);
      showToast(`Deleted activity "${deletedName}". Student records remain intact.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete activity.', 'error');
    } finally {
      setIsDeletingActivity(false);
    }
  };

  // Column Create / Edit / Reorder / Delete Handlers
  const handleSaveColumn = async (
    draft: TrackerColumnDraft,
    renamedOptions: Array<{ from: string; to: string }>
  ) => {
    if (!activeActivity) return;
    if (editingColumn) {
      const result = await trackerService.updateColumn(
        classId,
        activeActivity.id,
        editingColumn,
        draft,
        sortedColumns,
        entries,
        renamedOptions
      );
      qc.setQueryData<TrackerColumn[]>(
        repzKeys.trackerColumns(classId, activeActivity.id),
        result.columns
      );
      await refetchEntries();
      showToast(
        result.clearedCount > 0
          ? `Updated "${draft.name}". Preserved compatible values and cleared ${result.clearedCount} incompatible entries.`
          : `Updated column "${draft.name}".`
      );
    } else {
      const updatedCols = await trackerService.createColumn(
        classId,
        activeActivity.id,
        draft,
        sortedColumns
      );
      qc.setQueryData<TrackerColumn[]>(
        repzKeys.trackerColumns(classId, activeActivity.id),
        updatedCols
      );
      showToast(`Added column "${draft.name}".`);
    }
  };

  const applyColumnOrder = async (reordered: TrackerColumn[]) => {
    if (!activeActivity) return;
    const prevSnapshot = sortedColumns;
    const normalized = reordered.map((c, idx) => ({ ...c, sortOrder: idx }));
    qc.setQueryData<TrackerColumn[]>(
      repzKeys.trackerColumns(classId, activeActivity.id),
      normalized
    );
    try {
      await trackerService.persistColumnOrder(classId, activeActivity.id, normalized);
    } catch (err) {
      qc.setQueryData<TrackerColumn[]>(
        repzKeys.trackerColumns(classId, activeActivity.id),
        prevSnapshot
      );
      showToast(err instanceof Error ? err.message : 'Failed to reorder columns.', 'error');
    }
  };

  const handleMoveColumnByStep = async (columnId: string, direction: -1 | 1) => {
    const idx = sortedColumns.findIndex((c) => c.id === columnId);
    const targetIdx = idx + direction;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sortedColumns.length) return;
    const next = [...sortedColumns];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    await applyColumnOrder(next);
  };

  const handleDropColumn = async (targetColumnId: string) => {
    setDragOverColumnId(null);
    if (!draggedColumnId || draggedColumnId === targetColumnId) {
      setDraggedColumnId(null);
      return;
    }
    const fromIdx = sortedColumns.findIndex((c) => c.id === draggedColumnId);
    const toIdx = sortedColumns.findIndex((c) => c.id === targetColumnId);
    setDraggedColumnId(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...sortedColumns];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await applyColumnOrder(next);
  };

  const handleConfirmDeleteColumn = async () => {
    if (!activeActivity || !deleteColumnTarget) return;
    setIsDeletingColumn(true);
    try {
      const colId = deleteColumnTarget.id;
      const colName = deleteColumnTarget.name;
      const remaining = await trackerService.deleteColumn(
        classId,
        activeActivity.id,
        colId,
        sortedColumns
      );
      qc.setQueryData<TrackerColumn[]>(
        repzKeys.trackerColumns(classId, activeActivity.id),
        remaining
      );
      qc.setQueryData<TrackerEntry[]>(
        repzKeys.trackerEntries(classId, activeActivity.id),
        (prev = []) => prev.filter((e) => e.columnId !== colId)
      );
      setColumnFilters((prev) => {
        if (!(colId in prev)) return prev;
        const copy = { ...prev };
        delete copy[colId];
        return copy;
      });
      setDeleteColumnTarget(null);
      showToast(`Deleted column "${colName}" and its entries.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete column.', 'error');
    } finally {
      setIsDeletingColumn(false);
    }
  };

  // Inline Cell Commit (Optimistic UI + Supabase Upsert)
  const handleCommitCell = useCallback(
    async (studentId: string, column: TrackerColumn, nextValue: string) => {
      if (!activeActivity) return;
      const activityId = activeActivity.id;
      const previousEntries =
        qc.getQueryData<TrackerEntry[]>(repzKeys.trackerEntries(classId, activityId)) || [];

      const trimmed = nextValue.trim();
      const now = new Date().toISOString();
      const existing = previousEntries.find(
        (e) => e.columnId === column.id && e.studentId === studentId
      );

      // Optimistic cache update
      qc.setQueryData<TrackerEntry[]>(repzKeys.trackerEntries(classId, activityId), (prev = []) => {
        const without = prev.filter(
          (e) => !(e.columnId === column.id && e.studentId === studentId)
        );
        if (!trimmed) return without;
        const optimisticEntry: TrackerEntry = {
          id: existing?.id || `temp-${column.id}-${studentId}`,
          activityId,
          columnId: column.id,
          studentId,
          classId,
          value: trimmed,
          updatedByRepId: activeRep.id,
          createdAt: existing?.createdAt || now,
          updatedAt: now,
        };
        return [...without, optimisticEntry];
      });

      setPendingSavesCount((c) => c + 1);
      try {
        const saved = await trackerService.upsertEntry(
          classId,
          activityId,
          column,
          studentId,
          nextValue,
          activeRep.id
        );
        if (saved) {
          qc.setQueryData<TrackerEntry[]>(
            repzKeys.trackerEntries(classId, activityId),
            (prev = []) => {
              const without = prev.filter(
                (e) => !(e.columnId === column.id && e.studentId === studentId)
              );
              return [...without, saved];
            }
          );
        }
      } catch (err) {
        // Revert optimistic update on failure
        qc.setQueryData<TrackerEntry[]>(
          repzKeys.trackerEntries(classId, activityId),
          previousEntries
        );
        showToast(
          err instanceof Error ? err.message : 'Unable to save cell change.',
          'error'
        );
      } finally {
        setPendingSavesCount((c) => Math.max(0, c - 1));
      }
    },
    [activeActivity, activeRep.id, classId, qc, showToast]
  );

  const handleExportExcel = () => {
    if (!activeActivity) return;
    if (students.length === 0) {
      showToast('No students in this class to export.', 'info');
      return;
    }
    exportTrackerToExcel(
      activeActivity.name,
      classProfile.classCode,
      students,
      sortedColumns,
      entries
    );
    showToast(`Exported "${activeActivity.name}" (${students.length} students) to Excel.`);
  };

  const deleteColumnEntryCount = useMemo(() => {
    if (!deleteColumnTarget) return 0;
    return entries.filter(
      (e) => e.columnId === deleteColumnTarget.id && e.value.trim() !== ''
    ).length;
  }, [deleteColumnTarget, entries]);

  const mobileActionColumnIndex = useMemo(() => {
    if (!mobileActionColumn) return -1;
    return sortedColumns.findIndex((c) => c.id === mobileActionColumn.id);
  }, [mobileActionColumn, sortedColumns]);

  const isBootLoading = isActivitiesLoading && activities.length === 0;
  const isSheetSyncing = isColumnsFetching || isEntriesFetching;

  const renderFilterValueControl = (compact = false) => {
    if (!selectedFilterColumn) return null;

    if (
      selectedFilterColumn.columnType === 'status_buttons' ||
      selectedFilterColumn.columnType === 'dropdown'
    ) {
      return (
        <select
          value={columnFilters[selectedFilterColumn.id] || ''}
          onChange={(e) =>
            setColumnFilters((prev) => ({
              ...prev,
              [selectedFilterColumn.id]: e.target.value,
            }))
          }
          aria-label={`Filter value for ${selectedFilterColumn.name}`}
          className={`h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#0878D1] focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#111B27] dark:text-[#7CC4FA] ${
            compact ? 'w-full' : 'min-w-[140px]'
          }`}
        >
          <option value="">All values</option>
          {selectedFilterColumn.options.map((opt) => (
            <option key={opt.id} value={opt.label}>
              {opt.label}
            </option>
          ))}
          <option value={TRACKER_FILLED_FILTER_TOKEN}>Any filled</option>
          <option value={TRACKER_EMPTY_FILTER_TOKEN}>Empty / Unfilled</option>
        </select>
      );
    }

    if (selectedFilterColumn.columnType === 'checkbox') {
      return (
        <select
          value={columnFilters[selectedFilterColumn.id] || ''}
          onChange={(e) =>
            setColumnFilters((prev) => ({
              ...prev,
              [selectedFilterColumn.id]: e.target.value,
            }))
          }
          aria-label={`Filter value for ${selectedFilterColumn.name}`}
          className={`h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#0878D1] focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#111B27] dark:text-[#7CC4FA] ${
            compact ? 'w-full' : 'min-w-[130px]'
          }`}
        >
          <option value="">All</option>
          <option value="true">Checked</option>
          <option value={TRACKER_EMPTY_FILTER_TOKEN}>Unchecked</option>
        </select>
      );
    }

    const currentVal = columnFilters[selectedFilterColumn.id] || '';
    const isSpecialToken =
      currentVal === TRACKER_FILLED_FILTER_TOKEN || currentVal === TRACKER_EMPTY_FILTER_TOKEN;

    return (
      <div className={`flex items-center gap-1.5 ${compact ? 'w-full' : ''}`}>
        <select
          value={isSpecialToken ? currentVal : '__TEXT__'}
          onChange={(e) => {
            const v = e.target.value;
            setColumnFilters((prev) => ({
              ...prev,
              [selectedFilterColumn.id]: v === '__TEXT__' ? '' : v,
            }));
          }}
          aria-label={`Filter state for ${selectedFilterColumn.name}`}
          className="h-10 shrink-0 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0878D1] focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#111B27] dark:text-[#7CC4FA]"
        >
          <option value="__TEXT__">Matches</option>
          <option value={TRACKER_FILLED_FILTER_TOKEN}>Filled</option>
          <option value={TRACKER_EMPTY_FILTER_TOKEN}>Empty</option>
        </select>
        {!isSpecialToken && (
          <input
            type={selectedFilterColumn.columnType === 'date' ? 'date' : 'text'}
            value={currentVal}
            onChange={(e) =>
              setColumnFilters((prev) => ({
                ...prev,
                [selectedFilterColumn.id]: e.target.value,
              }))
            }
            placeholder="Filter value..."
            aria-label={`Filter ${selectedFilterColumn.name} text`}
            className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 placeholder-slate-400 focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-100"
          />
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 sm:space-y-3.5">
      <Toast message={toast?.message ?? null} type={toast?.type} onDismiss={() => setToast(null)} />

      {/* 1. Workspace Header & Activity Controls */}
      <Card padding="none" className="p-3 sm:p-3.5">
        {/* Mobile Header (< md) */}
        <div className="space-y-2 md:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                <Table2 className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                  Activity Worksheet
                </p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {activities.length} {activities.length === 1 ? 'activity' : 'activities'} •{' '}
                  {classProfile.classCode}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {pendingSavesCount > 0 && (
                <span className="inline-flex h-8 items-center gap-1 rounded-full bg-[#EAF4FC] px-2 text-[11px] font-semibold text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                </span>
              )}
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setEditingActivity(null);
                  setActivityModalOpen(true);
                }}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                className="h-9 px-3 text-xs"
              >
                New
              </Button>
            </div>
          </div>

          {activities.length > 0 && (
            <div className="flex items-center gap-1.5">
              <select
                value={activeActivity?.id || ''}
                onChange={(e) => setSelectedActivityId(e.target.value)}
                aria-label="Select tracking activity"
                className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-xs font-bold text-slate-900 focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
              >
                {activities.map((act) => (
                  <option key={act.id} value={act.id}>
                    {act.name}
                  </option>
                ))}
              </select>

              {activeActivity && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingActivity(activeActivity);
                      setActivityModalOpen(true);
                    }}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[#0878D1] dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 cursor-pointer"
                    title="Edit Activity"
                    aria-label="Edit Activity"
                  >
                    <Edit2 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteActivityModalOpen(true)}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-red-900 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                    title="Delete Activity"
                    aria-label="Delete Activity"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Desktop & Tablet Header (>= md) */}
        <div className="hidden md:flex md:items-center md:justify-between md:gap-4">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <Table2 className="h-4.5 w-4.5" />
            </div>

            {activities.length > 0 ? (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <select
                    value={activeActivity?.id || ''}
                    onChange={(e) => setSelectedActivityId(e.target.value)}
                    aria-label="Select tracking activity"
                    className="h-9.5 min-w-[230px] max-w-sm rounded-xl border border-slate-200 bg-slate-50/80 px-3 text-xs font-bold text-slate-900 focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                  >
                    {activities.map((act) => (
                      <option key={act.id} value={act.id}>
                        {act.name}
                      </option>
                    ))}
                  </select>

                  {activeActivity && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingActivity(activeActivity);
                          setActivityModalOpen(true);
                        }}
                        className="flex h-9.5 w-9.5 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-[#0878D1] dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:bg-[#172434] cursor-pointer"
                        title="Edit Activity"
                        aria-label="Edit Activity"
                      >
                        <Edit2 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteActivityModalOpen(true)}
                        className="flex h-9.5 w-9.5 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-red-900 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                        title="Delete Activity"
                        aria-label="Delete Activity"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
                {activeActivity?.description && (
                  <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                    {activeActivity.description}
                  </p>
                )}
              </div>
            ) : (
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Student Tracker Worksheets
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Create an activity to track assignments, collections, or checklists across{' '}
                  {classProfile.classCode}.
                </p>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {pendingSavesCount > 0 ? (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#EAF4FC] px-3 text-xs font-semibold text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </span>
            ) : activeActivity ? (
              <span className="hidden xl:inline-flex h-8.5 items-center rounded-full bg-slate-100 px-3 text-[11px] font-medium text-slate-600 dark:bg-[#0E1621] dark:text-slate-300">
                Inline edits auto-save
              </span>
            ) : null}

            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setEditingActivity(null);
                setActivityModalOpen(true);
              }}
              leftIcon={<Plus className="h-4 w-4" />}
              className="h-9.5 px-4"
            >
              New Activity
            </Button>
          </div>
        </div>

        {activeActivity?.description && (
          <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600 md:hidden dark:border-slate-800 dark:text-slate-400">
            {activeActivity.description}
          </p>
        )}
      </Card>

      {/* Main Content */}
      {isBootLoading ? (
        <Card className="p-8 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#0878D1]" />
          <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            Loading Student Tracker...
          </p>
        </Card>
      ) : !activeActivity ? (
        <Card className="px-5 py-12 text-center">
          <ClipboardCheck className="mx-auto h-11 w-11 text-[#0878D1]/65" />
          <h2 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            No tracking activities yet
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Create your first activity (for example: Assignment 1, Record Submission, or Event
            Registration), add your own columns, and track every student inline.
          </p>
          <div className="mt-4">
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setEditingActivity(null);
                setActivityModalOpen(true);
              }}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Create First Activity
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* 2. Summary Section — Clean, Meaningful Metrics Only */}
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 sm:gap-2.5">
            {/* Total Students KPI (count only) */}
            <Card padding="none" className="flex items-center justify-between gap-2 p-3">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Total Students
                </p>
                <p className="mt-0.5 font-display text-xl font-extrabold text-slate-900 dark:text-slate-100">
                  {summary.totalStudents}
                </p>
              </div>
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                <Users className="h-4 w-4" />
              </div>
            </Card>

            {/* Per-column Relevant Statistics */}
            {summary.columnSummaries.map((colSum) => (
              <Card key={colSum.columnId} padding="none" className="p-3">
                <p className="truncate text-[11px] font-bold text-slate-800 dark:text-slate-100">
                  {colSum.columnName}
                </p>

                {colSum.columnType === 'status_buttons' || colSum.columnType === 'dropdown' ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(colSum.optionCounts || []).map((opt) => (
                      <span
                        key={opt.id}
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          SUMMARY_BADGE_TONE[opt.tone]
                        }`}
                      >
                        <span>{opt.label}:</span>
                        <span>{opt.count}</span>
                      </span>
                    ))}
                  </div>
                ) : colSum.columnType === 'amount' ? (
                  <div className="mt-1 space-y-0.5">
                    <p className="font-display text-lg font-extrabold text-slate-900 dark:text-slate-100">
                      {colSum.currencySymbol || '₹'}
                      {(colSum.totalAmount ?? 0).toLocaleString('en-IN', {
                        maximumFractionDigits: 2,
                      })}
                    </p>
                    {colSum.remainingAmount !== undefined && (
                      <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        Remaining: {colSum.currencySymbol || '₹'}
                        {colSum.remainingAmount.toLocaleString('en-IN', {
                          maximumFractionDigits: 2,
                        })}
                      </p>
                    )}
                  </div>
                ) : colSum.columnType === 'number' ? (
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-700 dark:text-slate-300">
                    <span>
                      Total:{' '}
                      <strong className="font-bold text-slate-900 dark:text-slate-100">
                        {(colSum.numericSum ?? 0).toLocaleString()}
                      </strong>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Avg: {colSum.numericAverage ?? 0}
                    </span>
                  </div>
                ) : colSum.columnType === 'checkbox' ? (
                  <p className="mt-1 font-display text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    {colSum.checkedCount ?? 0}
                    <span className="ml-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      checked
                    </span>
                  </p>
                ) : (
                  <p className="mt-1 font-display text-lg font-extrabold text-slate-900 dark:text-slate-100">
                    {colSum.filledCount}
                    <span className="ml-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      recorded
                    </span>
                  </p>
                )}
              </Card>
            ))}
          </div>

          {/* 3. Main Spreadsheet Workspace Card */}
          <Card padding="none" className="overflow-hidden">
            {/* Toolbar */}
            <div className="repz-table-toolbar space-y-2.5 p-2.5 sm:p-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
              {/* Mobile Action Bar (< md) */}
              <div className="flex items-center gap-1.5 md:hidden">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setEditingColumn(null);
                    setColumnModalOpen(true);
                  }}
                  leftIcon={<Plus className="h-4 w-4" />}
                  className="h-9.5 flex-1 px-3 text-xs"
                >
                  Add Column
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setManageColumnsOpen(true)}
                  leftIcon={<Columns3 className="h-3.5 w-3.5 text-[#0878D1]" />}
                  className="h-9.5 px-2.5 text-xs"
                >
                  Cols ({sortedColumns.length})
                </Button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={students.length === 0}
                  className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[#0878D1] transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-[#111B27] dark:text-[#7CC4FA] cursor-pointer"
                  title="Export to Excel"
                  aria-label="Export to Excel"
                >
                  <Download className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleRefreshAll}
                  className="flex h-9.5 w-9.5 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#0878D1] dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-400 cursor-pointer"
                  title="Refresh tracker data"
                  aria-label="Refresh tracker data"
                >
                  <RefreshCw className={`h-4 w-4 ${isSheetSyncing ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {/* Mobile Search & Filter Trigger (< md) */}
              <div className="flex items-center gap-1.5 md:hidden">
                <SearchBar
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder="Search reg. no or name..."
                  className="min-w-0 flex-1"
                />
                {sortedColumns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMobileFiltersOpen((prev) => !prev)}
                    aria-expanded={mobileFiltersOpen || activeFilterCount > 0}
                    className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors cursor-pointer ${
                      mobileFiltersOpen || activeFilterCount > 0
                        ? 'border-[#0878D1] bg-[#EAF4FC] text-[#005A9E] dark:border-[#3898E8] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
                        : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-200'
                    }`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>Filter</span>
                    {activeFilterCount > 0 && (
                      <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0878D1] px-1 text-[10px] font-bold text-white">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                )}
              </div>

              {/* Mobile Expandable Filter Panel (< md) */}
              {sortedColumns.length > 0 &&
                selectedFilterColumn &&
                (mobileFiltersOpen || activeFilterCount > 0) && (
                  <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-2.5 md:hidden dark:border-slate-700 dark:bg-[#111B27]">
                    <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                      <select
                        value={selectedFilterColumn.id}
                        onChange={(e) => setFilterColumnId(e.target.value)}
                        aria-label="Choose column to filter"
                        className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-slate-800 focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                      >
                        {sortedColumns.map((col) => (
                          <option key={col.id} value={col.id}>
                            {col.name}
                          </option>
                        ))}
                      </select>

                      {renderFilterValueControl(true)}
                    </div>

                    {activeFilterCount > 0 && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setColumnFilters({});
                            setOnlyMissingMandatory(false);
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-full bg-slate-100 px-3 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                          Clear filters ({activeFilterCount})
                        </button>
                      </div>
                    )}
                  </div>
                )}

              {/* Desktop & Tablet Toolbar (>= md) */}
              <div className="hidden md:flex md:flex-col md:gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setEditingColumn(null);
                        setColumnModalOpen(true);
                      }}
                      leftIcon={<Plus className="h-4 w-4" />}
                      className="h-9.5"
                    >
                      Add Column
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setManageColumnsOpen(true)}
                      leftIcon={<Columns3 className="h-4 w-4" />}
                      className="h-9.5"
                    >
                      Manage Columns ({sortedColumns.length})
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleExportExcel}
                      disabled={students.length === 0}
                      leftIcon={<Download className="h-4 w-4 text-[#0878D1]" />}
                      className="h-9.5"
                    >
                      Export Excel
                    </Button>
                    <button
                      type="button"
                      onClick={handleRefreshAll}
                      className="flex h-9.5 w-9.5 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#0878D1] dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-400 dark:hover:bg-[#172434] cursor-pointer"
                      title="Refresh tracker data"
                      aria-label="Refresh tracker data"
                    >
                      <RefreshCw className={`h-4 w-4 ${isSheetSyncing ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Showing {filteredStudents.length} of {students.length} students
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  <SearchBar
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder="Search by register number or student name..."
                    className="flex-1"
                  />

                  {sortedColumns.length > 0 && selectedFilterColumn && (
                    <div className="flex shrink-0 items-center gap-2">
                      <div className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-[#111B27]">
                        <Filter className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <select
                          value={selectedFilterColumn.id}
                          onChange={(e) => setFilterColumnId(e.target.value)}
                          aria-label="Choose column to filter"
                          className="max-w-[150px] bg-transparent font-semibold text-slate-700 focus:outline-none dark:text-slate-200"
                        >
                          {sortedColumns.map((col) => (
                            <option key={col.id} value={col.id}>
                              {col.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {renderFilterValueControl(false)}

                      {activeFilterCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setColumnFilters({});
                            setOnlyMissingMandatory(false);
                          }}
                          className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                          Clear ({activeFilterCount})
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Guidance Banner when 0 custom columns exist */}
            {sortedColumns.length === 0 && !isColumnsLoading && (
              <div className="flex flex-col items-start justify-between gap-2 border-b border-slate-200/80 bg-[#EAF4FC]/60 px-4 py-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-[#0878D1]/12">
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <Columns3 className="h-4 w-4 shrink-0 text-[#0878D1]" />
                  <span>
                    This worksheet has no tracking columns yet. Click <strong>Add Column</strong> to
                    configure status buttons, amounts, text, dates, dropdowns, or checkboxes.
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingColumn(null);
                    setColumnModalOpen(true);
                  }}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  className="shrink-0"
                >
                  Add First Column
                </Button>
              </div>
            )}

            {/* 4. Spreadsheet Tables (Independently Sized Mobile vs Desktop Worksheets) */}
            {isStudentsLoading || isColumnsLoading || isEntriesLoading ? (
              <div className="p-8 text-center">
                <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#0878D1]" />
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Loading spreadsheet records...
                </p>
              </div>
            ) : students.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <Users className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
                <p className="mt-2.5 text-sm font-bold text-slate-800 dark:text-slate-100">
                  No students found in {classProfile.classCode}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add students under Student Details first; they will automatically appear here.
                </p>
              </div>
            ) : filteredStudents.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  No students match your current search or column filters
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Try clearing filters or searching another register number or name.
                </p>
              </div>
            ) : (
              <>
                {/* MOBILE WORKSHEET (< md): 100% full-width table, Register No. + all custom columns, zero horizontal/vertical nested scroll */}
                <div className="md:hidden w-full">
                  <table className="w-full table-fixed border-collapse text-left text-[11px] bg-white dark:bg-[#111B27]">
                    <colgroup>
                      <col style={{ width: `${mobileLayout.regPercent}%` }} />
                      {sortedColumns.map((col, idx) => (
                        <col
                          key={col.id}
                          style={{ width: `${mobileLayout.customPercents[idx]}%` }}
                        />
                      ))}
                    </colgroup>

                    <thead className="border-b border-slate-200 bg-[#F6F8FB] text-[10px] font-bold uppercase tracking-wide text-slate-700 dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-300">
                      <tr>
                        <th className="border-r border-slate-200/80 px-2 py-2.5 text-left align-middle dark:border-slate-800">
                          Reg No.
                        </th>
                        {sortedColumns.map((col) => (
                          <th
                            key={col.id}
                            className="border-r last:border-r-0 border-slate-200/80 px-2 py-2 text-left align-middle normal-case dark:border-slate-800"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="min-w-0 flex-1 break-words text-[11px] font-bold leading-tight text-slate-900 dark:text-slate-100">
                                {col.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => setMobileActionColumn(col)}
                                aria-label={`Manage ${col.name}`}
                                title={`Manage ${col.name}`}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                              >
                                <MoreVertical className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredStudents.map((stu) => (
                        <tr
                          key={stu.id}
                          className="bg-white hover:bg-[#F4F7FB] dark:bg-[#111B27] dark:hover:bg-[#172434]"
                        >
                          <td className="border-r border-slate-100 px-2 py-2 align-middle font-mono text-[11px] font-semibold text-[#0878D1] break-words leading-tight dark:border-slate-800 dark:text-[#66B8FA]">
                            {stu.registerNumber}
                          </td>
                          {sortedColumns.map((col) => {
                            const cellVal = entryLookup.get(`${stu.id}::${col.id}`)?.value ?? '';
                            return (
                              <td
                                key={`${stu.id}-${col.id}`}
                                className="border-r last:border-r-0 border-slate-100 px-2 py-1.5 align-middle dark:border-slate-800"
                              >
                                <TrackerCell
                                  studentId={stu.id}
                                  column={col}
                                  value={cellVal}
                                  onCommit={handleCommitCell}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* DESKTOP & TABLET WORKSHEET (>= md): 100% full-width responsive table, intelligent proportional column distribution, zero nested scrollbars */}
                <div className="hidden md:block w-full">
                  <table className="w-full table-fixed border-collapse text-left text-xs bg-white dark:bg-[#111B27]">
                    <colgroup>
                      <col style={{ width: `${desktopLayout.regPercent}%` }} />
                      <col style={{ width: `${desktopLayout.namePercent}%` }} />
                      {sortedColumns.map((col, idx) => (
                        <col
                          key={col.id}
                          style={{ width: `${desktopLayout.customPercents[idx]}%` }}
                        />
                      ))}
                    </colgroup>

                    <thead className="border-b border-slate-200/90 bg-[#F6F8FB] text-[11px] font-semibold text-slate-700 dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-300">
                      <tr>
                        <th className="border-r border-slate-200/90 px-3 py-2.5 text-left uppercase tracking-wide dark:border-slate-800">
                          Register No.
                        </th>
                        <th className="border-r border-slate-200/90 px-3 py-2.5 text-left uppercase tracking-wide dark:border-slate-800">
                          Student Name
                        </th>

                        {sortedColumns.map((col, colIdx) => {
                          const isDragTarget =
                            dragOverColumnId === col.id && draggedColumnId !== col.id;
                          return (
                            <th
                              key={col.id}
                              draggable
                              onDragStart={(e) => {
                                setDraggedColumnId(col.id);
                                e.dataTransfer.effectAllowed = 'move';
                                e.dataTransfer.setData('text/plain', col.id);
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                if (dragOverColumnId !== col.id) {
                                  setDragOverColumnId(col.id);
                                }
                              }}
                              onDragLeave={() => {
                                if (dragOverColumnId === col.id) {
                                  setDragOverColumnId(null);
                                }
                              }}
                              onDrop={(e) => {
                                e.preventDefault();
                                handleDropColumn(col.id);
                              }}
                              onDragEnd={() => {
                                setDraggedColumnId(null);
                                setDragOverColumnId(null);
                              }}
                              className={`border-r last:border-r-0 border-slate-200/90 px-3 py-2 text-left align-middle transition-colors dark:border-slate-800 ${
                                isDragTarget
                                  ? 'bg-[#EAF4FC] ring-2 ring-inset ring-[#0878D1] dark:bg-[#0878D1]/25'
                                  : 'bg-[#F6F8FB] dark:bg-[#0E1621]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <span
                                    className="shrink-0 cursor-grab text-slate-400 hover:text-slate-600 dark:text-slate-500"
                                    title="Drag column header to reorder"
                                  >
                                    <GripVertical className="h-3.5 w-3.5" />
                                  </span>
                                  <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                                    {col.name}
                                  </span>
                                  {col.isMandatory && (
                                    <span
                                      className="text-xs font-bold text-amber-600 dark:text-amber-400"
                                      title="Mandatory field"
                                    >
                                      *
                                    </span>
                                  )}
                                </div>

                                <div className="flex shrink-0 items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleMoveColumnByStep(col.id, -1)}
                                    disabled={colIdx === 0}
                                    title="Move column left"
                                    aria-label={`Move ${col.name} left`}
                                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-25 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                                  >
                                    <ChevronLeft className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveColumnByStep(col.id, 1)}
                                    disabled={colIdx === sortedColumns.length - 1}
                                    title="Move column right"
                                    aria-label={`Move ${col.name} right`}
                                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 disabled:opacity-25 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                                  >
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingColumn(col);
                                      setColumnModalOpen(true);
                                    }}
                                    title={`Edit ${col.name}`}
                                    aria-label={`Edit column ${col.name}`}
                                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-white hover:text-[#0878D1] dark:hover:bg-slate-800 dark:hover:text-[#7CC4FA] cursor-pointer"
                                  >
                                    <Edit2 className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setDeleteColumnTarget(col)}
                                    title={`Delete ${col.name}`}
                                    aria-label={`Delete column ${col.name}`}
                                    className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60 dark:hover:text-red-400 cursor-pointer"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                      {filteredStudents.map((stu) => (
                        <tr
                          key={stu.id}
                          className="bg-white hover:bg-[#F4F7FB] dark:bg-[#111B27] dark:hover:bg-[#172434]"
                        >
                          <td className="border-r border-slate-100 px-3 py-2 align-middle font-mono text-[11px] font-semibold text-[#0878D1] break-words leading-tight dark:border-slate-800 dark:text-[#66B8FA]">
                            {stu.registerNumber}
                          </td>
                          <td className="border-r border-slate-100 px-3 py-2 align-middle font-semibold text-slate-900 break-words leading-snug dark:border-slate-800 dark:text-slate-100">
                            {stu.name}
                          </td>

                          {sortedColumns.map((col) => {
                            const cellVal = entryLookup.get(`${stu.id}::${col.id}`)?.value ?? '';
                            return (
                              <td
                                key={`${stu.id}-${col.id}`}
                                className="border-r last:border-r-0 border-slate-100 px-3 py-1.5 align-middle dark:border-slate-800"
                              >
                                <TrackerCell
                                  studentId={stu.id}
                                  column={col}
                                  value={cellVal}
                                  onCommit={handleCommitCell}
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </>
      )}

      {/* Activity Create / Edit Modal */}
      <TrackerActivityModal
        open={activityModalOpen}
        onClose={() => setActivityModalOpen(false)}
        editingActivity={editingActivity}
        onSave={handleSaveActivity}
      />

      {/* Column Add / Edit Modal */}
      <TrackerColumnModal
        open={columnModalOpen}
        onClose={() => setColumnModalOpen(false)}
        editingColumn={editingColumn}
        existingColumns={sortedColumns}
        existingEntries={entries}
        onSave={handleSaveColumn}
      />

      {/* Mobile Single-Column Quick Action Sheet */}
      <TrackerColumnActionModal
        column={mobileActionColumn}
        columnIndex={mobileActionColumnIndex}
        totalColumns={sortedColumns.length}
        onClose={() => setMobileActionColumn(null)}
        onMove={handleMoveColumnByStep}
        onEdit={(col) => {
          setEditingColumn(col);
          setColumnModalOpen(true);
        }}
        onDelete={(col) => setDeleteColumnTarget(col)}
      />

      {/* Manage All Columns Modal */}
      <TrackerManageColumnsModal
        open={manageColumnsOpen}
        onClose={() => setManageColumnsOpen(false)}
        columns={sortedColumns}
        onAddColumn={() => {
          setEditingColumn(null);
          setColumnModalOpen(true);
        }}
        onEditColumn={(col) => {
          setEditingColumn(col);
          setColumnModalOpen(true);
        }}
        onDeleteColumn={(col) => setDeleteColumnTarget(col)}
        onMoveColumn={handleMoveColumnByStep}
      />

      {/* Delete Column Confirmation Modal */}
      <Modal
        open={Boolean(deleteColumnTarget)}
        onClose={isDeletingColumn ? () => undefined : () => setDeleteColumnTarget(null)}
        title="Delete Tracking Column?"
        subtitle={deleteColumnTarget ? `Column: ${deleteColumnTarget.name}` : undefined}
        maxWidthClass="max-w-md"
        centeredOnMobile
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteColumnTarget(null)}
              disabled={isDeletingColumn}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={handleConfirmDeleteColumn}
              disabled={isDeletingColumn}
              leftIcon={
                isDeletingColumn ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )
              }
            >
              {isDeletingColumn ? 'Deleting...' : 'Delete Column'}
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-red-600 dark:text-red-400" />
          <div className="space-y-1">
            <p className="font-bold">
              Deleting column &ldquo;{deleteColumnTarget?.name}&rdquo; will permanently delete its{' '}
              {deleteColumnEntryCount} recorded tracking{' '}
              {deleteColumnEntryCount === 1 ? 'entry' : 'entries'}.
            </p>
            <p>
              Existing student records, other columns, attendance history, and other activities will
              NOT be affected.
            </p>
          </div>
        </div>
      </Modal>

      {/* Delete Activity Confirmation Modal */}
      <Modal
        open={deleteActivityModalOpen}
        onClose={isDeletingActivity ? () => undefined : () => setDeleteActivityModalOpen(false)}
        title="Delete Tracking Activity?"
        subtitle={activeActivity ? activeActivity.name : undefined}
        maxWidthClass="max-w-md"
        centeredOnMobile
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteActivityModalOpen(false)}
              disabled={isDeletingActivity}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={handleConfirmDeleteActivity}
              disabled={isDeletingActivity}
              leftIcon={
                isDeletingActivity ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )
              }
            >
              {isDeletingActivity ? 'Deleting...' : 'Delete Activity'}
            </Button>
          </div>
        }
      >
        <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-900/50 dark:bg-red-950/50 dark:text-red-200">
          <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-red-600 dark:text-red-400" />
          <div className="space-y-1">
            <p className="font-bold">
              Are you sure you want to delete &ldquo;{activeActivity?.name}&rdquo;?
            </p>
            <p>
              This deletes only this activity&rsquo;s {sortedColumns.length} custom column
              {sortedColumns.length === 1 ? '' : 's'} and its tracking entries. Class student
              records and attendance data will NEVER be deleted.
            </p>
          </div>
        </div>
      </Modal>
    </div>
  );
};
