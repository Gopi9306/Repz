import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CustomColumn, Student } from '../types';
import { assertOnlineForServerAction } from '../utils/networkGuard';
import {
  normalizeHostelOrDayScholar,
  validateStudentEmail,
  validateStudentPhone,
} from '../utils/studentValidation';

const LOCAL_STORAGE_STUDENTS_KEY = 'repz_students_cache_';
const LOCAL_STORAGE_COLS_KEY = 'repz_custom_columns_';

// Legacy default custom columns removed in favor of fixed Student Details schema
export const DEFAULT_CUSTOM_COLUMNS: CustomColumn[] = [];

function isMissingStudentColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = (error.message || '').toLowerCase();
  return (
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    msg.includes('umis') ||
    msg.includes('emis') ||
    msg.includes('hostel_or_day_scholar')
  );
}

function mapStudentRow(
  d: {
    id: string;
    class_id: string;
    register_number: string;
    name: string;
    roll_number?: string | null;
    email?: string | null;
    phone?: string | null;
    umis?: string | null;
    emis?: string | null;
    hostel_or_day_scholar?: string | null;
    extra_data?: Record<string, string | number | boolean | null> | null;
  },
  st?: { attended: number; total: number; streak: ('present' | 'absent')[] }
): Student {
  const extra = (d.extra_data || {}) as Record<string, string | number | boolean | null>;
  const totalClasses = st?.total ?? 0;
  const classesAttended = st?.attended ?? 0;
  const attendancePercentage =
    totalClasses > 0 ? Math.round((classesAttended / totalClasses) * 100) : 0;

  const umisVal =
    (d.umis ?? '').toString().trim() || String(extra.umis ?? '').trim();
  const emisVal =
    (d.emis ?? '').toString().trim() || String(extra.emis ?? '').trim();
  const residenceRaw =
    (d.hostel_or_day_scholar ?? '').toString().trim() ||
    String(
      extra.hostel_or_day_scholar ??
        extra.hostel_day_scholar ??
        extra.residence ??
        ''
    ).trim();

  return {
    id: d.id,
    classId: d.class_id,
    registerNumber: d.register_number,
    name: d.name,
    rollNumber: (d.roll_number || '').trim(),
    email: (d.email || '').trim(),
    phone: (d.phone || '').trim(),
    umis: umisVal,
    emis: emisVal,
    hostelOrDayScholar: normalizeHostelOrDayScholar(residenceRaw),
    attendancePercentage,
    classesAttended,
    totalClasses,
    recentStreak: st?.streak ?? [],
    extraData: extra,
  };
}

