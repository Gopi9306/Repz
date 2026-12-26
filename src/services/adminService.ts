import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { RepSlot } from '../types';
import { assertOnlineForServerAction } from '../utils/networkGuard';

export interface AdminClassOption {
  id: string;
  classCode: string;
  department: string;
  semester: string;
  section: string;
  academicYear: string;
  totalStudents: number;
  createdAt: string;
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
  hasPasscode?: boolean;
}

export interface AdminAbsenteeRecord {
  studentId: string;
  studentName: string;
  registerNumber: string;
  departmentClass: string;
  attendanceDate: string;
  periodsAbsent: number[];
}

function isMissingRpcError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42883' ||
    err.code === 'PGRST202' ||
    /could not find the function/i.test(err.message || '')
  );
}

function formatRpcError(err: { code?: string; message?: string } | null, fallback: string): string {
  if (!err) return fallback;
  if (isMissingRpcError(err)) {
    return 'Admin management RPCs are not installed in Supabase yet. Run migration 20261226000000_admin_class_management.sql in Supabase SQL Editor.';
  }
  if (err.code === '23505') {
    if (/slot/i.test(err.message || '')) {
      return 'Multiple reps with the same slot label require running migration 20261226000000_admin_class_management.sql in Supabase SQL Editor.';
    }
    return 'A duplicate value already exists. Please use a unique name, username, or email.';
  }
  if (/already assigned for this class/i.test(err.message || '') || /already assigned to another representative in this class/i.test(err.message || '')) {
    return 'To assign multiple representatives to the same class, run migration 20261226000000_admin_class_management.sql in Supabase SQL Editor.';
  }
  return err.message || fallback;
}

