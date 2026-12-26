import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  AcademicCalendar,
  AcademicYear,
  CalendarDateEntry,
  CalendarOverride,
  ResolvedCalendarDateStatus,
} from '../types';
import { assertOnlineForServerAction } from '../utils/networkGuard';
import { storageService } from './storageService';

const STORAGE_PREFIX = 'repz_calendar_';

export const DEFAULT_ACADEMIC_YEARS: AcademicYear[] = [
  {
    id: 'c0000000-0000-0000-0000-000000000001',
    code: '2026-2027',
    name: 'Academic Year 2026–2027',
    startDate: '2026-06-15',
    endDate: '2027-05-31',
    isCurrent: true,
  },
  {
    id: 'c0000000-0000-0000-0000-000000000002',
    code: '2027-2028',
    name: 'Academic Year 2027–2028',
    startDate: '2027-06-15',
    endDate: '2028-05-31',
    isCurrent: false,
  },
];

export const calendarService = {
  /**
   * Fetch all academic years from Supabase
   */
  async getAcademicYears(): Promise<AcademicYear[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('academic_years')
          .select('*')
          .order('start_date', { ascending: false });

        if (!error && data !== null) {
          if (data.length > 0) {
            const mapped = data.map((d) => ({
              id: d.id,
              code: d.code,
              name: d.name,
              startDate: d.start_date,
              endDate: d.end_date,
              isCurrent: d.is_current,
              createdAt: d.created_at,
            }));
            localStorage.setItem(`${STORAGE_PREFIX}academic_years`, JSON.stringify(mapped));
            return mapped;
          } else {
            // Seed initial academic years in Supabase
            try {
              const toInsert = DEFAULT_ACADEMIC_YEARS.map((y) => ({
                id: y.id,
                code: y.code,
                name: y.name,
                start_date: y.startDate,
                end_date: y.endDate,
                is_current: y.isCurrent,
              }));
              const { data: insertedYears } = await supabase
                .from('academic_years')
                .insert(toInsert)
                .select();

              if (insertedYears && insertedYears.length > 0) {
                const mapped = insertedYears.map((d) => ({
                  id: d.id,
                  code: d.code,
                  name: d.name,
                  startDate: d.start_date,
                  endDate: d.end_date,
                  isCurrent: d.is_current,
                  createdAt: d.created_at,
                }));
                localStorage.setItem(`${STORAGE_PREFIX}academic_years`, JSON.stringify(mapped));
                return mapped;
              }
            } catch (seedErr) {
              console.warn('Could not auto-seed academic years:', seedErr);
            }
          }
        }
      } catch (err) {
        console.warn('Supabase getAcademicYears warning:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}academic_years`);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore
      }
    }

    return DEFAULT_ACADEMIC_YEARS;
  },

  /**
   * Create or ensure an academic year exists in Supabase
   */
  async ensureAcademicYear(code: string): Promise<AcademicYear> {
    const existingYears = await this.getAcademicYears();
    const found = existingYears.find((y) => y.code === code);
    if (found) return found;

    const startYear = parseInt(code.split('-')[0], 10) || 2026;
    const endYear = startYear + 1;
    let newYear: AcademicYear = {
      id: `ay-${code}-${Date.now()}`,
      code,
      name: `Academic Year ${code.replace('-', '–')}`,
      startDate: `${startYear}-06-15`,
      endDate: `${endYear}-05-31`,
      isCurrent: false,
    };

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('academic_years')
        .upsert(
          {
            code: newYear.code,
            name: newYear.name,
            start_date: newYear.startDate,
            end_date: newYear.endDate,
            is_current: false,
          },
          { onConflict: 'code' }
        )
        .select()
        .single();

      if (error) {
        throw new Error(error.message || 'Failed to register academic year in database.');
      }

      if (data) {
        newYear = {
          id: data.id,
          code: data.code,
          name: data.name,
          startDate: data.start_date,
          endDate: data.end_date,
          isCurrent: data.is_current,
          createdAt: data.created_at,
        };
      }
    }

    const updated = [newYear, ...existingYears];
    localStorage.setItem(`${STORAGE_PREFIX}academic_years`, JSON.stringify(updated));
    return newYear;
  },

  /**
   * Fetch all calendar uploads (all versions) for a class from Supabase
   */
  async getCalendarsForClass(classId: string, academicYearId?: string): Promise<AcademicCalendar[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        let query = supabase
          .from('academic_calendars')
          .select(`
            *,
            academic_year:academic_years (code)
          `)
          .eq('class_id', classId)
          .order('version', { ascending: false });

        if (academicYearId) {
          query = query.eq('academic_year_id', academicYearId);
        }

        const { data, error } = await query;
        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            classId: d.class_id,
            academicYearId: d.academic_year_id,
            academicYearCode: d.academic_year?.code || '2026-2027',
            version: d.version,
            fileName: d.file_name,
            fileType: d.file_type as AcademicCalendar['fileType'],
            fileSize: d.file_size,
            fileUrl: d.file_url,
            storagePath: d.storage_path || undefined,
            status: d.status as AcademicCalendar['status'],
            uploadedByRepId: d.uploaded_by_rep_id,
            uploadedByRepName: d.uploaded_by_rep_name,
            verifiedAt: d.verified_at,
            activatedAt: d.activated_at,
            totalDays: d.total_days,
            workingDays: d.working_days,
            holidays: d.holidays,
            uncertainCount: d.uncertain_count,
            createdAt: d.created_at,
          }));

          localStorage.setItem(`${STORAGE_PREFIX}list_${classId}`, JSON.stringify(mapped));
          return mapped;
        }

        if (error) {
          console.warn('Supabase getCalendarsForClass error:', error);
        }
      } catch (err) {
        console.warn('Error fetching calendars from Supabase:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}list_${classId}`);
    return cached ? JSON.parse(cached) : [];
  },

  /**
   * Fetch the currently active calendar for a class and optional academic year
   */
  async getActiveCalendar(classId: string, academicYearCode?: string): Promise<AcademicCalendar | null> {
    const list = await this.getCalendarsForClass(classId);
    if (academicYearCode) {
      return (
        list.find((c) => c.status === 'active' && c.academicYearCode === academicYearCode) ||
        list.find((c) => c.academicYearCode === academicYearCode && c.status === 'verified') ||
        null
      );
    }
    return list.find((c) => c.status === 'active') || list[0] || null;
  },

  /**
   * Fetch date-wise calendar entries for a calendar from Supabase
   */
  async getCalendarEntries(calendarId: string): Promise<CalendarDateEntry[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('calendar_date_entries')
          .select('*')
          .eq('calendar_id', calendarId)
          .order('date', { ascending: true })
          .limit(1000);

        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            calendarId: d.calendar_id,
            date: d.date,
            weekday: d.weekday,
            dayOrder: d.day_order || '',
            isHoliday: d.is_holiday,
            isSpecialWorkingDay: d.is_special_working_day,
            holidayName: d.holiday_name,
            remarks: d.remarks,
            isUncertain: d.is_uncertain,
            uncertainReason: d.uncertain_reason,
          }));

          localStorage.setItem(`${STORAGE_PREFIX}entries_${calendarId}`, JSON.stringify(mapped));
          return mapped;
        }
      } catch (err) {
        console.warn('Supabase getCalendarEntries error:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}entries_${calendarId}`);
    return cached ? JSON.parse(cached) : [];
  },

  /**
   * Save newly extracted calendar as a DRAFT version for verification.
   * If an actual file is provided, stores it persistently in Supabase Storage.
   */
  async saveDraftCalendar(
    classId: string,
    academicYearId: string,
    academicYearCode: string,
    fileName: string,
    fileType: 'pdf' | 'excel' | 'image',
    fileSize: number,
    entries: CalendarDateEntry[],
    repId: string,
    repName: string,
    rawFile?: File
  ): Promise<AcademicCalendar> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('save draft calendar');
    }
    const existingCalendars = await this.getCalendarsForClass(classId, academicYearId);
    let nextVersion = 1;
    if (isSupabaseConfigured && supabase) {
      const { data: verData } = await supabase
        .from('academic_calendars')
        .select('version')
        .eq('class_id', classId)
        .eq('academic_year_id', academicYearId)
        .order('version', { ascending: false })
        .limit(1);

      if (verData && verData.length > 0 && verData[0].version) {
        nextVersion = verData[0].version + 1;
      } else {
        nextVersion = existingCalendars.reduce((max, c) => Math.max(max, c.version), 0) + 1;
      }
    } else {
      nextVersion = existingCalendars.reduce((max, c) => Math.max(max, c.version), 0) + 1;
    }

    let storedFileUrl = '';
    let storedStoragePath = '';
    // Upload file to Supabase Storage if file is provided
    if (rawFile) {
      const uploadResult = await storageService.uploadFile(classId, 'calendars', rawFile);
      storedFileUrl = uploadResult.fileUrl;
      storedStoragePath = uploadResult.storagePath;
    }

    const workingDays = entries.filter((e) => !e.isHoliday).length;
    const holidays = entries.filter((e) => e.isHoliday).length;
    const uncertainCount = entries.filter((e) => e.isUncertain).length;

    let savedCalendarId = `cal-${Date.now()}`;

    if (isSupabaseConfigured && supabase) {
      // 1. Insert into academic_calendars and retrieve the generated UUID
      const fullPayload = {
        class_id: classId,
        academic_year_id: academicYearId,
        version: nextVersion,
        file_name: fileName,
        file_type: fileType,
        file_size: fileSize,
        file_url: storedFileUrl,
        storage_path: storedStoragePath,
        status: 'draft',
        uploaded_by_rep_id: repId,
        uploaded_by_rep_name: repName,
        total_days: entries.length,
        working_days: workingDays,
        holidays,
        uncertain_count: uncertainCount,
      };

      let insertedCal: { id: string } | null = null;
      const firstAttempt = await supabase
        .from('academic_calendars')
        .insert(fullPayload)
        .select('id')
        .single();

      if (firstAttempt.error && firstAttempt.error.code === 'PGRST204') {
        const { storage_path: _omit, ...fallbackPayload } = fullPayload;
        const secondAttempt = await supabase
          .from('academic_calendars')
          .insert(fallbackPayload)
          .select('id')
          .single();

        if (secondAttempt.error) {
          throw new Error(secondAttempt.error.message || 'Failed to save calendar record to database.');
        }
        insertedCal = secondAttempt.data;
      } else if (firstAttempt.error) {
        throw new Error(firstAttempt.error.message || 'Failed to save calendar record to database.');
      } else {
        insertedCal = firstAttempt.data;
      }

      if (insertedCal) {
        savedCalendarId = insertedCal.id;
      }

      // 2. Insert entries using the true UUID calendar_id in batches
      const stampedEntries = entries.map((e) => ({
        ...e,
        calendarId: savedCalendarId,
      }));

      const batchSize = 100;
      for (let i = 0; i < stampedEntries.length; i += batchSize) {
        const slice = stampedEntries.slice(i, i + batchSize).map((e) => ({
          calendar_id: savedCalendarId,
          date: e.date,
          weekday: e.weekday,
          day_order: e.dayOrder || '',
          is_holiday: e.isHoliday,
          is_special_working_day: e.isSpecialWorkingDay,
          holiday_name: e.holidayName || '',
          remarks: e.remarks || '',
          is_uncertain: e.isUncertain,
          uncertain_reason: e.uncertainReason || '',
        }));

        const { error: entriesError } = await supabase
          .from('calendar_date_entries')
          .insert(slice);

        if (entriesError) {
          throw new Error(entriesError.message || 'Failed to save date entries in database.');
        }
      }
    }

    const newCalendar: AcademicCalendar = {
      id: savedCalendarId,
      classId,
      academicYearId,
      academicYearCode,
      version: nextVersion,
      fileName,
      fileType,
      fileSize,
      fileUrl: storedFileUrl,
      storagePath: storedStoragePath || undefined,
      status: 'draft',
      uploadedByRepId: repId,
      uploadedByRepName: repName,
      totalDays: entries.length,
      workingDays,
      holidays,
      uncertainCount,
      createdAt: new Date().toISOString(),
    };

    const stampedForLocal = entries.map((e) => ({
      ...e,
      calendarId: savedCalendarId,
    }));

    const updatedList = [newCalendar, ...existingCalendars];
    localStorage.setItem(`${STORAGE_PREFIX}list_${classId}`, JSON.stringify(updatedList));
    localStorage.setItem(`${STORAGE_PREFIX}entries_${savedCalendarId}`, JSON.stringify(stampedForLocal));

    return newCalendar;
  },

  /**
   * Update calendar date-wise entries during manual representative review
   */
  async updateCalendarEntries(
    classId: string,
    calendarId: string,
    entries: CalendarDateEntry[]
  ): Promise<void> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('update calendar entries');
    }
    const workingDays = entries.filter((e) => !e.isHoliday).length;
    const holidays = entries.filter((e) => e.isHoliday).length;
    const uncertainCount = entries.filter((e) => e.isUncertain).length;

    if (isSupabaseConfigured && supabase) {
      const { error: calError } = await supabase
        .from('academic_calendars')
        .update({
          total_days: entries.length,
          working_days: workingDays,
          holidays,
          uncertain_count: uncertainCount,
          status: uncertainCount === 0 ? 'verified' : 'draft',
          verified_at: uncertainCount === 0 ? new Date().toISOString() : null,
        })
        .eq('id', calendarId);

      if (calError) {
        throw new Error(calError.message || 'Failed to update calendar metadata.');
      }

      // Upsert modified date entries
      const payload = entries.map((e) => ({
        calendar_id: calendarId,
        date: e.date,
        weekday: e.weekday,
        day_order: e.dayOrder || '',
        is_holiday: e.isHoliday,
        is_special_working_day: e.isSpecialWorkingDay,
        holiday_name: e.holidayName || '',
        remarks: e.remarks || '',
        is_uncertain: e.isUncertain,
        uncertain_reason: e.uncertainReason || '',
      }));

      const { error: entriesError } = await supabase
        .from('calendar_date_entries')
        .upsert(payload, { onConflict: 'calendar_id, date' });

      if (entriesError) {
        throw new Error(entriesError.message || 'Failed to update calendar date entries.');
      }
    }

    localStorage.setItem(`${STORAGE_PREFIX}entries_${calendarId}`, JSON.stringify(entries));

    const list = await this.getCalendarsForClass(classId);
    const updated = list.map((c) =>
      c.id === calendarId
        ? {
            ...c,
            totalDays: entries.length,
            workingDays,
            holidays,
            uncertainCount,
            status: (uncertainCount === 0 ? 'verified' : 'draft') as AcademicCalendar['status'],
          }
        : c
    );
    localStorage.setItem(`${STORAGE_PREFIX}list_${classId}`, JSON.stringify(updated));
  },

  /**
   * Activate an approved calendar version in Supabase.
   * Enforces single active calendar per academic year per class.
   */
  async activateCalendar(classId: string, calendarId: string): Promise<void> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('activate academic calendar');
    }
    const list = await this.getCalendarsForClass(classId);
    const target = list.find((c) => c.id === calendarId);
    if (!target) throw new Error('Calendar not found.');

    if (target.uncertainCount > 0) {
      throw new Error(
        `Cannot activate an unverified calendar. Please review and resolve the ${target.uncertainCount} uncertain entries first.`
      );
    }

    const now = new Date().toISOString();

    if (isSupabaseConfigured && supabase) {
      // 1. Archive previous active calendar for this academic year
      const { error: archError } = await supabase
        .from('academic_calendars')
        .update({ status: 'archived' })
        .eq('class_id', classId)
        .eq('academic_year_id', target.academicYearId)
        .eq('status', 'active');

      if (archError) {
        console.warn('Archive error:', archError);
      }

      // 2. Set target to active
      const { error: actError } = await supabase
        .from('academic_calendars')
        .update({
          status: 'active',
          activated_at: now,
          verified_at: target.verifiedAt || now,
        })
        .eq('id', calendarId);

      if (actError) {
        throw new Error(actError.message || 'Failed to activate calendar in database.');
      }
    }

    const updated = list.map((c) => {
      if (c.academicYearId === target.academicYearId) {
        if (c.id === calendarId) {
          return { ...c, status: 'active' as const, activatedAt: now };
        } else if (c.status === 'active') {
          return { ...c, status: 'archived' as const };
        }
      }
      return c;
    });

    localStorage.setItem(`${STORAGE_PREFIX}list_${classId}`, JSON.stringify(updated));
  },

  /**
   * Manually delete ONLY the selected Academic Calendar and its associated uploaded file.
   * Never deletes students, attendance history, representative accounts, or reminders.
   */
  async deleteCalendar(classId: string, calendarId: string): Promise<void> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('delete academic calendar');
    }
    const list = await this.getCalendarsForClass(classId);
    const target = list.find((c) => c.id === calendarId);

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('academic_calendars')
        .delete()
        .eq('id', calendarId)
        .eq('class_id', classId);

      if (error) {
        throw new Error(error.message || 'Failed to delete academic calendar from database.');
      }

      if (target?.storagePath || target?.fileUrl) {
        await storageService.deleteFile(target.storagePath || target.fileUrl);
      }
    }

    localStorage.removeItem(`${STORAGE_PREFIX}entries_${calendarId}`);
    const remaining = list.filter((c) => c.id !== calendarId);
    localStorage.setItem(`${STORAGE_PREFIX}list_${classId}`, JSON.stringify(remaining));
  },

  /**
   * Fetch all calendar overrides for a class from Supabase
   */
  async getOverrides(classId: string): Promise<CalendarOverride[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('calendar_overrides')
          .select('*')
          .eq('class_id', classId)
          .order('date', { ascending: false });

        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            classId: d.class_id,
            date: d.date,
            overrideType: d.override_type as CalendarOverride['overrideType'],
            dayOrder: d.day_order || '',
            isHoliday: d.is_holiday,
            reason: d.reason,
            approvedByRepId: d.approved_by_rep_id,
            approvedByRepName: d.approved_by_rep_name,
            createdAt: d.created_at,
            updatedAt: d.updated_at,
          }));

          localStorage.setItem(`${STORAGE_PREFIX}overrides_${classId}`, JSON.stringify(mapped));
          return mapped;
        }
      } catch (err) {
        console.warn('Supabase getOverrides error:', err);
      }
    }

    const cached = localStorage.getItem(`${STORAGE_PREFIX}overrides_${classId}`);
    return cached ? JSON.parse(cached) : [];
  },

  /**
   * Create or update date-specific override (e.g. rain holiday, rescheduled working day) in Supabase
   */
  async saveOverride(
    classId: string,
    overrideData: Omit<CalendarOverride, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<CalendarOverride> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('save date override');
    }
    const existing = await this.getOverrides(classId);
    const now = new Date().toISOString();
    const existingIdx = existing.findIndex((o) => o.date === overrideData.date);

    let savedId = existingIdx !== -1 ? existing[existingIdx].id : `ovr-${Date.now()}`;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('calendar_overrides')
        .upsert(
          {
            class_id: classId,
            date: overrideData.date,
            override_type: overrideData.overrideType,
            day_order: overrideData.dayOrder || '',
            is_holiday: overrideData.isHoliday,
            reason: overrideData.reason,
            approved_by_rep_id: overrideData.approvedByRepId,
            approved_by_rep_name: overrideData.approvedByRepName,
            updated_at: now,
          },
          { onConflict: 'class_id, date' }
        )
        .select()
        .single();

      if (error) {
        throw new Error(error.message || 'Failed to save date override in database.');
      }

      if (data) {
        savedId = data.id;
      }
    }

    const overrideObj: CalendarOverride = {
      ...overrideData,
      id: savedId,
      createdAt: existingIdx !== -1 ? existing[existingIdx].createdAt : now,
      updatedAt: now,
    };

    const updated =
      existingIdx !== -1
        ? existing.map((o) => (o.date === overrideData.date ? overrideObj : o))
        : [overrideObj, ...existing];

    localStorage.setItem(`${STORAGE_PREFIX}overrides_${classId}`, JSON.stringify(updated));
    return overrideObj;
  },

  /**
   * Atomically deletes a date override AND all attendance records recorded on that exact
   * overridden date, then clears any stored manual day-order log so the original uploaded
   * college calendar day order is restored automatically.
   */
  async deleteOverride(
    classId: string,
    dateStr: string
  ): Promise<{ deletedOverrideCount: number; deletedSessionsCount: number; deletedDate: string }> {
    if (isSupabaseConfigured) {
      assertOnlineForServerAction('delete date override');
    }
    let deletedOverrideCount = 0;
    let deletedSessionsCount = 0;

    if (isSupabaseConfigured && supabase) {
      // Prefer atomic PostgreSQL transaction RPC when migration 20261224000005 is applied
      const { data: rpcData, error: rpcError } = await supabase.rpc(
        'delete_calendar_override_with_attendance',
        {
          p_class_id: classId,
          p_date: dateStr,
        }
      );

      if (!rpcError && rpcData) {
        const res = rpcData as {
          deletedOverrideCount: number;
          deletedSessionsCount: number;
          deletedDate: string;
        };
        deletedOverrideCount = res.deletedOverrideCount ?? 0;
        deletedSessionsCount = res.deletedSessionsCount ?? 0;
      } else {
        const rpcMissing =
          rpcError?.code === 'PGRST202' ||
          /could not find the function/i.test(rpcError?.message || '');

        if (rpcError && !rpcMissing) {
          throw new Error(rpcError.message || 'Failed to delete date override from database.');
        }

        // Safe fallback: verify the override exists BEFORE touching any attendance records
        const { data: existingOvr, error: lookupErr } = await supabase
          .from('calendar_overrides')
          .select('id')
          .eq('class_id', classId)
          .eq('date', dateStr)
          .maybeSingle();

        if (lookupErr) {
          throw new Error(lookupErr.message || 'Could not verify date override before deletion.');
        }

        if (!existingOvr) {
          return {
            deletedOverrideCount: 0,
            deletedSessionsCount: 0,
            deletedDate: dateStr,
          };
        }

        // 1. Delete attendance sessions for ONLY this exact overridden date (entries cascade)
        const { data: deletedSessions, error: attDelErr } = await supabase
          .from('attendance_sessions')
          .delete()
          .eq('class_id', classId)
          .eq('date', dateStr)
          .select('id');

        if (attDelErr) {
          throw new Error(
            attDelErr.message || 'Failed to delete attendance records for this overridden date.'
          );
        }
        deletedSessionsCount = deletedSessions?.length ?? 0;

        // 2. Clear manual daily day-order log for this date to restore calendar day order
        await supabase
          .from('daily_day_order_logs')
          .delete()
          .eq('class_id', classId)
          .eq('date', dateStr);

        // 3. Delete the date override itself
        const { error: ovrDelErr } = await supabase
          .from('calendar_overrides')
          .delete()
          .eq('class_id', classId)
          .eq('date', dateStr);

        if (ovrDelErr) {
          throw new Error(ovrDelErr.message || 'Failed to delete date override from database.');
        }
        deletedOverrideCount = 1;
      }
    }

    // Clear local overrides, sessions, and day-order caches for this date
    const existing = await this.getOverrides(classId);
    const updated = existing.filter((o) => o.date !== dateStr);
    localStorage.setItem(`${STORAGE_PREFIX}overrides_${classId}`, JSON.stringify(updated));

    const attCacheKey = `repz_attendance_sessions_${classId}`;
    const rawAttCache = localStorage.getItem(attCacheKey);
    if (rawAttCache) {
      try {
        const parsed = JSON.parse(rawAttCache) as Array<{ date?: string }>;
        localStorage.setItem(
          attCacheKey,
          JSON.stringify(parsed.filter((s) => s.date !== dateStr))
        );
      } catch {
        // ignore malformed cache
      }
    }

    return {
      deletedOverrideCount,
      deletedSessionsCount,
      deletedDate: dateStr,
    };
  },

  /**
   * RESOLUTION ENGINE (Priority Rules):
   * 1. Approved date-specific override.
   * 2. Approved academic calendar entry.
   * 3. Otherwise: "Calendar Entry Not Found".
   * Never calculates day orders using a generic weekly rotation.
   */
  async resolveDateStatus(classId: string, dateStr: string): Promise<ResolvedCalendarDateStatus> {
    if (isSupabaseConfigured && supabase) {
      try {
        // Execute 1 parallel roundtrip querying ONLY dateStr (instead of 4 queries + 365 rows)
        const [overrideRes, entryRes] = await Promise.all([
          supabase
            .from('calendar_overrides')
            .select(
              'id, class_id, date, override_type, day_order, is_holiday, reason, approved_by_rep_id, approved_by_rep_name, created_at, updated_at'
            )
            .eq('class_id', classId)
            .eq('date', dateStr)
            .maybeSingle(),
          supabase
            .from('calendar_date_entries')
            .select(`
              id, calendar_id, date, weekday, day_order, is_holiday, is_special_working_day,
              holiday_name, remarks, is_uncertain, uncertain_reason,
              calendar:academic_calendars!inner (
                id, class_id, status,
                academic_year:academic_years (code)
              )
            `)
            .eq('date', dateStr)
            .eq('calendar.class_id', classId)
            .eq('calendar.status', 'active')
            .limit(1)
            .maybeSingle(),
        ]);

        if (!overrideRes.error && overrideRes.data) {
          const d = overrideRes.data;
          const override: CalendarOverride = {
            id: d.id,
            classId: d.class_id,
            date: d.date,
            overrideType: d.override_type as CalendarOverride['overrideType'],
            dayOrder: d.day_order || '',
            isHoliday: d.is_holiday,
            reason: d.reason,
            approvedByRepId: d.approved_by_rep_id,
            approvedByRepName: d.approved_by_rep_name,
            createdAt: d.created_at,
            updatedAt: d.updated_at,
          };
          const isHol = override.isHoliday;
          return {
            date: dateStr,
            source: 'override',
            isHoliday: isHol,
            holidayName: isHol ? override.reason : undefined,
            isSpecialWorkingDay: !isHol && override.overrideType === 'rescheduled_working_day',
            dayOrder: override.dayOrder || '',
            remarks: `Override: ${override.reason}`,
            override,
            canMarkAttendance: !isHol && Boolean(override.dayOrder),
            statusMessage: isHol
              ? `HOLIDAY (Override): ${override.reason}`
              : `Day Order ${override.dayOrder} (Override: ${override.reason})`,
          };
        }

        if (!entryRes.error && entryRes.data) {
          const e = entryRes.data;
          const cal = e.calendar as unknown as {
            academic_year?: { code?: string } | Array<{ code?: string }>;
          };
          const ayObj = Array.isArray(cal?.academic_year) ? cal.academic_year[0] : cal?.academic_year;
          const calendarEntry: CalendarDateEntry = {
            id: e.id,
            calendarId: e.calendar_id,
            date: e.date,
            weekday: e.weekday,
            dayOrder: e.day_order || '',
            isHoliday: e.is_holiday,
            isSpecialWorkingDay: e.is_special_working_day,
            holidayName: e.holiday_name || '',
            remarks: e.remarks || '',
            isUncertain: e.is_uncertain,
            uncertainReason: e.uncertain_reason || '',
          };
          const isHol = calendarEntry.isHoliday;
          return {
            date: dateStr,
            academicYearCode: ayObj?.code,
            source: 'calendar',
            isHoliday: isHol,
            holidayName: calendarEntry.holidayName,
            isSpecialWorkingDay: calendarEntry.isSpecialWorkingDay,
            dayOrder: calendarEntry.dayOrder,
            remarks: calendarEntry.remarks,
            calendarEntry,
            canMarkAttendance: !isHol && Boolean(calendarEntry.dayOrder),
            statusMessage: isHol
              ? `HOLIDAY: ${calendarEntry.holidayName || 'College Holiday'}`
              : `Day Order ${calendarEntry.dayOrder}${calendarEntry.remarks ? ` • ${calendarEntry.remarks}` : ''}`,
          };
        }

        if (!overrideRes.error && !entryRes.error) {
          return {
            date: dateStr,
            source: 'not_found',
            isHoliday: false,
            isSpecialWorkingDay: false,
            dayOrder: '',
            canMarkAttendance: false,
            statusMessage:
              'Calendar Entry Not Found. Please select an approved calendar or create a date override.',
          };
        }
      } catch (err) {
        console.warn('Fast resolveDateStatus failed, falling back to cached path:', err);
      }
    }

    // Offline / localStorage fallback
    const overrides = await this.getOverrides(classId);
    const override = overrides.find((o) => o.date === dateStr);

    if (override) {
      const isHol = override.isHoliday;
      return {
        date: dateStr,
        source: 'override',
        isHoliday: isHol,
        holidayName: isHol ? override.reason : undefined,
        isSpecialWorkingDay: !isHol && override.overrideType === 'rescheduled_working_day',
        dayOrder: override.dayOrder || '',
        remarks: `Override: ${override.reason}`,
        override,
        canMarkAttendance: !isHol && Boolean(override.dayOrder),
        statusMessage: isHol
          ? `HOLIDAY (Override): ${override.reason}`
          : `Day Order ${override.dayOrder} (Override: ${override.reason})`,
      };
    }

    const academicYears = await this.getAcademicYears();
    const dt = new Date(dateStr + 'T00:00:00Z');

    let matchedAY = academicYears.find((ay) => {
      const s = new Date(ay.startDate + 'T00:00:00Z');
      const e = new Date(ay.endDate + 'T23:59:59Z');
      return dt >= s && dt <= e;
    });

    if (!matchedAY) {
      const year = dt.getUTCFullYear();
      const month = dt.getUTCMonth();
      const code = month >= 5 ? `${year}-${year + 1}` : `${year - 1}-${year}`;
      matchedAY = academicYears.find((ay) => ay.code === code) || academicYears[0];
    }

    const activeCalendar = await this.getActiveCalendar(classId, matchedAY?.code);

    if (activeCalendar) {
      const entries = await this.getCalendarEntries(activeCalendar.id);
      const entry = entries.find((e) => e.date === dateStr);

      if (entry) {
        const isHol = entry.isHoliday;
        return {
          date: dateStr,
          academicYearCode: activeCalendar.academicYearCode,
          source: 'calendar',
          isHoliday: isHol,
          holidayName: entry.holidayName,
          isSpecialWorkingDay: entry.isSpecialWorkingDay,
          dayOrder: entry.dayOrder,
          remarks: entry.remarks,
          calendarEntry: entry,
          canMarkAttendance: !isHol && Boolean(entry.dayOrder),
          statusMessage: isHol
            ? `HOLIDAY: ${entry.holidayName || 'College Holiday'}`
            : `Day Order ${entry.dayOrder}${entry.remarks ? ` • ${entry.remarks}` : ''}`,
        };
      }
    }

    return {
      date: dateStr,
      academicYearCode: matchedAY?.code,
      source: 'not_found',
      isHoliday: false,
      isSpecialWorkingDay: false,
      dayOrder: '',
      canMarkAttendance: false,
      statusMessage: 'Calendar Entry Not Found. Please select an approved calendar or create a date override.',
    };
  },
};
