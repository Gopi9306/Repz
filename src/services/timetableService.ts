import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DayOrder,
  PeriodSlot,
  Semester,
  Subject,
} from '../types';

const STORAGE_PREFIX = 'repz_tt_';

// Initial default subjects
const INITIAL_SUBJECTS: Omit<Subject, 'id' | 'semesterId'>[] = [
  { code: 'CS501', name: 'Operating Systems', color: '#0878D1', sessionType: 'Lecture', facultyName: 'Dr. Ramesh' },
  { code: 'CS502', name: 'Database Management Systems', color: '#005A9E', sessionType: 'Lecture', facultyName: 'Prof. Ananya' },
  { code: 'CS503', name: 'Computer Networks', color: '#0284C7', sessionType: 'Lecture', facultyName: 'Dr. Joseph' },
  { code: 'CS504', name: 'Theory of Computation', color: '#4F46E5', sessionType: 'Lecture', facultyName: 'Prof. Swaminathan' },
  { code: 'CS505', name: 'Software Engineering', color: '#0D9488', sessionType: 'Lecture', facultyName: 'Dr. Preeti' },
  { code: 'CS511', name: 'DBMS & SQL Lab', color: '#7C3AED', sessionType: 'Lab', facultyName: 'Prof. Ananya' },
  { code: 'CS512', name: 'OS & Networks Lab', color: '#2563EB', sessionType: 'Lab', facultyName: 'Dr. Joseph' },
];

// Standard period timings
export const DEFAULT_PERIOD_TIMES = [
  { periodNumber: 1, startTime: '09:00 AM', endTime: '09:50 AM' },
  { periodNumber: 2, startTime: '10:00 AM', endTime: '10:50 AM' },
  { periodNumber: 3, startTime: '11:10 AM', endTime: '12:00 PM' },
  { periodNumber: 4, startTime: '01:30 PM', endTime: '02:20 PM' },
  { periodNumber: 5, startTime: '02:30 PM', endTime: '03:20 PM' },
  { periodNumber: 6, startTime: '03:30 PM', endTime: '04:20 PM' },
];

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
          if (data.length > 0) {
            const mapped = data.map((d) => ({
              id: d.id,
              classId: d.class_id,
              name: d.name,
              academicYear: d.academic_year,
              startDate: d.start_date,
              endDate: d.end_date,
              totalPeriodsPerDay: d.total_periods_per_day,
              isActive: d.is_active,
              createdAt: d.created_at,
            }));
            localStorage.setItem(`${STORAGE_PREFIX}semesters_${classId}`, JSON.stringify(mapped));
            return mapped;
          } else {
            // First time setup for class: automatically seed default active semester in Supabase
            try {
              const defaultSem = await this.createSemester(
                classId,
                {
                  name: 'Semester 5 (Autumn 2026)',
                  academicYear: '2026-2027',
                  startDate: '2026-07-15',
                  endDate: '2026-12-15',
                  totalPeriodsPerDay: 5,
                },
                ['A', 'B', 'C', 'D', 'E', 'F']
              );
              return [defaultSem];
            } catch (seedErr) {
              console.warn('Could not auto-seed semester in Supabase:', seedErr);
            }
          }
        }
      } catch (err) {
        console.warn('Error fetching semesters from Supabase, checking cache:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}semesters_${classId}`);
    if (cached) {
      try {
        return JSON.parse(cached);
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

      // 4. Insert Default Subjects in Supabase
      const subjectInserts = INITIAL_SUBJECTS.map((s) => ({
        semester_id: semesterId,
        code: s.code,
        name: s.name,
        color: s.color,
        session_type: s.sessionType,
        faculty_name: s.facultyName || '',
      }));

      const { data: insertedSubjects, error: subError } = await supabase
        .from('subjects')
        .insert(subjectInserts)
        .select();

      if (subError) {
        throw new Error(subError.message || 'Failed to create subjects in database.');
      }

      // 5. Build and insert timetable period slots
      if (insertedDos && insertedSubjects) {
        const periodSlotInserts: Array<{
          semester_id: string;
          day_order_id: string;
          period_number: number;
          start_time: string;
          end_time: string;
          subject_id: string;
          room: string;
        }> = [];

        insertedDos.forEach((dOrder, dIdx) => {
          for (let pNum = 1; pNum <= newSem.totalPeriodsPerDay; pNum++) {
            const time = DEFAULT_PERIOD_TIMES[pNum - 1] || {
              periodNumber: pNum,
              startTime: `${pNum + 8}:00 AM`,
              endTime: `${pNum + 8}:50 AM`,
            };
            const subIdx = (dIdx + pNum - 1) % insertedSubjects.length;
            const sub = insertedSubjects[subIdx];

            periodSlotInserts.push({
              semester_id: semesterId,
              day_order_id: dOrder.id,
              period_number: pNum,
              start_time: time.startTime,
              end_time: time.endTime,
              subject_id: sub.id,
              room: pNum === 4 && sub.session_type === 'Lab' ? 'Lab-1' : 'LH-302',
            });
          }
        });

        await supabase.from('timetable_periods').insert(periodSlotInserts);
      }
    }

    const currentSems = await this.getSemesters(classId);
    const updated = [newSem, ...currentSems.filter((s) => s.id !== newSem.id).map((s) => ({ ...s, isActive: false }))];
    localStorage.setItem(`${STORAGE_PREFIX}semesters_${classId}`, JSON.stringify(updated));

    return newSem;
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
            subject:subjects (code, name, session_type, color)
          `)
          .eq('semester_id', semesterId)
          .order('period_number', { ascending: true });

        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            semesterId: d.semester_id,
            dayOrderId: d.day_order_id,
            periodNumber: d.period_number,
            startTime: d.start_time,
            endTime: d.end_time,
            subjectId: d.subject_id || undefined,
            subjectCode: d.subject?.code || '',
            subjectName: d.subject?.name || '',
            sessionType: (d.subject?.session_type as PeriodSlot['sessionType']) || 'Lecture',
            room: d.room || 'LH-302',
            notes: d.notes || '',
          }));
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
