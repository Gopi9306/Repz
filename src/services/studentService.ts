import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CustomColumn, Student } from '../types';

const LOCAL_STORAGE_STUDENTS_KEY = 'repz_students_cache_';
const LOCAL_STORAGE_COLS_KEY = 'repz_custom_columns_';

// Initial default custom columns
export const DEFAULT_CUSTOM_COLUMNS: CustomColumn[] = [
  { id: 'col-1', name: 'Lab Batch', key: 'lab_batch', dataType: 'text' },
  { id: 'col-2', name: 'Elective Track', key: 'elective_track', dataType: 'text' },
  { id: 'col-3', name: 'Residence', key: 'residence', dataType: 'text' },
];

export const studentService = {
  /**
   * Fetch custom columns for a class from Supabase
   */
  async getCustomColumns(classId: string): Promise<CustomColumn[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('class_custom_columns')
          .select('*')
          .eq('class_id', classId)
          .order('created_at', { ascending: true });

        if (!error && data) {
          if (data.length > 0) {
            const mapped = data.map((d) => ({
              id: d.id,
              name: d.name,
              key: d.key,
              dataType: d.data_type as CustomColumn['dataType'],
              options: d.options || [],
            }));
            localStorage.setItem(LOCAL_STORAGE_COLS_KEY + classId, JSON.stringify(mapped));
            return mapped;
          } else {
            // First time setup for class: seed default custom columns in Supabase
            try {
              const toInsert = DEFAULT_CUSTOM_COLUMNS.map((col) => ({
                class_id: classId,
                name: col.name,
                key: col.key,
                data_type: col.dataType,
                options: col.options || [],
              }));
              const { data: insertedCols } = await supabase
                .from('class_custom_columns')
                .insert(toInsert)
                .select();

              if (insertedCols && insertedCols.length > 0) {
                const mapped = insertedCols.map((d) => ({
                  id: d.id,
                  name: d.name,
                  key: d.key,
                  dataType: d.data_type as CustomColumn['dataType'],
                  options: d.options || [],
                }));
                localStorage.setItem(LOCAL_STORAGE_COLS_KEY + classId, JSON.stringify(mapped));
                return mapped;
              }
            } catch (seedErr) {
              console.warn('Could not auto-seed custom columns in Supabase:', seedErr);
            }
          }
        }
      } catch (err) {
        console.warn('Error fetching custom columns from Supabase, checking cache:', err);
      }
    }

    // LocalStorage fallback (only when offline or unconfigured)
    const saved = localStorage.getItem(LOCAL_STORAGE_COLS_KEY + classId);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // ignore
      }
    }

    return DEFAULT_CUSTOM_COLUMNS;
  },

  /**
   * Save a new custom column in Supabase
   */
  async addCustomColumn(classId: string, col: Omit<CustomColumn, 'id'>): Promise<CustomColumn> {
    const newCol: CustomColumn = {
      id: `col-${Date.now()}`,
      ...col,
    };

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('class_custom_columns')
        .insert({
          class_id: classId,
          name: col.name.trim(),
          key: col.key.trim().toLowerCase(),
          data_type: col.dataType,
          options: col.options || [],
        })
        .select()
        .single();

      if (error) {
        throw new Error(error.message || 'Failed to save custom column in database.');
      }

      if (data) {
        newCol.id = data.id;
      }
    }

    const current = await this.getCustomColumns(classId);
    const updated = [...current, newCol];
    localStorage.setItem(LOCAL_STORAGE_COLS_KEY + classId, JSON.stringify(updated));
    return newCol;
  },

  /**
   * Delete custom column from Supabase
   */
  async deleteCustomColumn(classId: string, columnKey: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('class_custom_columns')
        .delete()
        .eq('class_id', classId)
        .eq('key', columnKey);

      if (error) {
        throw new Error(error.message || 'Failed to delete custom column from database.');
      }
    }

    const current = await this.getCustomColumns(classId);
    const updated = current.filter((c) => c.key !== columnKey);
    localStorage.setItem(LOCAL_STORAGE_COLS_KEY + classId, JSON.stringify(updated));
  },

  /**
   * Lightweight fetch returning only student IDs and register numbers for fast Attendance Grid rendering.
   * Avoids joining attendance_entries or transferring unused profile fields.
   */
  async getStudentRegisterList(
    classId: string
  ): Promise<Array<{ id: string; registerNumber: string }>> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('students')
          .select('id, register_number')
          .eq('class_id', classId)
          .order('register_number', { ascending: true });

        if (!error && data !== null) {
          return data.map((d) => ({
            id: d.id,
            registerNumber: d.register_number,
          }));
        }
      } catch (err) {
        console.warn('Error fetching student register list, checking cache:', err);
      }
    }

    const saved = localStorage.getItem(LOCAL_STORAGE_STUDENTS_KEY + classId);
    if (saved) {
      try {
        const parsed: Student[] = JSON.parse(saved);
        return parsed.map((s) => ({ id: s.id, registerNumber: s.registerNumber }));
      } catch {
        // ignore
      }
    }
    return [];
  },

  /**
   * Fetch all students for a class from Supabase PostgreSQL (Permanent Source of Truth)
   */
  async getStudents(classId: string): Promise<Student[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const [{ data, error }, { data: sessionEntries, error: entriesError }] = await Promise.all([
          supabase
            .from('students')
            .select('id, class_id, register_number, name, roll_number, email, phone, extra_data')
            .eq('class_id', classId)
            .order('register_number', { ascending: true }),
          supabase
            .from('attendance_sessions')
            .select(`
              date,
              period_number,
              entries:attendance_entries (student_id, status)
            `)
            .eq('class_id', classId)
            .order('date', { ascending: false })
            .order('period_number', { ascending: false }),
        ]);

        // Aggregate genuine attendance counts and recent 5-session streak per student
        const statsMap = new Map<
          string,
          { attended: number; total: number; streak: ('present' | 'absent')[] }
        >();

        if (!entriesError && sessionEntries) {
          for (const sess of sessionEntries) {
            const entries =
              (sess.entries as Array<{ student_id: string; status: 'present' | 'absent' }>) || [];
            for (const entry of entries) {
              const current = statsMap.get(entry.student_id) || {
                attended: 0,
                total: 0,
                streak: [],
              };
              current.total += 1;
              if (entry.status === 'present') {
                current.attended += 1;
              }
              if (current.streak.length < 5) {
                current.streak.push(entry.status);
              }
              statsMap.set(entry.student_id, current);
            }
          }
        }

        if (!error && data !== null) {
          const mapped = data.map((d) => {
            const st = statsMap.get(d.id);
            const totalClasses = st?.total ?? 0;
            const classesAttended = st?.attended ?? 0;
            const attendancePercentage =
              totalClasses > 0 ? Math.round((classesAttended / totalClasses) * 100) : 0;

            return {
              id: d.id,
              classId: d.class_id,
              registerNumber: d.register_number,
              name: d.name,
              rollNumber: d.roll_number || '',
              email: d.email || '',
              phone: d.phone || '',
              attendancePercentage,
              classesAttended,
              totalClasses,
              recentStreak: st?.streak ?? [],
              extraData: d.extra_data || {},
            };
          });

          // Synchronize local cache with true database records
          localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(mapped));
          return mapped;
        }

        if (error) {
          console.warn('Supabase getStudents query error:', error);
        }
      } catch (err) {
        console.warn('Error fetching students from Supabase, checking local cache:', err);
      }
    }

    // Local cache check for offline/unconfigured environments
    const saved = localStorage.getItem(LOCAL_STORAGE_STUDENTS_KEY + classId);
    if (saved) {
      try {
        const parsed: Student[] = JSON.parse(saved);
        // Purge legacy demo mock students if present in cache
        if (parsed.some((s) => s.id?.startsWith('stu-0') || s.registerNumber?.startsWith('REG240'))) {
          localStorage.removeItem(LOCAL_STORAGE_STUDENTS_KEY + classId);
        } else {
          return parsed;
        }
      } catch {
        // ignore
      }
    }

    return [];
  },

  /**
   * Add a single student with duplicate register number check and Supabase persistence
   */
  async addStudent(classId: string, studentData: Omit<Student, 'id'>): Promise<Student> {
    const existing = await this.getStudents(classId);
    const normalizedRegNo = studentData.registerNumber.trim().toUpperCase();

    // Check duplicate register number locally first
    const duplicate = existing.find(
      (s) => s.registerNumber.trim().toUpperCase() === normalizedRegNo
    );
    if (duplicate) {
      throw new Error(
        `Duplicate Register Number: A student named "${duplicate.name}" already has register number "${duplicate.registerNumber}".`
      );
    }

    const newStudent: Student = {
      id: `stu-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      classId,
      ...studentData,
      registerNumber: normalizedRegNo,
      attendancePercentage: studentData.attendancePercentage ?? 0,
      classesAttended: studentData.classesAttended ?? 0,
      totalClasses: studentData.totalClasses ?? 0,
      recentStreak: studentData.recentStreak ?? [],
      extraData: studentData.extraData || {},
    };

    // Perform database operation and wait for response
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('students')
        .insert({
          class_id: classId,
          register_number: normalizedRegNo,
          name: studentData.name.trim(),
          roll_number: studentData.rollNumber?.trim() || '',
          email: studentData.email?.trim() || '',
          phone: studentData.phone?.trim() || '',
          extra_data: studentData.extraData || {},
        })
        .select()
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error(`Register number "${normalizedRegNo}" is already registered in this class.`);
        }
        throw new Error(error.message || 'Failed to save student record to database.');
      }

      if (data) {
        newStudent.id = data.id;
      }
    }

    // Update local cache only after successful database save
    const updated = [newStudent, ...existing];
    localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(updated));
    return newStudent;
  },

  /**
   * Update student information in Supabase
   */
  async updateStudent(classId: string, studentId: string, updates: Partial<Student>): Promise<Student> {
    const existing = await this.getStudents(classId);
    const target = existing.find((s) => s.id === studentId);
    if (!target) {
      throw new Error('Student record not found.');
    }

    // If register number is changed, ensure no conflict
    if (updates.registerNumber) {
      const normalizedReg = updates.registerNumber.trim().toUpperCase();
      const conflict = existing.find(
        (s) => s.id !== studentId && s.registerNumber.trim().toUpperCase() === normalizedReg
      );
      if (conflict) {
        throw new Error(
          `Duplicate Register Number: "${normalizedReg}" is already assigned to ${conflict.name}.`
        );
      }
    }

    const updatedStudent: Student = {
      ...target,
      ...updates,
      registerNumber: updates.registerNumber ? updates.registerNumber.trim().toUpperCase() : target.registerNumber,
      name: updates.name ? updates.name.trim() : target.name,
      extraData: {
        ...target.extraData,
        ...(updates.extraData || {}),
      },
    };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('students')
        .update({
          register_number: updatedStudent.registerNumber,
          name: updatedStudent.name,
          roll_number: updatedStudent.rollNumber || '',
          email: updatedStudent.email || '',
          phone: updatedStudent.phone || '',
          extra_data: updatedStudent.extraData,
          updated_at: new Date().toISOString(),
        })
        .eq('id', studentId);

      if (error) {
        throw new Error(error.message || 'Failed to update student in database.');
      }
    }

    const updatedList = existing.map((s) => (s.id === studentId ? updatedStudent : s));
    localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(updatedList));
    return updatedStudent;
  },

  /**
   * Delete student record from Supabase
   */
  async deleteStudent(classId: string, studentId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('students')
        .delete()
        .eq('id', studentId);

      if (error) {
        throw new Error(error.message || 'Failed to delete student from database.');
      }
    }

    const existing = await this.getStudents(classId);
    const updated = existing.filter((s) => s.id !== studentId);
    localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(updated));
  },

  /**
   * Bulk import students (from Excel / CSV) into Supabase
   */
  async bulkImportStudents(
    classId: string,
    importedList: Array<{
      registerNumber: string;
      name: string;
      rollNumber?: string;
      email?: string;
      phone?: string;
      extraData?: Record<string, string | number | boolean | null>;
    }>
  ): Promise<{ added: number; skipped: number; errors: string[] }> {
    const existing = await this.getStudents(classId);
    const existingRegNos = new Set(existing.map((s) => s.registerNumber.trim().toUpperCase()));

    const newlyAdded: Student[] = [];
    const errors: string[] = [];
    let skipped = 0;

    for (const item of importedList) {
      const reg = (item.registerNumber || '').trim().toUpperCase();
      const name = (item.name || '').trim();

      if (!reg || !name) {
        errors.push('Row skipped: Missing Register Number or Name.');
        skipped++;
        continue;
      }

      if (existingRegNos.has(reg)) {
        errors.push(`Duplicate Register No: "${reg}" already exists. Skipped.`);
        skipped++;
        continue;
      }

      existingRegNos.add(reg);
      const studentObj: Student = {
        id: `stu-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        classId,
        registerNumber: reg,
        name,
        rollNumber: item.rollNumber?.trim() || '',
        email: item.email?.trim() || '',
        phone: item.phone?.trim() || '',
        attendancePercentage: 0,
        classesAttended: 0,
        totalClasses: 0,
        recentStreak: [],
        extraData: item.extraData || {},
      };
      newlyAdded.push(studentObj);
    }

    if (newlyAdded.length > 0) {
      if (isSupabaseConfigured && supabase) {
        const insertPayload = newlyAdded.map((s) => ({
          class_id: classId,
          register_number: s.registerNumber,
          name: s.name,
          roll_number: s.rollNumber || '',
          email: s.email || '',
          phone: s.phone || '',
          extra_data: s.extraData || {},
        }));

        const { data: insertedData, error } = await supabase
          .from('students')
          .insert(insertPayload)
          .select();

        if (error) {
          throw new Error(error.message || 'Failed to insert student records into database.');
        }

        if (insertedData) {
          insertedData.forEach((row, idx) => {
            if (newlyAdded[idx]) {
              newlyAdded[idx].id = row.id;
            }
          });
        }
      }

      const finalList = [...newlyAdded, ...existing];
      localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(finalList));
    }

    return {
      added: newlyAdded.length,
      skipped,
      errors,
    };
  },
};
