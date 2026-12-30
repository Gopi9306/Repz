import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type {
  TrackerActivity,
  TrackerColumn,
  TrackerColumnConfig,
  TrackerColumnDraft,
  TrackerColumnOption,
  TrackerColumnType,
  TrackerEntry,
} from '../types';
import { assertOnlineForServerAction } from '../utils/networkGuard';
import {
  normalizeEntryValueForColumn,
  normalizeTrackerConfig,
  normalizeTrackerOptions,
} from '../utils/trackerUtils';

const TRACKER_LOCAL_ACTIVITIES_KEY = 'repz_tracker_activities_';
const TRACKER_LOCAL_COLUMNS_KEY = 'repz_tracker_columns_';
const TRACKER_LOCAL_ENTRIES_KEY = 'repz_tracker_entries_';

function generateLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function mapActivityRow(d: {
  id: string;
  class_id: string;
  name: string;
  description?: string | null;
  created_by_rep_id?: string | null;
  created_at: string;
  updated_at: string;
}): TrackerActivity {
  return {
    id: d.id,
    classId: d.class_id,
    name: d.name,
    description: d.description || '',
    createdByRepId: d.created_by_rep_id ?? undefined,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  };
}

function mapColumnRow(d: {
  id: string;
  activity_id: string;
  class_id: string;
  name: string;
  column_type: string;
  options?: unknown;
  config?: unknown;
  is_mandatory?: boolean;
  sort_order?: number;
  created_at: string;
  updated_at: string;
}): TrackerColumn {
  return {
    id: d.id,
    activityId: d.activity_id,
    classId: d.class_id,
    name: d.name,
    columnType: d.column_type as TrackerColumnType,
    options: normalizeTrackerOptions(d.options),
    config: normalizeTrackerConfig(d.config),
    isMandatory: Boolean(d.is_mandatory),
    sortOrder: typeof d.sort_order === 'number' ? d.sort_order : 0,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  };
}

function mapEntryRow(d: {
  id: string;
  activity_id: string;
  column_id: string;
  student_id: string;
  class_id: string;
  value?: string | null;
  updated_by_rep_id?: string | null;
  created_at: string;
  updated_at: string;
}): TrackerEntry {
  return {
    id: d.id,
    activityId: d.activity_id,
    columnId: d.column_id,
    studentId: d.student_id,
    classId: d.class_id,
    value: d.value ?? '',
    updatedByRepId: d.updated_by_rep_id ?? undefined,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  };
}

function readLocalList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeLocalList<T>(key: string, items: T[]): void {
  localStorage.setItem(key, JSON.stringify(items));
}

