import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarDays,
  Check,
  Clock,
  Info,
  Layers,
  Loader2,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repzKeys } from '../lib/queryClient';
import {
  useDailyDayOrderQuery,
  useDateSessionsQuery,
  useDateStatusQuery,
  useDayOrdersQuery,
  usePeriodSlotsQuery,
  useSemestersQuery,
  useStudentRegisterListQuery,
} from '../hooks/useRepzQueries';
import {
  AttendanceSessionRecord,
  AttendanceStatus,
  CalendarOverrideType,
  DayOrder,
} from '../types';
import { timetableService } from '../services/timetableService';
import { attendanceService } from '../services/attendanceService';
import { calendarService } from '../services/calendarService';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { Toast } from '../components/ui/Toast';

interface RegisterTileProps {
  id: string;
  registerNumber: string;
  isAbsent: boolean;
  onToggle: (studentId: string) => void;
}

const RegisterTile = memo<RegisterTileProps>(({ id, registerNumber, isAbsent, onToggle }) => (
  <button
    type="button"
    onClick={() => onToggle(id)}
    aria-pressed={isAbsent}
    aria-label={`${registerNumber} ${isAbsent ? 'Absent' : 'Present'}`}
    className={`flex min-h-[44px] items-center justify-center rounded-xl border px-2 py-2.5 font-mono text-xs font-bold tracking-tight text-center break-all transition-transform active:scale-95 cursor-pointer select-none sm:text-[13px] ${
      isAbsent
        ? 'border-red-600 bg-red-600 text-white shadow-xs ring-2 ring-red-500/25 hover:bg-red-700 dark:border-red-500 dark:bg-red-600 dark:text-white'
        : 'border-[#0878D1] bg-[#0878D1] text-white shadow-2xs hover:bg-[#0669B8] dark:border-[#0878D1] dark:bg-[#0878D1] dark:text-white'
    }`}
  >
    {registerNumber}
  </button>
));
RegisterTile.displayName = 'RegisterTile';

