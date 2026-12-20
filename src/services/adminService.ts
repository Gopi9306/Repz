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