export const studentService = {
  /**
   * Preserved for backward query compatibility; returns empty list since Student Details uses a fixed schema.
   */
  async getCustomColumns(classId: string): Promise<CustomColumn[]> {
    localStorage.removeItem(LOCAL_STORAGE_COLS_KEY + classId);
    return [];
  },

  async addCustomColumn(_classId: string, col: Omit<CustomColumn, 'id'>): Promise<CustomColumn> {
    return {
      id: `col-${Date.now()}`,
      ...col,
    };
  },

  async deleteCustomColumn(classId: string, columnKey: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      await supabase
        .from('class_custom_columns')
        .delete()
        .eq('class_id', classId)
        .eq('key', columnKey);
    }
  },

  /**
   * Lightweight HEAD count query for Dashboard summary (avoids transferring full student rows or attendance entries).
   */
  async getStudentCount(classId: string): Promise<number> {
    if (isSupabaseConfigured && supabase) {
      const { count, error } = await supabase
        .from('students')
        .select('id', { count: 'exact', head: true })
        .eq('class_id', classId);

      if (error) {
        throw new Error(error.message || 'Unable to load student count.');
      }
      return count ?? 0;
    }

    const saved = localStorage.getItem(LOCAL_STORAGE_STUDENTS_KEY + classId);
    if (saved) {
      try {
        const parsed: Student[] = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed.length : 0;
      } catch {
        // ignore
      }
    }
    return 0;
  },

  /**
   * Lightweight fetch returning only student IDs and register numbers for fast Attendance Grid rendering.
   */
  async getStudentRegisterList(
    classId: string
  ): Promise<Array<{ id: string; registerNumber: string }>> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('students')
        .select('id, register_number')
        .eq('class_id', classId)
        .order('register_number', { ascending: true });

      if (error) {
        throw new Error(error.message || 'Unable to load student register numbers.');
      }

      return (data || []).map((d) => ({
        id: d.id,
        registerNumber: d.register_number,
      }));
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
      const [primaryQuery, entriesQuery] = await Promise.all([
        supabase
          .from('students')
          .select(
            'id, class_id, register_number, name, roll_number, email, phone, umis, emis, hostel_or_day_scholar, extra_data'
          )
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

      let studentRows = primaryQuery.data as Array<Parameters<typeof mapStudentRow>[0]> | null;
      let queryError = primaryQuery.error;

      if (queryError && isMissingStudentColumnError(queryError)) {
        const fallbackQuery = await supabase
          .from('students')
          .select('id, class_id, register_number, name, roll_number, email, phone, extra_data')
          .eq('class_id', classId)
          .order('register_number', { ascending: true });
        studentRows = fallbackQuery.data as Array<Parameters<typeof mapStudentRow>[0]> | null;
        queryError = fallbackQuery.error;
      }

      if (queryError) {
        throw new Error(queryError.message || 'Unable to load students from database.');
      }

      const statsMap = new Map<
        string,
        { attended: number; total: number; streak: ('present' | 'absent')[] }
      >();

      if (!entriesQuery.error && entriesQuery.data) {
        for (const sess of entriesQuery.data) {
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

      return (studentRows || []).map((d) => mapStudentRow(d, statsMap.get(d.id)));
    }

    const saved = localStorage.getItem(LOCAL_STORAGE_STUDENTS_KEY + classId);
    if (saved) {
      try {
        const parsed: Student[] = JSON.parse(saved);
        if (parsed.some((s) => s.id?.startsWith('stu-0') || s.registerNumber?.startsWith('REG240'))) {
          localStorage.removeItem(LOCAL_STORAGE_STUDENTS_KEY + classId);
        } else {
          return parsed.map((s) => ({
            ...s,
            umis: s.umis ?? String(s.extraData?.umis ?? '').trim(),
            emis: s.emis ?? String(s.extraData?.emis ?? '').trim(),
            hostelOrDayScholar: normalizeHostelOrDayScholar(
              s.hostelOrDayScholar ??
                String(
                  s.extraData?.hostel_or_day_scholar ??
                    s.extraData?.hostel_day_scholar ??
                    s.extraData?.residence ??
                    ''
                )
            ),
          }));
        }
      } catch {
        // ignore
      }
    }

    return [];
  },

  /**
   * Add a single student with duplicate register number, email, and phone checks
   */
  async addStudent(classId: string, studentData: Omit<Student, 'id'>): Promise<Student> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('add a student');
    }
    const existing = await this.getStudents(classId);
    const normalizedRegNo = studentData.registerNumber.trim().toUpperCase();
    const normalizedName = studentData.name.trim();
    const email = (studentData.email || '').trim();
    const phone = (studentData.phone || '').trim();
    const umis = (studentData.umis || '').trim();
    const emis = (studentData.emis || '').trim();
    const hostelOrDayScholar = normalizeHostelOrDayScholar(studentData.hostelOrDayScholar);

    if (!normalizedRegNo || !normalizedName) {
      throw new Error('Register Number and Student Name are required.');
    }

    const emailErr = validateStudentEmail(email);
    if (emailErr) throw new Error(emailErr);

    const phoneErr = validateStudentPhone(phone);
    if (phoneErr) throw new Error(phoneErr);

    const duplicate = existing.find(
      (s) => s.registerNumber.trim().toUpperCase() === normalizedRegNo
    );
    if (duplicate) {
      throw new Error(
        `Duplicate Register Number: A student named "${duplicate.name}" already has register number "${duplicate.registerNumber}".`
      );
    }

    const mergedExtraData: Record<string, string | number | boolean | null> = {
      ...(studentData.extraData || {}),
      umis,
      emis,
      hostel_or_day_scholar: hostelOrDayScholar,
    };

    const newStudent: Student = {
      id: `stu-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      classId,
      registerNumber: normalizedRegNo,
      name: normalizedName,
      rollNumber: studentData.rollNumber?.trim().toUpperCase() || '',
      email,
      phone,
      umis,
      emis,
      hostelOrDayScholar,
      attendancePercentage: studentData.attendancePercentage ?? 0,
      classesAttended: studentData.classesAttended ?? 0,
      totalClasses: studentData.totalClasses ?? 0,
      recentStreak: studentData.recentStreak ?? [],
      extraData: mergedExtraData,
    };

    if (isSupabaseConfigured && supabase) {
      let { data, error } = await supabase
        .from('students')
        .insert({
          class_id: classId,
          register_number: normalizedRegNo,
          name: normalizedName,
          roll_number: newStudent.rollNumber || '',
          email,
          phone,
          umis,
          emis,
          hostel_or_day_scholar: hostelOrDayScholar,
          extra_data: mergedExtraData,
        })
        .select()
        .single();

      if (error && isMissingStudentColumnError(error)) {
        const fallbackRes = await supabase
          .from('students')
          .insert({
            class_id: classId,
            register_number: normalizedRegNo,
            name: normalizedName,
            roll_number: newStudent.rollNumber || '',
            email,
            phone,
            extra_data: mergedExtraData,
          })
          .select()
          .single();
        data = fallbackRes.data;
        error = fallbackRes.error;
      }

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

    if (!isSupabaseConfigured) {
      const updated = [newStudent, ...existing];
      localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(updated));
    }
    return newStudent;
  },

  /**
   * Update student information in Supabase
   */
  async updateStudent(classId: string, studentId: string, updates: Partial<Student>): Promise<Student> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('update student details');
    }
    const existing = await this.getStudents(classId);
    const target = existing.find((s) => s.id === studentId);
    if (!target) {
      throw new Error('Student record not found.');
    }

    const nextReg =
      updates.registerNumber !== undefined
        ? updates.registerNumber.trim().toUpperCase()
        : target.registerNumber;
    const nextName = updates.name !== undefined ? updates.name.trim() : target.name;
    const nextRoll =
      updates.rollNumber !== undefined
        ? updates.rollNumber.trim().toUpperCase()
        : target.rollNumber || '';
    const nextEmail =
      updates.email !== undefined ? updates.email.trim() : target.email || '';
    const nextPhone =
      updates.phone !== undefined ? updates.phone.trim() : target.phone || '';
    const nextUmis = updates.umis !== undefined ? updates.umis.trim() : target.umis || '';
    const nextEmis = updates.emis !== undefined ? updates.emis.trim() : target.emis || '';
    const nextHostelOrDayScholar =
      updates.hostelOrDayScholar !== undefined
        ? normalizeHostelOrDayScholar(updates.hostelOrDayScholar)
        : target.hostelOrDayScholar || '';

    if (!nextReg || !nextName) {
      throw new Error('Register Number and Student Name cannot be empty.');
    }

    const emailErr = validateStudentEmail(nextEmail);
    if (emailErr) throw new Error(emailErr);

    const phoneErr = validateStudentPhone(nextPhone);
    if (phoneErr) throw new Error(phoneErr);

    const conflict = existing.find(
      (s) => s.id !== studentId && s.registerNumber.trim().toUpperCase() === nextReg
    );
    if (conflict) {
      throw new Error(
        `Duplicate Register Number: "${nextReg}" is already assigned to ${conflict.name}.`
      );
    }

    const mergedExtraData: Record<string, string | number | boolean | null> = {
      ...(target.extraData || {}),
      ...(updates.extraData || {}),
      umis: nextUmis,
      emis: nextEmis,
      hostel_or_day_scholar: nextHostelOrDayScholar,
    };

    const updatedStudent: Student = {
      ...target,
      ...updates,
      registerNumber: nextReg,
      name: nextName,
      rollNumber: nextRoll,
      email: nextEmail,
      phone: nextPhone,
      umis: nextUmis,
      emis: nextEmis,
      hostelOrDayScholar: nextHostelOrDayScholar,
      extraData: mergedExtraData,
    };

    if (isSupabaseConfigured && supabase) {
      let { error } = await supabase
        .from('students')
        .update({
          register_number: updatedStudent.registerNumber,
          name: updatedStudent.name,
          roll_number: updatedStudent.rollNumber || '',
          email: updatedStudent.email || '',
          phone: updatedStudent.phone || '',
          umis: updatedStudent.umis || '',
          emis: updatedStudent.emis || '',
          hostel_or_day_scholar: updatedStudent.hostelOrDayScholar || '',
          extra_data: updatedStudent.extraData,
          updated_at: new Date().toISOString(),
        })
        .eq('id', studentId);

      if (error && isMissingStudentColumnError(error)) {
        const fallbackRes = await supabase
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
        error = fallbackRes.error;
      }

      if (error) {
        if (error.code === '23505') {
          throw new Error(`Register number "${nextReg}" is already assigned in this class.`);
        }
        throw new Error(error.message || 'Failed to update student in database.');
      }
    }

    if (!isSupabaseConfigured) {
      const updatedList = existing.map((s) => (s.id === studentId ? updatedStudent : s));
      localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(updatedList));
    }
    return updatedStudent;
  },

  /**
   * Delete student record from Supabase
   */
  async deleteStudent(classId: string, studentId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('delete a student');
      const { error } = await supabase
        .from('students')
        .delete()
        .eq('id', studentId);

      if (error) {
        throw new Error(error.message || 'Failed to delete student from database.');
      }
      return;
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
      umis?: string;
      emis?: string;
      hostelOrDayScholar?: string;
      extraData?: Record<string, string | number | boolean | null>;
    }>,
    uploadMeta?: { fileName?: string }
  ): Promise<{ added: number; skipped: number; errors: string[]; batchId?: string }> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('import students');
    }
    const existing = await this.getStudents(classId);
    const existingRegNos = new Set(existing.map((s) => s.registerNumber.trim().toUpperCase()));

    const batchId = `import-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
    const importFileName = (uploadMeta?.fileName || '').trim() || 'Uploaded Excel';
    const importedAt = new Date().toISOString();

    const newlyAdded: Student[] = [];
    const errors: string[] = [];
    let skipped = 0;

    for (const item of importedList) {
      const reg = (item.registerNumber || '').trim().toUpperCase();
      const name = (item.name || '').trim();
      const email = (item.email || '').trim();
      const phone = (item.phone || '').trim();
      const umis = (item.umis || '').trim();
      const emis = (item.emis || '').trim();
      const hostelOrDayScholar = normalizeHostelOrDayScholar(item.hostelOrDayScholar);

      if (!reg || !name) {
        errors.push('Row skipped: Missing Register Number or Name.');
        skipped++;
        continue;
      }

      const emailErr = validateStudentEmail(email);
      if (emailErr) {
        errors.push(`Row "${reg}": ${emailErr}`);
        skipped++;
        continue;
      }

      const phoneErr = validateStudentPhone(phone);
      if (phoneErr) {
        errors.push(`Row "${reg}": ${phoneErr}`);
        skipped++;
        continue;
      }

      if (existingRegNos.has(reg)) {
        errors.push(`Duplicate Register No: "${reg}" already exists. Skipped.`);
        skipped++;
        continue;
      }

      existingRegNos.add(reg);
      const extraData: Record<string, string | number | boolean | null> = {
        ...(item.extraData || {}),
        umis,
        emis,
        hostel_or_day_scholar: hostelOrDayScholar,
        import_batch_id: batchId,
        import_file_name: importFileName,
        imported_at: importedAt,
        import_source: 'excel_upload',
      };

      const studentObj: Student = {
        id: `stu-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        classId,
        registerNumber: reg,
        name,
        rollNumber: item.rollNumber?.trim().toUpperCase() || '',
        email,
        phone,
        umis,
        emis,
        hostelOrDayScholar,
        attendancePercentage: 0,
        classesAttended: 0,
        totalClasses: 0,
        recentStreak: [],
        extraData,
      };
      newlyAdded.push(studentObj);
    }

    if (newlyAdded.length > 0) {
      if (isSupabaseConfigured && supabase) {
        const fullPayload = newlyAdded.map((s) => ({
          class_id: classId,
          register_number: s.registerNumber,
          name: s.name,
          roll_number: s.rollNumber || '',
          email: s.email || '',
          phone: s.phone || '',
          umis: s.umis || '',
          emis: s.emis || '',
          hostel_or_day_scholar: s.hostelOrDayScholar || '',
          extra_data: s.extraData || {},
        }));

        let { data: insertedData, error } = await supabase
          .from('students')
          .insert(fullPayload)
          .select();

        if (error && isMissingStudentColumnError(error)) {
          const fallbackPayload = newlyAdded.map((s) => ({
            class_id: classId,
            register_number: s.registerNumber,
            name: s.name,
            roll_number: s.rollNumber || '',
            email: s.email || '',
            phone: s.phone || '',
            extra_data: s.extraData || {},
          }));
          const fallbackRes = await supabase
            .from('students')
            .insert(fallbackPayload)
            .select();
          insertedData = fallbackRes.data;
          error = fallbackRes.error;
        }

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

        // Best-effort record in student_import_batches (if migration has been applied)
        try {
          await supabase.from('student_import_batches').insert({
            class_id: classId,
            batch_id: batchId,
            file_name: importFileName,
            imported_count: newlyAdded.length,
            is_legacy: false,
            created_at: importedAt,
          });
        } catch {
          // Safe fallback: extra_data already persists batch identity on every imported student row
        }
      }

      if (!isSupabaseConfigured) {
        const finalList = [...newlyAdded, ...existing];
        localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(finalList));
      }
    }

    return {
      added: newlyAdded.length,
      skipped,
      errors,
      batchId: newlyAdded.length > 0 ? batchId : undefined,
    };
  },

  /**
   * Explicitly designates selected pre-tracking (untagged) students as a Legacy Excel Import batch.
   * Preserves all existing student columns and extra_data fields. Never touches unselected rows.
   */
  async tagLegacyImportBatch(
    classId: string,
    studentIds: string[],
    fileName = 'Legacy Excel Import'
  ): Promise<{ batchId: string; fileName: string; taggedCount: number; taggedAt: string }> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('tag imported student records');
    }
    const cleanIds = Array.from(new Set(studentIds.map((id) => id.trim()).filter(Boolean)));
    if (cleanIds.length === 0) {
      throw new Error('Please select at least one student record to designate as imported.');
    }

    const cleanFileName = fileName.trim() || 'Legacy Excel Import';
    const taggedAt = new Date().toISOString();
    const fallbackBatchId = `legacy-import-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    if (isSupabaseConfigured && supabase) {
      // Prefer atomic PostgreSQL RPC when migration 20261224000004 is applied
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'tag_legacy_student_import_batch',
        {
          p_class_id: classId,
          p_student_ids: cleanIds,
          p_file_name: cleanFileName,
        }
      );

      if (!rpcError && rpcData) {
        const result = rpcData as {
          batchId: string;
          fileName: string;
          taggedCount: number;
          taggedAt: string;
        };
        await this.getStudents(classId);
        return result;
      }

      const rpcMissing =
        rpcError?.code === 'PGRST202' ||
        /could not find the function/i.test(rpcError?.message || '');

      if (rpcError && !rpcMissing) {
        throw new Error(rpcError.message || 'Failed to tag legacy imported student batch.');
      }

      // Safe client-side fallback using existing extra_data JSONB (no migration required)
      const existing = await this.getStudents(classId);
      const idSet = new Set(cleanIds);
      const targets = existing.filter(
        (s) => idSet.has(s.id) && !String(s.extraData?.import_batch_id || '').trim()
      );

      if (targets.length === 0) {
        return {
          batchId: fallbackBatchId,
          fileName: cleanFileName,
          taggedCount: 0,
          taggedAt,
        };
      }

      // Update in small parallel chunks so 60+ rows complete swiftly and safely
      const client = supabase;
      const CHUNK_SIZE = 10;
      let taggedCount = 0;
      for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
        const chunk = targets.slice(i, i + CHUNK_SIZE);
        const results = await Promise.all(
          chunk.map(async (s) => {
            const nextExtra = {
              ...(s.extraData || {}),
              import_batch_id: fallbackBatchId,
              import_file_name: cleanFileName,
              imported_at: taggedAt,
              import_source: 'legacy_excel',
            };
            const { error } = await client
              .from('students')
              .update({
                extra_data: nextExtra,
                updated_at: taggedAt,
              })
              .eq('class_id', classId)
              .eq('id', s.id);

            if (error) {
              throw new Error(error.message || `Failed to tag student ${s.registerNumber}.`);
            }
            return s.id;
          })
        );
        taggedCount += results.length;
      }

      return {
        batchId: fallbackBatchId,
        fileName: cleanFileName,
        taggedCount,
        taggedAt,
      };
    }

    // Local / offline preview fallback
    const existing = await this.getStudents(classId);
    const idSet = new Set(cleanIds);
    let taggedCount = 0;
    const updatedList = existing.map((s) => {
      if (idSet.has(s.id) && !String(s.extraData?.import_batch_id || '').trim()) {
        taggedCount += 1;
        return {
          ...s,
          extraData: {
            ...(s.extraData || {}),
            import_batch_id: fallbackBatchId,
            import_file_name: cleanFileName,
            imported_at: taggedAt,
            import_source: 'legacy_excel',
          },
        };
      }
      return s;
    });
    localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(updatedList));

    return {
      batchId: fallbackBatchId,
      fileName: cleanFileName,
      taggedCount,
      taggedAt,
    };
  },

  /**
   * Deletes ONLY students imported via the specified Excel upload batchId.
   * Uses the atomic PostgreSQL RPC transaction when available; falls back safely
   * to verifying attendance_entries before deleting unreferenced batch rows.
   */
  async deleteImportBatch(
    classId: string,
    batchId: string
  ): Promise<{ deletedCount: number; skippedWithAttendanceCount: number; totalInBatch: number }> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('delete imported student records');
    }
    const cleanBatchId = batchId.trim();
    if (!cleanBatchId) {
      throw new Error('Invalid upload batch identifier.');
    }

    if (isSupabaseConfigured && supabase) {
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'delete_student_import_batch',
        {
          p_class_id: classId,
          p_batch_id: cleanBatchId,
        }
      );

      if (!rpcError && rpcData) {
        const res = rpcData as {
          deletedCount: number;
          skippedWithAttendanceCount: number;
          totalInBatch: number;
        };
        await this.getStudents(classId);
        return res;
      }

      const rpcMissing =
        rpcError?.code === 'PGRST202' ||
        /could not find the function/i.test(rpcError?.message || '');

      if (rpcError && !rpcMissing) {
        throw new Error(rpcError.message || 'Failed to delete uploaded student records.');
      }
    }

    const existing = await this.getStudents(classId);
    const batchStudents = existing.filter(
      (s) => String(s.extraData?.import_batch_id || '').trim() === cleanBatchId
    );

    if (batchStudents.length === 0) {
      return { deletedCount: 0, skippedWithAttendanceCount: 0, totalInBatch: 0 };
    }

    const batchStudentIds = batchStudents.map((s) => s.id);
    const protectedIds = new Set<string>();

    if (isSupabaseConfigured && supabase) {
      // Strictly check attendance_entries before deleting to prevent ON DELETE CASCADE data loss
      const { data: attendanceRows, error: attErr } = await supabase
        .from('attendance_entries')
        .select('student_id')
        .in('student_id', batchStudentIds);

      if (attErr) {
        throw new Error(
          attErr.message || 'Could not verify attendance records before deleting uploaded students.'
        );
      }

      for (const row of attendanceRows || []) {
        if (row.student_id) {
          protectedIds.add(row.student_id);
        }
      }
    } else {
      for (const s of batchStudents) {
        if ((s.totalClasses || 0) > 0) {
          protectedIds.add(s.id);
        }
      }
    }

    const deletableIds = batchStudentIds.filter((id) => !protectedIds.has(id));

    if (deletableIds.length > 0 && isSupabaseConfigured && supabase) {
      const { error: deleteErr } = await supabase
        .from('students')
        .delete()
        .eq('class_id', classId)
        .in('id', deletableIds);

      if (deleteErr) {
        throw new Error(deleteErr.message || 'Failed to delete uploaded student records.');
      }
    }

    if (deletableIds.length > 0) {
      const deletableSet = new Set(deletableIds);
      const remaining = existing.filter((s) => !deletableSet.has(s.id));
      localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(remaining));
    }

    return {
      deletedCount: deletableIds.length,
      skippedWithAttendanceCount: protectedIds.size,
      totalInBatch: batchStudents.length,
    };
  },

  /**
   * Deletes ALL students imported through Excel/CSV uploads (those with import_batch_id).
   * Never deletes manually added students, and skips students with existing attendance records.
   */
  async deleteAllImportedStudents(
    classId: string
  ): Promise<{ deletedCount: number; skippedWithAttendanceCount: number; totalImported: number }> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('delete imported student records');
    }
    const existing = await this.getStudents(classId);
    const importedStudents = existing.filter((s) =>
      Boolean(String(s.extraData?.import_batch_id || '').trim())
    );

    if (importedStudents.length === 0) {
      return { deletedCount: 0, skippedWithAttendanceCount: 0, totalImported: 0 };
    }

    const importedIds = importedStudents.map((s) => s.id);
    const protectedIds = new Set<string>();

    if (isSupabaseConfigured && supabase) {
      const { data: attendanceRows, error: attErr } = await supabase
        .from('attendance_entries')
        .select('student_id')
        .in('student_id', importedIds);

      if (attErr) {
        throw new Error(
          attErr.message || 'Could not verify attendance records before deleting imported students.'
        );
      }

      for (const row of attendanceRows || []) {
        if (row.student_id) {
          protectedIds.add(row.student_id);
        }
      }
    } else {
      for (const s of importedStudents) {
        if ((s.totalClasses || 0) > 0) {
          protectedIds.add(s.id);
        }
      }
    }

    const deletableIds = importedIds.filter((id) => !protectedIds.has(id));

    if (deletableIds.length > 0 && isSupabaseConfigured && supabase) {
      const { error: deleteErr } = await supabase
        .from('students')
        .delete()
        .eq('class_id', classId)
        .in('id', deletableIds);

      if (deleteErr) {
        throw new Error(deleteErr.message || 'Failed to delete imported student records.');
      }
    }

    if (deletableIds.length > 0) {
      const deletableSet = new Set(deletableIds);
      const remaining = existing.filter((s) => !deletableSet.has(s.id));
      localStorage.setItem(LOCAL_STORAGE_STUDENTS_KEY + classId, JSON.stringify(remaining));
    }

    return {
      deletedCount: deletableIds.length,
      skippedWithAttendanceCount: protectedIds.size,
      totalImported: importedStudents.length,
    };
  },
};
