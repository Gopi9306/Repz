import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { repzKeys } from '../lib/queryClient';
import { studentService } from '../services/studentService';
import { timetableService } from '../services/timetableService';
import { calendarService } from '../services/calendarService';
import { attendanceService } from '../services/attendanceService';
import { remindersService } from '../services/remindersService';
import { trackerService } from '../services/trackerService';

export function useStudentCountQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.studentCount(classId),
    queryFn: () => studentService.getStudentCount(classId),
    enabled: Boolean(classId),
    staleTime: 60 * 1000,
  });
}

export function useStudentRegisterListQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.studentRegisterList(classId),
    queryFn: () => studentService.getStudentRegisterList(classId),
    enabled: Boolean(classId),
    staleTime: 2 * 60 * 1000,
  });
}

export function useStudentsQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.students(classId),
    queryFn: () => studentService.getStudents(classId),
    enabled: Boolean(classId),
    staleTime: 60 * 1000,
  });
}

export function useCustomColumnsQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.customColumns(classId),
    queryFn: () => studentService.getCustomColumns(classId),
    enabled: Boolean(classId),
    staleTime: 5 * 60 * 1000,
  });
}

export function useSemestersQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.semesters(classId),
    queryFn: () => timetableService.getSemesters(classId),
    enabled: Boolean(classId),
    staleTime: 3 * 60 * 1000,
  });
}

export function useDayOrdersQuery(semesterId?: string) {
  return useQuery({
    queryKey: repzKeys.dayOrders(semesterId || ''),
    queryFn: () => timetableService.getDayOrders(semesterId!),
    enabled: Boolean(semesterId),
    staleTime: 5 * 60 * 1000,
  });
}

export function usePeriodSlotsQuery(semesterId?: string) {
  return useQuery({
    queryKey: repzKeys.periodSlots(semesterId || ''),
    queryFn: () => timetableService.getPeriodSlots(semesterId!),
    enabled: Boolean(semesterId),
    staleTime: 5 * 60 * 1000,
  });
}

export function useDailyDayOrderQuery(classId: string, date: string) {
  return useQuery({
    queryKey: repzKeys.dailyDayOrder(classId, date),
    queryFn: () => timetableService.getDailyDayOrder(classId, date),
    enabled: Boolean(classId && date),
    staleTime: 60 * 1000,
  });
}

export function useDateStatusQuery(classId: string, date: string) {
  return useQuery({
    queryKey: repzKeys.dateStatus(classId, date),
    queryFn: () => calendarService.resolveDateStatus(classId, date),
    enabled: Boolean(classId && date),
    staleTime: 2 * 60 * 1000,
  });
}

export function useDateSessionsQuery(classId: string, date: string) {
  return useQuery({
    queryKey: repzKeys.dateSessions(classId, date),
    queryFn: () => attendanceService.getSessionsForDate(classId, date),
    enabled: Boolean(classId && date),
    staleTime: 30 * 1000,
  });
}

export function useSessionSummariesQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.sessionSummaries(classId),
    queryFn: () => attendanceService.getSessionSummaries(classId),
    enabled: Boolean(classId),
    staleTime: 45 * 1000,
  });
}

export function useAllSessionsQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.allSessions(classId),
    queryFn: () => attendanceService.getAllSessions(classId),
    enabled: Boolean(classId),
    staleTime: 45 * 1000,
  });
}

export function useRemindersQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.reminders(classId),
    queryFn: () => remindersService.getReminders(classId),
    enabled: Boolean(classId),
    staleTime: 60 * 1000,
  });
}

export function useTrackerActivitiesQuery(classId: string) {
  return useQuery({
    queryKey: repzKeys.trackerActivities(classId),
    queryFn: () => trackerService.getActivities(classId),
    enabled: Boolean(classId),
    staleTime: 60 * 1000,
  });
}

export function useTrackerColumnsQuery(classId: string, activityId?: string) {
  return useQuery({
    queryKey: repzKeys.trackerColumns(classId, activityId || ''),
    queryFn: () => trackerService.getColumns(classId, activityId!),
    enabled: Boolean(classId && activityId),
    staleTime: 60 * 1000,
  });
}

export function useTrackerEntriesQuery(classId: string, activityId?: string) {
  return useQuery({
    queryKey: repzKeys.trackerEntries(classId, activityId || ''),
    queryFn: () => trackerService.getEntries(classId, activityId!),
    enabled: Boolean(classId && activityId),
    staleTime: 30 * 1000,
  });
}

/**
 * Single shared Supabase Realtime listener mounted in AppShell.
 * Synchronizes both representatives automatically by invalidating only the affected React Query caches.
 */
export function useClassRealtimeSync(classId: string) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !classId) return;

    const client = supabase;
    const channel = client
      .channel(`repz-class-sync-${classId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_sessions', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['repz', classId, 'sessions'] });
          qc.invalidateQueries({ queryKey: repzKeys.students(classId) });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'students', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: repzKeys.studentCount(classId) });
          qc.invalidateQueries({ queryKey: repzKeys.studentRegisterList(classId) });
          qc.invalidateQueries({ queryKey: repzKeys.students(classId) });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'class_custom_columns', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: repzKeys.customColumns(classId) });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reminders', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: repzKeys.reminders(classId) });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'daily_day_order_logs', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['repz', classId, 'daily-day-order'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'semesters', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: repzKeys.semesters(classId) });
          qc.invalidateQueries({ queryKey: ['repz', 'semester'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'calendar_overrides', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['repz', classId, 'date-status'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'academic_calendars', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['repz', classId, 'date-status'] });
          qc.invalidateQueries({ queryKey: repzKeys.calendars(classId) });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tracker_activities', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: repzKeys.trackerActivities(classId) });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tracker_columns', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['repz', classId, 'tracker-columns'] });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tracker_entries', filter: `class_id=eq.${classId}` },
        () => {
          qc.invalidateQueries({ queryKey: ['repz', classId, 'tracker-entries'] });
        }
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [classId, qc]);
}
