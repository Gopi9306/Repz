import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { RepSlot } from '../types';

export interface AdminClassOption {
  id: string;
  classCode: string;
  department: string;
  semester: string;
  section: string;
}

export interface AdminRepUserRecord {
  id: string;
  username: string;
  email: string;
  fullName: string;
  rollNumber: string;
  phone: string;
  authUserId?: string;
  classId: string;
  classCode: string;
  department: string;
  slot: RepSlot;
  createdAt: string;
}

export interface AdminAbsenteeRecord {
  studentId: string;
  studentName: string;
  registerNumber: string;
  departmentClass: string;
  attendanceDate: string;
  periodsAbsent: number[];
}

function formatRpcError(err: { code?: string; message?: string } | null, fallback: string): string {
  if (!err) return fallback;
  if (err.code === '42883' || err.code === 'PGRST202') {
    return 'Rep management RPCs are not installed in Supabase yet. Run migration 20261220000002_admin_rep_users_crud.sql in Supabase SQL Editor.';
  }
  return err.message || fallback;
}

export const adminService = {
  async getClasses(): Promise<AdminClassOption[]> {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data, error } = await supabase
      .from('classes')
      .select('id, class_code, department, semester, section')
      .order('class_code', { ascending: true });

    if (error) {
      throw new Error(error.message || 'Failed to load classes.');
    }

    return (data || []).map((c) => ({
      id: c.id,
      classCode: c.class_code,
      department: c.department,
      semester: c.semester,
      section: c.section,
    }));
  },

  /**
   * Resolves an existing class by typed class name (case-insensitive) or creates a new one
   * (e.g. "I MCA") for the administrator.
   */
  async resolveOrCreateClass(className: string): Promise<string> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const cleanName = className.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      throw new Error('Please enter an assigned class name (e.g. I MCA).');
    }

    // 1. Reuse existing class if it matches (case-insensitive)
    const { data: existing, error: findErr } = await supabase
      .from('classes')
      .select('id, class_code')
      .ilike('class_code', cleanName)
      .maybeSingle();

    if (!findErr && existing?.id) {
      return existing.id;
    }

    // 2. Prefer atomic SECURITY DEFINER RPC when migration 20261224000006 is applied
    const { data: rpcClassId, error: rpcError } = await supabase.rpc(
      'admin_get_or_create_class',
      {
        p_class_code: cleanName,
        p_department: cleanName,
      }
    );

    if (!rpcError && rpcClassId) {
      return rpcClassId as string;
    }

    const rpcMissing =
      rpcError?.code === 'PGRST202' ||
      rpcError?.code === '42883' ||
      /could not find the function/i.test(rpcError?.message || '');

    if (rpcError && !rpcMissing) {
      throw new Error(rpcError.message || `Failed to create class "${cleanName}".`);
    }

    // 3. Fallback direct insert (requires admin insert policy on public.classes)
    const slug = cleanName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12) || 'CLASS';
    const joinCode = `REPZ-${slug}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const { data: inserted, error: insertError } = await supabase
      .from('classes')
      .insert({
        class_code: cleanName,
        department: cleanName,
        semester: 'Semester 1',
        section: 'Section A',
        academic_year: '2026-2027',
        class_join_code: joinCode,
        total_students: 0,
      })
      .select('id')
      .single();

    if (insertError || !inserted?.id) {
      if (insertError?.code === '42501') {
        throw new Error(
          `Cannot create class "${cleanName}" yet. Run migration 20261224000006_admin_custom_assigned_class.sql in Supabase SQL Editor.`
        );
      }
      throw new Error(insertError?.message || `Failed to create class "${cleanName}".`);
    }

    return inserted.id;
  },

  /**
   * Read all Rep users with their assigned class & representative slot
   */
  async getRepUsers(): Promise<AdminRepUserRecord[]> {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data, error } = await supabase
      .from('representatives')
      .select(`
        id, username, email, full_name, roll_number, phone, auth_user_id, created_at,
        assignments:class_representatives (
          class_id,
          slot,
          class:classes (class_code, department)
        )
      `)
      .order('created_at', { ascending: true });

    if (error) {
      throw new Error(error.message || 'Failed to fetch Rep user accounts.');
    }

    return (data || []).map((r) => {
      const assignments =
        (r.assignments as unknown as Array<{
          class_id: string;
          slot: RepSlot;
          class: { class_code?: string; department?: string } | null;
        }>) || [];
      const primary = assignments[0];
      return {
        id: r.id,
        username: r.username,
        email: r.email,
        fullName: r.full_name,
        rollNumber: r.roll_number,
        phone: r.phone || '',
        authUserId: r.auth_user_id || undefined,
        classId: primary?.class_id || '',
        classCode: primary?.class?.class_code || '',
        department: primary?.class?.department || '',
        slot: primary?.slot || 'Primary Rep',
        createdAt: r.created_at,
      };
    });
  },

  /**
   * Create a new Rep user account in Supabase Auth + public.representatives + class_representatives
   */
  async createRepUser(payload: {
    classId: string;
    slot: RepSlot;
    username: string;
    email: string;
    fullName: string;
    rollNumber: string;
    phone?: string;
    password: string;
  }): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.rpc('admin_create_rep_user', {
      p_class_id: payload.classId,
      p_slot: payload.slot,
      p_username: payload.username.trim().toLowerCase(),
      p_email: payload.email.trim().toLowerCase(),
      p_full_name: payload.fullName.trim(),
      p_roll_number: payload.rollNumber.trim().toUpperCase(),
      p_phone: (payload.phone || '').trim(),
      p_password: payload.password,
    });

    if (error) {
      throw new Error(formatRpcError(error, 'Failed to create Rep user account.'));
    }
  },

  /**
   * Update an existing Rep user account (and optional password reset) in Supabase
   */
  async updateRepUser(
    repId: string,
    payload: {
      classId: string;
      slot: RepSlot;
      username: string;
      email: string;
      fullName: string;
      rollNumber: string;
      phone?: string;
      newPassword?: string;
    }
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.rpc('admin_update_rep_user', {
      p_rep_id: repId,
      p_class_id: payload.classId,
      p_slot: payload.slot,
      p_username: payload.username.trim().toLowerCase(),
      p_email: payload.email.trim().toLowerCase(),
      p_full_name: payload.fullName.trim(),
      p_roll_number: payload.rollNumber.trim().toUpperCase(),
      p_phone: (payload.phone || '').trim(),
      p_new_password: payload.newPassword?.trim() || null,
    });

    if (error) {
      throw new Error(formatRpcError(error, 'Failed to update Rep user account.'));
    }
  },

  /**
   * Delete a Rep user account from Supabase while preserving attendance & student records
   */
  async deleteRepUser(repId: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.rpc('admin_delete_rep_user', {
      p_rep_id: repId,
    });

    if (error) {
      throw new Error(formatRpcError(error, 'Failed to delete Rep user account.'));
    }
  },

  /**
   * Fetches all students marked absent on the specified date (today in IST)
   * directly from attendance_sessions + attendance_entries + students + classes.
   */
  async getTodaysAbsentees(dateStr: string): Promise<AdminAbsenteeRecord[]> {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data: sessions, error } = await supabase
      .from('attendance_sessions')
      .select(`
        id,
        date,
        period_number,
        class:classes (class_code, department),
        entries:attendance_entries (
          status,
          student:students (id, name, register_number)
        )
      `)
      .eq('date', dateStr)
      .order('period_number', { ascending: true });

    if (error) {
      throw new Error(error.message || 'Failed to load today’s absentees.');
    }

    const absenteeMap = new Map<string, AdminAbsenteeRecord>();

    (sessions || []).forEach((sess) => {
      const cls = sess.class as unknown as { class_code?: string; department?: string } | null;
      const deptClass = [cls?.class_code, cls?.department].filter(Boolean).join(' • ');
      const entries =
        (sess.entries as unknown as Array<{
          status: string;
          student: { id: string; name: string; register_number: string } | null;
        }>) || [];

      entries.forEach((entry) => {
        if (entry.status !== 'absent' || !entry.student) return;
        const stu = entry.student;
        const existing = absenteeMap.get(stu.id);
        if (existing) {
          if (!existing.periodsAbsent.includes(sess.period_number)) {
            existing.periodsAbsent.push(sess.period_number);
          }
        } else {
          absenteeMap.set(stu.id, {
            studentId: stu.id,
            studentName: stu.name,
            registerNumber: stu.register_number,
            departmentClass: deptClass,
            attendanceDate: sess.date,
            periodsAbsent: [sess.period_number],
          });
        }
      });
    });

    return Array.from(absenteeMap.values()).sort((a, b) =>
      a.registerNumber.localeCompare(b.registerNumber, undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );
  },

  /**
   * Fetches the latest submitted period's attendance counts and absent student
   * register numbers (never student names) for the specified date.
   */
  async getLatestPeriodAttendance(dateStr: string): Promise<{
    periodNumber: number | null;
    presentCount: number;
    absentCount: number;
    hasSubmission: boolean;
    absentRegisterNumbers: string[];
  }> {
    if (!isSupabaseConfigured || !supabase) {
      return {
        periodNumber: null,
        presentCount: 0,
        absentCount: 0,
        hasSubmission: false,
        absentRegisterNumbers: [],
      };
    }

    const { data, error } = await supabase
      .from('attendance_sessions')
      .select(`
        id,
        period_number,
        present_count,
        absent_count,
        updated_at,
        entries:attendance_entries (
          status,
          student:students (id, register_number)
        )
      `)
      .eq('date', dateStr)
      .order('period_number', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw new Error(error.message || 'Failed to load latest period attendance.');
    }

    if (!data) {
      return {
        periodNumber: null,
        presentCount: 0,
        absentCount: 0,
        hasSubmission: false,
        absentRegisterNumbers: [],
      };
    }

    const entries =
      (data.entries as unknown as Array<{
        status: string;
        student: { id: string; register_number: string } | null;
      }>) || [];

    const presentCount =
      entries.length > 0
        ? entries.filter((e) => e.status === 'present').length
        : data.present_count ?? 0;
    const absentCount =
      entries.length > 0
        ? entries.filter((e) => e.status === 'absent').length
        : data.absent_count ?? 0;

    const absentRegSet = new Set<string>();
    entries.forEach((entry) => {
      if (entry.status === 'absent' && entry.student?.register_number) {
        absentRegSet.add(entry.student.register_number.trim());
      }
    });

    const absentRegisterNumbers = Array.from(absentRegSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );

    return {
      periodNumber: data.period_number,
      presentCount,
      absentCount,
      hasSubmission: true,
      absentRegisterNumbers,
    };
  },

  /**
   * Updates the currently signed-in Admin's password in Supabase Auth
   */
  async changeAdminPassword(newPassword: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      throw new Error(error.message || 'Failed to update admin password.');
    }
  },
};