export const trackerService = {
  // ---------------------------------------------------------------------------
  // ACTIVITIES CRUD
  // ---------------------------------------------------------------------------

  async getActivities(classId: string): Promise<TrackerActivity[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('tracker_activities')
        .select('*')
        .eq('class_id', classId)
        .order('created_at', { ascending: false });

      if (error) {
        throw new Error(error.message || 'Unable to load tracking activities.');
      }
      return (data || []).map(mapActivityRow);
    }

    return readLocalList<TrackerActivity>(`${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`);
  },

  async createActivity(
    classId: string,
    payload: { name: string; description?: string; createdByRepId?: string }
  ): Promise<TrackerActivity> {
    const cleanName = payload.name.trim();
    const cleanDescription = (payload.description || '').trim();
    if (!cleanName) {
      throw new Error('Activity name is required.');
    }

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('create an activity');
      const { data, error } = await supabase
        .from('tracker_activities')
        .insert({
          class_id: classId,
          name: cleanName,
          description: cleanDescription,
          created_by_rep_id: payload.createdByRepId || null,
        })
        .select('*')
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error(`An activity named "${cleanName}" already exists for this class.`);
        }
        throw new Error(error.message || 'Failed to create tracking activity.');
      }
      return mapActivityRow(data);
    }

    const existing = readLocalList<TrackerActivity>(`${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`);
    if (existing.some((a) => a.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`An activity named "${cleanName}" already exists for this class.`);
    }
    const now = new Date().toISOString();
    const created: TrackerActivity = {
      id: generateLocalId('act'),
      classId,
      name: cleanName,
      description: cleanDescription,
      createdByRepId: payload.createdByRepId,
      createdAt: now,
      updatedAt: now,
    };
    writeLocalList(`${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`, [created, ...existing]);
    return created;
  },

  async updateActivity(
    classId: string,
    activityId: string,
    payload: { name: string; description?: string }
  ): Promise<TrackerActivity> {
    const cleanName = payload.name.trim();
    const cleanDescription = (payload.description || '').trim();
    if (!cleanName) {
      throw new Error('Activity name is required.');
    }

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('update an activity');
      const { data, error } = await supabase
        .from('tracker_activities')
        .update({
          name: cleanName,
          description: cleanDescription,
        })
        .eq('id', activityId)
        .eq('class_id', classId)
        .select('*')
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error(`Another activity named "${cleanName}" already exists.`);
        }
        throw new Error(error.message || 'Failed to update activity.');
      }
      return mapActivityRow(data);
    }

    const existing = readLocalList<TrackerActivity>(`${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`);
    if (
      existing.some(
        (a) => a.id !== activityId && a.name.trim().toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      throw new Error(`Another activity named "${cleanName}" already exists.`);
    }
    let updated: TrackerActivity | null = null;
    const next = existing.map((a) => {
      if (a.id !== activityId) return a;
      updated = {
        ...a,
        name: cleanName,
        description: cleanDescription,
        updatedAt: new Date().toISOString(),
      };
      return updated;
    });
    if (!updated) throw new Error('Activity not found.');
    writeLocalList(`${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`, next);
    return updated;
  },

  async deleteActivity(classId: string, activityId: string): Promise<void> {
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('delete an activity');
      const { error } = await supabase
        .from('tracker_activities')
        .delete()
        .eq('id', activityId)
        .eq('class_id', classId);

      if (error) {
        throw new Error(error.message || 'Failed to delete activity.');
      }
      return;
    }

    const activities = readLocalList<TrackerActivity>(
      `${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`
    ).filter((a) => a.id !== activityId);
    writeLocalList(`${TRACKER_LOCAL_ACTIVITIES_KEY}${classId}`, activities);

    const cols = readLocalList<TrackerColumn>(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`).filter(
      (c) => c.activityId !== activityId
    );
    writeLocalList(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`, cols);

    const entries = readLocalList<TrackerEntry>(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`).filter(
      (e) => e.activityId !== activityId
    );
    writeLocalList(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`, entries);
  },

  // ---------------------------------------------------------------------------
  // COLUMNS CRUD & ORDERING
  // ---------------------------------------------------------------------------

  async getColumns(classId: string, activityId: string): Promise<TrackerColumn[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('tracker_columns')
        .select('*')
        .eq('class_id', classId)
        .eq('activity_id', activityId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) {
        throw new Error(error.message || 'Unable to load activity columns.');
      }
      return (data || []).map(mapColumnRow);
    }

    return readLocalList<TrackerColumn>(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`)
      .filter((c) => c.activityId === activityId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  },

  async createColumn(
    classId: string,
    activityId: string,
    draft: TrackerColumnDraft,
    existingColumns: TrackerColumn[]
  ): Promise<TrackerColumn[]> {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      throw new Error('Column name is required.');
    }

    const sanitizedOptions: TrackerColumnOption[] =
      draft.columnType === 'status_buttons' || draft.columnType === 'dropdown'
        ? normalizeTrackerOptions(draft.options)
        : [];

    if (
      (draft.columnType === 'status_buttons' || draft.columnType === 'dropdown') &&
      sanitizedOptions.length === 0
    ) {
      throw new Error(
        `Please add at least one option for "${cleanName}".`
      );
    }

    const sanitizedConfig: TrackerColumnConfig = normalizeTrackerConfig(draft.config);
    const orderedExisting = [...existingColumns].sort((a, b) => a.sortOrder - b.sortOrder);
    const insertIdx = Math.max(0, Math.min(draft.position - 1, orderedExisting.length));

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('add a column');
      const { data, error } = await supabase
        .from('tracker_columns')
        .insert({
          activity_id: activityId,
          class_id: classId,
          name: cleanName,
          column_type: draft.columnType,
          options: sanitizedOptions,
          config: sanitizedConfig,
          is_mandatory: draft.isMandatory,
          sort_order: insertIdx,
        })
        .select('*')
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error(`Column "${cleanName}" already exists in this activity.`);
        }
        throw new Error(error.message || 'Failed to add column.');
      }

      const createdCol = mapColumnRow(data);
      const reordered = [...orderedExisting];
      reordered.splice(insertIdx, 0, createdCol);
      return this.persistColumnOrder(classId, activityId, reordered);
    }

    if (
      orderedExisting.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase())
    ) {
      throw new Error(`Column "${cleanName}" already exists in this activity.`);
    }

    const now = new Date().toISOString();
    const createdCol: TrackerColumn = {
      id: generateLocalId('col'),
      activityId,
      classId,
      name: cleanName,
      columnType: draft.columnType,
      options: sanitizedOptions,
      config: sanitizedConfig,
      isMandatory: draft.isMandatory,
      sortOrder: insertIdx,
      createdAt: now,
      updatedAt: now,
    };

    const reordered = [...orderedExisting];
    reordered.splice(insertIdx, 0, createdCol);
    const normalized = reordered.map((c, idx) => ({ ...c, sortOrder: idx }));
    const allCols = readLocalList<TrackerColumn>(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`).filter(
      (c) => c.activityId !== activityId
    );
    writeLocalList(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`, [...allCols, ...normalized]);
    return normalized;
  },

  async updateColumn(
    classId: string,
    activityId: string,
    previousColumn: TrackerColumn,
    draft: TrackerColumnDraft,
    existingColumns: TrackerColumn[],
    existingEntries: TrackerEntry[],
    renamedOptions: Array<{ from: string; to: string }>
  ): Promise<{ columns: TrackerColumn[]; clearedCount: number }> {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      throw new Error('Column name is required.');
    }

    const sanitizedOptions =
      draft.columnType === 'status_buttons' || draft.columnType === 'dropdown'
        ? normalizeTrackerOptions(draft.options)
        : [];

    if (
      (draft.columnType === 'status_buttons' || draft.columnType === 'dropdown') &&
      sanitizedOptions.length === 0
    ) {
      throw new Error(`Please keep at least one option for "${cleanName}".`);
    }

    const sanitizedConfig = normalizeTrackerConfig(draft.config);
    const renameLookup = new Map(
      renamedOptions.map((r) => [r.from.trim().toLowerCase(), r.to])
    );

    // Compute updated/cleared entry operations for this column
    const colEntries = existingEntries.filter(
      (e) => e.columnId === previousColumn.id && e.value.trim() !== ''
    );
    const entriesToUpdate: Array<{ id: string; value: string }> = [];
    const entryIdsToDelete: string[] = [];

    for (const entry of colEntries) {
      const mappedValue = renameLookup.get(entry.value.trim().toLowerCase()) ?? entry.value;
      const check = normalizeEntryValueForColumn(
        { columnType: draft.columnType, options: sanitizedOptions },
        mappedValue
      );
      if (!check.valid) {
        entryIdsToDelete.push(entry.id);
      } else if (check.value !== entry.value) {
        entriesToUpdate.push({ id: entry.id, value: check.value });
      }
    }

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('update a column');

      const { data, error } = await supabase
        .from('tracker_columns')
        .update({
          name: cleanName,
          column_type: draft.columnType,
          options: sanitizedOptions,
          config: sanitizedConfig,
          is_mandatory: draft.isMandatory,
        })
        .eq('id', previousColumn.id)
        .eq('class_id', classId)
        .select('*')
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error(`Another column named "${cleanName}" already exists in this activity.`);
        }
        throw new Error(error.message || 'Failed to update column.');
      }

      // Update renamed entries & clear incompatible entries
      if (entryIdsToDelete.length > 0) {
        const { error: delErr } = await supabase
          .from('tracker_entries')
          .delete()
          .in('id', entryIdsToDelete)
          .eq('class_id', classId);
        if (delErr) {
          throw new Error(delErr.message || 'Failed to clear incompatible column entries.');
        }
      }

      if (entriesToUpdate.length > 0) {
        const byNewVal = new Map<string, string[]>();
        for (const item of entriesToUpdate) {
          const list = byNewVal.get(item.value) || [];
          list.push(item.id);
          byNewVal.set(item.value, list);
        }
        for (const [newVal, ids] of byNewVal.entries()) {
          const { error: updErr } = await supabase
            .from('tracker_entries')
            .update({ value: newVal })
            .in('id', ids)
            .eq('class_id', classId);
          if (updErr) {
            throw new Error(updErr.message || 'Failed to update renamed status entries.');
          }
        }
      }

      const updatedCol = mapColumnRow(data);
      const others = existingColumns
        .filter((c) => c.id !== previousColumn.id)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      const targetIdx = Math.max(0, Math.min(draft.position - 1, others.length));
      others.splice(targetIdx, 0, updatedCol);
      const reordered = await this.persistColumnOrder(classId, activityId, others);
      return { columns: reordered, clearedCount: entryIdsToDelete.length };
    }

    // Local fallback mode
    const others = existingColumns
      .filter((c) => c.id !== previousColumn.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (others.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      throw new Error(`Another column named "${cleanName}" already exists.`);
    }

    const updatedCol: TrackerColumn = {
      ...previousColumn,
      name: cleanName,
      columnType: draft.columnType,
      options: sanitizedOptions,
      config: sanitizedConfig,
      isMandatory: draft.isMandatory,
      updatedAt: new Date().toISOString(),
    };
    const targetIdx = Math.max(0, Math.min(draft.position - 1, others.length));
    others.splice(targetIdx, 0, updatedCol);
    const normalized = others.map((c, idx) => ({ ...c, sortOrder: idx }));
    const allCols = readLocalList<TrackerColumn>(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`).filter(
      (c) => c.activityId !== activityId
    );
    writeLocalList(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`, [...allCols, ...normalized]);

    const deleteSet = new Set(entryIdsToDelete);
    const updateMap = new Map(entriesToUpdate.map((u) => [u.id, u.value]));
    const allEntries = readLocalList<TrackerEntry>(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`)
      .filter((e) => !deleteSet.has(e.id))
      .map((e) => (updateMap.has(e.id) ? { ...e, value: updateMap.get(e.id)! } : e));
    writeLocalList(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`, allEntries);

    return { columns: normalized, clearedCount: entryIdsToDelete.length };
  },

  async persistColumnOrder(
    classId: string,
    activityId: string,
    orderedColumns: TrackerColumn[]
  ): Promise<TrackerColumn[]> {
    const normalized = orderedColumns.map((col, idx) => ({
      ...col,
      sortOrder: idx,
    }));

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('reorder columns');
      for (const col of normalized) {
        const { error } = await supabase
          .from('tracker_columns')
          .update({ sort_order: col.sortOrder })
          .eq('id', col.id)
          .eq('class_id', classId);
        if (error) {
          throw new Error(error.message || 'Failed to save column order.');
        }
      }
      return normalized;
    }

    const otherCols = readLocalList<TrackerColumn>(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`).filter(
      (c) => c.activityId !== activityId
    );
    writeLocalList(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`, [...otherCols, ...normalized]);
    return normalized;
  },

  async deleteColumn(
    classId: string,
    activityId: string,
    columnId: string,
    remainingColumns: TrackerColumn[]
  ): Promise<TrackerColumn[]> {
    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('delete a column');
      const { error } = await supabase
        .from('tracker_columns')
        .delete()
        .eq('id', columnId)
        .eq('class_id', classId);

      if (error) {
        throw new Error(error.message || 'Failed to delete column.');
      }

      const ordered = remainingColumns
        .filter((c) => c.id !== columnId)
        .sort((a, b) => a.sortOrder - b.sortOrder);
      return this.persistColumnOrder(classId, activityId, ordered);
    }

    const remaining = remainingColumns
      .filter((c) => c.id !== columnId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((c, idx) => ({ ...c, sortOrder: idx }));
    const otherCols = readLocalList<TrackerColumn>(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`).filter(
      (c) => c.activityId !== activityId
    );
    writeLocalList(`${TRACKER_LOCAL_COLUMNS_KEY}${classId}`, [...otherCols, ...remaining]);

    const filteredEntries = readLocalList<TrackerEntry>(
      `${TRACKER_LOCAL_ENTRIES_KEY}${classId}`
    ).filter((e) => e.columnId !== columnId);
    writeLocalList(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`, filteredEntries);

    return remaining;
  },

  // ---------------------------------------------------------------------------
  // ENTRIES READ & INLINE UPSERT
  // ---------------------------------------------------------------------------

  async getEntries(classId: string, activityId: string): Promise<TrackerEntry[]> {
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase
        .from('tracker_entries')
        .select('*')
        .eq('class_id', classId)
        .eq('activity_id', activityId);

      if (error) {
        throw new Error(error.message || 'Unable to load tracking entries.');
      }
      return (data || []).map(mapEntryRow);
    }

    return readLocalList<TrackerEntry>(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`).filter(
      (e) => e.activityId === activityId
    );
  },

  async upsertEntry(
    classId: string,
    activityId: string,
    column: TrackerColumn,
    studentId: string,
    rawValue: unknown,
    updatedByRepId?: string
  ): Promise<TrackerEntry | null> {
    const check = normalizeEntryValueForColumn(column, rawValue);
    if (!check.valid) {
      throw new Error(check.error || 'Invalid cell value.');
    }

    if (isSupabaseConfigured && supabase) {
      assertOnlineForServerAction('save tracker entry');

      if (!check.value) {
        const { error } = await supabase
          .from('tracker_entries')
          .delete()
          .eq('class_id', classId)
          .eq('column_id', column.id)
          .eq('student_id', studentId);

        if (error) {
          throw new Error(error.message || 'Failed to clear tracker entry.');
        }
        return null;
      }

      const { data, error } = await supabase
        .from('tracker_entries')
        .upsert(
          {
            activity_id: activityId,
            column_id: column.id,
            student_id: studentId,
            class_id: classId,
            value: check.value,
            updated_by_rep_id: updatedByRepId || null,
          },
          { onConflict: 'column_id,student_id' }
        )
        .select('*')
        .single();

      if (error) {
        throw new Error(error.message || 'Failed to save tracker entry.');
      }
      return mapEntryRow(data);
    }

    const allEntries = readLocalList<TrackerEntry>(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`);
    const filtered = allEntries.filter(
      (e) => !(e.columnId === column.id && e.studentId === studentId)
    );

    if (!check.value) {
      writeLocalList(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`, filtered);
      return null;
    }

    const now = new Date().toISOString();
    const existing = allEntries.find(
      (e) => e.columnId === column.id && e.studentId === studentId
    );
    const saved: TrackerEntry = {
      id: existing?.id || generateLocalId('ent'),
      activityId,
      columnId: column.id,
      studentId,
      classId,
      value: check.value,
      updatedByRepId,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    writeLocalList(`${TRACKER_LOCAL_ENTRIES_KEY}${classId}`, [...filtered, saved]);
    return saved;
  },
};
