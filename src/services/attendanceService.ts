import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  AttendanceSessionRecord,
  AttendanceStatus,
} from '../types';
import {
  getRetentionCutoffDateIST,
  getTodayDateIST,
  isWithinRetentionWindow,
} from '../utils/retentionUtils';

const ATTENDANCE_SESSIONS_STORAGE_KEY = 'repz_attendance_sessions_';

/**
 * Generates sample records strictly within the last 7 days of Asia/Kolkata date
 * (Used ONLY in offline / unconfigured local preview mode)
 */
function getInitialAttendanceRecords(classId: string): AttendanceSessionRecord[] {
  const today = getTodayDateIST();
  const [y, m, d] = today.split('-').map(Number);

  const daysAgo = (n: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() - n);
    return dt.toISOString().split('T')[0];
  };

  const records: AttendanceSessionRecord[] = [
    {
      id: 'hist-01',
      classId,
      date: daysAgo(0),
      dayOrderCode: 'A',
      periodNumber: 1,
      timeRange: '09:00 AM – 09:50 AM',
      subjectCode: 'CS501',
      subjectName: 'Operating Systems',
      room: 'LH-302',
      totalStudents: 16,
      presentCount: 14,
      absentCount: 2,
      markedByRepId: 'rep-1',
      markedByRepName: 'Aarav Menon',
      markedAt: `${daysAgo(0)}T09:12:00Z`,
      updatedAt: `${daysAgo(0)}T09:12:00Z`,
      absentStudentIds: ['stu-05', 'stu-14'],
      presentStudentIds: [],
      studentStatuses: { 'stu-05': 'absent', 'stu-14': 'absent' },
      synced: true,
    },
    {
      id: 'hist-02',
      classId,
      date: daysAgo(0),
      dayOrderCode: 'A',
      periodNumber: 2,
      timeRange: '10:00 AM – 10:50 AM',
      subjectCode: 'CS502',
      subjectName: 'Database Management Systems',
      room: 'LH-302',
      totalStudents: 16,
      presentCount: 15,
      absentCount: 1,
      markedByRepId: 'rep-2',
      markedByRepName: 'Priya Nair',
      markedAt: `${daysAgo(0)}T10:15:00Z`,
      updatedAt: `${daysAgo(0)}T10:15:00Z`,
      absentStudentIds: ['stu-03'],
      presentStudentIds: [],
      studentStatuses: { 'stu-03': 'absent' },
      synced: true,
    },
  ];

  return records;
}

export const attendanceService = {
  /**
   * Fetches attendance records for a class that remain strictly within the 7-day retention window
   * (calculated in Asia/Kolkata timezone) directly from Supabase PostgreSQL.
   */
  async getAllSessions(classId: string): Promise<AttendanceSessionRecord[]> {
    const cutoffDate = getRetentionCutoffDateIST(7);

    if (isSupabaseConfigured && supabase) {
      try {
        const { data: sessions, error } = await supabase
          .from('attendance_sessions')
          .select(`
            *,
            entries:attendance_entries (student_id, status)
          `)
          .eq('class_id', classId)
          .gte('date', cutoffDate)
          .order('date', { ascending: false })
          .order('period_number', { ascending: false });

        if (!error && sessions !== null) {
          const mapped = sessions.map((s) => {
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

          // Sync local storage cache with database records
          localStorage.setItem(
            `${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`,
            JSON.stringify(mapped)
          );
          return mapped;
        }

        if (error) {
          console.warn('Supabase getAllSessions query error:', error);
        }
      } catch (err) {
        console.warn('Supabase getAllSessions network error, loading local cache:', err);
      }
    }

    // LocalStorage fallback for offline / unconfigured environments
    const cached = localStorage.getItem(`${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`);
    let list: AttendanceSessionRecord[];

    if (cached) {
      try {
        list = JSON.parse(cached);
      } catch {
        list = !isSupabaseConfigured ? getInitialAttendanceRecords(classId) : [];
      }
    } else {
      list = !isSupabaseConfigured ? getInitialAttendanceRecords(classId) : [];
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
      try {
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

        if (!error && session) {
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
      } catch (err) {
        console.warn('Error fetching single session from Supabase:', err);
      }
    }

    const all = await this.getAllSessions(classId);
    return all.find((s) => s.date === dateStr && s.periodNumber === periodNumber) || null;
  },

  /**
   * Fetches all attendance sessions for a specific class and date
   */
  async getSessionsForDate(classId: string, dateStr: string): Promise<AttendanceSessionRecord[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data: sessions, error } = await supabase
          .from('attendance_sessions')
          .select(`
            *,
            entries:attendance_entries (student_id, status)
          `)
          .eq('class_id', classId)
          .eq('date', dateStr)
          .order('period_number', { ascending: true });

        if (!error && sessions !== null) {
          return sessions.map((session) => {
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
      } catch (err) {
        console.warn('Error fetching date sessions from Supabase:', err);
      }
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
    const allSessions = await this.getAllSessions(classId);

    // Duplicate Check: Same class, date, and period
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

    // Calculate present and absent counts
    const statusEntries = Object.entries(sessionData.studentStatuses);
    const totalStudents = statusEntries.length;
    const absentStudentIds = statusEntries
      .filter(([_, st]) => st === 'absent')
      .map(([id]) => id);
    const presentStudentIds = statusEntries
      .filter(([_, st]) => st === 'present')
      .map(([id]) => id);
    const absentCount = absentStudentIds.length;
    const presentCount = totalStudents - absentCount;

    const now = new Date().toISOString();
    let effectiveSessionId = sessionData.id && !sessionData.id.startsWith('att-')
      ? sessionData.id
      : (existingIndex !== -1 && !allSessions[existingIndex].id.startsWith('att-')
          ? allSessions[existingIndex].id
          : undefined);

    // Save permanently to Supabase
    if (isSupabaseConfigured && supabase) {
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
        .select()
        .single();

      if (sessionError) {
        throw new Error(sessionError.message || 'Failed to save attendance session in database.');
      }

      if (upsertedSession) {
        effectiveSessionId = upsertedSession.id;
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
          throw new Error(entriesError.message || 'Failed to record student attendance entries in database.');
        }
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
      markedAt: existingIndex !== -1 ? allSessions[existingIndex].markedAt : now,
      updatedAt: now,
      absentStudentIds,
      presentStudentIds,
      studentStatuses: sessionData.studentStatuses,
      synced: true,
    };

    // Update local cache
    let updatedSessions: AttendanceSessionRecord[];
    const targetIdx = allSessions.findIndex(
      (s) =>
        s.id === newRecord.id ||
        (s.date === newRecord.date && s.periodNumber === newRecord.periodNumber)
    );

    if (targetIdx !== -1) {
      updatedSessions = allSessions.map((s, idx) => (idx === targetIdx ? newRecord : s));
    } else {
      updatedSessions = [newRecord, ...allSessions];
    }

    localStorage.setItem(
      `${ATTENDANCE_SESSIONS_STORAGE_KEY}${classId}`,
      JSON.stringify(updatedSessions)
    );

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
