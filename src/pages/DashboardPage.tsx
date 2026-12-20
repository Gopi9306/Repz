import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Calendar,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  History,
  MapPin,
  Plus,
  Sparkles,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repzKeys } from '../lib/queryClient';
import {
  useDailyDayOrderQuery,
  useDateStatusQuery,
  useDayOrdersQuery,
  usePeriodSlotsQuery,
  useRemindersQuery,
  useSemestersQuery,
  useSessionSummariesQuery,
  useStudentsQuery,
} from '../hooks/useRepzQueries';
import {
  DayOrder,
  ReminderCategory,
  ReminderItem,
  ReminderPriority,
} from '../types';
import { timetableService } from '../services/timetableService';
import { remindersService } from '../services/remindersService';
import { formatDateDisplayIST, getTodayDateIST } from '../utils/retentionUtils';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { StatTile } from '../components/ui/StatTile';
import { Toast } from '../components/ui/Toast';

export const DashboardPage: React.FC = () => {
  const { activeRep, classProfile } = useAuth();
  const classId = classProfile.id;
  const navigate = useNavigate();
  const qc = useQueryClient();

  const todayDate = useMemo(() => getTodayDateIST(), []);
  const [manualDayOrder, setManualDayOrder] = useState<DayOrder | null>(null);

  // Essential queries (fast today-only & summary data)
  const semestersQuery = useSemestersQuery(classId);
  const sems = semestersQuery.data ?? [];
  const currentSem = useMemo(() => sems.find((s) => s.isActive) || sems[0], [sems]);

  const dayOrdersQuery = useDayOrdersQuery(currentSem?.id);
  const periodSlotsQuery = usePeriodSlotsQuery(currentSem?.id);
  const dayOrders = dayOrdersQuery.data ?? [];
  const periodSlots = periodSlotsQuery.data ?? [];

  const { data: todayCalendarStatus = null } = useDateStatusQuery(classId, todayDate);
  const { data: savedDailyDayOrder = null } = useDailyDayOrderQuery(classId, todayDate);

  const sessionsQuery = useSessionSummariesQuery(classId);
  const sessions = sessionsQuery.data ?? [];

  // Secondary background queries (do not block initial Dashboard shell)
  const remindersQuery = useRemindersQuery(classId);
  const liveReminders = remindersQuery.data ?? [];

  const studentsQuery = useStudentsQuery(classId);
  const students = studentsQuery.data ?? [];

  const totalStudentsCount = students.length > 0 ? students.length : classProfile.totalStudents;
  const isTimetableLoading =
    (semestersQuery.isLoading || dayOrdersQuery.isLoading || periodSlotsQuery.isLoading) &&
    periodSlots.length === 0;
  const isSessionsLoading = sessionsQuery.isLoading && sessions.length === 0;
  const isRemindersLoading = remindersQuery.isLoading && liveReminders.length === 0;
  const hasEssentialError = semestersQuery.isError || sessionsQuery.isError;

  // Resolve today's day order purely in memory without trigger-loop DB writes
  const selectedDayOrder = useMemo<DayOrder | null>(() => {
    if (manualDayOrder) return manualDayOrder;
    if (dayOrders.length === 0) return null;
    if (todayCalendarStatus?.canMarkAttendance && todayCalendarStatus.dayOrder) {
      const matched = dayOrders.find(
        (d) => d.code.toUpperCase() === todayCalendarStatus.dayOrder.toUpperCase()
      );
      if (matched) return matched;
    }
    if (savedDailyDayOrder) {
      const matchedSaved = dayOrders.find((d) => d.id === savedDailyDayOrder.id);
      if (matchedSaved) return matchedSaved;
    }
    return dayOrders[0] || null;
  }, [manualDayOrder, dayOrders, todayCalendarStatus, savedDailyDayOrder]);

  // Quick Add Reminder Modal State
  const [addReminderModalOpen, setAddReminderModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<ReminderCategory>('Assignments');
  const [newDueDate, setNewDueDate] = useState(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split('T')[0];
  });
  const [newDueTime, setNewDueTime] = useState('11:59 PM');
  const [newPriority, setNewPriority] = useState<ReminderPriority>('normal');
  const [newDescription, setNewDescription] = useState('');
  const [isSubmittingReminder, setIsSubmittingReminder] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Handle Day Order Switching directly from Dashboard
  const handleSelectDayOrder = async (doItem: DayOrder) => {
    setManualDayOrder(doItem);
    try {
      await timetableService.setDailyDayOrder(classId, todayDate, doItem, activeRep.id);
      qc.setQueryData(repzKeys.dailyDayOrder(classId, todayDate), doItem);
      setToastMessage(`Today set to ${doItem.name} (${doItem.code})`);
    } catch (err) {
      console.error('Error saving today day order:', err);
    }
  };

  // Periods configured for the currently selected Day Order
  const todayPeriodSlots = useMemo(() => {
    if (!selectedDayOrder) return [];
    return periodSlots
      .filter((s) => s.dayOrderId === selectedDayOrder.id)
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }, [periodSlots, selectedDayOrder]);

  // Today's attendance sessions recorded so far
  const todaySessions = useMemo(() => {
    return sessions.filter((s) => s.date === todayDate);
  }, [sessions, todayDate]);

  // Calculate metrics for today
  const todayMarkedCount = todaySessions.length;
  const todayTotalPeriods = todayPeriodSlots.length || 5;

  const todayPresentSum = useMemo(() => {
    return todaySessions.reduce((acc, s) => acc + s.presentCount, 0);
  }, [todaySessions]);

  const todayAbsentSum = useMemo(() => {
    return todaySessions.reduce((acc, s) => acc + s.absentCount, 0);
  }, [todaySessions]);

  const todayAttendancePercentage = useMemo(() => {
    const totalRecorded = todayPresentSum + todayAbsentSum;
    if (totalRecorded === 0) return null;
    return Math.round((todayPresentSum / totalRecorded) * 100);
  }, [todayPresentSum, todayAbsentSum]);

  // Overall class average attendance
  const overallClassAverage = useMemo(() => {
    if (students.length === 0) return 0;
    const total = students.reduce((acc, s) => acc + (s.attendancePercentage ?? 0), 0);
    return Math.round(total / students.length);
  }, [students]);

  // Upcoming Reminders
  const pendingReminders = useMemo(() => {
    return liveReminders
      .filter((r) => !r.completed)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [liveReminders]);

  // Recent Attendance Activity (latest 4 records across the 7-day retention window)
  const recentSessions = useMemo(() => {
    return [...sessions].slice(0, 4);
  }, [sessions]);

  // Handle Quick Add Reminder Submit
  const handleCreateReminderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    setIsSubmittingReminder(true);
    try {
      const created = await remindersService.createReminder(classId, {
        title: newTitle.trim(),
        category: newCategory,
        dueDate: newDueDate,
        dueTime: newDueTime,
        priority: newPriority,
        description: newDescription.trim(),
        assignedToRepId: 'both',
      });

      qc.setQueryData<ReminderItem[]>(repzKeys.reminders(classId), (prev = []) => [created, ...prev]);
      setAddReminderModalOpen(false);
      setNewTitle('');
      setNewDescription('');
      setToastMessage('Reminder added successfully');
    } catch (err) {
      console.error('Failed to create reminder:', err);
      setToastMessage('Failed to create reminder');
    } finally {
      setIsSubmittingReminder(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ========================================================================= */}
      {/* 1. COMPACT WELCOME HEADER (No duplicate action card)                      */}
      {/* ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-white">
            Welcome back, {activeRep.fullName.split(' ')[0]}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {classProfile.classCode} • {classProfile.semester} ({classProfile.section})
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-300">
          <Calendar className="h-3.5 w-3.5 text-[#0878D1]" />
          {formatDateDisplayIST(todayDate)}
        </span>
      </div>

      {/* ========================================================================= */}
      {/* 2. COMPACT QUICK ACTIONS BAR (WhatsApp Rounded Action Pills)               */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:gap-4">
        <button
          type="button"
          onClick={() =>
            navigate(
              `/attendance?date=${todayDate}&dayOrder=${selectedDayOrder?.code || 'A'}`
            )
          }
          className="flex h-full items-center gap-3 rounded-2xl border border-[#0878D1]/25 bg-[#EAF4FC]/90 p-3.5 text-left transition-all hover:bg-[#EAF4FC] active:scale-[0.98] cursor-pointer dark:border-[#0878D1]/40 dark:bg-[#0878D1]/15 dark:hover:bg-[#0878D1]/25"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0878D1] text-white shadow-xs">
            <CheckSquare className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-[#005A9E] dark:text-[#7CC4FA]">
              Mark Attendance
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Period register
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/students')}
          className="flex h-full items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left transition-all hover:bg-slate-50 active:scale-[0.98] cursor-pointer dark:border-slate-800 dark:bg-[#111B27] dark:hover:bg-[#172434]"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Users className="h-5 w-5 text-[#0878D1]" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
              View Students
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {totalStudentsCount} on roster
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/timetable')}
          className="flex h-full items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left transition-all hover:bg-slate-50 active:scale-[0.98] cursor-pointer dark:border-slate-800 dark:bg-[#111B27] dark:hover:bg-[#172434]"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <CalendarDays className="h-5 w-5 text-[#0878D1]" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
              View Timetable
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Semester schedule
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setAddReminderModalOpen(true)}
          className="flex h-full items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-left transition-all hover:bg-slate-50 active:scale-[0.98] cursor-pointer dark:border-slate-800 dark:bg-[#111B27] dark:hover:bg-[#172434]"
        >
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <Bell className="h-5 w-5 text-[#0878D1]" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
              Add Reminder
            </p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              Deadlines & tests
            </p>
          </div>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 3. CORE SUMMARY METRICS (Compact Tiles with Present/Absent counts)        */}
      {/* ========================================================================= */}
      {hasEssentialError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50/90 px-4 py-2.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            Some dashboard data could not be loaded right now.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              semestersQuery.refetch();
              sessionsQuery.refetch();
            }}
            className="h-7 text-[11px]"
          >
            Retry
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {/* Total Students */}
        <StatTile
          label="Total Students"
          value={totalStudentsCount}
          helper={`${classProfile.classCode} active roster`}
          icon={<Users className="h-5 w-5" />}
          tone="primary"
        />

        {/* Today's Attendance Summary */}
        <StatTile
          label="Today's Periods"
          value={`${todayMarkedCount} / ${todayTotalPeriods}`}
          helper={
            todayMarkedCount === todayTotalPeriods
              ? 'All periods marked'
              : `${todayTotalPeriods - todayMarkedCount} period(s) remaining`
          }
          icon={<Clock className="h-5 w-5" />}
          tone="primary"
        />

        {/* Present & Absent Counts */}
        <StatTile
          label="Today's Attendance"
          value={
            <span className="inline-flex items-baseline gap-1.5">
              <span className="text-[#0878D1] dark:text-[#66B8FA]">{todayPresentSum}P</span>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span className="text-red-600 dark:text-red-400">{todayAbsentSum}A</span>
            </span>
          }
          helper={todayMarkedCount > 0 ? `Across ${todayMarkedCount} marked period(s)` : 'No periods recorded yet'}
          icon={<CheckSquare className="h-5 w-5" />}
          tone="primary"
        />

        {/* Attendance Percentage */}
        <StatTile
          label="Attendance Rate"
          value={
            todayAttendancePercentage !== null
              ? `${todayAttendancePercentage}%`
              : students.length > 0
              ? `${overallClassAverage}%`
              : '—'
          }
          helper={
            todayAttendancePercentage !== null
              ? "Today's recorded average"
              : students.length > 0
              ? 'Class semester average'
              : 'No attendance recorded yet'
          }
          icon={<CheckCircle2 className="h-5 w-5" />}
          tone="neutral"
        />
      </div>

      {/* ========================================================================= */}
      {/* 4. MAIN SPLIT: TODAY'S TIMETABLE + ACTIVITY / REMINDERS                   */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: Day Order Selector + Today's Timetable + Recent Activity */}
        <div className="space-y-5 lg:col-span-7">
          {/* Day Order Selector & Today's Timetable Card */}
          <Card padding="none" className="overflow-hidden">
            {/* Header with Day Order Selector */}
            <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-4 sm:px-5 dark:border-slate-800 dark:bg-[#172434]/50">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-[#0878D1]" />
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                      Today&apos;s Timetable
                    </h3>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Day order controls periods & subjects for attendance
                  </p>
                </div>

                <Link
                  to="/timetable"
                  className="shrink-0 self-start text-xs font-semibold text-[#0878D1] hover:text-[#005A9E] sm:self-center dark:text-[#66B8FA]"
                >
                  Edit Semester Setup →
                </Link>
              </div>

              {/* Day Order Selector Pills */}
              {dayOrders.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                    Day Order:
                  </span>
                  {dayOrders.map((dOrder) => {
                    const isSelected = selectedDayOrder?.id === dOrder.id;
                    return (
                      <button
                        key={dOrder.id}
                        type="button"
                        onClick={() => handleSelectDayOrder(dOrder)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-[#0878D1] text-white shadow-xs'
                            : 'border border-slate-200/80 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>{dOrder.code}</span>
                        {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Academic Calendar / Holiday Notification Banner */}
            {todayCalendarStatus?.isHoliday ? (
              <div className="flex items-center justify-between border-b border-red-200 bg-red-50/90 px-4 py-2.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                  <span>
                    <strong>Declared College Holiday (*):</strong>{' '}
                    {todayCalendarStatus.holidayName || 'Holiday'} — Regular attendance is disabled today.
                  </span>
                </div>
                <Link
                  to="/calendar"
                  className="shrink-0 font-bold text-red-700 hover:underline dark:text-red-300"
                >
                  Manage &rarr;
                </Link>
              </div>
            ) : todayCalendarStatus?.dayOrder ? (
              <div className="flex items-center justify-between border-b border-[#0878D1]/20 bg-[#EAF4FC]/60 px-4 py-2 text-xs text-[#005A9E] dark:border-[#0878D1]/30 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
                <div className="flex items-center gap-2">
                  {todayCalendarStatus.source === 'override' ? (
                    <Sparkles className="h-3.5 w-3.5 text-[#0878D1]" />
                  ) : (
                    <CalendarDays className="h-3.5 w-3.5 text-[#0878D1]" />
                  )}
                  <span>
                    <strong>{todayCalendarStatus.source === 'override' ? 'Date Override' : 'Academic Calendar'}:</strong>{' '}
                    Day Order {todayCalendarStatus.dayOrder} active today {todayCalendarStatus.remarks && `(${todayCalendarStatus.remarks})`}
                  </span>
                </div>
                <Link
                  to="/calendar"
                  className="shrink-0 font-semibold text-[#0878D1] hover:underline dark:text-[#66B8FA]"
                >
                  View &rarr;
                </Link>
              </div>
            ) : null}

            {/* List of Periods for Selected Day Order */}
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {isTimetableLoading ? (
                <div className="space-y-3 p-4 sm:px-5">
                  {Array.from({ length: 3 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                    />
                  ))}
                </div>
              ) : todayPeriodSlots.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <CalendarClock className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                  <p className="mt-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300">
                    No periods scheduled for Day Order {selectedDayOrder?.code || ''}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Configure periods and subjects in the Timetable module.
                  </p>
                </div>
              ) : (
                todayPeriodSlots.map((period) => {
                  const marked = todaySessions.find(
                    (s) => s.periodNumber === period.periodNumber
                  );

                  return (
                    <div
                      key={period.id}
                      className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5 transition-colors hover:bg-slate-50/70 dark:hover:bg-[#172434]/40"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        {/* Period Number Box */}
                        <div
                          className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-2xl text-xs font-bold ${
                            marked
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : 'bg-[#EAF4FC] text-[#005A9E] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
                          }`}
                        >
                          <span className="text-[10px] font-medium opacity-75">
                            P{period.periodNumber}
                          </span>
                          <span>{period.startTime.split(' ')[0]}</span>
                        </div>

                        {/* Subject & Timing */}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {period.subjectName}
                            </p>
                            <Badge variant="neutral">{period.subjectCode}</Badge>
                            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {period.sessionType}
                            </span>
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              {period.startTime} – {period.endTime}
                            </span>
                            <span>•</span>
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3" />
                              {period.room}
                            </span>
                            {period.facultyName && (
                              <>
                                <span>•</span>
                                <span className="font-medium text-slate-600 dark:text-slate-300">
                                  {period.facultyName}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      {/* Status & Actions */}
                      <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                        {marked ? (
                          <>
                            <div className="flex items-center gap-1.5">
                              <Badge variant="success">
                                <CheckCircle2 className="h-3 w-3" />
                                Marked
                              </Badge>
                              <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                                {marked.absentCount} absent
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                              <span>by {marked.markedByRepName.split(' ')[0]}</span>
                              <span>•</span>
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/attendance?date=${todayDate}&dayOrder=${
                                      selectedDayOrder?.code || 'A'
                                    }&period=${period.periodNumber}`
                                  )
                                }
                                className="font-semibold text-[#0878D1] hover:underline cursor-pointer dark:text-[#66B8FA]"
                              >
                                Edit
                              </button>
                            </div>
                          </>
                        ) : todayCalendarStatus?.isHoliday ? (
                          <>
                            <Badge variant="absent">Holiday (*)</Badge>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={true}
                              className="opacity-60 cursor-not-allowed"
                            >
                              Disabled
                            </Button>
                          </>
                        ) : (
                          <>
                            <Badge variant="primary">Pending</Badge>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                navigate(
                                  `/attendance?date=${todayDate}&dayOrder=${
                                    selectedDayOrder?.code || 'A'
                                  }&period=${period.periodNumber}`
                                )
                              }
                            >
                              Mark Now
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>

          {/* Recent Attendance Activity Card (Connected to 7-Day History) */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2.5">
                <History className="h-4 w-4 shrink-0 text-[#0878D1]" />
                <div className="min-w-0">
                  <h3 className="truncate font-display text-base font-bold text-slate-900 dark:text-slate-100">
                    Recent Attendance Activity
                  </h3>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    Latest submissions within the active 7-day retention window
                  </p>
                </div>
              </div>

              <Link
                to="/history"
                className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0878D1] hover:text-[#005A9E] dark:text-[#66B8FA]"
              >
                View History <ArrowRight className="h-3 w-3" />
              </Link>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {isSessionsLoading ? (
                <div className="space-y-3 p-4 sm:px-5">
                  {Array.from({ length: 2 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                    />
                  ))}
                </div>
              ) : recentSessions.length === 0 ? (
                <div className="px-5 py-10 text-center">
                  <History className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                  <p className="mt-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300">
                    No attendance sessions recorded yet
                  </p>
                  <p className="mx-auto mt-1 max-w-xs text-xs text-slate-500">
                    Mark your first period attendance to start tracking within the 7-day retention window.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-4"
                    onClick={() =>
                      navigate(
                        `/attendance?date=${todayDate}&dayOrder=${selectedDayOrder?.code || 'A'}&period=1`
                      )
                    }
                  >
                    Mark Attendance
                  </Button>
                </div>
              ) : (
                recentSessions.map((rec) => {
                  const isToday = rec.date === todayDate;
                  return (
                    <div
                      key={rec.id}
                      onClick={() =>
                        navigate(
                          `/attendance?date=${rec.date}&dayOrder=${rec.dayOrderCode}&period=${rec.periodNumber}`
                        )
                      }
                      className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5 transition-colors hover:bg-slate-50/80 cursor-pointer dark:hover:bg-[#172434]/60"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-slate-100 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <span className="text-[9px] font-medium opacity-75">DO-{rec.dayOrderCode}</span>
                          <span>P{rec.periodNumber}</span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {rec.subjectName}
                            </p>
                            <Badge variant="neutral">{rec.subjectCode}</Badge>
                          </div>
                          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {isToday ? 'Today' : formatDateDisplayIST(rec.date)}
                            </span>
                            <span>•</span>
                            <span>Marked by {rec.markedByRepName.split(' ')[0]}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            {rec.presentCount} P
                          </span>
                          <span className="text-xs font-bold text-red-600 dark:text-red-400">
                            {rec.absentCount} A
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400">Tap to edit</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </Card>
        </div>

        {/* RIGHT COLUMN: Upcoming Reminders */}
        <div className="space-y-5 lg:col-span-5">
          {/* Upcoming Class Reminders Preview */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2">
                <Bell className="h-4 w-4 shrink-0 text-[#0878D1]" />
                <h3 className="truncate font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Upcoming Class Reminders
                </h3>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAddReminderModalOpen(true)}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer dark:hover:bg-slate-800"
                  title="Add reminder"
                >
                  <Plus className="h-4 w-4" />
                </button>
                <Link
                  to="/reminders"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0878D1] hover:text-[#005A9E] dark:text-[#66B8FA]"
                >
                  View all ({pendingReminders.length}) <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {isRemindersLoading ? (
                <div className="space-y-2.5 p-4 sm:px-5">
                  {Array.from({ length: 2 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                    />
                  ))}
                </div>
              ) : pendingReminders.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500 sm:px-5">
                  No pending reminders scheduled.
                </div>
              ) : (
                pendingReminders.slice(0, 3).map((item) => (
                  <Link
                    key={item.id}
                    to="/reminders"
                    className="flex items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 sm:px-5 dark:hover:bg-[#172434]/70"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {item.title}
                        </p>
                        {item.priority === 'high' && (
                          <span className="h-1.5 w-1.5 rounded-full bg-red-600" title="High priority" />
                        )}
                        {item.googleCalendarEventId && (
                          <span className="text-[10px] font-medium text-emerald-600">✓ Cal</span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDateDisplayIST(item.dueDate)} • {item.dueTime}
                      </p>
                    </div>
                    <Badge variant={item.category === 'Examinations' ? 'absent' : 'primary'}>
                      {item.category}
                    </Badge>
                  </Link>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 5. ADD REMINDER QUICK MODAL (Inline Dashboard Action)                     */}
      {/* ========================================================================= */}
      <Modal
        open={addReminderModalOpen}
        onClose={() => setAddReminderModalOpen(false)}
        title="Add New Reminder"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleCreateReminderSubmit} className="space-y-4">
          <div>
            <label className="repz-label">
              Title <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g., DBMS Assignment 2 Submission"
              className="repz-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="repz-label">Category</label>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as ReminderCategory)}
                className="repz-input"
              >
                <option value="Assignments">Assignments</option>
                <option value="Examinations">Examinations</option>
                <option value="Submissions">Submissions</option>
                <option value="College Events">College Events</option>
              </select>
            </div>

            <div>
              <label className="repz-label">Priority</label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as ReminderPriority)}
                className="repz-input"
              >
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="repz-label">Due Date</label>
              <input
                type="date"
                required
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="repz-input"
              />
            </div>

            <div>
              <label className="repz-label">Due Time</label>
              <input
                type="text"
                value={newDueTime}
                onChange={(e) => setNewDueTime(e.target.value)}
                placeholder="11:59 PM"
                className="repz-input"
              />
            </div>
          </div>

          <div>
            <label className="repz-label">Description</label>
            <textarea
              rows={2}
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              placeholder="Instructions or notes for students..."
              className="repz-textarea"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAddReminderModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmittingReminder}>
              {isSubmittingReminder ? 'Adding...' : 'Save Reminder'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Toast Notification */}
      {toastMessage && (
        <Toast
          message={toastMessage}
          type="success"
          onDismiss={() => setToastMessage(null)}
        />
      )}
    </div>
  );
};
