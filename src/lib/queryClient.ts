import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Keep data fresh for 60s so navigating across pages uses cache instantaneously
      staleTime: 60 * 1000,
      // Retain unused queries in memory for 10 minutes for instant back/forward navigation
      gcTime: 10 * 60 * 1000,
      // Supabase Realtime keeps both representatives synchronized; avoid aggressive tab-focus refetches
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      // Retry transient network errors up to 2 times with bounded exponential backoff
      retry: 2,
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 5000),
    },
    mutations: {
      retry: 1,
    },
  },
});

export const repzKeys = {
  classAll: (classId: string) => ['repz', classId] as const,
  studentRegisterList: (classId: string) => ['repz', classId, 'student-registers'] as const,
  studentCount: (classId: string) => ['repz', classId, 'student-count'] as const,
  students: (classId: string) => ['repz', classId, 'students'] as const,
  customColumns: (classId: string) => ['repz', classId, 'custom-columns'] as const,
  semesters: (classId: string) => ['repz', classId, 'semesters'] as const,
  dayOrders: (semesterId: string) => ['repz', 'semester', semesterId, 'day-orders'] as const,
  periodSlots: (semesterId: string) => ['repz', 'semester', semesterId, 'period-slots'] as const,
  dailyDayOrder: (classId: string, date: string) => ['repz', classId, 'daily-day-order', date] as const,
  dateStatus: (classId: string, date: string) => ['repz', classId, 'date-status', date] as const,
  dateSessions: (classId: string, date: string) => ['repz', classId, 'sessions', 'date', date] as const,
  sessionSummaries: (classId: string) => ['repz', classId, 'sessions', 'summaries'] as const,
  allSessions: (classId: string) => ['repz', classId, 'sessions', 'all'] as const,
  reminders: (classId: string) => ['repz', classId, 'reminders'] as const,
  calendars: (classId: string) => ['repz', classId, 'calendars'] as const,
  trackerActivities: (classId: string) => ['repz', classId, 'tracker-activities'] as const,
  trackerColumns: (classId: string, activityId: string) =>
    ['repz', classId, 'tracker-columns', activityId] as const,
  trackerEntries: (classId: string, activityId: string) =>
    ['repz', classId, 'tracker-entries', activityId] as const,
};
