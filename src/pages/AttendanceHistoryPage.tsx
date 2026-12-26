import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronRight,
  Edit2,
  Eye,
  Grid3x3,
  History,
  Info,
  List,
  MapPin,
  RefreshCw,
  UserCheck,
  UserX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAllSessionsQuery, useStudentsQuery } from '../hooks/useRepzQueries';
import { AttendanceSessionRecord } from '../types';
import {
  formatDateDisplayIST,
  getRetentionCutoffDateIST,
  getRetentionDateRange,
  getTodayDateIST,
} from '../utils/retentionUtils';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';

type FilterScope = '7days' | 'today' | 'with-absentees' | 'mine' | 'corep';

export const AttendanceHistoryPage: React.FC = () => {
  const { activeRep, coRep, classProfile } = useAuth();
  const classId = classProfile.id;
  const navigate = useNavigate();

  const {
    data: sessions = [],
    isLoading: isSessionsLoading,
    isFetching: isSessionsFetching,
    refetch: refetchSessions,
  } = useAllSessionsQuery(classId);
  const {
    data: students = [],
    isLoading: isStudentsLoading,
    isFetching: isStudentsFetching,
    refetch: refetchStudents,
  } = useStudentsQuery(classId);
  const isLoading = (isSessionsLoading || isStudentsLoading) && sessions.length === 0;
  const isRefreshing = isSessionsFetching || isStudentsFetching;

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>('all');
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>('all');
  const [filterScope, setFilterScope] = useState<FilterScope>('7days');

  // Detail Modal & Student List View State (With Names / Without Names)
  const [selectedSession, setSelectedSession] = useState<AttendanceSessionRecord | null>(null);
  const [studentViewCategory, setStudentViewCategory] = useState<'present' | 'absent' | null>(null);
  const [studentDisplayMode, setStudentDisplayMode] = useState<'with-names' | 'without-names'>('with-names');
  const [densityLevel, setDensityLevel] = useState(0);
  const gridContainerRef = useRef<HTMLDivElement>(null);

  // Retention Cutoff in Asia/Kolkata
  const todayIST = useMemo(() => getTodayDateIST(), []);
  const cutoffDateIST = useMemo(() => getRetentionCutoffDateIST(7), []);
  const retentionDates = useMemo(() => getRetentionDateRange(7), []);

  const loadHistory = () => {
    refetchSessions();
    refetchStudents();
  };

  // Unique list of subjects present in the records for filtering
  const availableSubjects = useMemo(() => {
    const map = new Map<string, string>();
    sessions.forEach((s) => {
      map.set(s.subjectCode, s.subjectName);
    });
    return Array.from(map.entries()).map(([code, name]) => ({ code, name }));
  }, [sessions]);

  // Filtered Sessions
  const filteredSessions = useMemo(() => {
    return sessions.filter((s) => {
      // 1. Date Filter
      if (selectedDateFilter !== 'all' && s.date !== selectedDateFilter) {
        return false;
      }

      // 2. Subject Filter
      if (selectedSubjectFilter !== 'all' && s.subjectCode !== selectedSubjectFilter) {
        return false;
      }

      // 3. Quick Scope Filter
      if (filterScope === 'today' && s.date !== todayIST) return false;
      if (filterScope === 'with-absentees' && s.absentCount === 0) return false;
      if (filterScope === 'mine' && s.markedByRepId !== activeRep.id) return false;
      if (filterScope === 'corep' && s.markedByRepId !== coRep.id) return false;

      // 4. Search Filter
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase().trim();

      const basicMatch =
        s.subjectName.toLowerCase().includes(q) ||
        s.subjectCode.toLowerCase().includes(q) ||
        s.markedByRepName.toLowerCase().includes(q) ||
        s.date.includes(q) ||
        `day order ${s.dayOrderCode.toLowerCase()}`.includes(q);

      if (basicMatch) return true;

      // Also search by absent student names/roll numbers within the session
      const hasAbsentStudentMatch = s.absentStudentIds.some((stuId) => {
        const stu = students.find((st) => st.id === stuId);
        return (
          stu &&
          (stu.name.toLowerCase().includes(q) ||
            stu.registerNumber.toLowerCase().includes(q) ||
            (stu.rollNumber && stu.rollNumber.toLowerCase().includes(q)))
        );
      });

      return hasAbsentStudentMatch;
    });
  }, [
    sessions,
    students,
    selectedDateFilter,
    selectedSubjectFilter,
    filterScope,
    searchQuery,
    todayIST,
    activeRep.id,
    coRep.id,
  ]);

  // Group filtered sessions date-wise
  const sessionsByDate = useMemo(() => {
    const groups: Record<string, AttendanceSessionRecord[]> = {};

    filteredSessions.forEach((s) => {
      if (!groups[s.date]) {
        groups[s.date] = [];
      }
      groups[s.date].push(s);
    });

    // Sort dates in descending order (latest date first)
    const sortedDates = Object.keys(groups).sort((a, b) => (a < b ? 1 : -1));

    return sortedDates.map((dateStr) => ({
      date: dateStr,
      sessions: groups[dateStr].sort((a, b) => a.periodNumber - b.periodNumber),
    }));
  }, [filteredSessions]);

  // Resolve present & absent students for the selected session (sorted by register number)
  const absentStudentsList = useMemo(() => {
    if (!selectedSession) return [];
    const absentSet = new Set(selectedSession.absentStudentIds || []);
    return students
      .filter((stu) => absentSet.has(stu.id))
      .sort((a, b) =>
        a.registerNumber.localeCompare(b.registerNumber, undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [selectedSession, students]);

  const presentStudentsList = useMemo(() => {
    if (!selectedSession) return [];
    const absentSet = new Set(selectedSession.absentStudentIds || []);
    const presentSet = new Set(selectedSession.presentStudentIds || []);
    return students
      .filter((stu) =>
        presentSet.size > 0
          ? presentSet.has(stu.id)
          : !absentSet.has(stu.id) &&
            (selectedSession.studentStatuses?.[stu.id]
              ? selectedSession.studentStatuses[stu.id] === 'present'
              : true)
      )
      .sort((a, b) =>
        a.registerNumber.localeCompare(b.registerNumber, undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );
  }, [selectedSession, students]);

  const activeCategoryStudents =
    studentViewCategory === 'present' ? presentStudentsList : absentStudentsList;

  // Pick initial adaptive density tier based on student count and view mode,
  // then auto-tighten in useLayoutEffect if the rendered grid exceeds the available height.
  const baseDensityLevel = useMemo(() => {
    const count = activeCategoryStudents.length;
    if (studentDisplayMode === 'without-names') {
      if (count <= 12) return 0;
      if (count <= 28) return 1;
      if (count <= 48) return 2;
      return 3;
    }
    if (count <= 10) return 0;
    if (count <= 24) return 1;
    if (count <= 45) return 2;
    return 3;
  }, [activeCategoryStudents.length, studentDisplayMode]);

  const effectiveDensity = Math.max(baseDensityLevel, densityLevel);

  const layoutClasses = useMemo(() => {
    if (studentDisplayMode === 'without-names') {
      const tiers = [
        {
          grid: 'grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5',
          card: 'min-h-10 rounded-xl px-2.5 py-2 text-xs sm:text-sm',
        },
        {
          grid: 'grid-cols-3 gap-1.5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7',
          card: 'min-h-8.5 rounded-xl px-2 py-1.5 text-xs',
        },
        {
          grid: 'grid-cols-4 gap-1.5 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-8',
          card: 'rounded-lg px-1.5 py-1.5 text-[11px] sm:text-xs',
        },
        {
          grid: 'grid-cols-4 min-[390px]:grid-cols-5 gap-1 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10',
          card: 'rounded-lg px-1 py-1 text-[10.5px] sm:text-[11px]',
        },
        {
          grid: 'grid-cols-5 min-[400px]:grid-cols-6 gap-1 sm:grid-cols-7 md:grid-cols-9 lg:grid-cols-12',
          card: 'rounded-md px-1 py-0.5 text-[10px]',
        },
      ];
      return tiers[Math.min(effectiveDensity, tiers.length - 1)];
    }

    const withNamesTiers = [
      {
        grid: 'grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3',
        card: 'rounded-xl px-3 py-2',
        reg: 'text-xs',
        name: 'text-xs',
      },
      {
        grid: 'grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4',
        card: 'rounded-xl px-2.5 py-1.5',
        reg: 'text-[11px]',
        name: 'text-[11px]',
      },
      {
        grid: 'grid-cols-2 min-[380px]:grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-5',
        card: 'rounded-lg px-2 py-1',
        reg: 'text-[10.5px] leading-tight',
        name: 'text-[10.5px] leading-tight',
      },
      {
        grid: 'grid-cols-3 min-[430px]:grid-cols-4 gap-1 sm:grid-cols-5 lg:grid-cols-6',
        card: 'rounded-lg px-1.5 py-1',
        reg: 'text-[9.5px] sm:text-[10.5px] leading-tight',
        name: 'text-[9.5px] sm:text-[10.5px] leading-tight',
      },
      {
        grid: 'grid-cols-3 min-[360px]:grid-cols-4 gap-0.5 sm:grid-cols-5 lg:grid-cols-7',
        card: 'rounded-md px-1 py-0.5',
        reg: 'text-[9px] sm:text-[10px] leading-tight',
        name: 'text-[9px] sm:text-[10px] leading-tight',
      },
      {
        grid: 'grid-cols-4 min-[430px]:grid-cols-5 gap-0.5 sm:grid-cols-6 lg:grid-cols-8',
        card: 'rounded-md px-1 py-0.5',
        reg: 'text-[8.5px] sm:text-[9.5px] leading-none',
        name: 'text-[8px] sm:text-[9.5px] leading-none',
      },
    ];
    return withNamesTiers[Math.min(effectiveDensity, withNamesTiers.length - 1)];
  }, [studentDisplayMode, effectiveDensity]);

  // Reset density override when switching category or mode
  useLayoutEffect(() => {
    setDensityLevel(0);
  }, [studentViewCategory, studentDisplayMode, selectedSession?.id]);

  // Ensure zero vertical overflow inside the screenshot container across all screen sizes
  useLayoutEffect(() => {
    if (!selectedSession || !studentViewCategory) return;
    const el = gridContainerRef.current;
    if (!el) return;

    const maxTier = studentDisplayMode === 'with-names' ? 5 : 4;
    const checkAndFit = () => {
      if (el.scrollHeight > el.clientHeight + 1 && effectiveDensity < maxTier) {
        setDensityLevel((prev) => Math.max(prev, baseDensityLevel) + 1);
      }
    };

    checkAndFit();
    window.addEventListener('resize', checkAndFit);
    return () => window.removeEventListener('resize', checkAndFit);
  }, [
    selectedSession,
    studentViewCategory,
    studentDisplayMode,
    activeCategoryStudents.length,
    effectiveDensity,
    baseDensityLevel,
  ]);

  const openSessionModal = (session: AttendanceSessionRecord) => {
    setSelectedSession(session);
    setStudentViewCategory(null);
    setStudentDisplayMode('with-names');
    setDensityLevel(0);
  };

  const closeSessionModal = () => {
    setSelectedSession(null);
    setStudentViewCategory(null);
    setDensityLevel(0);
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ========================================================================= */}
      {/* 1. COMPACT 7-DAY RETENTION HEADER BAR                                     */}
      {/* ========================================================================= */}
      <div className="flex items-center justify-between gap-3 px-0.5">
        <p className="text-xs text-slate-600 dark:text-slate-300">
          7-day retention window:{' '}
          <strong className="font-semibold text-slate-900 dark:text-white">
            {formatDateDisplayIST(cutoffDateIST)}
          </strong>{' '}
          to <strong className="font-semibold text-slate-900 dark:text-white">Today</strong>
        </p>

        <button
          type="button"
          onClick={loadHistory}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition-colors hover:text-[#0878D1] dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-300 cursor-pointer"
          title="Refresh attendance records"
        >
          <RefreshCw className={`h-4 w-4 ${isLoading || isRefreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 2. SEARCH & DATE / SUBJECT FILTERS                                        */}
      {/* ========================================================================= */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between sm:px-4 dark:border-slate-800 dark:bg-[#111B27]">
          {/* WhatsApp-style Search Input */}
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search by subject, code, date, or absent student..."
            className="flex-1"
          />

          {/* Dropdown Filters: Date & Subject */}
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
            {/* 7-Day Date Filter */}
            <div className="inline-flex h-10 min-w-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-700 sm:px-3.5 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
              <select
                value={selectedDateFilter}
                onChange={(e) => setSelectedDateFilter(e.target.value)}
                className="w-full min-w-0 truncate bg-transparent font-semibold text-[#0878D1] focus:outline-none sm:max-w-[140px] dark:text-[#66B8FA]"
              >
                <option value="all">All 7 Days</option>
                {retentionDates.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt === todayIST ? `Today (${dt})` : dt}
                  </option>
                ))}
              </select>
            </div>

            {/* Subject Filter */}
            <div className="inline-flex h-10 min-w-0 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-700 sm:px-3.5 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
              <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
              <select
                value={selectedSubjectFilter}
                onChange={(e) => setSelectedSubjectFilter(e.target.value)}
                className="w-full min-w-0 truncate bg-transparent font-semibold text-[#0878D1] focus:outline-none sm:max-w-[160px] dark:text-[#66B8FA]"
              >
                <option value="all">All Subjects</option>
                {availableSubjects.map((sub) => (
                  <option key={sub.code} value={sub.code}>
                    {sub.code} ({sub.name})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Quick Filter Scope Tabs (All 7 Days, Today, With Absentees, By Me, By Co-Rep) */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5">
          <button
            type="button"
            onClick={() => setFilterScope('7days')}
            className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              filterScope === '7days'
                ? 'bg-[#0878D1] text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400'
            }`}
          >
            All 7 Days ({sessions.length})
          </button>

          <button
            type="button"
            onClick={() => setFilterScope('today')}
            className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              filterScope === 'today'
                ? 'bg-[#0878D1] text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400'
            }`}
          >
            Today ({sessions.filter((s) => s.date === todayIST).length})
          </button>

          <button
            type="button"
            onClick={() => setFilterScope('with-absentees')}
            className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              filterScope === 'with-absentees'
                ? 'bg-red-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-red-600 hover:bg-red-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-red-400'
            }`}
          >
            With Absentees ({sessions.filter((s) => s.absentCount > 0).length})
          </button>

          <button
            type="button"
            onClick={() => setFilterScope('mine')}
            className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              filterScope === 'mine'
                ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400'
            }`}
          >
            By {activeRep.fullName.split(' ')[0]} (
            {sessions.filter((s) => s.markedByRepId === activeRep.id).length})
          </button>

          <button
            type="button"
            onClick={() => setFilterScope('corep')}
            className={`inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
              filterScope === 'corep'
                ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400'
            }`}
          >
            By {coRep.fullName.split(' ')[0]} (
            {sessions.filter((s) => s.markedByRepId === coRep.id).length})
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 4. DATE-WISE ATTENDANCE LIST (WHATSAPP-INSPIRED STRUCTURED LIST)          */}
      {/* ========================================================================= */}
      {sessionsByDate.length === 0 ? (
        <Card className="px-5 py-12 text-center">
          <History className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
            No attendance records found
          </p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500">
            Either no sessions were marked or records older than 7 days have been automatically pruned.
          </p>
          <Button
            size="sm"
            variant="primary"
            className="mt-4"
            onClick={() => navigate('/attendance')}
          >
            Mark Attendance Now
          </Button>
        </Card>
      ) : (
        <div className="space-y-4">
          {sessionsByDate.map((dateGroup) => {
            // Daily summary
            const dailyPresent = dateGroup.sessions.reduce((acc, s) => acc + s.presentCount, 0);
            const dailyAbsent = dateGroup.sessions.reduce((acc, s) => acc + s.absentCount, 0);
            const dailyTotal = dailyPresent + dailyAbsent;
            const dailyRate = dailyTotal > 0 ? Math.round((dailyPresent / dailyTotal) * 100) : 100;
            const isToday = dateGroup.date === todayIST;

            return (
              <Card key={dateGroup.date} padding="none" className="overflow-hidden">
                {/* Date Header with Daily Summary Badge */}
                <div className="flex flex-col gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-2.5 sm:px-5 sm:py-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                      <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {formatDateDisplayIST(dateGroup.date)}
                      </span>
                      {isToday && <Badge variant="primary">Today</Badge>}
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                        Day Order {dateGroup.sessions[0]?.dayOrderCode || 'A'}
                      </span>
                    </div>
                  </div>

                  {/* Daily Summary Counters */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-9.5 text-xs sm:gap-2 sm:pl-0">
                    <span className="hidden text-slate-500 sm:inline">
                      {dateGroup.sessions.length} Period{dateGroup.sessions.length > 1 ? 's' : ''} •
                    </span>
                    <Badge variant={dailyRate >= 85 ? 'primary' : 'warning'}>
                      {dailyRate}% Daily Avg
                    </Badge>
                    {dailyAbsent > 0 ? (
                      <Badge variant="absent">{dailyAbsent} Total Absences</Badge>
                    ) : (
                      <Badge variant="success">100% Full</Badge>
                    )}
                  </div>
                </div>

                {/* Period Rows for this date */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {dateGroup.sessions.map((session) => {
                    return (
                      <div
                        key={session.id}
                        onClick={() => openSessionModal(session)}
                        className="flex flex-col gap-2.5 px-3.5 py-3.5 transition-colors hover:bg-slate-50/90 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-5 dark:hover:bg-[#172434]/60 cursor-pointer"
                      >
                        <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-3.5">
                          {/* Period Circle Badge */}
                          <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#005A9E] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                            <span className="text-[10px] font-medium opacity-75">Period</span>
                            <span className="text-xs font-extrabold">{session.periodNumber}</span>
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="min-w-0 text-sm font-semibold leading-snug break-words text-slate-900 sm:truncate dark:text-slate-100">
                                {session.subjectName}
                              </p>
                              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 sm:hidden" />
                            </div>

                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <Badge variant="neutral">{session.subjectCode}</Badge>
                              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                                {session.timeRange}
                              </span>
                            </div>

                            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3 w-3 shrink-0" />
                                <span>{session.room || 'LH-302'}</span>
                              </span>
                              <span aria-hidden="true">•</span>
                              <span className="truncate">Marked by {session.markedByRepName}</span>
                            </p>
                          </div>
                        </div>

                        {/* Right (Desktop) / Bottom Aligned Row (Mobile): Presence counters & chevron */}
                        <div className="flex shrink-0 items-center justify-between gap-2 pl-14 sm:justify-end sm:gap-3 sm:pl-0">
                          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                            <Badge variant="primary">
                              <UserCheck className="h-3 w-3" />
                              {session.presentCount}/{session.totalStudents} Present
                            </Badge>

                            {session.absentCount > 0 ? (
                              <Badge variant="absent">
                                <UserX className="h-3 w-3" />
                                {session.absentCount} Absent
                              </Badge>
                            ) : (
                              <Badge variant="success">All Present</Badge>
                            )}
                          </div>

                          <ChevronRight className="hidden h-4 w-4 text-slate-300 sm:block" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. DETAILED ATTENDANCE SESSION MODAL                                      */}
      {/* (Shows Present/Absent cards with View options: With Names / Without Names)*/}
      {/* ========================================================================= */}
      <Modal
        open={Boolean(selectedSession)}
        onClose={closeSessionModal}
        title={
          selectedSession
            ? studentViewCategory === 'present'
              ? `Present Students (${presentStudentsList.length})`
              : studentViewCategory === 'absent'
                ? `Absent Students (${absentStudentsList.length})`
                : `${selectedSession.subjectName} (${selectedSession.subjectCode})`
            : ''
        }
        subtitle={
          selectedSession
            ? studentViewCategory
              ? `${classProfile.classCode} • ${selectedSession.subjectCode} • ${formatDateDisplayIST(selectedSession.date)} • P${selectedSession.periodNumber}`
              : `${formatDateDisplayIST(selectedSession.date)} • Period ${selectedSession.periodNumber} (${selectedSession.timeRange})`
            : ''
        }
        maxWidthClass={studentViewCategory ? 'max-w-6xl' : 'max-w-xl'}
        fitViewport={Boolean(studentViewCategory)}
      >
        {selectedSession && studentViewCategory ? (
          <div className="flex min-h-0 flex-1 flex-col gap-2.5 sm:gap-3">
            {/* Switch between With Names and Without Names */}
            <div className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/80 p-1.5 dark:border-slate-800 dark:bg-[#0E1621]">
              <button
                type="button"
                onClick={() => setStudentDisplayMode('with-names')}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  studentDisplayMode === 'with-names'
                    ? 'bg-white text-[#0878D1] shadow-xs dark:bg-[#172434] dark:text-[#7CC4FA]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                <span>With Names</span>
              </button>
              <button
                type="button"
                onClick={() => setStudentDisplayMode('without-names')}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  studentDisplayMode === 'without-names'
                    ? 'bg-white text-[#0878D1] shadow-xs dark:bg-[#172434] dark:text-[#7CC4FA]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Grid3x3 className="h-3.5 w-3.5" />
                <span>Without Names</span>
              </button>
            </div>

            {/* Single-Screen Adaptive Records Grid (Zero Vertical Scrolling) */}
            <div
              ref={gridContainerRef}
              className="min-h-0 flex-1 overflow-hidden"
            >
              {activeCategoryStudents.length === 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-6 text-center text-xs font-medium text-slate-600 dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-300">
                  {studentViewCategory === 'absent'
                    ? 'No absentees! 100% attendance recorded for this session.'
                    : 'No students marked present for this session.'}
                </div>
              ) : studentDisplayMode === 'with-names' ? (
                <div className={`grid ${layoutClasses.grid}`}>
                  {activeCategoryStudents.map((stu) => (
                    <div
                      key={stu.id}
                      className={`flex min-w-0 flex-col justify-center border ${layoutClasses.card} ${
                        studentViewCategory === 'present'
                          ? 'border-[#0878D1]/25 bg-[#EAF4FC]/70 dark:border-[#0878D1]/35 dark:bg-[#0878D1]/15'
                          : 'border-red-200/90 bg-red-50/80 dark:border-red-900/60 dark:bg-red-950/40'
                      }`}
                    >
                      <span
                        className={`font-mono font-bold tracking-tight ${'reg' in layoutClasses ? layoutClasses.reg : ''} ${
                          studentViewCategory === 'present'
                            ? 'text-[#005A9E] dark:text-[#7CC4FA]'
                            : 'text-red-700 dark:text-red-300'
                        }`}
                      >
                        {stu.registerNumber}
                      </span>
                      <span
                        className={`font-medium break-words text-slate-900 dark:text-slate-100 ${'name' in layoutClasses ? layoutClasses.name : ''}`}
                      >
                        {stu.name}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                /* Option 2 – Without Names: Register numbers only, compact adaptive grid */
                <div className={`grid ${layoutClasses.grid}`}>
                  {activeCategoryStudents.map((stu) => (
                    <div
                      key={stu.id}
                      className={`flex items-center justify-center border text-center font-mono font-bold tracking-tight ${layoutClasses.card} ${
                        studentViewCategory === 'present'
                          ? 'border-[#0878D1]/25 bg-[#EAF4FC] text-[#005A9E] dark:border-[#0878D1]/40 dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
                          : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300'
                      }`}
                    >
                      {stu.registerNumber}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Back & Close Actions */}
            <div className="flex shrink-0 justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setStudentViewCategory(null)}
                leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
              >
                Back
              </Button>
              <Button variant="outline" size="sm" onClick={closeSessionModal}>
                Close
              </Button>
            </div>
          </div>
        ) : selectedSession ? (
          <div className="space-y-4">
            {/* Session Stats Banner with View Actions on Present & Absent Cards */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="flex flex-col items-center justify-between rounded-2xl border border-[#0878D1]/20 bg-[#EAF4FC] p-3 text-center dark:bg-[#0878D1]/20">
                <div>
                  <p className="text-[11px] font-bold text-[#005A9E] dark:text-[#7CC4FA]">Present</p>
                  <p className="mt-0.5 font-display text-lg font-bold text-[#005A9E] dark:text-white">
                    {selectedSession.presentCount}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStudentViewCategory('present');
                    setStudentDisplayMode('with-names');
                  }}
                  className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-[#005A9E] shadow-2xs transition-colors hover:bg-white cursor-pointer dark:bg-[#0E1621]/80 dark:text-[#7CC4FA]"
                >
                  <Eye className="h-3 w-3" />
                  <span>View</span>
                </button>
              </div>

              <div className="flex flex-col items-center justify-between rounded-2xl border border-red-200 bg-red-50 p-3 text-center dark:border-red-900/60 dark:bg-red-950/60">
                <div>
                  <p className="text-[11px] font-bold text-red-700 dark:text-red-300">Absent</p>
                  <p className="mt-0.5 font-display text-lg font-bold text-red-700 dark:text-red-200">
                    {selectedSession.absentCount}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStudentViewCategory('absent');
                    setStudentDisplayMode('with-names');
                  }}
                  className="mt-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-bold text-red-700 shadow-2xs transition-colors hover:bg-white cursor-pointer dark:bg-[#0E1621]/80 dark:text-red-300"
                >
                  <Eye className="h-3 w-3" />
                  <span>View</span>
                </button>
              </div>

              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-slate-100 p-3 text-center dark:border-slate-800 dark:bg-[#0E1621]">
                <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Total</p>
                <p className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-white">
                  {selectedSession.totalStudents}
                </p>
              </div>
            </div>

            {/* Representative & Schedule Metadata */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-100 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-[#0E1621]">
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar name={selectedSession.markedByRepName} size="sm" variant="primary" />
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                    Marked by {selectedSession.markedByRepName}
                  </p>
                  <p className="truncate text-[11px] text-slate-500">
                    Day Order {selectedSession.dayOrderCode} • Venue: {selectedSession.room || 'LH-302'}
                  </p>
                </div>
              </div>
              <Badge variant="success" className="shrink-0">Shared &amp; Synced</Badge>
            </div>

            {/* Retention Notice */}
            <div className="flex items-center gap-2 rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-500 dark:bg-[#0E1621]">
              <Info className="h-3.5 w-3.5 text-[#0878D1]" />
              <span>
                Permanent retention window: Record will remain visible until 7 days from{' '}
                {selectedSession.date}.
              </span>
            </div>

            {/* Action Buttons */}
            <div className="flex justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const pNum = selectedSession.periodNumber;
                  closeSessionModal();
                  navigate(`/attendance?period=${pNum}`);
                }}
                leftIcon={<Edit2 className="h-3.5 w-3.5" />}
              >
                Edit Attendance
              </Button>
              <Button variant="outline" size="sm" onClick={closeSessionModal}>
                Close
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
};
