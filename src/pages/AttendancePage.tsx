import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  HelpCircle,
  Info,
  Layers,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  AttendanceSessionRecord,
  AttendanceStatus,
  CalendarOverrideType,
  DayOrder,
  PeriodSlot,
  ResolvedCalendarDateStatus,
  Semester,
  Student,
} from '../types';
import { studentService } from '../services/studentService';
import { timetableService } from '../services/timetableService';
import { attendanceService } from '../services/attendanceService';
import { calendarService } from '../services/calendarService';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { Toast } from '../components/ui/Toast';

export const AttendancePage: React.FC = () => {
  const { activeRep, coRep, classProfile } = useAuth();
  const classId = classProfile.id;
  const [searchParams] = useSearchParams();

  // Workflow Step 1: Date Selection (defaults to URL param or today in IST)
  const [selectedDate, setSelectedDate] = useState<string>(
    () => searchParams.get('date') || new Date().toISOString().split('T')[0]
  );

  // Workflow Step 2 & 3: Day Order and Semester Timetable Retrieval
  const [activeSemester, setActiveSemester] = useState<Semester | null>(null);
  const [dayOrders, setDayOrders] = useState<DayOrder[]>([]);
  const [selectedDayOrder, setSelectedDayOrder] = useState<DayOrder | null>(null);
  const [periodSlots, setPeriodSlots] = useState<PeriodSlot[]>([]);

  // Workflow Step 4 & 5: Period and Subject Selection
  const [selectedPeriodNumber, setSelectedPeriodNumber] = useState<number>(1);

  // Workflow Step 6: Students Roster
  const [students, setStudents] = useState<Student[]>([]);

  // Workflow Step 7 & 8: Attendance status map (Default PRESENT, tap to toggle ABSENT)
  const [attendanceMap, setAttendanceMap] = useState<Record<string, AttendanceStatus>>({});

  // Existing session state (for duplicate prevention and editing mode)
  const [existingSession, setExistingSession] = useState<AttendanceSessionRecord | null>(null);
  const [dateSessions, setDateSessions] = useState<AttendanceSessionRecord[]>([]);
  const [isEditMode, setIsEditMode] = useState<boolean>(false);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'present' | 'absent'>('all');

  // Confirmation Modal & UI feedback
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);

  // Dynamic Academic Calendar Day-Order Resolution & Overrides
  const [resolvedDateStatus, setResolvedDateStatus] = useState<ResolvedCalendarDateStatus | null>(null);
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideType, setOverrideType] = useState<CalendarOverrideType>('holiday');
  const [overrideDayOrder, setOverrideDayOrder] = useState('A');
  const [overrideIsHoliday, setOverrideIsHoliday] = useState(true);
  const [overrideReason, setOverrideReason] = useState('');
  const [isSavingOverride, setIsSavingOverride] = useState(false);

  // Handle saving date override directly from Attendance Page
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

      // Refresh date status
      const status = await calendarService.resolveDateStatus(classId, selectedDate);
      setResolvedDateStatus(status);
      if (status.canMarkAttendance && status.dayOrder && dayOrders.length > 0) {
        const matched = dayOrders.find(
          (d) => d.code.toUpperCase() === status.dayOrder?.toUpperCase()
        );
        if (matched) setSelectedDayOrder(matched);
      }
      setOverrideModalOpen(false);
      setToastMsg(`Override applied successfully for ${selectedDate}.`);
    } catch (err: unknown) {
      console.error('Failed to save date override:', err);
      setToastMsg(err instanceof Error ? err.message : 'Failed to save date override.');
    } finally {
      setIsSavingOverride(false);
    }
  };

  // 1. Load active semester, day orders, timetable periods, and students
  useEffect(() => {
    async function initData() {
      try {
        const [sems, studentList] = await Promise.all([
          timetableService.getSemesters(classId),
          studentService.getStudents(classId),
        ]);

        setStudents(studentList);

        const currentSem = sems.find((s) => s.isActive) || sems[0];
        setActiveSemester(currentSem);

        if (currentSem) {
          const [dos, slots] = await Promise.all([
            timetableService.getDayOrders(currentSem.id),
            timetableService.getPeriodSlots(currentSem.id),
          ]);
          setDayOrders(dos);
          setPeriodSlots(slots);

          // Check if there is a dayOrder passed via URL query, or an existing Day Order choice for selectedDate
          const urlDayOrder = searchParams.get('dayOrder');
          const matchedUrlDo = urlDayOrder ? dos.find((d) => d.code.toUpperCase() === urlDayOrder.toUpperCase()) : null;
          const savedDayOrder = await timetableService.getDailyDayOrder(classId, selectedDate);
          const initialDo = matchedUrlDo || savedDayOrder || dos[0] || null;
          setSelectedDayOrder(initialDo);

          const paramPeriod = Number(searchParams.get('period'));
          if (paramPeriod) {
            setSelectedPeriodNumber(paramPeriod);
          }
        }
      } catch (err) {
        console.error('Failed to initialize attendance page:', err);
      }
    }

    initData();
  }, [classId]);

  // 2. Resolve Date Status (Priority: 1. Approved Date Override, 2. Approved Academic Calendar, 3. Not Found)
  useEffect(() => {
    async function resolveCalendarDate() {
      if (!classId || !selectedDate) return;
      try {
        const status = await calendarService.resolveDateStatus(classId, selectedDate);
        setResolvedDateStatus(status);

        // If calendar or override specifies an instructional day order, map it automatically
        if (status.canMarkAttendance && status.dayOrder && dayOrders.length > 0) {
          const matched = dayOrders.find(
            (d) => d.code.toUpperCase() === status.dayOrder.toUpperCase()
          );
          if (matched) {
            setSelectedDayOrder(matched);
          }
        }
      } catch (err) {
        console.error('Error resolving date status from calendar:', err);
      }
    }
    resolveCalendarDate();
  }, [classId, selectedDate, dayOrders]);

  // 3. Filter period slots under the selected Day Order
  const dayOrderPeriods = useMemo(() => {
    if (!selectedDayOrder) return [];
    return periodSlots
      .filter((s) => s.dayOrderId === selectedDayOrder.id)
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }, [periodSlots, selectedDayOrder]);

  // 4. Automatically retrieve active period & subject details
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

  // 5. Check if an attendance record already exists for this (classId, selectedDate, activePeriod.periodNumber)
  useEffect(() => {
    async function checkExistingRecord() {
      if (!classId || !selectedDate) return;

      const [record, allDateSessions] = await Promise.all([
        activePeriod.periodNumber
          ? attendanceService.getSessionByDateAndPeriod(classId, selectedDate, activePeriod.periodNumber)
          : null,
        attendanceService.getSessionsForDate(classId, selectedDate),
      ]);

      setDateSessions(allDateSessions);

      if (record) {
        setExistingSession(record);
        setIsEditMode(true);
        setDuplicateWarning(
          `Already Marked: Attendance for Period ${activePeriod.periodNumber} on ${selectedDate} was marked by ${record.markedByRepName}. You are in Editing Mode.`
        );

        // Load existing statuses
        const loadedStatuses: Record<string, AttendanceStatus> = {};
        students.forEach((s) => {
          loadedStatuses[s.id] = record.studentStatuses[s.id] || 'present';
        });
        setAttendanceMap(loadedStatuses);
      } else {
        setExistingSession(null);
        setIsEditMode(false);
        setDuplicateWarning(null);

        // Set every student as PRESENT by default
        const defaultPresent: Record<string, AttendanceStatus> = {};
        students.forEach((s) => {
          defaultPresent[s.id] = 'present';
        });
        setAttendanceMap(defaultPresent);
      }
    }

    checkExistingRecord();

    const client = supabase;
    if (isSupabaseConfigured && client) {
      const channel = client
        .channel(`attendance-realtime-${classId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'attendance_sessions', filter: `class_id=eq.${classId}` },
          () => checkExistingRecord()
        )
        .subscribe();

      return () => {
        client.removeChannel(channel);
      };
    }
  }, [classId, selectedDate, activePeriod.periodNumber, students]);

  // Handle Day Order Selection (Workflow Step 2 & 3)
  const handleSelectDayOrder = async (dOrder: DayOrder) => {
    setSelectedDayOrder(dOrder);
    await timetableService.setDailyDayOrder(classId, selectedDate, dOrder, activeRep.id);
    setToastMsg(`Set ${dOrder.name} for ${selectedDate}. Timetable updated!`);
  };

  // REQUIREMENT 8: Clicking a student changes their status (one-tap toggle between present and absent)
  const toggleStudentStatus = (studentId: string) => {
    setAttendanceMap((prev) => {
      const current = prev[studentId] ?? 'present';
      return {
        ...prev,
        [studentId]: current === 'present' ? 'absent' : 'present',
      };
    });
  };

  // Quick reset all students to Present
  const handleSetAllPresent = () => {
    const updated: Record<string, AttendanceStatus> = {};
    students.forEach((s) => {
      updated[s.id] = 'present';
    });
    setAttendanceMap(updated);
    setToastMsg('All students set to Present.');
  };

  // REQUIREMENTS: Total, Present, and Absent Counts
  const counts = useMemo(() => {
    let present = 0;
    let absent = 0;
    students.forEach((s) => {
      const st = attendanceMap[s.id] ?? 'present';
      if (st === 'absent') absent += 1;
      else present += 1;
    });
    return {
      total: students.length,
      present,
      absent,
    };
  }, [students, attendanceMap]);

  // List of absent students for review in confirmation modal
  const absentStudentsList = useMemo(() => {
    return students.filter((s) => attendanceMap[s.id] === 'absent');
  }, [students, attendanceMap]);

  // Search by register number or student name
  const filteredStudents = useMemo(() => {
    return students.filter((stu) => {
      const status = attendanceMap[stu.id] ?? 'present';
      if (filterMode === 'present' && status !== 'present') return false;
      if (filterMode === 'absent' && status !== 'absent') return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();
      return (
        stu.name.toLowerCase().includes(q) ||
        stu.registerNumber.toLowerCase().includes(q) ||
        (stu.rollNumber && stu.rollNumber.toLowerCase().includes(q))
      );
    });
  }, [students, attendanceMap, filterMode, searchQuery]);

  // REQUIREMENT 9: Save Attendance (invoked after confirmation)
  const handleConfirmSubmitAttendance = async () => {
    setIsSubmitting(true);
    try {
      const saved = await attendanceService.saveAttendanceSession(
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
      );

      setExistingSession(saved);
      setIsEditMode(true);
      setConfirmModalOpen(false);
      setToastMsg(
        `Attendance successfully saved for Period ${activePeriod.periodNumber} (${counts.present} Present, ${counts.absent} Absent). Synced with ${coRep.fullName}.`
      );
    } catch (err: unknown) {
      console.error(err);
      setToastMsg(err instanceof Error ? err.message : 'Failed to save attendance.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* ========================================================================= */}
      {/* WORKFLOW BAR: STEP 1 (Date) & STEP 2 (Day Order)                         */}
      {/* ========================================================================= */}
      <Card className="border-[#0878D1]/20 bg-gradient-to-r from-white via-white to-[#EAF4FC]/60 dark:border-[#0878D1]/30 dark:from-[#111B27] dark:via-[#111B27] dark:to-[#0878D1]/10">
        <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
          {/* Step 1: Select Attendance Date */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#0878D1] text-white shadow-xs">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                Step 1: Attendance Date
              </label>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-white px-3 font-sans text-xs font-bold text-slate-900 shadow-2xs focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
              />
            </div>
          </div>

          {/* Step 2: Select Applicable Day Order */}
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2.5">
            <div className="flex shrink-0 items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Layers className="h-3.5 w-3.5 text-[#0878D1]" />
              <span>Step 2: Day Order</span>
            </div>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto py-0.5">
              {dayOrders.length === 0 ? (
                <span className="text-xs text-slate-500 dark:text-slate-400">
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
                      className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#0878D1] text-white shadow-xs'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                      }`}
                    >
                      <span>Order {dOrder.code}</span>
                      {isSelected && <Check className="h-3 w-3" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </Card>

      {/* ========================================================================= */}
      {/* DYNAMIC ACADEMIC CALENDAR & OVERRIDE BANNER                               */}
      {/* ========================================================================= */}
      {resolvedDateStatus?.isHoliday ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs text-red-900 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <span className="text-sm font-bold">
                COLLEGE HOLIDAY (*): {resolvedDateStatus.holidayName || 'Holiday'}
              </span>
              <p className="mt-0.5 text-xs text-red-700 dark:text-red-300">
                Regular attendance entry is disabled for declared college holidays.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setOverrideType('rescheduled_working_day');
              setOverrideIsHoliday(false);
              setOverrideModalOpen(true);
            }}
            className="inline-flex h-8 shrink-0 items-center self-start rounded-full bg-white px-3.5 text-xs font-bold text-red-700 shadow-2xs hover:bg-red-100 sm:self-center cursor-pointer dark:bg-slate-800 dark:text-red-300"
          >
            + Date Override (College Worked)
          </button>
        </div>
      ) : resolvedDateStatus?.source === 'not_found' ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <span className="text-sm font-bold">Calendar Entry Not Found</span>
              <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">
                No approved academic calendar entry or date override found for this date.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link
              to="/calendar"
              className="inline-flex h-8 items-center rounded-full border border-amber-300 bg-white px-3.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-200"
            >
              Manage Calendar &rarr;
            </Link>
            <button
              type="button"
              onClick={() => {
                setOverrideType('day_order_change');
                setOverrideIsHoliday(false);
                setOverrideModalOpen(true);
              }}
              className="inline-flex h-8 items-center rounded-full bg-amber-600 px-3.5 text-xs font-bold text-white hover:bg-amber-700 cursor-pointer"
            >
              + Add Override
            </button>
          </div>
        </div>
      ) : resolvedDateStatus?.dayOrder ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#0878D1]/20 bg-[#EAF4FC]/70 px-4 py-2.5 text-xs text-[#005A9E] sm:px-5 dark:border-[#0878D1]/30 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
          <div className="flex items-center gap-2">
            {resolvedDateStatus.source === 'override' ? (
              <Sparkles className="h-4 w-4 shrink-0 text-[#0878D1]" />
            ) : (
              <CalendarDays className="h-4 w-4 shrink-0 text-[#0878D1]" />
            )}
            <span>
              <strong>
                {resolvedDateStatus.source === 'override' ? 'Approved Date Override' : 'Academic Calendar'}:
              </strong>{' '}
              Day Order {resolvedDateStatus.dayOrder}{' '}
              {resolvedDateStatus.remarks && `• ${resolvedDateStatus.remarks}`}
            </span>
          </div>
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
        </div>
      ) : null}

      {/* Duplicate Warning / Edit Mode Alert */}
      {duplicateWarning && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 sm:px-5 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <div className="min-w-0 flex-1">
            <span className="font-semibold">{duplicateWarning}</span>
            <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-300">
              Editing this session will update the shared records for both representatives.
            </p>
          </div>
          <Badge variant="warning">Edit Mode</Badge>
        </div>
      )}

      {/* ========================================================================= */}
      {/* WORKFLOW BAR: STEP 3 & 4 (Periods retrieved automatically from Day Order)  */}
      {/* ========================================================================= */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Clock className="h-4 w-4 text-[#0878D1]" />
            <span>
              Configured Periods for Day Order {selectedDayOrder?.code || 'A'}
            </span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            Auto-loaded from Semester Timetable
          </span>
        </div>

        {dayOrderPeriods.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-6 text-center dark:border-slate-800 dark:bg-[#0E1621]/60">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              No periods configured in Semester Timetable yet.
            </p>
            <Link
              to="/timetable"
              className="mt-1.5 inline-block text-xs font-semibold text-[#0878D1] hover:underline dark:text-[#66B8FA]"
            >
              Configure Timetable Setup →
            </Link>
          </div>
        ) : (
          <>
            {/* Mobile Layout: Vertically stacked period cards */}
            <div className="flex flex-col gap-2 sm:hidden">
              {dayOrderPeriods.map((period) => {
                const isSelected = period.periodNumber === activePeriod.periodNumber;
                const session = dateSessions.find((s) => s.periodNumber === period.periodNumber);
                const isCompleted = Boolean(session);

                return (
                  <button
                    key={period.id}
                    type="button"
                    onClick={() => setSelectedPeriodNumber(period.periodNumber)}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#0878D1] bg-[#EAF4FC] ring-2 ring-[#0878D1]/20 dark:border-[#0878D1] dark:bg-[#0878D1]/20'
                        : 'border-slate-200/80 bg-white hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0E1621] dark:hover:bg-[#172434]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className={`flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl font-bold ${
                        isSelected
                          ? 'bg-[#0878D1] text-white'
                          : isCompleted
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}>
                        <span className="text-[9px] uppercase leading-none">Per</span>
                        <span className="text-sm font-extrabold">{period.periodNumber}</span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                            {period.subjectName || period.subjectCode || 'General Period'}
                          </span>
                          <Badge variant="primary">{period.subjectCode || 'P' + period.periodNumber}</Badge>
                        </div>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {period.startTime} – {period.endTime} • {period.room || 'LH-302'}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isCompleted && session ? (
                        <Badge variant="success" dot>
                          Marked ({session.presentCount}P / {session.absentCount}A)
                        </Badge>
                      ) : (
                        <Badge variant="neutral">Pending</Badge>
                      )}
                      {isSelected && <CheckCircle2 className="h-4 w-4 text-[#0878D1] dark:text-[#66B8FA]" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Laptop/Desktop Layout: Clean horizontal period selector cards */}
            <div className="no-scrollbar hidden gap-3 overflow-x-auto pb-1 sm:flex">
              {dayOrderPeriods.map((period) => {
                const isSelected = period.periodNumber === activePeriod.periodNumber;
                const session = dateSessions.find((s) => s.periodNumber === period.periodNumber);
                const isCompleted = Boolean(session);

                return (
                  <button
                    key={period.id}
                    type="button"
                    onClick={() => setSelectedPeriodNumber(period.periodNumber)}
                    className={`flex min-w-[175px] shrink-0 flex-col justify-between rounded-2xl border px-4 py-3 text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#0878D1] bg-[#EAF4FC] text-[#005A9E] shadow-sm dark:border-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
                        : 'border-slate-200/80 bg-slate-50/70 text-slate-700 hover:bg-slate-100 dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold">
                        Period {period.periodNumber}
                      </span>
                      {isCompleted ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                          ✓ Done
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          Pending
                        </span>
                      )}
                    </div>
                    <div className="mt-2">
                      <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                        {period.subjectName || period.subjectCode || 'General Period'}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] opacity-80">
                        {period.startTime} • {period.room || 'LH-302'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </Card>

      {/* ========================================================================= */}
      {/* WORKFLOW STEP 5: AUTOMATICALLY DISPLAY CORRESPONDING SUBJECT & VENUE       */}
      {/* ========================================================================= */}
      <Card>
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {activePeriod.subjectName || 'General Period'}
              </h2>
              <Badge variant="primary">{activePeriod.subjectCode || 'CS501'}</Badge>
              {activePeriod.sessionType && (
                <Badge variant={activePeriod.sessionType === 'Lab' ? 'warning' : 'neutral'}>
                  {activePeriod.sessionType}
                </Badge>
              )}
              {isEditMode && <Badge variant="warning">Editing Saved Record</Badge>}
            </div>

            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Period {activePeriod.periodNumber} ({activePeriod.startTime} – {activePeriod.endTime})
              </span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" /> {activePeriod.room || 'LH-302'}
              </span>
              <span>•</span>
              <span>Day Order {selectedDayOrder?.code || 'A'}</span>
            </p>
          </div>

          {/* Live Counters (Total, Present, Absent) */}
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="inline-flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <span>Total:</span>
              <span>{counts.total}</span>
            </div>

            {/* Clearly distinguish Present */}
            <div className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#0878D1]/20 bg-[#EAF4FC] px-3.5 text-xs font-bold text-[#005A9E] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <UserCheck className="h-3.5 w-3.5" />
              <span>{counts.present} Present</span>
            </div>

            {/* Clearly distinguish Absent in Red */}
            <div className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3.5 text-xs font-bold text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300">
              <UserX className="h-3.5 w-3.5 text-red-600" />
              <span>{counts.absent} Absent</span>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleSetAllPresent}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              All Present
            </Button>
          </div>
        </div>
      </Card>

      {/* ========================================================================= */}
      {/* SEARCH & ATTENDANCE FILTER BAR                                            */}
      {/* ========================================================================= */}
      <div className="space-y-2.5">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between sm:px-4 dark:border-slate-800 dark:bg-[#111B27]">
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search student by name, register number or roll..."
            className="flex-1 sm:max-w-md"
          />

          {/* Filter Chips: All, Present, Absent */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400'
              }`}
            >
              All ({counts.total})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('present')}
              className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                filterMode === 'present'
                  ? 'bg-[#0878D1] text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400'
              }`}
            >
              Present ({counts.present})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('absent')}
              className={`inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                filterMode === 'absent'
                  ? 'bg-red-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-red-600 hover:bg-red-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-red-400'
              }`}
            >
              Absent ({counts.absent})
            </button>
          </div>
        </div>

        {/* Speed Tip for Mobile */}
        <div className="flex items-center gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
          <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
          <span>
            <strong>Fast Mobile Marking:</strong> Every student defaults to <strong>PRESENT</strong>. Simply tap any student to mark them <strong>ABSENT</strong>.
          </span>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* WORKFLOW STEP 6, 7 & 8: WHATSAPP-INSPIRED STUDENT ROSTER                  */}
      {/* ========================================================================= */}
      <Card padding="none" className="overflow-hidden">
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {students.length === 0 ? (
            <div className="px-5 py-12 text-center">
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
          ) : filteredStudents.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500">
              No students match the search criteria.
            </div>
          ) : (
            filteredStudents.map((stu) => {
              const status = attendanceMap[stu.id] ?? 'present';
              const isAbsent = status === 'absent';

              return (
                <div
                  key={stu.id}
                  onClick={() => toggleStudentStatus(stu.id)}
                  className={`flex items-center justify-between gap-3 px-4 py-3.5 transition-colors sm:px-5 cursor-pointer select-none active:scale-[0.99] ${
                    isAbsent
                      ? 'bg-red-50/70 hover:bg-red-50/90 dark:bg-red-950/30 dark:hover:bg-red-950/45'
                      : 'hover:bg-slate-50/90 dark:hover:bg-[#172434]/60'
                  }`}
                >
                  {/* Left: Avatar + Names & Register Numbers */}
                  <div className="flex min-w-0 items-center gap-3.5">
                    <Avatar
                      name={stu.name}
                      size="md"
                      variant={isAbsent ? 'absent' : 'tint'}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p
                          className={`truncate text-sm font-semibold ${
                            isAbsent
                              ? 'text-red-900 dark:text-red-200'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {stu.name}
                        </p>
                        {stu.rollNumber && (
                          <span className="rounded-full bg-slate-100 px-2 py-0.2 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {stu.rollNumber}
                          </span>
                        )}
                      </div>

                      <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-bold text-[#0878D1] dark:text-[#66B8FA]">
                          {stu.registerNumber}
                        </span>
                        <span>•</span>
                        <span className="text-[11px]">
                          {isAbsent ? (
                            <strong className="text-red-600 dark:text-red-400">Marked Absent</strong>
                          ) : (
                            'Present'
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Right: Distinct Present / Absent Badge & Action Pill */}
                  <div className="flex shrink-0 items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    {isAbsent ? (
                      <button
                        type="button"
                        onClick={() => toggleStudentStatus(stu.id)}
                        className="flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition-transform active:scale-95 cursor-pointer"
                        title="Click to mark Present"
                      >
                        <UserX className="h-3.5 w-3.5" />
                        <span>ABSENT</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => toggleStudentStatus(stu.id)}
                        className="flex items-center gap-1.5 rounded-full border border-[#0878D1]/20 bg-[#EAF4FC] px-3.5 py-1.5 text-xs font-bold text-[#005A9E] transition-transform active:scale-95 hover:bg-[#DCEDFB] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA] cursor-pointer"
                        title="Click to mark Absent"
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>PRESENT</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* ========================================================================= */}
      {/* WORKFLOW STEP 9: STICKY SUBMISSION BAR                                     */}
      {/* ========================================================================= */}
      <div className="sticky bottom-20 z-20 lg:bottom-4">
        <div className="flex flex-col gap-2.5 rounded-2xl border border-slate-200/90 bg-white/95 p-3.5 shadow-lg backdrop-blur-md sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-700 dark:bg-[#111B27]/95">
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900 sm:text-sm dark:text-slate-100">
              {activePeriod.subjectCode} Period {activePeriod.periodNumber} •{' '}
              <span className="text-[#0878D1] dark:text-[#7CC4FA]">{counts.present} Present</span>,{' '}
              <span className="text-red-600 dark:text-red-400">{counts.absent} Absent</span>
            </p>
            <p className="truncate text-[11px] text-slate-500">
              {selectedDate} (Day Order {selectedDayOrder?.code || 'A'}) • Marking as {activeRep.fullName.split(' ')[0]}
            </p>
          </div>

          <Button
            size="md"
            variant={resolvedDateStatus?.isHoliday ? 'outline' : 'primary'}
            onClick={() => setConfirmModalOpen(true)}
            leftIcon={<Check className="h-4 w-4" />}
            disabled={resolvedDateStatus?.isHoliday}
            className="w-full shrink-0 sm:w-auto"
          >
            {resolvedDateStatus?.isHoliday
              ? 'Holiday (Attendance Disabled)'
              : isEditMode
              ? 'Update Attendance'
              : 'Save Attendance'}
          </Button>
        </div>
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
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {stu.name}
                      </span>
                      <span className="ml-2 font-mono text-[11px] text-[#0878D1] dark:text-[#66B8FA]">
                        {stu.registerNumber}
                      </span>
                    </div>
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

      {/* Global Notification Toast */}
      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
