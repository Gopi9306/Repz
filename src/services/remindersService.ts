import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { ReminderCategory, ReminderItem, ReminderPriority } from '../types';
import { getTodayDateIST } from '../utils/retentionUtils';

const REMINDERS_STORAGE_KEY = 'repz_reminders_';

/**
 * Baseline initial reminders categorized into the 4 required types:
 * 1. Assignments
 * 2. Examinations
 * 3. Submissions
 * 4. College Events
 * (Used ONLY when Supabase is completely unconfigured in offline preview)
 */
function getInitialReminders(classId: string): ReminderItem[] {
  const today = getTodayDateIST();
  const [y, m, d] = today.split('-').map(Number);

  const getFutureDate = (plusDays: number) => {
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + plusDays);
    return dt.toISOString().split('T')[0];
  };

  return [
    {
      id: 'rem-01',
      classId,
      title: 'Operating Systems Assignment 3 Submission',
      description: 'Collect CPU scheduling simulation reports in LH-302 before 04:00 PM.',
      dueDate: getFutureDate(1),
      dueTime: '04:00 PM',
      dueDateLabel: 'Tomorrow',
      category: 'Assignments',
      priority: 'high',
      completed: false,
      assignedToRepId: 'both',
    },
    {
      id: 'rem-02',
      classId,
      title: 'DBMS Mid-Semester Lab Examination',
      description: 'Batch A & B SQL practical assessment in Lab-2. Verify system access.',
      dueDate: getFutureDate(3),
      dueTime: '09:30 AM',
      dueDateLabel: 'In 3 days',
      category: 'Examinations',
      priority: 'high',
      completed: false,
      assignedToRepId: 'both',
    },
    {
      id: 'rem-03',
      classId,
      title: 'Inter-College Hackathon Registration Deadline',
      description: 'Submit compiled list of participating class teams to HOD office.',
      dueDate: getFutureDate(4),
      dueTime: '05:00 PM',
      dueDateLabel: 'In 4 days',
      category: 'College Events',
      priority: 'normal',
      completed: false,
      assignedToRepId: 'rep-1',
    },
  ];
}

export const remindersService = {
  /**
   * Fetches all shared reminders for a class from Supabase PostgreSQL (Permanent Source of Truth).
   */
  async getReminders(classId: string): Promise<ReminderItem[]> {
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase
          .from('reminders')
          .select('*')
          .eq('class_id', classId)
          .order('due_date', { ascending: true })
          .order('created_at', { ascending: false });

        if (!error && data !== null) {
          const mapped = data.map((d) => ({
            id: d.id,
            classId: d.class_id,
            title: d.title,
            description: d.description || '',
            dueDate: d.due_date,
            dueTime: d.due_time || '09:00 AM',
            category: d.category as ReminderCategory,
            priority: d.priority as ReminderPriority,
            completed: d.completed,
            assignedToRepId: d.assigned_to_rep_id || 'both',
            googleCalendarEventId: d.google_calendar_event_id,
            googleCalendarSyncedAt: d.google_calendar_synced_at,
            createdAt: d.created_at,
            updatedAt: d.updated_at,
          }));

          // Sync local storage cache with database records
          localStorage.setItem(`${REMINDERS_STORAGE_KEY}${classId}`, JSON.stringify(mapped));
          return mapped;
        }

        if (error) {
          console.warn('Supabase getReminders query error:', error);
        }
      } catch (err) {
        console.warn('Error fetching reminders from Supabase, checking local cache:', err);
      }
    }

    const cached = localStorage.getItem(`${REMINDERS_STORAGE_KEY}${classId}`);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch {
        // ignore
      }
    }

    // Only inject mock reminders if Supabase is completely unconfigured
    if (!isSupabaseConfigured) {
      const initial = getInitialReminders(classId);
      localStorage.setItem(`${REMINDERS_STORAGE_KEY}${classId}`, JSON.stringify(initial));
      return initial;
    }

    return [];
  },

  /**
   * Creates a new shared class reminder in Supabase PostgreSQL
   */
  async createReminder(
    classId: string,
    reminderData: Omit<ReminderItem, 'id' | 'completed' | 'createdAt' | 'updatedAt'>
  ): Promise<ReminderItem> {
    const now = new Date().toISOString();
    let reminderId = `rem-${Date.now()}`;

    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('reminders')
        .insert({
          class_id: classId,
          title: reminderData.title.trim(),
          description: reminderData.description.trim(),
          due_date: reminderData.dueDate,
          due_time: reminderData.dueTime,
          category: reminderData.category,
          priority: reminderData.priority,
          completed: false,
          assigned_to_rep_id: reminderData.assignedToRepId,
          google_calendar_event_id: reminderData.googleCalendarEventId,
        })
        .select()
        .single();

      if (error) {
        throw new Error(error.message || 'Failed to create reminder in database.');
      }

      if (data) {
        reminderId = data.id;
      }
    }

    const newReminder: ReminderItem = {
      ...reminderData,
      id: reminderId,
      classId,
      completed: false,
      createdAt: now,
      updatedAt: now,
    };

    const current = await this.getReminders(classId);
    const updated = [newReminder, ...current];
    localStorage.setItem(`${REMINDERS_STORAGE_KEY}${classId}`, JSON.stringify(updated));
    return newReminder;
  },

  /**
   * Updates an existing reminder in Supabase PostgreSQL
   */
  async updateReminder(
    classId: string,
    reminderId: string,
    updates: Partial<ReminderItem>
  ): Promise<ReminderItem> {
    const current = await this.getReminders(classId);
    const target = current.find((r) => r.id === reminderId);
    if (!target) {
      throw new Error('Reminder not found.');
    }

    const now = new Date().toISOString();
    const updatedRecord: ReminderItem = {
      ...target,
      ...updates,
      updatedAt: now,
    };

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('reminders')
        .update({
          title: updatedRecord.title,
          description: updatedRecord.description,
          due_date: updatedRecord.dueDate,
          due_time: updatedRecord.dueTime,
          category: updatedRecord.category,
          priority: updatedRecord.priority,
          completed: updatedRecord.completed,
          assigned_to_rep_id: updatedRecord.assignedToRepId,
          google_calendar_event_id: updatedRecord.googleCalendarEventId,
          google_calendar_synced_at: updatedRecord.googleCalendarSyncedAt,
          updated_at: now,
        })
        .eq('id', reminderId);

      if (error) {
        throw new Error(error.message || 'Failed to update reminder in database.');
      }
    }

    const updatedList = current.map((r) => (r.id === reminderId ? updatedRecord : r));
    localStorage.setItem(`${REMINDERS_STORAGE_KEY}${classId}`, JSON.stringify(updatedList));
    return updatedRecord;
  },

  /**
   * Deletes a reminder from Supabase PostgreSQL and local cache
   */
  async deleteReminder(classId: string, reminderId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase
        .from('reminders')
        .delete()
        .eq('id', reminderId);

      if (error) {
        throw new Error(error.message || 'Failed to delete reminder from database.');
      }
    }

    const current = await this.getReminders(classId);
    const updated = current.filter((r) => r.id !== reminderId);
    localStorage.setItem(`${REMINDERS_STORAGE_KEY}${classId}`, JSON.stringify(updated));
  },
};
