import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface AdminClassOption {
  id: string;
  classCode: string;
  department: string;
  semester: string;
  section: string;
}

export interface AdminStudentRecord {
  id: string;
  classId: string;
  classCode: string;
  department: string;
  registerNumber: string;
  name: string;
  rollNumber: string;
  email: string;
  phone: string;
}

export interface AdminAbsenteeRecord {
  studentId: string;
  studentName: string;
  registerNumber: string;
  departmentClass: string;
  attendanceDate: string;
  periodsAbsent: number[];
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

  async getAllStudents(): Promise<AdminStudentRecord[]> {
    if (!isSupabaseConfigured || !supabase) return [];

    const { data, error } = await supabase
      .from('students')
      .select(`
        id, class_id, register_number, name, roll_number, email, phone,
        class:classes (class_code, department)
      `)
      .order('register_number', { ascending: true });

    if (error) {
      throw new Error(error.message || 'Failed to fetch student records.');
    }

    return (data || []).map((d) => {
      const cls = d.class as unknown as { class_code?: string; department?: string } | null;
      return {
        id: d.id,
        classId: d.class_id,
        classCode: cls?.class_code || '',
        department: cls?.department || '',
        registerNumber: d.register_number,
        name: d.name,
        rollNumber: d.roll_number || '',
        email: d.email || '',
        phone: d.phone || '',
      };
    });
  },

  async createStudent(payload: {
    classId: string;
    registerNumber: string;
    name: string;
    rollNumber?: string;
    email?: string;
    phone?: string;
  }): Promise<AdminStudentRecord> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const normalizedRegNo = payload.registerNumber.trim().toUpperCase();
    const { data: dup } = await supabase
      .from('students')
      .select('id, name')
      .eq('class_id', payload.classId)
      .ilike('register_number', normalizedRegNo)
      .maybeSingle();

    if (dup) {
      throw new Error(`Register Number "${normalizedRegNo}" is already assigned to ${dup.name}.`);
    }

    const { data, error } = await supabase
      .from('students')
      .insert({
        class_id: payload.classId,
        register_number: normalizedRegNo,
        name: payload.name.trim(),
        roll_number: (payload.rollNumber || '').trim().toUpperCase(),
        email: (payload.email || '').trim(),
        phone: (payload.phone || '').trim(),
      })
      .select(`
        id, class_id, register_number, name, roll_number, email, phone,
        class:classes (class_code, department)
      `)
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Failed to add student.');
    }

    const cls = data.class as unknown as { class_code?: string; department?: string } | null;
    return {
      id: data.id,
      classId: data.class_id,
      classCode: cls?.class_code || '',
      department: cls?.department || '',
      registerNumber: data.register_number,
      name: data.name,
      rollNumber: data.roll_number || '',
      email: data.email || '',
      phone: data.phone || '',
    };
  },

  async updateStudent(
    studentId: string,
    payload: {
      classId: string;
      registerNumber: string;
      name: string;
      rollNumber?: string;
      email?: string;
      phone?: string;
    }
  ): Promise<AdminStudentRecord> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const normalizedRegNo = payload.registerNumber.trim().toUpperCase();
    const { data: dup } = await supabase
      .from('students')
      .select('id, name')
      .eq('class_id', payload.classId)
      .ilike('register_number', normalizedRegNo)
      .neq('id', studentId)
      .maybeSingle();

    if (dup) {
      throw new Error(`Register Number "${normalizedRegNo}" is already assigned to ${dup.name}.`);
    }

    const { data, error } = await supabase
      .from('students')
      .update({
        class_id: payload.classId,
        register_number: normalizedRegNo,
        name: payload.name.trim(),
        roll_number: (payload.rollNumber || '').trim().toUpperCase(),
        email: (payload.email || '').trim(),
        phone: (payload.phone || '').trim(),
      })
      .eq('id', studentId)
      .select(`
        id, class_id, register_number, name, roll_number, email, phone,
        class:classes (class_code, department)
      `)
      .single();

    if (error || !data) {
      throw new Error(error?.message || 'Failed to update student.');
    }

    const cls = data.class as unknown as { class_code?: string; department?: string } | null;
    return {
      id: data.id,
      classId: data.class_id,
      classCode: cls?.class_code || '',
      department: cls?.department || '',
      registerNumber: data.register_number,
      name: data.name,
      rollNumber: data.roll_number || '',
      email: data.email || '',
      phone: data.phone || '',
    };
  },

  async deleteStudent(studentId: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { error } = await supabase
      .from('students')
      .delete()
      .eq('id', studentId);

    if (error) {
      throw new Error(error.message || 'Failed to delete student.');
    }
  },

  /**
   * Fetches all students marked absent on the specified date (defaults to today's IST date)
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
};
