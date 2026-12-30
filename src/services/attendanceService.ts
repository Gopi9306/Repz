import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  AttendanceSessionRecord,
  AttendanceStatus,
} from '../types';
import {
  ADMIN_LIVE_ATTENDANCE_CHANNEL,
  ADMIN_LIVE_ATTENDANCE_EVENT,
  sanitizeAdminLiveAttendanceSummary,
} from '../utils/adminLiveAttendance';
import { assertOnlineForServerAction } from '../utils/networkGuard';
import {
  getRetentionCutoffDateIST,
  isWithinRetentionWindow,
} from '../utils/retentionUtils';

const ATTENDANCE_SESSIONS_STORAGE_KEY = 'repz_attendance_sessions_';

export const attendanceService = {
  /**
   * Lightweight fetch of attendance session summaries within the 7-day retention window
   * WITHOUT joining student-level attendance_entries rows. Ideal for fast Dashboard load.
   */
  async getSessionSummaries(classId: string): Promise<AttendanceSessionRecord[]> {
    const cutoffDate = getRetentionCutoffDateIST(7);

    if (isSupabaseConfigured && supabase) {
      const { data: sessions, error } = await supabase
        .from('attendance_sessions')
        .select(`
          id, class_id, semester_id, date, day_order_id, day_order_code,
          period_number, time_range, subject_id, subject_code, subject_name, room,
          total_students, present_count, absent_count,
          marked_by_rep_id, marked_by_rep_name, marked_at, updated_at
        `)
        .eq('class_id', classId)
        .gte('date', cutoffDate)
        .order('date', { ascending: false })
        .order('period_number', { ascending: false });

      if (error) {
        throw new Error(error.message || 'Unable to load attendance summaries.');
      }

      return (sessions || []).map((s) => ({
        id: s.id,
        classId: s.class_id,
        semesterId: s.semester_id,
        date: s.date,
        dayOrderId: s.day_order_id,
        dayOrderCode: s.day_order_code,
        periodNumber: s.period_number,
        timeRange: s.time_range,
        subjectId: s.subject_id,
        subjectCode: s.subject_code,
        subjectName: s.subject_name,
        room: s.room,
        totalStudents: s.total_students,
        presentCount: s.present_count,
        absentCount: s.absent_count,
        markedByRepId: s.marked_by_rep_id,
        markedByRepName: s.marked_by_rep_name,
        markedAt: s.marked_at,
        updatedAt: s.updated_at,
        absentStudentIds: [],
        presentStudentIds: [],
        studentStatuses: {},
        synced: true,
      }));
    }

    const cached = localStorage.getItem(`${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`);
    if (cached) {
      try {
        const parsed: AttendanceSessionRecord[] = JSON.parse(cached);
        return parsed.filter((item) => isWithinRetentionWindow(item.date, 7));
      } catch {
        return [];
      }
    }
    return [];
  },

  /**
   * Fetches attendance records for a class that remain strictly within the 7-day retention window
   * (calculated in Asia/Kolkata timezone) directly from Supabase PostgreSQL.
   */
  async getAllSessions(classId: string): Promise<AttendanceSessionRecord[]> {
    const cutoffDate = getRetentionCutoffDateIST(7);

    if (isSupabaseConfigured && supabase) {
      const { data: sessions, error } = await supabase
        .from('attendance_sessions')
        .select(`
          id, class_id, semester_id, date, day_order_id, day_order_code,
          period_number, time_range, subject_id, subject_code, subject_name, room,
          total_students, present_count, absent_count,
          marked_by_rep_id, marked_by_rep_name, marked_at, updated_at,
          entries:attendance_entries (student_id, status)
        `)
        .eq('class_id', classId)
        .gte('date', cutoffDate)
        .order('date', { ascending: false })
        .order('period_number', { ascending: false });

      if (error) {
        throw new Error(error.message || 'Unable to load attendance sessions.');
      }

      return (sessions || []).map((s) => {
        const studentStatuses: Record<string, AttendanceStatus> = {};
        const absentIds: string[] = [];
        const presentIds: string[] = [];

        const entries = (s.entries as Array<{ student_id: string; status: AttendanceStatus }>) || [];
        entries.forEach((e) => {
          studentStatuses[e.student_id] = e.status;
          if (e.status === 'absent') {
            absentIds.push(e.student_id);
          } else {
            presentIds.push(e.student_id);
          }
        });

        return {
          id: s.id,
          classId: s.class_id,
          semesterId: s.semester_id,
          date: s.date,
          dayOrderId: s.day_order_id,
          dayOrderCode: s.day_order_code,
          periodNumber: s.period_number,
          timeRange: s.time_range,
          subjectId: s.subject_id,
          subjectCode: s.subject_code,
          subjectName: s.subject_name,
          room: s.room,
          totalStudents: s.total_students,
          presentCount: s.present_count,
          absentCount: s.absent_count,
          markedByRepId: s.marked_by_rep_id,
          markedByRepName: s.marked_by_rep_name,
          markedAt: s.marked_at,
          updatedAt: s.updated_at,
          absentStudentIds: absentIds,
          presentStudentIds: presentIds,
          studentStatuses,
          synced: true,
        };
      });
    }

    // LocalStorage fallback for offline / unconfigured environments
    const cached = localStorage.getItem(`${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`);
    let list: AttendanceSessionRecord[] = [];

    if (cached) {
      try {
        const parsed: AttendanceSessionRecord[] = JSON.parse(cached);
        // Purge legacy demo sessions if found
        if (parsed.some((s) => s.id?.startsWith('hist-0') || s.markedByRepName?.includes('Aarav') || s.markedByRepName?.includes('Priya'))) {
          localStorage.removeItem(`${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`);
        } else {
          list = parsed;
        }
      } catch {
        list = [];
      }
    }

    const prunedList = list.filter((item) => isWithinRetentionWindow(item.date, 7));

    if (prunedList.length !== list.length) {
      localStorage.setItem(
        `${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`,
        JSON.stringify(prunedList)
      );
    }

    return prunedList;
  },

  /**
   * Fetches an existing attendance session for a specific date and period
   */
  async getSessionByDateAndPeriod(
    classId: string,
    dateStr: string,
    periodNumber: number
  ): Promise<AttendanceSessionRecord | null> {
    if (isSupabaseConfigured && supabase) {
      const { data: session, error } = await supabase
        .from('attendance_sessions')
        .select(`
          *,
          entries:attendance_entries (student_id, status)
        `)
        .eq('class_id', classId)
        .eq('date', dateStr)
        .eq('period_number', periodNumber)
        .maybeSingle();

      if (error) {
        throw new Error(error.message || 'Unable to load attendance session.');
      }
      if (!session) return null;

      const studentStatuses: Record<string, AttendanceStatus> = {};
      const absentIds: string[] = [];
      const presentIds: string[] = [];

      const entries = (session.entries as Array<{ student_id: string; status: AttendanceStatus }>) || [];
      entries.forEach((e) => {
        studentStatuses[e.student_id] = e.status;
        if (e.status === 'absent') absentIds.push(e.student_id);
        else presentIds.push(e.student_id);
      });

      return {
        id: session.id,
        classId: session.class_id,
        semesterId: session.semester_id,
        date: session.date,
        dayOrderId: session.day_order_id,
        dayOrderCode: session.day_order_code,
        periodNumber: session.period_number,
        timeRange: session.time_range,
        subjectId: session.subject_id,
        subjectCode: session.subject_code,
        subjectName: session.subject_name,
        room: session.room,
        totalStudents: session.total_students,
        presentCount: session.present_count,
        absentCount: session.absent_count,
        markedByRepId: session.marked_by_rep_id,
        markedByRepName: session.marked_by_rep_name,
        markedAt: session.marked_at,
        updatedAt: session.updated_at,
        absentStudentIds: absentIds,
        presentStudentIds: presentIds,
        studentStatuses,
        synced: true,
      };
    }

    const all = await this.getAllSessions(classId);
    return all.find((s) => s.date === dateStr && s.periodNumber === periodNumber) || null;
  },

  /**
   * Fetches all attendance sessions for a specific class and date
   */
  async getSessionsForDate(classId: string, dateStr: string): Promise<AttendanceSessionRecord[]> {
    if (isSupabaseConfigured && supabase) {
      const { data: sessions, error } = await supabase
        .from('attendance_sessions')
        .select(`
          id, class_id, semester_id, date, day_order_id, day_order_code,
          period_number, time_range, subject_id, subject_code, subject_name, room,
          total_students, present_count, absent_count,
          marked_by_rep_id, marked_by_rep_name, marked_at, updated_at,
          entries:attendance_entries (student_id, status)
        `)
        .eq('class_id', classId)
        .eq('date', dateStr)
        .order('period_number', { ascending: true });

      if (error) {
        throw new Error(error.message || 'Unable to load attendance sessions for date.');
      }

      return (sessions || []).map((session) => {
        const studentStatuses: Record<string, AttendanceStatus> = {};
        const absentIds: string[] = [];
        const presentIds: string[] = [];

        const entries = (session.entries as Array<{ student_id: string; status: AttendanceStatus }>) || [];
        entries.forEach((e) => {
          studentStatuses[e.student_id] = e.status;
          if (e.status === 'absent') absentIds.push(e.student_id);
          else presentIds.push(e.student_id);
        });

        return {
          id: session.id,
          classId: session.class_id,
          semesterId: session.semester_id,
          date: session.date,
          dayOrderId: session.day_order_id,
          dayOrderCode: session.day_order_code,
          periodNumber: session.period_number,
          timeRange: session.time_range,
          subjectId: session.subject_id,
          subjectCode: session.subject_code,
          subjectName: session.subject_name,
          room: session.room,
          totalStudents: session.total_students,
          presentCount: session.present_count,
          absentCount: session.absent_count,
          markedByRepId: session.marked_by_rep_id,
          markedByRepName: session.marked_by_rep_name,
          markedAt: session.marked_at,
          updatedAt: session.updated_at,
          absentStudentIds: absentIds,
          presentStudentIds: presentIds,
          studentStatuses,
          synced: true,
        };
      });
    }

    const all = await this.getAllSessions(classId);
    return all.filter((s) => s.date === dateStr);
  },

  /**
   * Saves attendance with DUPLICATE PREVENTION & permanent Supabase PostgreSQL persistence
   */
  async saveAttendanceSession(
    classId: string,
    sessionData: {
      id?: string;
      semesterId?: string;
      date: string;
      dayOrderId?: string;
      dayOrderCode: string;
      periodNumber: number;
      timeRange: string;
      subjectId?: string;
      subjectCode: string;
      subjectName: string;
      room?: string;
      studentStatuses: Record<string, AttendanceStatus>;
      markedByRepId: string;
      markedByRepName: string;
    },
    isEditing = false
  ): Promise<AttendanceSessionRecord> {
    // Calculate present and absent counts upfront
    const statusEntries = Object.entries(sessionData.studentStatuses);
    const totalStudents = statusEntries.length;
    const absentStudentIds = statusEntries
      .filter(([, st]) => st === 'absent')
      .map(([id]) => id);
    const presentStudentIds = statusEntries
      .filter(([, st]) => st === 'present')
      .map(([id]) => id);
    const absentCount = absentStudentIds.length;
    const presentCount = totalStudents - absentCount;

    const now = new Date().toISOString();
    let effectiveSessionId =
      sessionData.id && !sessionData.id.startsWith('att-') ? sessionData.id : undefined;
    let markedAtTimestamp = now;

    // Save permanently to Supabase with single-row duplicate check
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('save attendance');
      if (!isEditing) {
        const { data: existingRow } = await supabase
          .from('attendance_sessions')
          .select('id, marked_by_rep_name, marked_at')
          .eq('class_id', classId)
          .eq('date', sessionData.date)
          .eq('period_number', sessionData.periodNumber)
          .maybeSingle();

        if (existingRow && existingRow.id !== effectiveSessionId) {
          throw new Error(
            `Duplicate Attendance Record: Attendance for Period ${sessionData.periodNumber} on ${sessionData.date} has already been marked by ${existingRow.marked_by_rep_name}.`
          );
        }
      }

      const { data: upsertedSession, error: sessionError } = await supabase
        .from('attendance_sessions')
        .upsert(
          {
            id: effectiveSessionId,
            class_id: classId,
            semester_id: sessionData.semesterId,
            date: sessionData.date,
            day_order_id: sessionData.dayOrderId,
            day_order_code: sessionData.dayOrderCode,
            period_number: sessionData.periodNumber,
            time_range: sessionData.timeRange,
            subject_id: sessionData.subjectId,
            subject_code: sessionData.subjectCode,
            subject_name: sessionData.subjectName,
            room: sessionData.room || 'LH-302',
            total_students: totalStudents,
            present_count: presentCount,
            absent_count: absentCount,
            marked_by_rep_id: sessionData.markedByRepId,
            marked_by_rep_name: sessionData.markedByRepName,
            updated_at: now,
          },
          { onConflict: 'class_id, date, period_number' }
        )
        .select('id, marked_at')
        .single();

      if (sessionError) {
        throw new Error(sessionError.message || 'Failed to save attendance session in database.');
      }

      if (upsertedSession) {
        effectiveSessionId = upsertedSession.id;
        markedAtTimestamp = upsertedSession.marked_at || now;
      }

      // Save individual student entries
      if (effectiveSessionId && statusEntries.length > 0) {
        const entriesPayload = statusEntries.map(([studentId, status]) => ({
          session_id: effectiveSessionId,
          student_id: studentId,
          status,
        }));

        const { error: entriesError } = await supabase
          .from('attendance_entries')
          .upsert(entriesPayload, { onConflict: 'session_id, student_id' });

        if (entriesError) {
          throw new Error(
            entriesError.message || 'Failed to record student attendance entries in database.'
          );
        }
      }
    } else {
      // Offline/local duplicate check
      const allSessions = await this.getAllSessions(classId);
      const existingIndex = allSessions.findIndex(
        (s) =>
          s.date === sessionData.date &&
          s.periodNumber === sessionData.periodNumber &&
          (sessionData.id ? s.id !== sessionData.id : true)
      );
      if (existingIndex !== -1 && !isEditing) {
        throw new Error(
          `Duplicate Attendance Record: Attendance for Period ${sessionData.periodNumber} on ${sessionData.date} has already been marked by ${allSessions[existingIndex].markedByRepName}.`
        );
      }
      if (existingIndex !== -1) {
        markedAtTimestamp = allSessions[existingIndex].markedAt;
      }
    }

    const savedRecordId = effectiveSessionId || `att-${Date.now()}`;
    const newRecord: AttendanceSessionRecord = {
      id: savedRecordId,
      classId,
      semesterId: sessionData.semesterId,
      date: sessionData.date,
      dayOrderId: sessionData.dayOrderId,
      dayOrderCode: sessionData.dayOrderCode,
      periodNumber: sessionData.periodNumber,
      timeRange: sessionData.timeRange,
      subjectId: sessionData.subjectId,
      subjectCode: sessionData.subjectCode,
      subjectName: sessionData.subjectName,
      room: sessionData.room || 'LH-302',
      totalStudents,
      presentCount,
      absentCount,
      markedByRepId: sessionData.markedByRepId,
      markedByRepName: sessionData.markedByRepName,
      markedAt: markedAtTimestamp,
      updatedAt: now,
      absentStudentIds,
      presentStudentIds,
      studentStatuses: sessionData.studentStatuses,
      synced: true,
    };

    // Only persist to localStorage in unconfigured offline dev preview mode
    if (!isSupabaseConfigured) {
      try {
        const cached = localStorage.getItem(`${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`);
        const existingCache: AttendanceSessionRecord[] = cached ? JSON.parse(cached) : [];
        const targetIdx = existingCache.findIndex(
          (s) =>
            s.id === newRecord.id ||
            (s.date === newRecord.date && s.periodNumber === newRecord.periodNumber)
        );
        const updatedSessions =
          targetIdx !== -1
            ? existingCache.map((s, idx) => (idx === targetIdx ? newRecord : s))
            : [newRecord, ...existingCache];
        localStorage.setItem(
          `${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`,
          JSON.stringify(updatedSessions)
        );
      } catch {
        // ignore local cache write error
      }
    }

    // Broadcast ephemeral current-period summary (zero student PII) to Admin live view
    if (isSupabaseConfigured && supabase) {
      const liveSummary = sanitizeAdminLiveAttendanceSummary({
        classId,
        classCode: '',
        date: newRecord.date,
        dayOrderCode: newRecord.dayOrderCode,
        periodNumber: newRecord.periodNumber,
        timeRange: newRecord.timeRange,
        subjectCode: newRecord.subjectCode,
        subjectName: newRecord.subjectName,
        room: newRecord.room || '',
        totalStudents: newRecord.totalStudents,
        presentCount: newRecord.presentCount,
        absentCount: newRecord.absentCount,
        markedByRepName: newRecord.markedByRepName,
        updatedAt: newRecord.updatedAt,
      });

      if (liveSummary) {
        const client = supabase;
        const broadcastChannel = client.channel(ADMIN_LIVE_ATTENDANCE_CHANNEL);
        void broadcastChannel
          .httpSend(ADMIN_LIVE_ATTENDANCE_EVENT, liveSummary)
          .catch(() => {
            // Non-blocking broadcast; Admin also syncs via Realtime table changes
          })
          .finally(() => {
            void client.removeChannel(broadcastChannel);
          });
      }
    }

    return newRecord;
  },

  /**
   * Summarizes attendance history for display
   */
  async getSummary(classId: string): Promise<{
    totalSessions: number;
    overallPercentage: number;
    totalPresent: number;
    totalAbsent: number;
    daysTracked: number;
  }> {
    const sessions = await this.getAllSessions(classId);
    let totalPresent = 0;
    let totalAbsent = 0;

    sessions.forEach((s) => {
      totalPresent += s.presentCount;
      totalAbsent += s.absentCount;
    });

    const totalStudentsRecorded = totalPresent + totalAbsent;
    const overallPercentage =
      totalStudentsRecorded > 0 ? Math.round((totalPresent / totalStudentsRecorded) * 100) : 0;

    const uniqueDates = Array.from(new Set(sessions.map((s) => s.date)));

    return {
      totalSessions: sessions.length,
      overallPercentage,
      totalPresent,
      totalAbsent,
      daysTracked: uniqueDates.length,
    };
  },
};
