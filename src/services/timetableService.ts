import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DayOrder,
  PeriodAllocation,
  PeriodSlot,
  Semester,
  Subject,
} from '../types';
import { assertOnlineForServerAction } from '../utils/networkGuard';
import { storageService } from './storageService';
import type { TimetableImportPreview } from './timetableParserService';

const STORAGE_PREFIX = 'repz_tt_';
const ALLOC_NOTE_PREFIX = '__REPZ_ALLOC__:';

function serializePeriodNotes(allocations?: PeriodAllocation[], plainNotes = ''): string {
  if (allocations && allocations.length > 0) {
    return `${ALLOC_NOTE_PREFIX}${JSON.stringify(allocations)}`;
  }
  return plainNotes;
}

function parsePeriodNotes(rawNotes?: string | null): {
  allocations?: PeriodAllocation[];
  plainNotes: string;
} {
  if (!rawNotes) return { plainNotes: '' };
  if (rawNotes.startsWith(ALLOC_NOTE_PREFIX)) {
    try {
      const parsed = JSON.parse(rawNotes.slice(ALLOC_NOTE_PREFIX.length));
      if (Array.isArray(parsed)) {
        return { allocations: parsed as PeriodAllocation[], plainNotes: '' };
      }
    } catch {
      // ignore malformed json
    }
  }
  return { plainNotes: rawNotes };
}

function formatFacultyFromAllocations(allocations?: PeriodAllocation[]): string {
  if (!allocations || allocations.length === 0) return '';
  const labels = Array.from(
    new Set(
      allocations
        .map((a) => {
          const name = a.facultyFullName || a.facultyInitial || '';
          const tags: string[] = [];
          if (a.batchGroup) tags.push(a.batchGroup);
          if (a.sessionType === 'Elective') tags.push(a.courseAbbreviation || a.courseCode);
          if (!name && tags.length === 0) return '';
          if (!name) return tags.join(' • ');
          return tags.length > 0 ? `${name} (${tags.join(', ')})` : name;
        })
        .filter(Boolean)
    )
  );
  return labels.join(', ');
}

export const TIMETABLE_PERIOD_COUNT = 5;

// Standard 5-period timetable structure (Periods 1–5)
export const DEFAULT_PERIOD_TIMES = [
  { periodNumber: 1, startTime: '8:30 AM', endTime: '9:25 AM' },
  { periodNumber: 2, startTime: '9:25 AM', endTime: '10:20 AM' },
  { periodNumber: 3, startTime: '10:20 AM', endTime: '11:15 AM' },
  { periodNumber: 4, startTime: '11:30 AM', endTime: '12:25 PM' },
  { periodNumber: 5, startTime: '12:25 PM', endTime: '1:00 PM' },
] as const;

export function getDefaultPeriodTiming(periodNumber: number): {
  periodNumber: number;
  startTime: string;
  endTime: string;
  label: string;
} {
  const found =
    DEFAULT_PERIOD_TIMES.find((t) => t.periodNumber === periodNumber) ||
    DEFAULT_PERIOD_TIMES[0];
  return {
    ...found,
    label: `${found.startTime} – ${found.endTime}`,
  };
}