export const adminService = {
  async getClasses(): Promise<AdminClassOption[]> {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data, error } = await supabase
      .from('classes')
      .select('id, class_code, department, semester, section, academic_year, total_students, created_at')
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
      academicYear: c.academic_year || '2026-2027',
      totalStudents: c.total_students ?? 0,
      createdAt: c.created_at || '',
    }));
  },

  /**
   * Create a new class with a customizable name and immutable internal Class ID.
   */
  async createClass(payload: {
    className: string;
    department?: string;
    semester?: string;
    section?: string;
    academicYear?: string;
  }): Promise<string> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }
    assertOnlineForServerAction('create a class');

    const cleanName = payload.className.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      throw new Error('Class name is required.');
    }

    const cleanDept = payload.department?.trim().replace(/\s+/g, ' ') || cleanName;
    const cleanSem = payload.semester?.trim() || 'Semester 1';
    const cleanSec = payload.section?.trim() || 'Section A';
    const cleanYear = payload.academicYear?.trim() || '2026-2027';

    // 1. Prefer atomic SECURITY DEFINER RPC
    const { data: rpcId, error: rpcErr } = await supabase.rpc('admin_create_class', {
      p_class_name: cleanName,
      p_department: cleanDept,
      p_semester: cleanSem,
      p_section: cleanSec,
      p_academic_year: cleanYear,
    });

    if (!rpcErr && rpcId) {
      return rpcId as string;
    }

    if (rpcErr && !isMissingRpcError(rpcErr)) {
      throw new Error(formatRpcError(rpcErr, `Failed to create class "${cleanName}".`));
    }

    // 2. Fallback direct insert (requires admin policy on public.classes)
    const { data: dup } = await supabase
      .from('classes')
      .select('id')
      .ilike('class_code', cleanName)
      .maybeSingle();

    if (dup?.id) {
      throw new Error(`A class named "${cleanName}" already exists.`);
    }

    const slug = cleanName.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 12) || 'CLASS';
    const joinCode = `REPZ-${slug}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const { data: inserted, error: insertError } = await supabase
      .from('classes')
      .insert({
        class_code: cleanName,
        department: cleanDept,
        semester: cleanSem,
        section: cleanSec,
        academic_year: cleanYear,
        class_join_code: joinCode,
        total_students: 0,
      })
      .select('id')
      .single();

    if (insertError || !inserted?.id) {
      throw new Error(formatRpcError(insertError, `Failed to create class "${cleanName}".`));
    }

    return inserted.id;
  },

  /**
   * Renames or updates class metadata without changing its internal Class ID,
   * preserving all linked students, timetable, calendar, attendance, reminders,
   * and representative assignments.
   */
  async renameClass(
    classId: string,
    payload: {
      className: string;
      department?: string;
      semester?: string;
      section?: string;
      academicYear?: string;
    }
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const cleanName = payload.className.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      throw new Error('Class name cannot be empty.');
    }

    const cleanDept = payload.department?.trim().replace(/\s+/g, ' ') || cleanName;
    const cleanSem = payload.semester?.trim() || null;
    const cleanSec = payload.section?.trim() || null;
    const cleanYear = payload.academicYear?.trim() || null;

    const { error: rpcErr } = await supabase.rpc('admin_rename_class', {
      p_class_id: classId,
      p_class_name: cleanName,
      p_department: cleanDept,
      p_semester: cleanSem,
      p_section: cleanSec,
      p_academic_year: cleanYear,
    });

    if (!rpcErr) return;

    if (!isMissingRpcError(rpcErr)) {
      throw new Error(formatRpcError(rpcErr, 'Failed to rename class.'));
    }

    // Fallback direct update
    const { data: dup } = await supabase
      .from('classes')
      .select('id')
      .ilike('class_code', cleanName)
      .neq('id', classId)
      .maybeSingle();

    if (dup?.id) {
      throw new Error(`Another class named "${cleanName}" already exists.`);
    }

    const updateFields: Record<string, string> = {
      class_code: cleanName,
      department: cleanDept,
    };
    if (cleanSem) updateFields.semester = cleanSem;
    if (cleanSec) updateFields.section = cleanSec;
    if (cleanYear) updateFields.academic_year = cleanYear;

    const { error: updateErr } = await supabase
      .from('classes')
      .update(updateFields)
      .eq('id', classId);

    if (updateErr) {
      throw new Error(formatRpcError(updateErr, 'Failed to rename class.'));
    }
  },

  /**
   * Deletes a class by internal Class ID. Linked class records cascade-delete,
   * while representative accounts remain intact and become unassigned.
   */
  async deleteClass(classId: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error: rpcErr } = await supabase.rpc('admin_delete_class', {
      p_class_id: classId,
    });

    if (!rpcErr) return;

    if (!isMissingRpcError(rpcErr)) {
      throw new Error(formatRpcError(rpcErr, 'Failed to delete class.'));
    }

    const { error: delErr } = await supabase
      .from('classes')
      .delete()
      .eq('id', classId);

    if (delErr) {
      throw new Error(formatRpcError(delErr, 'Failed to delete class.'));
    }
  },

  /**
   * Assigns an existing representative account to a class (replaces any prior
   * class assignment so the representative strictly accesses only this class).
   */
  async assignRepToClass(
    classId: string,
    representativeId: string,
    slot: RepSlot = 'Co-Rep'
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error: rpcErr } = await supabase.rpc('admin_assign_rep_to_class', {
      p_class_id: classId,
      p_representative_id: representativeId,
      p_slot: slot,
    });

    if (!rpcErr) return;

    if (!isMissingRpcError(rpcErr)) {
      throw new Error(formatRpcError(rpcErr, 'Failed to assign representative to class.'));
    }

    // Fallback direct junction update
    const { error: delErr } = await supabase
      .from('class_representatives')
      .delete()
      .eq('representative_id', representativeId);

    if (delErr) {
      throw new Error(formatRpcError(delErr, 'Failed to update representative assignment.'));
    }

    const { error: insErr } = await supabase
      .from('class_representatives')
      .insert({
        class_id: classId,
        representative_id: representativeId,
        slot,
      });

    if (insErr) {
      throw new Error(formatRpcError(insErr, 'Failed to assign representative to class.'));
    }
  },

  /**
   * Removes a representative from a class without deleting the class, its records,
   * or the representative account itself.
   */
  async removeRepFromClass(classId: string, representativeId: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error: rpcErr } = await supabase.rpc('admin_remove_rep_from_class', {
      p_class_id: classId,
      p_representative_id: representativeId,
    });

    if (!rpcErr) return;

    if (!isMissingRpcError(rpcErr)) {
      throw new Error(formatRpcError(rpcErr, 'Failed to remove representative from class.'));
    }

    const { error: delErr } = await supabase
      .from('class_representatives')
      .delete()
      .eq('class_id', classId)
      .eq('representative_id', representativeId);

    if (delErr) {
      throw new Error(formatRpcError(delErr, 'Failed to remove representative from class.'));
    }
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

    const passcodeStatusMap = new Map<string, boolean>();
    const { data: statusRows, error: statusErr } = await supabase.rpc(
      'admin_get_rep_passcode_statuses'
    );
    if (!statusErr && Array.isArray(statusRows)) {
      (statusRows as Array<{ rep_id: string; has_passcode: boolean }>).forEach((row) => {
        passcodeStatusMap.set(row.rep_id, Boolean(row.has_passcode));
      });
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
        hasPasscode: passcodeStatusMap.get(r.id) ?? false,
      };
    });
  },

  /**
   * Create a new Rep user account in Supabase Auth + public.representatives + class_representatives
   * along with their salted 4-digit Secret Passcode.
   */
  async createRepUser(payload: {
    classId: string | null;
    slot: RepSlot;
    username: string;
    email: string;
    fullName: string;
    rollNumber: string;
    phone?: string;
    password: string;
    secretPasscode: string;
  }): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.rpc('admin_create_rep_user_with_passcode', {
      p_class_id: payload.classId || null,
      p_slot: payload.slot,
      p_username: payload.username.trim().toLowerCase(),
      p_email: payload.email.trim().toLowerCase(),
      p_full_name: payload.fullName.trim(),
      p_roll_number: payload.rollNumber.trim().toUpperCase(),
      p_phone: (payload.phone || '').trim(),
      p_password: payload.password,
      p_secret_passcode: payload.secretPasscode.trim(),
    });

    if (error) {
      if (isMissingRpcError(error)) {
        throw new Error(
          'Secret passcode RPCs are not installed in Supabase yet. Run migration 20261227000000_secret_passcode_recovery.sql in Supabase SQL Editor.'
        );
      }
      throw new Error(formatRpcError(error, 'Failed to create Rep user account.'));
    }
  },

  /**
   * Admin configures or resets an existing Representative's 4-digit Secret Passcode.
   */
  async setRepSecretPasscode(repId: string, secretPasscode: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase.rpc('admin_set_rep_secret_passcode', {
      p_rep_id: repId,
      p_secret_passcode: secretPasscode.trim(),
    });

    if (error) {
      if (isMissingRpcError(error)) {
        throw new Error(
          'Secret passcode RPCs are not installed in Supabase yet. Run migration 20261227000000_secret_passcode_recovery.sql in Supabase SQL Editor.'
        );
      }
      throw new Error(formatRpcError(error, 'Failed to set representative secret passcode.'));
    }
  },

  /**
   * Update an existing Rep user account (and optional password reset) in Supabase
   */
  async updateRepUser(
    repId: string,
    payload: {
      classId: string | null;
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
      p_class_id: payload.classId || null,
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
    assertOnlineForServerAction('update administrator password');

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      throw new Error('Your session has expired. Please sign in again.');
    }

    let adminCheck = await supabase
      .from('admins')
      .select('id')
      .eq('auth_user_id', user.id)
      .maybeSingle();

    if (!adminCheck.error && !adminCheck.data && user.email) {
      adminCheck = await supabase
        .from('admins')
        .select('id')
        .ilike('email', user.email)
        .maybeSingle();
    }

    if (adminCheck.error || !adminCheck.data) {
      throw new Error('Unauthorized: Administrator privileges required.');
    }

    const { error } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (error) {
      const code = (error as { code?: string }).code;
      if (
        code === 'same_password' ||
        /different from the old password/i.test(error.message)
      ) {
        throw new Error('New password must be different from your current password.');
      }
      throw new Error(error.message || 'Failed to update admin password.');
    }
  },
};
