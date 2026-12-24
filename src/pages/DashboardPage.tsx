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
  CheckSquare,
  Clock,
  History,
  Plus,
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

  // Resolve today's day order automatically from Academic Calendar & saved Day Order configuration
  const selectedDayOrder = useMemo<DayOrder | null>(() => {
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
  }, [dayOrders, todayCalendarStatus, savedDailyDayOrder]);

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

  // Periods configured for the currently selected Day Order
  const todayPeriodSlots = useMemo(() => {
    if (!selectedDayOrder) return [];
    return periodSlots
      .filter((s) => s.dayOrderId === selectedDayOrder.id)
      .sort((a, b) => a.periodNumber - b.periodNumber);
  }, [periodSlots, selectedDayOrder]);

  // Scheduled Subject Name - Faculty/Staff Name entries for Today's Timetable (preserving period sequence)
  const todayTimetableEntries = useMemo(() => {
    if (todayCalendarStatus?.isHoliday) return [];

    const entries: Array<{ key: string; subjectName: string; facultyName: string }> = [];

    todayPeriodSlots.forEach((period) => {
      if (period.allocations && period.allocations.length > 0) {
        const seenInPeriod = new Set<string>();
        period.allocations.forEach((alloc, idx) => {
          const subjectName = (alloc.courseTitle || period.subjectName || '').trim();
          const facultyName = (alloc.facultyFullName || alloc.facultyInitial || period.facultyName || '').trim();
          if (!subjectName) return;
          const dedupKey = `${subjectName.toLowerCase()}::${facultyName.toLowerCase()}`;
          if (seenInPeriod.has(dedupKey)) return;
          seenInPeriod.add(dedupKey);
          entries.push({
            key: `${period.id}-${idx}`,
            subjectName,
            facultyName,
          });
        });
      } else {
        const subjectName = (period.subjectName || '').trim();
        const facultyName = (period.facultyName || '').trim();
        if (!subjectName) return;
        entries.push({
          key: period.id,
          subjectName,
          facultyName,
        });
      }
    });

    return entries;
  }, [todayPeriodSlots, todayCalendarStatus?.isHoliday]);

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

  const parseDueTimeMinutes = (timeStr?: string): number => {
    if (!timeStr) return Number.MAX_SAFE_INTEGER;
    const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!match) return Number.MAX_SAFE_INTEGER;
    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const meridiem = match[3].toUpperCase();
    if (meridiem === 'PM' && hours !== 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
    return hours * 60 + minutes;
  };

  // Active, pending High Priority Reminders sorted by nearest due date/time first
  const highPriorityReminders = useMemo(() => {
    return liveReminders
      .filter((r) => !r.completed && r.priority === 'high')
      .sort((a, b) => {
        const dateCmp = a.dueDate.localeCompare(b.dueDate);
        if (dateCmp !== 0) return dateCmp;
        const timeCmp = parseDueTimeMinutes(a.dueTime) - parseDueTimeMinutes(b.dueTime);
        if (timeCmp !== 0) return timeCmp;
        return a.title.localeCompare(b.title);
      });
  }, [liveReminders]);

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
    <div className="space-y-5">
      {/* ========================================================================= */}
      {/* 1. WELCOME HEADER                                                         */}
      {/* ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            Welcome back, {activeRep.fullName.split(' ')[0]}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            {classProfile.classCode} • {classProfile.semester} ({classProfile.section})
          </p>
        </div>

        <span className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-200">
          <Calendar className="h-4 w-4 text-[#0866D6] dark:text-[#66B8FA]" />
          {formatDateDisplayIST(todayDate)}
        </span>
      </div>

      {/* ========================================================================= */}
      {/* 2. QUICK ACTION CARDS (4 Horizontal Buttons matching reference)           */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 gap-3 min-[340px]:grid-cols-2 md:grid-cols-4 lg:gap-4">
        <button
          type="button"
          onClick={() =>
            navigate(
              `/attendance?date=${todayDate}&dayOrder=${selectedDayOrder?.code || 'A'}`
            )
          }
          className="flex h-full w-full items-center justify-between gap-3 rounded-xl bg-[#0866D6] px-4 py-3 text-left text-white shadow-sm transition-all hover:bg-[#0757B8] active:scale-[0.98] cursor-pointer"
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/20 text-white">
              <CheckSquare className="h-4.5 w-4.5" />
            </span>
            <span className="text-xs font-bold leading-snug break-words sm:text-[13px]">
              Mark Attendance
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 opacity-90" />
        </button>

        <button
          type="button"
          onClick={() => navigate('/students')}
          className="flex h-full w-full items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-[#0866D6]/35 hover:bg-slate-50 active:scale-[0.98] cursor-pointer dark:border-slate-800 dark:bg-[#111B27] dark:hover:bg-[#172434]"
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EAF4FC] text-[#0866D6] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <Users className="h-4.5 w-4.5" />
            </span>
            <span className="text-xs font-bold leading-snug break-words text-slate-900 sm:text-[13px] dark:text-slate-100">
              View Students
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => navigate('/timetable')}
          className="flex h-full w-full items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-[#0866D6]/35 hover:bg-slate-50 active:scale-[0.98] cursor-pointer dark:border-slate-800 dark:bg-[#111B27] dark:hover:bg-[#172434]"
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EAF4FC] text-[#0866D6] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <CalendarDays className="h-4.5 w-4.5" />
            </span>
            <span className="text-xs font-bold leading-snug break-words text-slate-900 sm:text-[13px] dark:text-slate-100">
              View Timetable
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>

        <button
          type="button"
          onClick={() => setAddReminderModalOpen(true)}
          className="flex h-full w-full items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:border-[#0866D6]/35 hover:bg-slate-50 active:scale-[0.98] cursor-pointer dark:border-slate-800 dark:bg-[#111B27] dark:hover:bg-[#172434]"
        >
          <span className="flex min-w-0 flex-1 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#EAF4FC] text-[#0866D6] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
              <Bell className="h-4.5 w-4.5" />
            </span>
            <span className="text-xs font-bold leading-snug break-words text-slate-900 sm:text-[13px] dark:text-slate-100">
              Add Reminder
            </span>
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 3. FOUR SUMMARY CARDS IN ONE ROW                                          */}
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

      {/* ========================================================================= */}
      {/* 3A. MOBILE DASHBOARD OVERVIEW (Unified Dark Navy 2x2 Grid, < lg)          */}
      {/* ========================================================================= */}
      <section
        aria-label="Dashboard Overview"
        className="rounded-2xl bg-[#0B2249] p-3 text-white sm:p-4 lg:hidden dark:bg-[#071630]"
      >
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <h3 className="font-display text-xs font-bold tracking-wide uppercase text-slate-200">
            Dashboard Overview
          </h3>
        </div>

        <div className="grid grid-cols-1 gap-2.5 min-[290px]:grid-cols-2 sm:gap-3">
          {/* Section 1: Total Students */}
          <div className="flex h-full min-w-0 flex-col justify-between rounded-xl bg-[#132E5C] p-3 sm:p-3.5 dark:bg-[#0F254A]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                  {totalStudentsCount}
                </p>
                <p className="mt-1 text-xs font-semibold leading-snug text-slate-100">
                  Total Students
                </p>
              </div>
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0866D6]/25 text-[#60A5FA]">
                <Users className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-slate-300/85">
              {classProfile.classCode} • {classProfile.section}
            </p>
          </div>

          {/* Section 2: Today's Periods */}
          <div className="flex h-full min-w-0 flex-col justify-between rounded-xl bg-[#132E5C] p-3 sm:p-3.5 dark:bg-[#0F254A]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-display text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                  {todayMarkedCount} / {todayTotalPeriods}
                </p>
                <p className="mt-1 text-xs font-semibold leading-snug text-slate-100">
                  Today&apos;s Periods
                </p>
              </div>
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0866D6]/25 text-[#60A5FA]">
                <Clock className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-slate-300/85">
              {todayMarkedCount === todayTotalPeriods
                ? 'All periods marked'
                : `${todayTotalPeriods - todayMarkedCount} remaining`}
            </p>
          </div>

          {/* Section 3: Today's Attendance */}
          <div className="flex h-full min-w-0 flex-col justify-between rounded-xl bg-[#132E5C] p-3 sm:p-3.5 dark:bg-[#0F254A]">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="font-display text-xl font-extrabold tracking-tight sm:text-2xl">
                  <span className="text-[#60A5FA]">{todayPresentSum}P</span>
                  <span className="mx-1 text-slate-400">/</span>
                  <span className="text-rose-400">{todayAbsentSum}A</span>
                </p>
                <p className="mt-1 text-xs font-semibold leading-snug text-slate-100">
                  Today&apos;s Attendance
                </p>
              </div>
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400">
                <CheckSquare className="h-4 w-4" />
              </div>
            </div>
            <p className="mt-2 text-[11px] leading-snug text-slate-300/85">
              {todayMarkedCount > 0
                ? `Across ${todayMarkedCount} marked period(s)`
                : 'No periods recorded yet'}
            </p>
          </div>

          {/* Section 4: High Priority Reminders (no numerical count) */}
          <div className="flex h-full min-w-0 flex-col justify-between rounded-xl bg-[#132E5C] p-3 sm:p-3.5 dark:bg-[#0F254A]">
            <div className="min-w-0">
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold tracking-wide text-rose-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-400" />
                  HIGH PRIORITY
                </span>
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-500/20 text-rose-400">
                  <Bell className="h-4 w-4" />
                </div>
              </div>

              {isRemindersLoading ? (
                <div className="mt-2 space-y-1.5">
                  <div className="h-3.5 w-4/5 animate-pulse rounded bg-white/15" />
                  <div className="h-3 w-3/5 animate-pulse rounded bg-white/10" />
                </div>
              ) : highPriorityReminders.length === 0 ? (
                <p className="mt-2 text-xs font-medium leading-snug text-slate-200">
                  No high-priority reminders
                </p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {highPriorityReminders.map((item, idx) => (
                    <div
                      key={item.id}
                      className={idx > 0 ? 'border-t border-white/10 pt-1.5' : ''}
                    >
                      <p className="text-xs font-bold leading-snug break-words text-white">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug break-words text-slate-300/85">
                        {item.description?.trim()
                          ? item.description
                          : `${formatDateDisplayIST(item.dueDate)}${
                              item.dueTime && item.dueTime.trim() !== '' ? ` • ${item.dueTime}` : ''
                            }`}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-2 flex items-center justify-end border-t border-white/10 pt-1.5">
              <Link
                to="/reminders"
                className="inline-flex min-h-[28px] items-center gap-1 text-xs font-semibold text-[#7CC4FA] transition-colors hover:text-white"
              >
                Manage <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ========================================================================= */}
      {/* 3B. DESKTOP & LAPTOP FOUR SUMMARY CARDS IN ONE ROW (lg+)                  */}
      {/* ========================================================================= */}
      <div className="hidden lg:grid lg:grid-cols-4 lg:gap-4">
        {/* 1. Total Students */}
        <StatTile
          label="Total Students"
          value={totalStudentsCount}
          helper={`${classProfile.classCode} active roster`}
          icon={<Users className="h-5 w-5" />}
          tone="primary"
        />

        {/* 2. Today's Periods */}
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

        {/* 3. Today's Attendance */}
        <StatTile
          label="Today's Attendance"
          value={
            <span className="inline-flex items-baseline gap-1.5">
              <span className="text-[#0866D6] dark:text-[#66B8FA]">{todayPresentSum}P</span>
              <span className="text-slate-300 dark:text-slate-600">/</span>
              <span className="text-red-600 dark:text-red-400">{todayAbsentSum}A</span>
            </span>
          }
          helper={
            todayMarkedCount > 0
              ? `Across ${todayMarkedCount} marked period(s)`
              : 'No periods recorded yet'
          }
          icon={<CheckSquare className="h-5 w-5" />}
          tone="success"
          accentColor="emerald"
        />

        {/* 4. High Priority Reminders (no numerical count shown) */}
        <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200/80 border-l-4 border-l-red-500 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors dark:border-slate-800 dark:border-l-red-500 dark:bg-[#111B27]">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium leading-snug text-slate-500 dark:text-slate-400">
                High Priority Reminders
              </p>
              <div className="mt-1.5">
                <Badge variant="absent" dot className="px-2 py-0.5 text-[10px] font-bold">
                  HIGH
                </Badge>
              </div>

              {isRemindersLoading ? (
                <div className="mt-2 space-y-1.5">
                  <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                  <div className="h-3 w-3/5 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                </div>
              ) : highPriorityReminders.length === 0 ? (
                <p className="mt-2 text-xs font-medium leading-snug text-slate-500 dark:text-slate-400">
                  No high-priority reminders
                </p>
              ) : (
                <div className="mt-2 space-y-1.5">
                  {highPriorityReminders.map((item, idx) => (
                    <div
                      key={item.id}
                      className={
                        idx > 0
                          ? 'border-t border-slate-100 pt-1.5 dark:border-slate-800/80'
                          : ''
                      }
                    >
                      <p className="text-xs font-bold leading-snug break-words text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {formatDateDisplayIST(item.dueDate)}
                        {item.dueTime && item.dueTime.trim() !== '' ? ` • ${item.dueTime}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
              <AlertCircle className="h-5 w-5" />
            </div>
          </div>

          <div className="mt-3 flex items-center justify-end border-t border-slate-100 pt-2 dark:border-slate-800/80">
            <Link
              to="/reminders"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0866D6] hover:text-[#005A9E] dark:text-[#66B8FA]"
            >
              Manage <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. SIDE-BY-SIDE: TODAY'S TIMETABLE + UPCOMING CLASS REMINDERS             */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT HALF: Today's Timetable */}
        <Card padding="none" className="overflow-hidden lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-2">
              <CalendarClock className="h-4.5 w-4.5 shrink-0 text-[#0866D6] dark:text-[#66B8FA]" />
              <h3 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Today&apos;s Timetable
              </h3>
            </div>
            <Link
              to="/timetable"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0866D6] hover:text-[#005A9E] dark:text-[#66B8FA]"
            >
              View Full Timetable <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {isTimetableLoading ? (
              <div className="space-y-2.5 p-4 sm:px-5">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-10 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            ) : todayTimetableEntries.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {todayCalendarStatus?.isHoliday
                    ? 'No classes scheduled today.'
                    : 'No scheduled classes for today.'}
                </p>
              </div>
            ) : (
              todayTimetableEntries.map((entry) => (
                <div key={entry.key} className="px-4 py-3 sm:px-5">
                  <p className="text-sm font-medium leading-snug break-words text-slate-900 dark:text-slate-100">
                    <span>{entry.subjectName}</span>
                    {entry.facultyName && (
                      <>
                        <span className="text-slate-400 dark:text-slate-500"> - </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {entry.facultyName}
                        </span>
                      </>
                    )}
                  </p>
                </div>
              ))
            )}
          </div>
        </Card>

        {/* RIGHT HALF: Upcoming Class Reminders */}
        <Card padding="none" className="overflow-hidden lg:col-span-6">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-2">
              <Bell className="h-4.5 w-4.5 shrink-0 text-[#0866D6] dark:text-[#66B8FA]" />
              <h3 className="font-display text-sm font-bold leading-snug text-slate-900 sm:text-base dark:text-slate-100">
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
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0866D6] hover:text-[#005A9E] dark:text-[#66B8FA]"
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
              <div className="px-5 py-10 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
                No pending reminders scheduled.
              </div>
            ) : (
              pendingReminders.slice(0, 4).map((item) => (
                <Link
                  key={item.id}
                  to="/reminders"
                  className="flex items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50 sm:px-5 dark:hover:bg-[#172434]/70"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-xs font-semibold leading-snug break-words text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      {item.priority === 'high' && (
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" title="High priority" />
                      )}
                      {item.googleCalendarEventId && (
                        <span className="text-[10px] font-medium text-emerald-600">✓ Cal</span>
                      )}
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateDisplayIST(item.dueDate)}
                      {item.dueTime && item.dueTime.trim() !== '' ? ` • ${item.dueTime}` : ''}
                    </p>
                  </div>
                  <Badge variant={item.category === 'Examinations' ? 'absent' : 'primary'} className="shrink-0">
                    {item.category}
                  </Badge>
                </Link>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* ========================================================================= */}
      {/* 5. FULL-WIDTH BOTTOM: RECENT ATTENDANCE ACTIVITY                          */}
      {/* ========================================================================= */}
      <Card padding="none" className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <History className="h-4.5 w-4.5 shrink-0 text-[#0866D6] dark:text-[#66B8FA]" />
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Recent Attendance Activity
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest submissions within the active 7-day retention window
              </p>
            </div>
          </div>

          <Link
            to="/history"
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#0866D6] hover:text-[#005A9E] dark:text-[#66B8FA]"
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
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
                No attendance sessions recorded yet.
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Mark your first period attendance to start tracking within the 7-day retention window.
              </p>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    `/attendance?date=${todayDate}&dayOrder=${selectedDayOrder?.code || 'A'}&period=1`
                  )
                }
                className="mt-4 inline-flex h-9 items-center justify-center rounded-xl bg-[#0866D6] px-5 text-xs font-bold text-white shadow-xs transition-colors hover:bg-[#0757B8] cursor-pointer"
              >
                Mark Attendance
              </button>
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