export const timetableService = {
  /**
   * Get all semesters configured for a class from Supabase
   */
  async getSemesters(classId: string): Promise<Semester[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('semesters')
          .select('*')
          .eq('class_id', classId)
          .order('start_date', { ascending: false });

        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            classId: d.class_id,
            name: d.name,
            academicYear: d.academic_year,
            startDate: d.start_date,
            endDate: d.end_date,
            totalPeriodsPerDay: d.total_periods_per_day,
            isActive: d.is_active,
            sourceFileName: d.source_file_name || undefined,
            sourceFileType: d.source_file_type || undefined,
            sourceFileSize: d.source_file_size || undefined,
            sourceFileUrl: d.source_file_url || undefined,
            sourceStoragePath: d.source_storage_path || undefined,
            uploadedAt: d.uploaded_at || d.created_at,
            createdAt: d.created_at,
          }));
          localStorage.setItem(`${STORAGE_PREFIX}semesters_${classId}`, JSON.stringify(mapped));
          return mapped;
        }
      } catch (err) {
        console.warn('Error fetching semesters from Supabase, checking cache:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}semesters_${classId}`);
    if (cached) {
      try {
        const parsed: Semester[] = JSON.parse(cached);
        // Purge legacy demo semesters from cache if any
        if (parsed.some((s) => s.id?.startsWith('sem-') && s.name?.includes('Semester 5 (Autumn 2026)'))) {
          localStorage.removeItem(`${STORAGE_PREFIX}semesters_${classId}`);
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
   * Create a new semester in Supabase with day orders, subjects, and period slots
   */
  async createSemester(
    classId: string,
    data: Omit<Semester, 'id' | 'classId' | 'isActive'>,
    dayOrderCodes: string[] = ['A', 'B', 'C', 'D', 'E', 'F']
  ): Promise<Semester> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('create a semester timetable');
    }
    let semesterId = `sem-${Date.now()}`;
    const newSem: Semester = {
      id: semesterId,
      classId,
      ...data,
      isActive: true,
    };

    if (isSupabaseConfigured && supabase) {
      // 1. Mark existing semesters as inactive
      await supabase
        .from('semesters')
        .update({ is_active: false })
        .eq('class_id', classId);

      // 2. Insert new semester
      const { data: insertedSem, error: semError } = await supabase
        .from('semesters')
        .insert({
          class_id: classId,
          name: newSem.name.trim(),
          academic_year: newSem.academicYear,
          start_date: newSem.startDate,
          end_date: newSem.endDate,
          total_periods_per_day: newSem.totalPeriodsPerDay,
          is_active: true,
        })
        .select()
        .single();

      if (semError) {
        throw new Error(semError.message || 'Failed to create semester in database.');
      }

      if (insertedSem) {
        semesterId = insertedSem.id;
        newSem.id = insertedSem.id;
      }

      // 3. Insert Day Orders in Supabase
      const dayOrderInserts = dayOrderCodes.map((code, index) => ({
        semester_id: semesterId,
        code,
        name: `Day Order ${code}`,
        description: `Configured day order ${code}`,
        sort_order: index,
      }));

      const { data: insertedDos, error: doError } = await supabase
        .from('day_orders')
        .insert(dayOrderInserts)
        .select();

      if (doError) {
        throw new Error(doError.message || 'Failed to create day orders in database.');
      }

      // 4. Initialize unassigned timetable period slots (1..totalPeriodsPerDay) per Day Order
      if (insertedDos && insertedDos.length > 0) {
        const periodCount = Math.min(Math.max(newSem.totalPeriodsPerDay || 5, 1), DEFAULT_PERIOD_TIMES.length);
        const slotInserts = insertedDos.flatMap((dOrder) =>
          DEFAULT_PERIOD_TIMES.slice(0, periodCount).map((t) => ({
            semester_id: semesterId,
            day_order_id: dOrder.id,
            period_number: t.periodNumber,
            start_time: t.startTime,
            end_time: t.endTime,
            subject_id: null,
            room: '',
            notes: '',
          }))
        );

        const { error: slotsError } = await supabase
          .from('timetable_periods')
          .insert(slotInserts);

        if (slotsError) {
          throw new Error(slotsError.message || 'Failed to initialize timetable period slots.');
        }
      }
    }

    const currentSems = await this.getSemesters(classId);
    const updated = [newSem, ...currentSems.filter((s) => s.id !== newSem.id).map((s) => ({ ...s, isActive: false }))];
    localStorage.setItem(`${STORAGE_PREFIX}semesters_${classId}`, JSON.stringify(updated));

    return newSem;
  },

  /**
   * Import or Replace a Semester Timetable from a validated Excel preview.
   * Existing configuration stays active until the replacement is fully created and activated.
   */
  async importExcelTimetable(
    classId: string,
    meta: {
      name: string;
      academicYear: string;
      startDate: string;
      endDate: string;
    },
    preview: TimetableImportPreview,
    rawFile?: File,
    replaceSemesterId?: string
  ): Promise<Semester> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('import timetable');
    }
    if (!preview.isValid) {
      throw new Error(preview.errors[0] || 'Timetable Excel validation failed.');
    }

    const now = new Date().toISOString();
    let uploadedUrl = '';
    let uploadedPath = '';

    if (rawFile) {
      const uploadResult = await storageService.uploadFile(classId, 'timetables', rawFile);
      uploadedUrl = uploadResult.fileUrl;
      uploadedPath = uploadResult.storagePath;
    }

    let semesterId = `sem-${Date.now()}`;
    const newSem: Semester = {
      id: semesterId,
      classId,
      name: meta.name.trim(),
      academicYear: meta.academicYear.trim(),
      startDate: meta.startDate,
      endDate: meta.endDate,
      totalPeriodsPerDay: preview.totalPeriodsPerDay,
      isActive: true,
      sourceFileName: preview.fileName,
      sourceFileType: 'excel',
      sourceFileSize: preview.fileSize,
      sourceFileUrl: uploadedUrl,
      sourceStoragePath: uploadedPath,
      uploadedAt: now,
      createdAt: now,
    };

    if (isSupabaseConfigured && supabase) {
      // 1. Insert new semester as inactive first so existing timetable remains untouched on failure
      const fullInsertPayload = {
        class_id: classId,
        name: newSem.name,
        academic_year: newSem.academicYear,
        start_date: newSem.startDate,
        end_date: newSem.endDate,
        total_periods_per_day: newSem.totalPeriodsPerDay,
        is_active: false,
        source_file_name: preview.fileName,
        source_file_type: 'excel',
        source_file_size: preview.fileSize,
        source_file_url: uploadedUrl,
        source_storage_path: uploadedPath,
        uploaded_at: now,
      };

      let insertedSem: { id: string } | null = null;
      const firstAttempt = await supabase
        .from('semesters')
        .insert(fullInsertPayload)
        .select('id')
        .single();

      if (firstAttempt.error && firstAttempt.error.code === 'PGRST204') {
        // Fallback if optional source_file_* columns are not yet applied on remote DB
        const fallbackAttempt = await supabase
          .from('semesters')
          .insert({
            class_id: classId,
            name: newSem.name,
            academic_year: newSem.academicYear,
            start_date: newSem.startDate,
            end_date: newSem.endDate,
            total_periods_per_day: newSem.totalPeriodsPerDay,
            is_active: false,
          })
          .select('id')
          .single();

        if (fallbackAttempt.error) {
          throw new Error(fallbackAttempt.error.message || 'Failed to create semester timetable.');
        }
        insertedSem = fallbackAttempt.data;
      } else if (firstAttempt.error) {
        throw new Error(firstAttempt.error.message || 'Failed to create semester timetable.');
      } else {
        insertedSem = firstAttempt.data;
      }

      if (insertedSem) {
        semesterId = insertedSem.id;
        newSem.id = insertedSem.id;
      }

      try {
        // 2. Insert Day Orders
        const dayOrderInserts = preview.dayOrderCodes.map((code, index) => ({
          semester_id: semesterId,
          code,
          name: `Day Order ${code}`,
          description: `Imported from ${preview.fileName}`,
          sort_order: index,
        }));

        const { data: insertedDos, error: doError } = await supabase
          .from('day_orders')
          .insert(dayOrderInserts)
          .select();

        if (doError || !insertedDos) {
          throw new Error(doError?.message || 'Failed to save day orders.');
        }

        // 3. Insert Subjects
        const subjectIdByCode = new Map<string, string>();
        if (preview.subjects.length > 0) {
          const subjectInserts = preview.subjects.map((sub) => ({
            semester_id: semesterId,
            code: sub.code,
            name: sub.name,
            color: sub.color,
            session_type: sub.sessionType,
            faculty_name: sub.facultyName || '',
          }));

          const { data: insertedSubs, error: subError } = await supabase
            .from('subjects')
            .insert(subjectInserts)
            .select();

          if (subError) {
            throw new Error(subError.message || 'Failed to save timetable subjects.');
          }

          (insertedSubs || []).forEach((s) => {
            subjectIdByCode.set(s.code.toUpperCase(), s.id);
          });
        }

        // 4. Insert all configured Timetable Period Slots (filling unassigned slots too)
        const periodCount = Math.min(Math.max(preview.totalPeriodsPerDay || 5, 1), DEFAULT_PERIOD_TIMES.length);
        const slotInserts = insertedDos.flatMap((dOrder) =>
          DEFAULT_PERIOD_TIMES.slice(0, periodCount).map((t) => {
            const matched = preview.slots.find(
              (s) => s.dayOrderCode === dOrder.code && s.periodNumber === t.periodNumber
            );
            return {
              semester_id: semesterId,
              day_order_id: dOrder.id,
              period_number: t.periodNumber,
              start_time: matched?.startTime || t.startTime,
              end_time: matched?.endTime || t.endTime,
              subject_id: matched
                ? (subjectIdByCode.get((matched.primaryCourseCode || matched.subjectCode).toUpperCase()) || null)
                : null,
              room: matched?.room || 'LH-302',
              notes: serializePeriodNotes(matched?.allocations),
            };
          })
        );

        const { error: slotsError } = await supabase
          .from('timetable_periods')
          .insert(slotInserts);

        if (slotsError) {
          throw new Error(slotsError.message || 'Failed to save timetable period slots.');
        }

        // 5. Activate the newly created timetable only after all rows succeed
        await supabase
          .from('semesters')
          .update({ is_active: false })
          .eq('class_id', classId)
          .neq('id', semesterId);

        const { error: activateErr } = await supabase
          .from('semesters')
          .update({ is_active: true })
          .eq('id', semesterId);

        if (activateErr) {
          throw new Error(activateErr.message || 'Failed to activate replacement timetable.');
        }
      } catch (err) {
        // Rollback partial new semester so existing active configuration remains intact
        await supabase.from('semesters').delete().eq('id', semesterId);
        if (uploadedPath) {
          await storageService.deleteFile(uploadedPath);
        }
        throw err;
      }

      // 6. If replacing an older semester, delete the old semester & its file only AFTER activation
      if (replaceSemesterId && replaceSemesterId !== semesterId) {
        await this.deleteSemester(classId, replaceSemesterId);
      }
    } else {
      // Offline preview storage update
      const doObjs: DayOrder[] = preview.dayOrderCodes.map((code, idx) => ({
        id: `do-${semesterId}-${code}`,
        semesterId,
        code,
        name: `Day Order ${code}`,
        sortOrder: idx,
      }));
      const subObjs: Subject[] = preview.subjects.map((sub, idx) => ({
        id: `sub-${semesterId}-${idx}`,
        semesterId,
        ...sub,
      }));
      const subByCode = new Map(subObjs.map((s) => [s.code.toUpperCase(), s]));
      const slotObjs: PeriodSlot[] = doObjs.flatMap((dOrder) =>
        DEFAULT_PERIOD_TIMES.slice(0, preview.totalPeriodsPerDay).map((t) => {
          const matched = preview.slots.find(
            (s) => s.dayOrderCode === dOrder.code && s.periodNumber === t.periodNumber
          );
          const sub = matched
            ? subByCode.get((matched.primaryCourseCode || matched.subjectCode).toUpperCase())
            : undefined;
          return {
            id: `slot-${dOrder.id}-${t.periodNumber}`,
            semesterId,
            dayOrderId: dOrder.id,
            periodNumber: t.periodNumber,
            startTime: matched?.startTime || t.startTime,
            endTime: matched?.endTime || t.endTime,
            subjectId: sub?.id,
            subjectCode: matched?.subjectCode || sub?.code,
            subjectName: matched?.subjectName || sub?.name,
            sessionType: matched?.sessionType || sub?.sessionType,
            facultyName: matched?.facultyName || sub?.facultyName,
            allocations: matched?.allocations,
            room: matched?.room || 'LH-302',
            notes: serializePeriodNotes(matched?.allocations),
          };
        })
      );

      localStorage.setItem(`${STORAGE_PREFIX}day_orders_${semesterId}`, JSON.stringify(doObjs));
      localStorage.setItem(`${STORAGE_PREFIX}subjects_${semesterId}`, JSON.stringify(subObjs));
      localStorage.setItem(`${STORAGE_PREFIX}period_slots_${semesterId}`, JSON.stringify(slotObjs));

      if (replaceSemesterId && replaceSemesterId !== semesterId) {
        await this.deleteSemester(classId, replaceSemesterId);
      }
    }

    const currentSems = await this.getSemesters(classId);
    const merged = [
      newSem,
      ...currentSems
        .filter((s) => s.id !== newSem.id && s.id !== replaceSemesterId)
        .map((s) => ({ ...s, isActive: false })),
    ];
    localStorage.setItem(`${STORAGE_PREFIX}semesters_${classId}`, JSON.stringify(merged));
    return newSem;
  },

  /**
   * Manually delete ONLY the selected Semester Timetable and its associated uploaded file.
   * Never deletes students, attendance history, representative accounts, or reminders.
   */
  async deleteSemester(classId: string, semesterId: string): Promise<void> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('delete timetable');
    }
    const currentSems = await this.getSemesters(classId);
    const target = currentSems.find((s) => s.id === semesterId);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('semesters')
        .delete()
        .eq('id', semesterId)
        .eq('class_id', classId);

      if (error) {
        throw new Error(error.message || 'Failed to delete semester timetable.');
      }

      if (target?.sourceStoragePath || target?.sourceFileUrl) {
        await storageService.deleteFile(target.sourceStoragePath || target.sourceFileUrl);
      }
    }

    localStorage.removeItem(`${STORAGE_PREFIX}day_orders_${semesterId}`);
    localStorage.removeItem(`${STORAGE_PREFIX}subjects_${semesterId}`);
    localStorage.removeItem(`${STORAGE_PREFIX}period_slots_${semesterId}`);

    const remaining = currentSems.filter((s) => s.id !== semesterId);
    localStorage.setItem(`${STORAGE_PREFIX}semesters_${classId}`, JSON.stringify(remaining));
  },

  /**
   * Get all Day Orders for a semester from Supabase
   */
  async getDayOrders(semesterId: string): Promise<DayOrder[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('day_orders')
          .select('*')
          .eq('semester_id', semesterId)
          .order('sort_order', { ascending: true });

        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            semesterId: d.semester_id,
            code: d.code,
            name: d.name,
            description: d.description || '',
            sortOrder: d.sort_order,
          }));
          localStorage.setItem(`${STORAGE_PREFIX}day_orders_${semesterId}`, JSON.stringify(mapped));
          return mapped;
        }
      } catch (err) {
        console.warn('Error fetching day orders from Supabase:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}day_orders_${semesterId}`);
    return cached ? JSON.parse(cached) : [];
  },

  /**
   * Add a custom day order
   */
  async addDayOrder(semesterId: string, code: string, name: string): Promise<DayOrder> {
    const existing = await this.getDayOrders(semesterId);
    const cleanCode = code.trim().toUpperCase();

    let newDo: DayOrder = {
      id: `do-${semesterId}-${cleanCode}`,
      semesterId,
      code: cleanCode,
      name: name.trim() || `Day Order ${cleanCode}`,
      sortOrder: existing.length,
    };

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('day_orders')
        .insert({
          semester_id: semesterId,
          code: cleanCode,
          name: newDo.name,
          sort_order: newDo.sortOrder,
        })
        .select()
        .single();

      if (error) {
        throw new Error(error.message || 'Failed to add day order to database.');
      }

      if (data) {
        newDo = {
          id: data.id,
          semesterId: data.semester_id,
          code: data.code,
          name: data.name,
          description: data.description || '',
          sortOrder: data.sort_order,
        };
      }
    }

    const updated = [...existing, newDo];
    localStorage.setItem(`${STORAGE_PREFIX}day_orders_${semesterId}`, JSON.stringify(updated));
    return newDo;
  },

  /**
   * Delete Day Order
   */
  async deleteDayOrder(semesterId: string, dayOrderId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('day_orders')
        .delete()
        .eq('id', dayOrderId);

      if (error) {
        throw new Error(error.message || 'Failed to delete day order from database.');
      }
    }

    const existing = await this.getDayOrders(semesterId);
    const updated = existing.filter((d) => d.id !== dayOrderId);
    localStorage.setItem(`${STORAGE_PREFIX}day_orders_${semesterId}`, JSON.stringify(updated));
  },

  /**
   * Get all Subjects for a semester from Supabase
   */
  async getSubjects(semesterId: string): Promise<Subject[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('subjects')
          .select('*')
          .eq('semester_id', semesterId)
          .order('code', { ascending: true });

        if (!error && data !== null) {
          const mapped = data.map((s) => ({
            id: s.id,
            semesterId: s.semester_id,
            code: s.code,
            name: s.name,
            color: s.color || '#0878D1',
            sessionType: s.session_type as Subject['sessionType'],
            facultyName: s.faculty_name || '',
          }));
          localStorage.setItem(`${STORAGE_PREFIX}subjects_${semesterId}`, JSON.stringify(mapped));
          return mapped;
        }
      } catch (err) {
        console.warn('Error fetching subjects from Supabase:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}subjects_${semesterId}`);
    return cached ? JSON.parse(cached) : [];
  },

  /**
   * Add or update Subject in Supabase
   */
  async saveSubject(
    semesterId: string,
    subject: Omit<Subject, 'id' | 'semesterId'> & { id?: string }
  ): Promise<Subject> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('save subject');
    }
    const existing = await this.getSubjects(semesterId);
    let subObj: Subject = {
      id: subject.id || `sub-${semesterId}-${Date.now()}`,
      semesterId,
      code: subject.code.trim().toUpperCase(),
      name: subject.name.trim(),
      color: subject.color || '#0878D1',
      sessionType: subject.sessionType,
      facultyName: subject.facultyName || '',
    };

    if (isSupabaseConfigured && supabase) {
      if (subject.id && !subject.id.startsWith('sub-')) {
        const { error } = await supabase
          .from('subjects')
          .update({
            code: subObj.code,
            name: subObj.name,
            color: subObj.color,
            session_type: subObj.sessionType,
            faculty_name: subObj.facultyName,
          })
          .eq('id', subject.id);

        if (error) {
          throw new Error(error.message || 'Failed to update subject in database.');
        }
      } else {
        const { data, error } = await supabase
          .from('subjects')
          .insert({
            semester_id: semesterId,
            code: subObj.code,
            name: subObj.name,
            color: subObj.color,
            session_type: subObj.sessionType,
            faculty_name: subObj.facultyName,
          })
          .select()
          .single();

        if (error) {
          throw new Error(error.message || 'Failed to save subject in database.');
        }

        if (data) {
          subObj = {
            id: data.id,
            semesterId: data.semester_id,
            code: data.code,
            name: data.name,
            color: data.color || '#0878D1',
            sessionType: data.session_type as Subject['sessionType'],
            facultyName: data.faculty_name || '',
          };
        }
      }
    }

    const targetIdx = existing.findIndex((s) => s.id === subObj.id);
    const updated = targetIdx !== -1
      ? existing.map((s, idx) => (idx === targetIdx ? subObj : s))
      : [...existing, subObj];

    localStorage.setItem(`${STORAGE_PREFIX}subjects_${semesterId}`, JSON.stringify(updated));
    return subObj;
  },

  /**
   * Delete Subject
   */
  async deleteSubject(semesterId: string, subjectId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('subjects')
        .delete()
        .eq('id', subjectId);

      if (error) {
        throw new Error(error.message || 'Failed to delete subject from database.');
      }
    }

    const existing = await this.getSubjects(semesterId);
    const updated = existing.filter((s) => s.id !== subjectId);
    localStorage.setItem(`${STORAGE_PREFIX}subjects_${semesterId}`, JSON.stringify(updated));
  },

  /**
   * Get Period Slots (Timetable Grid) for a semester from Supabase
   */
  async getPeriodSlots(semesterId: string): Promise<PeriodSlot[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('timetable_periods')
          .select(`
            *,
            subject:subjects (code, name, session_type, color, faculty_name)
          `)
          .eq('semester_id', semesterId)
          .order('period_number', { ascending: true });

        if (!error && data !== null) {
          const mapped = data
            .filter((d) => d.period_number >= 1 && d.period_number <= TIMETABLE_PERIOD_COUNT)
            .map((d) => {
              const { allocations, plainNotes } = parsePeriodNotes(d.notes);
              const uniqueCourses = allocations
                ? Array.from(new Map(allocations.map((a) => [a.courseCode, a])).values())
                : [];
              const combinedCode =
                uniqueCourses.length > 1
                  ? uniqueCourses.map((c) => c.courseAbbreviation || c.courseCode).join(' / ')
                  : d.subject?.code || uniqueCourses[0]?.courseCode || '';
              const combinedName =
                uniqueCourses.length > 1
                  ? uniqueCourses.map((c) => c.courseTitle).join(' / ')
                  : d.subject?.name || uniqueCourses[0]?.courseTitle || '';

              const allocFaculty = formatFacultyFromAllocations(allocations);
              const canonicalTime = getDefaultPeriodTiming(d.period_number);

              return {
                id: d.id,
                semesterId: d.semester_id,
                dayOrderId: d.day_order_id,
                periodNumber: d.period_number,
                startTime: canonicalTime.startTime,
                endTime: canonicalTime.endTime,
                subjectId: d.subject_id || undefined,
                subjectCode: combinedCode,
                subjectName: combinedName,
                sessionType: (d.subject?.session_type as PeriodSlot['sessionType']) || 'Lecture',
                facultyName: allocFaculty || d.subject?.faculty_name || '',
                allocations,
                room: d.room || 'LH-302',
                notes: plainNotes,
              };
            });
          localStorage.setItem(`${STORAGE_PREFIX}period_slots_${semesterId}`, JSON.stringify(mapped));
          return mapped;
        }
      } catch (err) {
        console.warn('Error fetching period slots from Supabase:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}period_slots_${semesterId}`);
    return cached ? JSON.parse(cached) : [];
  },

  /**
   * Save / Update Period Slots Batch in Supabase
   */
  async savePeriodSlotsBatch(semesterId: string, slots: PeriodSlot[]): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('save timetable slots');
      const payload = slots.map((s) => ({
        semester_id: semesterId,
        day_order_id: s.dayOrderId,
        period_number: s.periodNumber,
        start_time: s.startTime,
        end_time: s.endTime,
        subject_id: s.subjectId || null,
        room: s.room || 'LH-302',
        notes: s.notes || '',
      }));

      const { error } = await supabase
        .from('timetable_periods')
        .upsert(payload, { onConflict: 'day_order_id, period_number' });

      if (error) {
        throw new Error(error.message || 'Failed to save timetable slots in database.');
      }
    }

    localStorage.setItem(`${STORAGE_PREFIX}period_slots_${semesterId}`, JSON.stringify(slots));
  },

  /**
   * Update a single Period Slot in Supabase
   */
  async updatePeriodSlot(semesterId: string, slot: PeriodSlot): Promise<PeriodSlot> {
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('update period slot');
      const { error } = await supabase
        .from('timetable_periods')
        .upsert(
          {
            semester_id: semesterId,
            day_order_id: slot.dayOrderId,
            period_number: slot.periodNumber,
            start_time: slot.startTime,
            end_time: slot.endTime,
            subject_id: slot.subjectId || null,
            room: slot.room || 'LH-302',
            notes: slot.notes || '',
          },
          { onConflict: 'day_order_id, period_number' }
        );

      if (error) {
        throw new Error(error.message || 'Failed to update period slot in database.');
      }
    }

    const existing = await this.getPeriodSlots(semesterId);
    const exists = existing.some((s) => s.dayOrderId === slot.dayOrderId && s.periodNumber === slot.periodNumber);
    const updated = exists
      ? existing.map((s) => (s.dayOrderId === slot.dayOrderId && s.periodNumber === slot.periodNumber ? slot : s))
      : [...existing, slot];

    localStorage.setItem(`${STORAGE_PREFIX}period_slots_${semesterId}`, JSON.stringify(updated));
    return slot;
  },

  /**
   * Daily Day Order Logging: Rep sets which Day Order applies for a date.
   * Queried from Supabase table daily_day_order_logs.
   */
  async getDailyDayOrder(classId: string, dateStr: string): Promise<DayOrder | null> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('daily_day_order_logs')
          .select(`
            date,
            day_order:day_orders (*)
          `)
          .eq('class_id', classId)
          .eq('date', dateStr)
          .maybeSingle();

        if (!error && data?.day_order) {
          const d = data.day_order as unknown as {
            id: string;
            semester_id: string;
            code: string;
            name: string;
            description?: string;
            sort_order: number;
          };
          const doObj: DayOrder = {
            id: d.id,
            semesterId: d.semester_id,
            code: d.code,
            name: d.name,
            description: d.description || '',
            sortOrder: d.sort_order,
          };
          localStorage.setItem(`${STORAGE_PREFIX}daily_${classId}_${dateStr}`, JSON.stringify(doObj));
          return doObj;
        }
      } catch (err) {
        console.warn('Error fetching daily day order log from Supabase:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}daily_${classId}_${dateStr}`);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore
      }
    }
    return null;
  },

  /**
   * Persists daily day order choice to Supabase table daily_day_order_logs
   */
  async setDailyDayOrder(classId: string, dateStr: string, dayOrder: DayOrder, repId?: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('update daily day order');
      const { error } = await supabase.from('daily_day_order_logs').upsert(
        {
          class_id: classId,
          date: dateStr,
          day_order_id: dayOrder.id,
          selected_by_rep_id: repId || null,
        },
        { onConflict: 'class_id, date' }
      );

      if (error) {
        throw new Error(error.message || 'Failed to save daily day order to database.');
      }
    }

    localStorage.setItem(`${STORAGE_PREFIX}daily_${classId}_${dateStr}`, JSON.stringify(dayOrder));
  },
};