export const AttendancePage: React.FC = () => {
  const { activeRep, coRep, classProfile } = useAuth();
  const classId = classProfile.id;
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();

  // Workflow Step 1: Date Selection (defaults to URL param or today)
  const [selectedDate, setSelectedDate] = useState<string>(
    () => searchParams.get('date') || new Date().toISOString().split('T')[0]
  );

  // Manual Day Order override / selection state
  const [manualDayOrderId, setManualDayOrderId] = useState<string | null>(null);

  // Workflow Step 4 & 5: Period Selection
  const [selectedPeriodNumber, setSelectedPeriodNumber] = useState<number>(() => {
    const p = Number(searchParams.get('period'));
    return p > 0 ? p : 1;
  });

  // Cached queries (deduplicated & persisted across navigation)
  const { data: registerList = [], isLoading: isStudentsLoading } =
    useStudentRegisterListQuery(classId);
  const { data: semesters = [] } = useSemestersQuery(classId);
  const activeSemester = useMemo(
    () => semesters.find((s) => s.isActive) || semesters[0] || null,
    [semesters]
  );

  const { data: dayOrders = [] } = useDayOrdersQuery(activeSemester?.id);
  const { data: periodSlots = [] } = usePeriodSlotsQuery(activeSemester?.id);
  const { data: savedDailyDayOrder = null } = useDailyDayOrderQuery(classId, selectedDate);
  const { data: resolvedDateStatus = null } = useDateStatusQuery(classId, selectedDate);
  const { data: dateSessions = [], isFetching: isSessionsFetching } = useDateSessionsQuery(
    classId,
    selectedDate
  );

  // Resolve effective Day Order (Priority: Manual tap > Calendar/Override > URL param > Saved daily log > First day order)
  const selectedDayOrder = useMemo<DayOrder | null>(() => {
    if (dayOrders.length === 0) return null;
    if (manualDayOrderId) {
      const m = dayOrders.find((d) => d.id === manualDayOrderId);
      if (m) return m;
    }
    if (resolvedDateStatus?.canMarkAttendance && resolvedDateStatus.dayOrder) {
      const matched = dayOrders.find(
        (d) => d.code.toUpperCase() === resolvedDateStatus.dayOrder.toUpperCase()
      );
      if (matched) return matched;
    }
    const urlDo = searchParams.get('dayOrder');
    if (urlDo) {
      const matchedUrl = dayOrders.find((d) => d.code.toUpperCase() === urlDo.toUpperCase());
      if (matchedUrl) return matchedUrl;
    }
    if (savedDailyDayOrder) {
      const matchedSaved = dayOrders.find((d) => d.id === savedDailyDayOrder.id);
      if (matchedSaved) return matchedSaved;
    }
    return dayOrders[0] || null;
  }, [dayOrders, manualDayOrderId, resolvedDateStatus, savedDailyDayOrder, searchParams]);

  // Reset manual Day Order selection when date changes
  useEffect(() => {
    setManualDayOrderId(null);
  }, [selectedDate]);

  // Filter period slots under the selected Day Order
  const dayOrderPeriods = useMemo(() => {
    if (!selectedDayOrder) return [];
    return periodSlots
      .filter((s) => s.dayOrderId === selectedDayOrder.id)
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }, [periodSlots, selectedDayOrder]);

  // Retrieve active period & subject details
  const activePeriod = useMemo(() => {
    return (
      dayOrderPeriods.find((p) => p.periodNumber === selectedPeriodNumber) ||
      dayOrderPeriods[0] || {
        id: 'default-p1',
        periodNumber: 1,
        startTime: '09:00 AM',
        endTime: '09:50 AM',
        subjectCode: 'CS501',
        subjectName: 'Operating Systems',
        sessionType: 'Lecture' as const,
        room: 'LH-302',
      }
    );
  }, [dayOrderPeriods, selectedPeriodNumber]);

  // Synchronous lookup from cached dateSessions (zero network requests when switching periods!)
  const existingSession = useMemo(
    () => dateSessions.find((s) => s.periodNumber === activePeriod.periodNumber) || null,
    [dateSessions, activePeriod.periodNumber]
  );
  const isEditMode = Boolean(existingSession);
  const duplicateWarning = useMemo(() => {
    if (!existingSession) return null;
    return `Already Marked: Attendance for Period ${activePeriod.periodNumber} on ${selectedDate} was marked by ${existingSession.markedByRepName}. You are in Editing Mode.`;
  }, [existingSession, activePeriod.periodNumber, selectedDate]);

  // Attendance status map (Default PRESENT, tap to toggle ABSENT)
  const [attendanceMap, setAttendanceMap] = useState<Record<string, AttendanceStatus>>({});
  const hasDirtyChangesRef = useRef(false);
  const activeSessionKey = `${selectedDate}::${activePeriod.periodNumber}`;
  const lastLoadedSessionKeyRef = useRef<string>('');
  const lastLoadedUpdatedAtRef = useRef<string | undefined>(undefined);

  // Sync attendanceMap only on date/period switch, initial load, or non-dirty external session updates
  useEffect(() => {
    const keyChanged = lastLoadedSessionKeyRef.current !== activeSessionKey;
    const remoteUpdatedChanged =
      existingSession?.updatedAt !== lastLoadedUpdatedAtRef.current;

    if (keyChanged) {
      hasDirtyChangesRef.current = false;
      lastLoadedSessionKeyRef.current = activeSessionKey;
    }

    if (!keyChanged && hasDirtyChangesRef.current) {
      // Preserve unsaved taps during background refetches / temporary network delays
      return;
    }

    if (keyChanged || remoteUpdatedChanged || Object.keys(attendanceMap).length !== registerList.length) {
      lastLoadedUpdatedAtRef.current = existingSession?.updatedAt;
      const nextMap: Record<string, AttendanceStatus> = {};
      if (existingSession) {
        registerList.forEach((s) => {
          nextMap[s.id] = existingSession.studentStatuses[s.id] || 'present';
        });
      } else {
        registerList.forEach((s) => {
          nextMap[s.id] = 'present';
        });
      }
      setAttendanceMap(nextMap);
    }
  }, [activeSessionKey, existingSession, registerList]);

  // Confirmation Modal & UI feedback
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(
    null
  );

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
  };
  const setToastMsg = (message: string | null) => {
    setToast(message ? { message, type: 'success' } : null);
  };

  // Overrides modal state
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [deleteOverrideModalOpen, setDeleteOverrideModalOpen] = useState(false);
  const [isDeletingOverride, setIsDeletingOverride] = useState(false);
  const [overrideType, setOverrideType] = useState<CalendarOverrideType>('holiday');
  const [overrideDayOrder, setOverrideDayOrder] = useState('A');
  const [overrideIsHoliday, setOverrideIsHoliday] = useState(true);
  const [overrideReason, setOverrideReason] = useState('');
  const [isSavingOverride, setIsSavingOverride] = useState(false);

  const handleSaveOverrideFromAttendance = async () => {
    setIsSavingOverride(true);
    try {
      await calendarService.saveOverride(classId, {
        classId,
        date: selectedDate,
        overrideType,
        dayOrder: overrideIsHoliday ? '' : overrideDayOrder,
        isHoliday: overrideIsHoliday,
        reason: overrideReason.trim() || 'Date override applied by representative',
        approvedByRepId: activeRep.id,
        approvedByRepName: activeRep.fullName,
      });

      await Promise.all([
        qc.invalidateQueries({ queryKey: repzKeys.dateStatus(classId, selectedDate) }),
        qc.invalidateQueries({ queryKey: repzKeys.dailyDayOrder(classId, selectedDate) }),
      ]);
      setOverrideModalOpen(false);
      showToast(`Override applied successfully for ${selectedDate}.`);
    } catch (err: unknown) {
      console.error('Failed to save date override:', err);
      showToast(err instanceof Error ? err.message : 'Failed to save date override.', 'error');
    } finally {
      setIsSavingOverride(false);
    }
  };

  const handleConfirmDeleteOverride = async () => {
    setIsDeletingOverride(true);
    try {
      const res = await calendarService.deleteOverride(classId, selectedDate);
      hasDirtyChangesRef.current = false;
      setManualDayOrderId(null);

      await Promise.all([
        qc.invalidateQueries({ queryKey: repzKeys.dateStatus(classId, selectedDate) }),
        qc.invalidateQueries({ queryKey: repzKeys.dailyDayOrder(classId, selectedDate) }),
        qc.invalidateQueries({ queryKey: repzKeys.dateSessions(classId, selectedDate) }),
        qc.invalidateQueries({ queryKey: repzKeys.allSessions(classId) }),
        qc.invalidateQueries({ queryKey: repzKeys.students(classId) }),
        qc.invalidateQueries({ queryKey: repzKeys.calendars(classId) }),
      ]);

      setDeleteOverrideModalOpen(false);
      showToast(
        res.deletedSessionsCount > 0
          ? `Date override removed and ${res.deletedSessionsCount} associated attendance session(s) deleted. Original calendar day order restored.`
          : 'Date override removed. Original calendar day order restored.'
      );
    } catch (err: unknown) {
      console.error('Failed to delete date override:', err);
      showToast(
        err instanceof Error ? err.message : 'Failed to delete date override.',
        'error'
      );
    } finally {
      setIsDeletingOverride(false);
    }
  };

  // Handle Day Order Selection
  const handleSelectDayOrder = async (dOrder: DayOrder) => {
    setManualDayOrderId(dOrder.id);
    try {
      await timetableService.setDailyDayOrder(classId, selectedDate, dOrder, activeRep.id);
      qc.setQueryData(repzKeys.dailyDayOrder(classId, selectedDate), dOrder);
      setToastMsg(`Set ${dOrder.name} for ${selectedDate}. Timetable updated!`);
    } catch (err) {
      console.error('Error setting day order:', err);
    }
  };

  // Instant memoized one-tap toggle
  const toggleStudentStatus = useCallback((studentId: string) => {
    hasDirtyChangesRef.current = true;
    setAttendanceMap((prev) => {
      const current = prev[studentId] ?? 'present';
      return {
        ...prev,
        [studentId]: current === 'present' ? 'absent' : 'present',
      };
    });
  }, []);

  // Quick reset all students to Present
  const handleSetAllPresent = useCallback(() => {
    hasDirtyChangesRef.current = true;
    const updated: Record<string, AttendanceStatus> = {};
    registerList.forEach((s) => {
      updated[s.id] = 'present';
    });
    setAttendanceMap(updated);
    setToastMsg('All students set to Present.');
  }, [registerList]);

  // Quick mark all students as Absent
  const handleSetAllAbsent = useCallback(() => {
    hasDirtyChangesRef.current = true;
    const updated: Record<string, AttendanceStatus> = {};
    registerList.forEach((s) => {
      updated[s.id] = 'absent';
    });
    setAttendanceMap(updated);
    setToastMsg('All students set to Absent.');
  }, [registerList]);

  // Instant counts
  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    registerList.forEach((s) => {
      if (attendanceMap[s.id] === 'absent') absent += 1;
      else present += 1;
    });
    return {
      total: registerList.length,
      present,
      absent,
    };
  }, [registerList, attendanceMap]);

  // Natural register-number sort
  const sortedStudents = useMemo(() => {
    return [...registerList].sort((a, b) =>
      a.registerNumber.localeCompare(b.registerNumber, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );
  }, [registerList]);

  // Absent list for confirmation modal
  const absentStudentsList = useMemo(() => {
    return sortedStudents.filter((s) => attendanceMap[s.id] === 'absent');
  }, [sortedStudents, attendanceMap]);

  const formattedSelectedDate = useMemo(() => {
    if (!selectedDate) return '';
    const [y, m, d] = selectedDate.split('-').map(Number);
    if (!y || !m || !d) return selectedDate;
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }, [selectedDate]);

  // Mutation with duplicate-request protection & immediate cache update
  const saveMutation = useMutation({
    mutationFn: () =>
      attendanceService.saveAttendanceSession(
        classId,
        {
          id: existingSession?.id,
          semesterId: activeSemester?.id,
          date: selectedDate,
          dayOrderId: selectedDayOrder?.id,
          dayOrderCode: selectedDayOrder?.code || 'A',
          periodNumber: activePeriod.periodNumber,
          timeRange: `${activePeriod.startTime} – ${activePeriod.endTime}`,
          subjectId: activePeriod.subjectId,
          subjectCode: activePeriod.subjectCode || 'GEN01',
          subjectName: activePeriod.subjectName || 'General Period',
          room: activePeriod.room || 'LH-302',
          studentStatuses: attendanceMap,
          markedByRepId: activeRep.id,
          markedByRepName: activeRep.fullName,
        },
        isEditMode
      ),
    onSuccess: (saved) => {
      hasDirtyChangesRef.current = false;
      lastLoadedUpdatedAtRef.current = saved.updatedAt;
      // Update cached dateSessions immediately so UI updates at 0ms
      qc.setQueryData<AttendanceSessionRecord[]>(
        repzKeys.dateSessions(classId, selectedDate),
        (prev = []) => {
          const idx = prev.findIndex(
            (s) => s.id === saved.id || s.periodNumber === saved.periodNumber
          );
          if (idx !== -1) {
            return prev.map((s, i) => (i === idx ? saved : s));
          }
          return [...prev, saved].sort((a, b) => a.periodNumber - b.periodNumber);
        }
      );
      qc.invalidateQueries({ queryKey: repzKeys.allSessions(classId) });
      qc.invalidateQueries({ queryKey: repzKeys.students(classId) });
      setConfirmModalOpen(false);
      setToastMsg(
        `Attendance saved for Period ${activePeriod.periodNumber} (${counts.present} Present, ${counts.absent} Absent). Synced with ${coRep.fullName}.`
      );
    },
    onError: (err: unknown) => {
      console.error(err);
      setToastMsg(err instanceof Error ? err.message : 'Failed to save attendance.');
    },
  });

  const isSubmitting = saveMutation.isPending;

  const handleConfirmSubmitAttendance = () => {
    if (saveMutation.isPending) return;
    saveMutation.mutate();
  };

  return (
    <div className="space-y-3.5 sm:space-y-4">
      {/* ========================================================================= */}
      {/* 1. ATTENDANCE HEADER (Date, Auto-Detected Day Order, Subject & Period)    */}
      {/* ========================================================================= */}
      <Card
        padding="sm"
        className="border-[#0878D1]/20 bg-gradient-to-r from-white via-white to-[#EAF4FC]/60 sm:p-4 dark:border-[#0878D1]/30 dark:from-[#111B27] dark:via-[#111B27] dark:to-[#0878D1]/10"
      >
        <div className="space-y-3">
          {/* Top Row: Selected Date & Automatically Detected Day Order */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            {/* Selected Date */}
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0878D1] text-white shadow-xs">
                <Calendar className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  Selected Date
                </span>
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    aria-label="Attendance Date"
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 font-sans text-xs font-bold text-slate-900 shadow-2xs focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                  />
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {formattedSelectedDate}
                  </span>
                </div>
              </div>
            </div>

            {/* Automatically Detected Day Order */}
            <div className="flex flex-col gap-1.5 sm:items-end">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                <Layers className="h-3.5 w-3.5 text-[#0878D1]" />
                <span>
                  Day Order {selectedDayOrder?.code || resolvedDateStatus?.dayOrder || '—'}
                </span>
                {resolvedDateStatus?.source === 'override' ? (
                  <Badge variant="primary">Override</Badge>
                ) : resolvedDateStatus?.dayOrder ? (
                  <Badge variant="primary">Auto-Detected</Badge>
                ) : (
                  <Badge variant="neutral">Select</Badge>
                )}
              </div>

              <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
                {dayOrders.length === 0 ? (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    No day orders configured
                  </span>
                ) : (
                  dayOrders.map((dOrder) => {
                    const isSelected = selectedDayOrder?.id === dOrder.id;
                    return (
                      <button
                        key={dOrder.id}
                        type="button"
                        onClick={() => handleSelectDayOrder(dOrder)}
                        className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-bold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#0878D1] text-white shadow-2xs'
                            : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                        }`}
                      >
                        <span>{dOrder.code}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Period Selector Pills (Compact) */}
          <div className="border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
            {dayOrderPeriods.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#0E1621]/60">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  No periods configured for Day Order {selectedDayOrder?.code || 'A'}.
                </span>
                <Link
                  to="/timetable"
                  className="font-semibold text-[#0878D1] hover:underline dark:text-[#66B8FA]"
                >
                  Configure Timetable →
                </Link>
              </div>
            ) : (
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {dayOrderPeriods.map((period) => {
                  const isSelected = period.periodNumber === activePeriod.periodNumber;
                  const isCompleted = dateSessions.some(
                    (s) => s.periodNumber === period.periodNumber
                  );
                  return (
                    <button
                      key={period.id}
                      type="button"
                      onClick={() => setSelectedPeriodNumber(period.periodNumber)}
                      className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#0878D1] bg-[#0878D1] text-white shadow-xs'
                          : 'border-slate-200/90 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:bg-[#172434]'
                      }`}
                    >
                      <span>P{period.periodNumber}</span>
                      <span className={`font-semibold ${isSelected ? 'text-white/90' : 'text-slate-500 dark:text-slate-400'}`}>
                        {period.subjectCode || 'GEN'}
                      </span>
                      {isCompleted && (
                        <Check
                          className={`h-3 w-3 ${
                            isSelected ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Selected Subject & Period Summary Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white/85 px-3 py-2.5 dark:border-slate-800 dark:bg-[#0E1621]/90">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                  {activePeriod.subjectName || 'General Period'}
                </h2>
                <Badge variant="primary">{activePeriod.subjectCode || 'CS501'}</Badge>
                {activePeriod.sessionType && (
                  <Badge variant={activePeriod.sessionType === 'Lab' ? 'warning' : 'neutral'}>
                    {activePeriod.sessionType}
                  </Badge>
                )}
                {isEditMode && <Badge variant="warning">Edit Mode</Badge>}
              </div>
              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-300">
                  <Clock className="h-3 w-3 text-[#0878D1]" />
                  Period {activePeriod.periodNumber} ({activePeriod.startTime} – {activePeriod.endTime})
                </span>
                <span>•</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3" /> {activePeriod.room || 'LH-302'}
                </span>
                {activePeriod.facultyName && (
                  <>
                    <span>•</span>
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {activePeriod.facultyName}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>
      </Card>

      {/* ========================================================================= */}
      {/* ACADEMIC CALENDAR / OVERRIDE / DUPLICATE PREVENTION ALERTS                */}
      {/* ========================================================================= */}
      {resolvedDateStatus?.isHoliday ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-red-200 bg-red-50/90 px-3.5 py-2.5 text-xs text-red-900 sm:flex-row sm:items-center sm:justify-between dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <span className="font-bold">
                COLLEGE HOLIDAY: {resolvedDateStatus.holidayName || 'Holiday'}
              </span>
              <p className="text-[11px] text-red-700 dark:text-red-300">
                Attendance entry is disabled for declared college holidays.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5 self-start sm:self-center">
            <button
              type="button"
              onClick={() => {
                setOverrideType('rescheduled_working_day');
                setOverrideIsHoliday(false);
                setOverrideModalOpen(true);
              }}
              className="inline-flex h-7 shrink-0 items-center rounded-full bg-white px-3 text-[11px] font-bold text-red-700 shadow-2xs hover:bg-red-100 cursor-pointer dark:bg-slate-800 dark:text-red-300"
            >
              + Date Override
            </button>
            {resolvedDateStatus.source === 'override' && (
              <button
                type="button"
                onClick={() => setDeleteOverrideModalOpen(true)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-red-300 bg-white px-2.5 text-[11px] font-bold text-red-600 hover:bg-red-100 cursor-pointer dark:border-red-800 dark:bg-slate-800 dark:text-red-400"
                title="Delete date override"
                aria-label="Delete date override"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>
      ) : resolvedDateStatus?.source === 'not_found' ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>Calendar Entry Not Found:</strong> No calendar entry or override for this date.
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Link
              to="/calendar"
              className="inline-flex h-7 items-center rounded-full border border-amber-300 bg-white px-2.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-200"
            >
              Manage Calendar
            </Link>
            <button
              type="button"
              onClick={() => {
                setOverrideType('day_order_change');
                setOverrideIsHoliday(false);
                setOverrideModalOpen(true);
              }}
              className="inline-flex h-7 items-center rounded-full bg-amber-600 px-2.5 text-[11px] font-bold text-white hover:bg-amber-700 cursor-pointer"
            >
              + Override
            </button>
          </div>
        </div>
      ) : resolvedDateStatus?.dayOrder ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#0878D1]/20 bg-[#EAF4FC]/70 px-3.5 py-2 text-[11px] text-[#005A9E] dark:border-[#0878D1]/30 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
          <div className="flex items-center gap-1.5">
            {resolvedDateStatus.source === 'override' ? (
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
            ) : (
              <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
            )}
            <span>
              <strong>
                {resolvedDateStatus.source === 'override' ? 'Date Override' : 'Academic Calendar'}:
              </strong>{' '}
              Day Order {resolvedDateStatus.dayOrder}
              {resolvedDateStatus.remarks ? ` • ${resolvedDateStatus.remarks}` : ''}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setOverrideType('day_order_change');
                setOverrideIsHoliday(false);
                setOverrideModalOpen(true);
              }}
              className="shrink-0 font-semibold text-[#0878D1] hover:underline cursor-pointer dark:text-[#66B8FA]"
            >
              Change / Override
            </button>
            {resolvedDateStatus.source === 'override' && (
              <button
                type="button"
                onClick={() => setDeleteOverrideModalOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-semibold text-red-600 transition-colors hover:bg-red-50 cursor-pointer dark:text-red-400 dark:hover:bg-red-950/50"
                title="Delete date override"
                aria-label="Delete date override"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>
      ) : null}

      {duplicateWarning && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200/90 bg-amber-50/90 px-3.5 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
          <Info className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="min-w-0 flex-1 font-medium">{duplicateWarning}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. REGISTER NUMBER GRID (Register numbers only, Blue=Present, Red=Absent) */}
      {/* ========================================================================= */}
      <Card padding="sm" className="sm:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#0878D1]" />
              Present
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-600" />
              Absent
            </span>
            <span className="text-slate-400 dark:text-slate-500">• Tap to toggle</span>
            {(isSessionsFetching || isSubmitting) && (
              <span className="inline-flex items-center gap-1 text-[#0878D1] dark:text-[#66B8FA]">
                <Loader2 className="h-3 w-3 animate-spin" />
                {isSubmitting ? 'Saving...' : 'Syncing...'}
              </span>
            )}
          </div>

          {sortedStudents.length > 0 && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSetAllPresent}
                leftIcon={<RotateCcw className="h-3 w-3" />}
                className="h-7 px-2.5 text-[11px]"
              >
                All Present
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleSetAllAbsent}
                leftIcon={<UserX className="h-3 w-3" />}
                className="h-7 border-red-200 px-2.5 text-[11px] text-red-600 hover:border-red-300 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/50"
              >
                All Absent
              </Button>
            </div>
          )}
        </div>

        {isStudentsLoading && sortedStudents.length === 0 ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(112px,1fr))] sm:gap-2.5">
            {Array.from({ length: 18 }).map((_, idx) => (
              <div
                key={idx}
                className="h-11 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/80"
              />
            ))}
          </div>
        ) : sortedStudents.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <UserX className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
            <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              No students enrolled yet
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Add students to your class roster or import an Excel file to begin recording attendance.
            </p>
            <Link to="/students" className="mt-3 inline-block">
              <Button size="sm" variant="primary">
                Go to Student Roster
              </Button>
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(94px,1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(112px,1fr))] sm:gap-2.5">
            {sortedStudents.map((stu) => (
              <RegisterTile
                key={stu.id}
                id={stu.id}
                registerNumber={stu.registerNumber}
                isAbsent={(attendanceMap[stu.id] ?? 'present') === 'absent'}
                onToggle={toggleStudentStatus}
              />
            ))}
          </div>
        )}
      </Card>

      {/* ========================================================================= */}
      {/* 3. ATTENDANCE SUMMARY – BELOW THE GRID (TOTAL / PRESENT / ABSENT)         */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="rounded-2xl border border-slate-200/90 bg-white px-3 py-2.5 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-[#111B27]">
          <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase dark:text-slate-400">
            TOTAL
          </p>
          <p className="mt-0.5 font-display text-lg font-extrabold text-slate-900 sm:text-xl dark:text-slate-100">
            {counts.total}
          </p>
        </div>

        <div className="rounded-2xl border border-[#0878D1]/25 bg-[#EAF4FC] px-3 py-2.5 text-center shadow-[0_1px_2px_rgba(8,120,209,0.08)] dark:border-[#0878D1]/40 dark:bg-[#0878D1]/20">
          <p className="text-[10px] font-bold tracking-wider text-[#005A9E] uppercase dark:text-[#7CC4FA]">
            PRESENT
          </p>
          <p className="mt-0.5 font-display text-lg font-extrabold text-[#0878D1] sm:text-xl dark:text-white">
            {counts.present}
          </p>
        </div>

        <div className="rounded-2xl border border-red-200 bg-red-50 px-3 py-2.5 text-center shadow-[0_1px_2px_rgba(220,38,38,0.08)] dark:border-red-900/60 dark:bg-red-950/50">
          <p className="text-[10px] font-bold tracking-wider text-red-700 uppercase dark:text-red-300">
            ABSENT
          </p>
          <p className="mt-0.5 font-display text-lg font-extrabold text-red-600 sm:text-xl dark:text-red-200">
            {counts.absent}
          </p>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. SAVE ATTENDANCE BUTTON – BELOW ATTENDANCE SUMMARY                      */}
      {/* ========================================================================= */}
      <div className="pt-0.5 pb-2">
        <Button
          size="lg"
          variant={resolvedDateStatus?.isHoliday ? 'outline' : 'primary'}
          onClick={() => setConfirmModalOpen(true)}
          leftIcon={
            isSubmitting ? (
              <Loader2 className="h-4.5 w-4.5 animate-spin" />
            ) : (
              <Check className="h-4.5 w-4.5" />
            )
          }
          disabled={resolvedDateStatus?.isHoliday || sortedStudents.length === 0 || isSubmitting}
          className="w-full"
        >
          {isSubmitting
            ? 'Saving Attendance...'
            : resolvedDateStatus?.isHoliday
            ? 'Holiday (Attendance Disabled)'
            : isEditMode
            ? 'Update Attendance'
            : 'Save Attendance'}
        </Button>
      </div>

      {/* ========================================================================= */}
      {/* SUBMISSION CONFIRMATION MODAL (REQUIREMENT: Ask confirmation before submit) */}
      {/* ========================================================================= */}
      <Modal
        open={confirmModalOpen}
        onClose={() => setConfirmModalOpen(false)}
        title={isEditMode ? 'Confirm Attendance Update' : 'Confirm Attendance Submission'}
        subtitle={`Period ${activePeriod.periodNumber} (${activePeriod.subjectName}) on ${selectedDate}`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-[#0E1621]">
              <p className="text-[10px] text-slate-500 uppercase">Total</p>
              <p className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                {counts.total}
              </p>
            </div>
            <div className="rounded-xl border border-[#0878D1]/20 bg-[#EAF4FC] p-2.5 dark:bg-[#0878D1]/20">
              <p className="text-[10px] text-[#005A9E] dark:text-[#7CC4FA] uppercase font-semibold">
                Present
              </p>
              <p className="font-display text-lg font-bold text-[#005A9E] dark:text-white">
                {counts.present}
              </p>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 dark:border-red-900/60 dark:bg-red-950/60">
              <p className="text-[10px] text-red-700 dark:text-red-300 uppercase font-semibold">
                Absent
              </p>
              <p className="font-display text-lg font-bold text-red-700 dark:text-red-200">
                {counts.absent}
              </p>
            </div>
          </div>

          {/* Absent Students List for Verification */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs font-semibold">
              <span className="text-red-700 dark:text-red-300">
                Absent Students ({absentStudentsList.length})
              </span>
              <span className="text-slate-400 text-[11px]">Please verify before saving</span>
            </div>

            {absentStudentsList.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-center text-xs font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                Full class is marked Present (0 Absentees).
              </div>
            ) : (
              <div className="max-h-40 overflow-y-auto divide-y divide-red-100 rounded-xl border border-red-200/80 bg-red-50/50 dark:divide-red-900/40 dark:border-red-900/60 dark:bg-red-950/30">
                {absentStudentsList.map((stu) => (
                  <div key={stu.id} className="flex items-center justify-between p-2.5 text-xs">
                    <span className="font-mono font-bold text-[#0878D1] dark:text-[#66B8FA]">
                      {stu.registerNumber}
                    </span>
                    <Badge variant="absent">ABSENT</Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-500 dark:bg-[#0E1621]">
            <ShieldCheck className="h-4 w-4 text-[#0878D1]" />
            <span>
              Permanent Supabase Record: Accessible immediately by both representatives.
            </span>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmModalOpen(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleConfirmSubmitAttendance}
              disabled={isSubmitting}
              leftIcon={<Check className="h-4 w-4" />}
            >
              {isSubmitting
                ? 'Submitting...'
                : isEditMode
                ? 'Confirm & Update'
                : 'Confirm & Submit'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Date Override Modal */}
      <Modal
        open={overrideModalOpen}
        onClose={() => setOverrideModalOpen(false)}
        title={`Date Override: ${selectedDate}`}
        subtitle="Emergency rain holidays, day-order changes, or rescheduled working days"
      >
        <div className="space-y-4">
          <div>
            <label className="repz-label">
              Override Nature
            </label>
            <select
              value={overrideType}
              onChange={(e) => {
                const t = e.target.value as CalendarOverrideType;
                setOverrideType(t);
                if (t === 'holiday') {
                  setOverrideIsHoliday(true);
                } else {
                  setOverrideIsHoliday(false);
                }
              }}
              className="repz-input font-semibold"
            >
              <option value="holiday">Rain Holiday / Emergency Holiday (Disable Attendance)</option>
              <option value="rescheduled_working_day">Rescheduled Working Day (College Opened)</option>
              <option value="day_order_change">Change Day Order for Today</option>
            </select>
          </div>

          {!overrideIsHoliday && (
            <div>
              <label className="repz-label">
                Instructional Day Order
              </label>
              <div className="flex gap-2">
                {['A', 'B', 'C', 'D', 'E', 'F'].map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setOverrideDayOrder(code)}
                    className={`h-10 flex-1 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      overrideDayOrder === code
                        ? 'bg-[#0878D1] text-white'
                        : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <label className="repz-label">
              Reason / Official Notice
            </label>
            <input
              type="text"
              placeholder="e.g. District Collector declared Rain Holiday / Saturday compensation"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              className="repz-input"
            />
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOverrideModalOpen(false)}
              disabled={isSavingOverride}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={handleSaveOverrideFromAttendance}
              disabled={isSavingOverride}
            >
              {isSavingOverride ? 'Saving Override...' : 'Apply Date Override'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete Date Override Confirmation Modal */}
      <Modal
        open={deleteOverrideModalOpen}
        onClose={() => {
          if (!isDeletingOverride) setDeleteOverrideModalOpen(false);
        }}
        title="Delete Date Override"
        subtitle={`Overridden Date: ${selectedDate}`}
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Are you sure you want to delete this date override? All attendance records associated with this override will also be permanently deleted.
          </p>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteOverrideModalOpen(false)}
              disabled={isDeletingOverride}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleConfirmDeleteOverride}
              disabled={isDeletingOverride}
              leftIcon={<Trash2 className="h-4 w-4" />}
            >
              {isDeletingOverride ? 'Deleting...' : 'Delete Override'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Global Notification Toast */}
      <Toast
        message={toast?.message || null}
        type={toast?.type || 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
};
