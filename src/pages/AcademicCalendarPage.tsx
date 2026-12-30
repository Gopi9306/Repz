import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Edit2,
  FileCheck,
  FileSpreadsheet,
  FileText,
  History,
  Image as ImageIcon,
  Info,
  Layers,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repzKeys } from '../lib/queryClient';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  AcademicCalendar,
  AcademicYear,
  CalendarDateEntry,
  CalendarOverride,
  CalendarOverrideType,
} from '../types';
import { calendarService } from '../services/calendarService';
import { calendarParserService } from '../services/calendarParserService';
import { formatDateDisplayIST, getTodayDateIST } from '../utils/retentionUtils';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { StatTile } from '../components/ui/StatTile';
import { Toast } from '../components/ui/Toast';

export const AcademicCalendarPage: React.FC = () => {
  const { activeRep, classProfile } = useAuth();
  const classId = classProfile.id;
  const qc = useQueryClient();
  const hasMountedRef = useRef(false);

  // 1. Academic Years & Calendars State
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [selectedAYCode, setSelectedAYCode] = useState<string>('2026-2027');
  const [calendars, setCalendars] = useState<AcademicCalendar[]>([]);
  const [selectedCalendar, setSelectedCalendar] = useState<AcademicCalendar | null>(null);
  const [calendarEntries, setCalendarEntries] = useState<CalendarDateEntry[]>([]);
  const [overrides, setOverrides] = useState<CalendarOverride[]>([]);

  // 2. Active Tab
  const [activeTab, setActiveTab] = useState<'entries' | 'upload' | 'overrides' | 'history'>('entries');

  // 3. Upload & Extraction State
  const [pendingUploadFile, setPendingUploadFile] = useState<File | null>(null);
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractProgress, setExtractProgress] = useState<{ percent: number; status: string }>({
    percent: 0,
    status: '',
  });
  const [extractedDraftEntries, setExtractedDraftEntries] = useState<CalendarDateEntry[]>([]);
  const [extractedMetadata, setExtractedMetadata] = useState<{
    fileName: string;
    fileType: 'pdf' | 'excel' | 'image';
    fileSize: number;
    detectedAY: string;
    workingDays: number;
    holidays: number;
    uncertainCount: number;
    warnings: string[];
  } | null>(null);

  // Replacement & Manual Delete State
  const [replaceTargetCalendar, setReplaceTargetCalendar] = useState<AcademicCalendar | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [calendarToDelete, setCalendarToDelete] = useState<AcademicCalendar | null>(null);
  const [isDeletingCalendar, setIsDeletingCalendar] = useState(false);

  // 4. Verification & Filter State
  const [entryFilter, setEntryFilter] = useState<'all' | 'uncertain' | 'working' | 'holidays'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<CalendarDateEntry>>({});

  // 5. Modals State
  const [activateConfirmOpen, setActivateConfirmOpen] = useState(false);
  const [calendarToActivate, setCalendarToActivate] = useState<AcademicCalendar | null>(null);
  const [overrideModalOpen, setOverrideModalOpen] = useState(false);
  const [overrideDate, setOverrideDate] = useState(() => getTodayDateIST());
  const [overrideType, setOverrideType] = useState<CalendarOverrideType>('holiday');
  const [overrideDayOrder, setOverrideDayOrder] = useState('A');
  const [overrideIsHoliday, setOverrideIsHoliday] = useState(true);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideToDelete, setOverrideToDelete] = useState<CalendarOverride | null>(null);
  const [isDeletingOverride, setIsDeletingOverride] = useState(false);
  const [toastState, setToastState] = useState<{
    message: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);
  const setToastMessage = (msg: string | null, type: 'success' | 'info' | 'error' = 'success') => {
    setToastState(msg ? { message: msg, type } : null);
  };

  // Load Data
  const loadCalendarData = async () => {
    try {
      const [ayList, calList, ovrList] = await Promise.all([
        calendarService.getAcademicYears(),
        calendarService.getCalendarsForClass(classId),
        calendarService.getOverrides(classId),
      ]);

      setAcademicYears(ayList);
      setCalendars(calList);
      setOverrides(ovrList);

      const active = calList.find((c) => c.status === 'active' && c.academicYearCode === selectedAYCode) ||
        calList.find((c) => c.status === 'active') || calList[0] || null;

      setSelectedCalendar(active);

      if (active) {
        const entries = await calendarService.getCalendarEntries(active.id);
        setCalendarEntries(entries);
      } else {
        setCalendarEntries([]);
      }
      if (hasMountedRef.current) {
        qc.invalidateQueries({ queryKey: ['repz', classId, 'date-status'] });
        qc.invalidateQueries({ queryKey: repzKeys.calendars(classId) });
      }
      hasMountedRef.current = true;
    } catch (err) {
      console.error('Error loading calendar data:', err);
    }
  };

  useEffect(() => {
    loadCalendarData();

    const client = supabase;
    if (isSupabaseConfigured && client) {
      const channel = client
        .channel(`calendar-realtime-${classId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'academic_calendars', filter: `class_id=eq.${classId}` },
          () => loadCalendarData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'calendar_overrides', filter: `class_id=eq.${classId}` },
          () => loadCalendarData()
        )
        .subscribe();

      return () => {
        client.removeChannel(channel);
      };
    }
  }, [classId, selectedAYCode]);

  // Handle Academic Year Change
  const handleSelectAcademicYear = async (code: string) => {
    setSelectedAYCode(code);
    const matchedCal = calendars.find((c) => c.academicYearCode === code && c.status === 'active') ||
      calendars.find((c) => c.academicYearCode === code) || null;

    setSelectedCalendar(matchedCal);
    if (matchedCal) {
      const entries = await calendarService.getCalendarEntries(matchedCal.id);
      setCalendarEntries(entries);
    } else {
      setCalendarEntries([]);
    }
  };

  // Switch Selected Calendar Version
  const handleSelectCalendarVersion = async (cal: AcademicCalendar) => {
    setSelectedCalendar(cal);
    const entries = await calendarService.getCalendarEntries(cal.id);
    setCalendarEntries(entries);
    setActiveTab('entries');
  };

  // Handle File Upload & Extraction -> Stage for Validation & Preview BEFORE activation
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPendingUploadFile(file);
    setIsExtracting(true);
    setExtractProgress({ percent: 15, status: 'Analyzing & validating calendar file...' });

    try {
      const result = await calendarParserService.parseCalendarFile(file, (percent, status) => {
        setExtractProgress({ percent, status });
      });

      if (!result.entries || result.entries.length === 0) {
        throw new Error('No valid dates or day-order rows could be parsed from the uploaded file.');
      }

      const detectedAY = result.detectedAcademicYearCode || selectedAYCode;
      setExtractedDraftEntries(result.entries);
      setExtractedMetadata({
        fileName: file.name,
        fileType: result.fileType,
        fileSize: file.size,
        detectedAY,
        workingDays: result.summary.workingDays,
        holidays: result.summary.holidays,
        uncertainCount: result.summary.uncertainCount,
        warnings: result.warnings || [],
      });

      setToastMessage(
        `Parsed ${result.summary.totalDays} days from "${file.name}". Review the preview below and confirm activation.`
      );
    } catch (err: unknown) {
      console.error('Extraction error:', err);
      setPendingUploadFile(null);
      setExtractedDraftEntries([]);
      setExtractedMetadata(null);
      const msg = err instanceof Error ? err.message : 'Failed to parse calendar file.';
      setToastMessage(msg);
    } finally {
      setIsExtracting(false);
      e.target.value = '';
    }
  };

  // Start Replacement Flow (preserves existing calendar until new file is uploaded and activated)
  const handleStartReplaceCalendar = (target: AcademicCalendar) => {
    setReplaceTargetCalendar(target);
    setExtractedDraftEntries([]);
    setExtractedMetadata(null);
    setPendingUploadFile(null);
    setActiveTab('upload');
  };

  // Quick Baseline Generator (staged for preview before activation)
  const handleLoadSample2026Calendar = async () => {
    setPendingUploadFile(null);
    setIsExtracting(true);
    setExtractProgress({ percent: 50, status: 'Preparing 2026–2027 calendar preview...' });
    try {
      const sampleEntries = calendarParserService.generateBaselineAcademicYearCalendar('2026-2027');
      setExtractedDraftEntries(sampleEntries);
      setExtractedMetadata({
        fileName: 'College_Academic_Calendar_2026-2027.xlsx',
        fileType: 'excel',
        fileSize: 48500,
        detectedAY: '2026-2027',
        workingDays: sampleEntries.filter((e) => !e.isHoliday).length,
        holidays: sampleEntries.filter((e) => e.isHoliday).length,
        uncertainCount: sampleEntries.filter((e) => e.isUncertain).length,
        warnings: [],
      });
      setToastMessage('Calendar preview ready. Review and confirm activation below.');
    } catch (err: unknown) {
      console.error('Error preparing calendar preview:', err);
      setToastMessage(err instanceof Error ? err.message : 'Failed to prepare calendar preview.');
    } finally {
      setIsExtracting(false);
    }
  };

  // Save & Activate Extracted Draft Calendar (only replaces old calendar AFTER activation succeeds)
  const handleSaveExtractedDraft = async () => {
    if (!extractedMetadata || extractedDraftEntries.length === 0) return;

    setIsSavingDraft(true);
    try {
      const ay = await calendarService.ensureAcademicYear(extractedMetadata.detectedAY);
      const savedCal = await calendarService.saveDraftCalendar(
        classId,
        ay.id,
        ay.code,
        extractedMetadata.fileName,
        extractedMetadata.fileType,
        extractedMetadata.fileSize,
        extractedDraftEntries,
        activeRep.id,
        activeRep.fullName,
        pendingUploadFile || undefined
      );

      let activated = false;
      if (savedCal.uncertainCount === 0) {
        await calendarService.activateCalendar(classId, savedCal.id);
        savedCal.status = 'active';
        activated = true;

        // Only remove the replaced calendar AFTER new replacement is uploaded and activated
        if (replaceTargetCalendar && replaceTargetCalendar.id !== savedCal.id) {
          await calendarService.deleteCalendar(classId, replaceTargetCalendar.id);
        }
      }

      const updatedList = await calendarService.getCalendarsForClass(classId);
      setCalendars(updatedList);
      setSelectedCalendar(savedCal);
      setCalendarEntries(extractedDraftEntries);
      setSelectedAYCode(extractedMetadata.detectedAY);
      setExtractedMetadata(null);
      setExtractedDraftEntries([]);
      setPendingUploadFile(null);
      setReplaceTargetCalendar(null);
      setActiveTab('entries');

      setToastMessage(
        activated
          ? `Calendar "${savedCal.fileName}" saved and activated for AY ${savedCal.academicYearCode}!`
          : `Saved calendar v${savedCal.version} as DRAFT (${savedCal.uncertainCount} uncertain entries). Resolve uncertain dates before activating.`
      );
    } catch (err: unknown) {
      console.error('Error saving calendar:', err);
      setToastMessage(err instanceof Error ? err.message : 'Failed to save calendar.');
    } finally {
      setIsSavingDraft(false);
    }
  };

  // Manual Delete Selected Academic Calendar & Uploaded File
  const handleConfirmDeleteCalendar = async () => {
    if (!calendarToDelete) return;
    setIsDeletingCalendar(true);
    try {
      const deletedName = calendarToDelete.fileName;
      await calendarService.deleteCalendar(classId, calendarToDelete.id);
      setCalendarToDelete(null);
      await loadCalendarData();
      setToastMessage(
        `Deleted Academic Calendar "${deletedName}". Student records, attendance history, and reminders remain intact.`
      );
    } catch (err: unknown) {
      setToastMessage(err instanceof Error ? err.message : 'Failed to delete academic calendar.');
    } finally {
      setIsDeletingCalendar(false);
    }
  };

  // Save Inline Edit for a Date Entry
  const handleSaveEntryEdit = async (entryId: string) => {
    const updated = calendarEntries.map((e) => {
      if (e.id === entryId) {
        const isHol = editForm.isHoliday ?? e.isHoliday;
        const doVal = isHol ? '' : (editForm.dayOrder ?? e.dayOrder);
        const isUncertain = !isHol && !doVal;
        return {
          ...e,
          ...editForm,
          isHoliday: isHol,
          dayOrder: doVal,
          isUncertain,
          uncertainReason: isUncertain ? 'Day order not specified.' : '',
        };
      }
      return e;
    });

    setCalendarEntries(updated);
    setEditingEntryId(null);
    setEditForm({});

    if (selectedCalendar) {
      await calendarService.updateCalendarEntries(classId, selectedCalendar.id, updated);
      const updatedList = await calendarService.getCalendarsForClass(classId);
      setCalendars(updatedList);
    }
    setToastMessage('Entry updated.');
  };

  // Activate Calendar
  const handleConfirmActivate = async () => {
    if (!calendarToActivate) return;
    try {
      await calendarService.activateCalendar(classId, calendarToActivate.id);
      setActivateConfirmOpen(false);
      setCalendarToActivate(null);
      await loadCalendarData();
      setToastMessage(`Calendar version ${calendarToActivate.version} is now ACTIVE for ${selectedAYCode}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to activate calendar.';
      setToastMessage(msg);
    }
  };

  // Add Date Override Submit
  const handleSaveOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideDate || !overrideReason.trim()) return;

    try {
      const saved = await calendarService.saveOverride(classId, {
        classId,
        date: overrideDate,
        overrideType,
        dayOrder: overrideIsHoliday ? '' : overrideDayOrder,
        isHoliday: overrideIsHoliday,
        reason: overrideReason.trim(),
        approvedByRepId: activeRep.id,
        approvedByRepName: activeRep.fullName,
      });

      const updated = await calendarService.getOverrides(classId);
      setOverrides(updated);
      setOverrideModalOpen(false);
      setOverrideReason('');
      setToastMessage(`Override recorded for ${formatDateDisplayIST(saved.date)}.`);
    } catch (err) {
      console.error('Error saving override:', err);
      setToastMessage('Failed to save date override.');
    }
  };

  // Confirm Delete Date Override (also deletes attendance records on that overridden date)
  const handleConfirmDeleteOverride = async () => {
    if (!overrideToDelete) return;
    setIsDeletingOverride(true);
    try {
      const res = await calendarService.deleteOverride(classId, overrideToDelete.date);
      setOverrides((prev) => prev.filter((o) => o.date !== overrideToDelete.date));
      await Promise.all([
        qc.invalidateQueries({ queryKey: repzKeys.dateStatus(classId, overrideToDelete.date) }),
        qc.invalidateQueries({ queryKey: repzKeys.dailyDayOrder(classId, overrideToDelete.date) }),
        qc.invalidateQueries({ queryKey: repzKeys.dateSessions(classId, overrideToDelete.date) }),
        qc.invalidateQueries({ queryKey: repzKeys.allSessions(classId) }),
        qc.invalidateQueries({ queryKey: repzKeys.students(classId) }),
        qc.invalidateQueries({ queryKey: repzKeys.calendars(classId) }),
      ]);
      const deletedDate = overrideToDelete.date;
      setOverrideToDelete(null);
      setToastMessage(
        res.deletedSessionsCount > 0
          ? `Override for ${deletedDate} deleted along with ${res.deletedSessionsCount} associated attendance session(s). Original calendar day order restored.`
          : `Override for ${deletedDate} deleted. Original calendar day order restored.`
      );
    } catch (err: unknown) {
      console.error('Failed to delete override:', err);
      setToastMessage(
        err instanceof Error ? err.message : 'Failed to delete date override.',
        'error'
      );
    } finally {
      setIsDeletingOverride(false);
    }
  };

  // Filtered Entries for Table Display
  const displayedEntries = useMemo(() => {
    let list = calendarEntries;

    if (entryFilter === 'uncertain') {
      list = list.filter((e) => e.isUncertain);
    } else if (entryFilter === 'working') {
      list = list.filter((e) => !e.isHoliday);
    } else if (entryFilter === 'holidays') {
      list = list.filter((e) => e.isHoliday);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (e) =>
          e.date.includes(q) ||
          e.weekday.toLowerCase().includes(q) ||
          e.dayOrder.toLowerCase().includes(q) ||
          (e.holidayName && e.holidayName.toLowerCase().includes(q)) ||
          (e.remarks && e.remarks.toLowerCase().includes(q))
      );
    }

    return list;
  }, [calendarEntries, entryFilter, searchQuery]);

  const uncertainEntriesCount = calendarEntries.filter((e) => e.isUncertain).length;

  return (
    <div className="space-y-4 sm:space-y-5">
      <div>
        <Link
          to="/schedule"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0878D1] transition-colors hover:underline dark:text-[#66B8FA]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Academic Schedule
        </Link>
      </div>
      {/* ========================================================================= */}
      {/* 1. COMPACT CALENDAR TOOLBAR & ACADEMIC YEAR SELECTOR                      */}
      {/* ========================================================================= */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {selectedCalendar?.status === 'active' ? (
            <Badge variant="success" dot>
              Active Calendar (v{selectedCalendar.version})
            </Badge>
          ) : selectedCalendar ? (
            <Badge variant="warning">
              Draft v{selectedCalendar.version}
            </Badge>
          ) : (
            <Badge variant="absent">No Calendar Uploaded</Badge>
          )}
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {classProfile.classCode}
          </span>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <select
            value={selectedAYCode}
            onChange={(e) => handleSelectAcademicYear(e.target.value)}
            className="h-9 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 shadow-2xs focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-100"
          >
            {academicYears.map((ay) => (
              <option key={ay.id} value={ay.code}>
                AY {ay.code} {ay.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>

          <Button
            size="sm"
            onClick={() => setActiveTab('upload')}
            leftIcon={<Upload className="h-3.5 w-3.5" />}
          >
            Upload Calendar
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setOverrideModalOpen(true)}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Date Override
          </Button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* ACTIVE CONFIGURATION LIFECYCLE BAR (1 Year / 12 Months — Informational)   */}
      {/* ========================================================================= */}
      {selectedCalendar && (
        <Card>
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                <CalendarDays className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {selectedCalendar.fileName}
                  </span>
                  <Badge variant="primary">Expected Usage: 1 Year (12 Months)</Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Uploaded{' '}
                  <strong className="text-slate-800 dark:text-slate-100">
                    {formatDateDisplayIST(selectedCalendar.createdAt.split('T')[0])}
                  </strong>{' '}
                  • AY <strong>{selectedCalendar.academicYearCode}</strong> •{' '}
                  v{selectedCalendar.version} ({selectedCalendar.workingDays} working / {selectedCalendar.holidays} holidays)
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => handleStartReplaceCalendar(selectedCalendar)}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                Replace
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => setCalendarToDelete(selectedCalendar)}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              >
                Delete
              </Button>
            </div>
          </div>
        </Card>
      )}

      {/* ========================================================================= */}
      {/* 2. STATS OVERVIEW CARDS                                                   */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        <StatTile
          label="Total Calendar Days"
          value={selectedCalendar?.totalDays || calendarEntries.length || 0}
          helper={`AY ${selectedAYCode} date span`}
          icon={<CalendarDays className="h-5 w-5" />}
          tone="primary"
        />

        <StatTile
          label="Working Days"
          value={selectedCalendar?.workingDays || calendarEntries.filter((e) => !e.isHoliday).length}
          helper="Instructional day orders"
          icon={<CalendarCheck className="h-5 w-5" />}
          tone="primary"
        />

        <StatTile
          label="Official Holidays"
          value={selectedCalendar?.holidays || calendarEntries.filter((e) => e.isHoliday).length}
          helper="Sundays & declared (*)"
          icon={<Clock className="h-5 w-5" />}
          tone="neutral"
        />

        <StatTile
          label="Needs Verification"
          value={
            <span
              className={
                uncertainEntriesCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {uncertainEntriesCount}
            </span>
          }
          helper={uncertainEntriesCount > 0 ? 'Resolve before activation' : 'All day orders verified'}
          icon={<AlertCircle className="h-5 w-5" />}
          tone={uncertainEntriesCount > 0 ? 'warning' : 'success'}
        />
      </div>

      {/* ========================================================================= */}
      {/* 3. NAVIGATION TABS                                                        */}
      {/* ========================================================================= */}
      <div className="flex flex-col gap-3 border-b border-slate-200 lg:flex-row lg:items-center lg:justify-between dark:border-slate-800">
        <div className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('entries')}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'entries'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Calendar className="h-4 w-4 shrink-0" />
            <span>Date-Wise Day Orders ({calendarEntries.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'upload'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>Upload Calendar</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('overrides')}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'overrides'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>Overrides ({overrides.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'history'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <History className="h-4 w-4 shrink-0" />
            <span>Versions ({calendars.length})</span>
          </button>
        </div>

        {/* Current Active Calendar Badge & Activate Button */}
        {selectedCalendar && (
          <div className="flex shrink-0 items-center gap-2 pb-2 lg:pb-1">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Viewing: <strong>v{selectedCalendar.version}</strong> ({selectedCalendar.status})
            </span>
            {selectedCalendar.status !== 'active' && (
              <Button
                size="sm"
                onClick={() => {
                  setCalendarToActivate(selectedCalendar);
                  setActivateConfirmOpen(true);
                }}
                disabled={selectedCalendar.uncertainCount > 0}
                leftIcon={<Check className="h-3.5 w-3.5" />}
              >
                Activate this Calendar
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: DATE-WISE DAY ORDERS & VERIFICATION TABLE                          */}
      {/* ========================================================================= */}
      {activeTab === 'entries' && (
        <div className="space-y-4">
          {/* Controls: Search, Filters, and Uncertain Notice */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between sm:px-4 dark:border-slate-800 dark:bg-[#111B27]">
            <SearchBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search date, day order, holiday..."
              className="flex-1 sm:max-w-sm"
            />

            {/* Filter Pills */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              <button
                type="button"
                onClick={() => setEntryFilter('all')}
                className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                  entryFilter === 'all'
                    ? 'bg-[#0878D1] text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                }`}
              >
                All ({calendarEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setEntryFilter('uncertain')}
                className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                  entryFilter === 'uncertain'
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                }`}
              >
                Uncertain ({uncertainEntriesCount})
              </button>
              <button
                type="button"
                onClick={() => setEntryFilter('working')}
                className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                  entryFilter === 'working'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                }`}
              >
                Working Days
              </button>
              <button
                type="button"
                onClick={() => setEntryFilter('holidays')}
                className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-all cursor-pointer ${
                  entryFilter === 'holidays'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300'
                }`}
              >
                Holidays (*)
              </button>
            </div>
          </div>

          {uncertainEntriesCount > 0 && (
            <div className="flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800 sm:px-5 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
              <span>
                {uncertainEntriesCount} day order(s) require verification before activation.
              </span>
            </div>
          )}

          {/* Table Container */}
          <Card padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="repz-table">
                <thead className="repz-table-head dark:border-slate-800 dark:bg-[#172434]/80 dark:text-slate-400">
                  <tr>
                    <th className="px-2.5 py-2.5 font-semibold sm:px-4 sm:py-3">Date</th>
                    <th className="hidden px-4 py-3 font-semibold sm:table-cell">Weekday</th>
                    <th className="px-2 py-2.5 font-semibold sm:px-4 sm:py-3">Day Order</th>
                    <th className="px-2 py-2.5 font-semibold sm:px-4 sm:py-3">
                      <span className="sm:hidden">Status</span>
                      <span className="hidden sm:inline">Status / Holiday Indicator</span>
                    </th>
                    <th className="hidden px-4 py-3 font-semibold md:table-cell">Remarks</th>
                    <th className="px-2.5 py-2.5 font-semibold text-right sm:px-4 sm:py-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                  {!selectedCalendar || calendarEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-12 text-center">
                        <CalendarDays className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                        <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                          No Academic Calendar Uploaded for {selectedAYCode}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Upload your official college calendar PDF, Excel (.xlsx/.xls), or image to automatically extract day orders and holidays.
                        </p>
                        <Button
                          size="sm"
                          variant="primary"
                          className="mt-3.5"
                          onClick={() => setActiveTab('upload')}
                          leftIcon={<Upload className="h-4 w-4" />}
                        >
                          Upload Academic Calendar
                        </Button>
                      </td>
                    </tr>
                  ) : displayedEntries.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">
                        No calendar records match the selected filter.
                      </td>
                    </tr>
                  ) : (
                    displayedEntries.map((entry) => {
                      const isEditing = editingEntryId === entry.id;

                      if (isEditing) {
                        return (
                          <tr key={entry.id} className="bg-[#EAF4FC]/60 dark:bg-[#0878D1]/10">
                            <td className="px-2.5 py-2.5 font-mono font-bold text-slate-900 sm:px-4 sm:py-3 dark:text-white">
                              <span>{entry.date}</span>
                              <span className="block font-sans text-[10px] font-normal text-slate-500 sm:hidden">
                                {entry.weekday}
                              </span>
                            </td>
                            <td className="hidden px-4 py-3 text-slate-600 sm:table-cell dark:text-slate-300">
                              {entry.weekday}
                            </td>
                            <td className="px-2 py-2.5 sm:px-4 sm:py-3">
                              <select
                                value={editForm.dayOrder ?? entry.dayOrder}
                                onChange={(e) => setEditForm((prev) => ({ ...prev, dayOrder: e.target.value }))}
                                disabled={editForm.isHoliday ?? entry.isHoliday}
                                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
                              >
                                <option value="">(None)</option>
                                <option value="A">Day Order A</option>
                                <option value="B">Day Order B</option>
                                <option value="C">Day Order C</option>
                                <option value="D">Day Order D</option>
                                <option value="E">Day Order E</option>
                                <option value="F">Day Order F</option>
                              </select>
                            </td>
                            <td className="px-2 py-2.5 sm:px-4 sm:py-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <label className="flex items-center gap-1.5 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editForm.isHoliday ?? entry.isHoliday}
                                    onChange={(e) =>
                                      setEditForm((prev) => ({
                                        ...prev,
                                        isHoliday: e.target.checked,
                                        dayOrder: e.target.checked ? '' : prev.dayOrder,
                                      }))
                                    }
                                    className="rounded-md border-slate-300 text-red-600 focus:ring-red-500"
                                  />
                                  <span className="font-semibold text-red-700 dark:text-red-400">
                                    Holiday (*)
                                  </span>
                                </label>
                                {(editForm.isHoliday ?? entry.isHoliday) && (
                                  <input
                                    type="text"
                                    value={editForm.holidayName ?? entry.holidayName ?? ''}
                                    onChange={(e) =>
                                      setEditForm((prev) => ({ ...prev, holidayName: e.target.value }))
                                    }
                                    placeholder="Holiday name"
                                    className="w-28 sm:w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
                                  />
                                )}
                              </div>
                            </td>
                            <td className="hidden px-4 py-3 md:table-cell">
                              <input
                                type="text"
                                value={editForm.remarks ?? entry.remarks ?? ''}
                                onChange={(e) => setEditForm((prev) => ({ ...prev, remarks: e.target.value }))}
                                placeholder="Remarks..."
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
                              />
                            </td>
                            <td className="px-2.5 py-2.5 text-right sm:px-4 sm:py-3">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSaveEntryEdit(entry.id)}
                                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingEntryId(null);
                                    setEditForm({});
                                  }}
                                  className="rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-300 cursor-pointer dark:bg-slate-700 dark:text-slate-200"
                                >
                                  Cancel
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      return (
                        <tr
                          key={entry.id}
                          className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-[#172434]/50 ${
                            entry.isUncertain
                              ? 'bg-amber-50/50 dark:bg-amber-950/20'
                              : entry.isHoliday
                              ? 'bg-slate-50/40 dark:bg-[#111B27]/40'
                              : ''
                          }`}
                        >
                          <td className="px-2.5 py-2.5 font-mono font-semibold text-slate-900 sm:px-4 sm:py-3 dark:text-slate-100">
                            <span>{formatDateDisplayIST(entry.date)}</span>
                            <span className="block font-sans text-[10px] font-normal text-slate-500 sm:hidden">
                              {entry.weekday}
                            </span>
                          </td>
                          <td className="hidden px-4 py-3 text-slate-600 sm:table-cell dark:text-slate-300">
                            {entry.weekday}
                          </td>
                          <td className="px-2 py-2.5 sm:px-4 sm:py-3">
                            {entry.isHoliday ? (
                              <span className="text-slate-400">—</span>
                            ) : entry.dayOrder ? (
                              <Badge variant="primary">Day Order {entry.dayOrder}</Badge>
                            ) : (
                              <span className="font-semibold text-amber-600 dark:text-amber-400">
                                Missing
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-2.5 sm:px-4 sm:py-3">
                            {entry.isHoliday ? (
                              <span className="inline-flex items-center gap-1.5 font-semibold text-red-600 dark:text-red-400">
                                <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                                {entry.holidayName || 'Holiday (*)'}
                              </span>
                            ) : entry.isSpecialWorkingDay ? (
                              <Badge variant="warning">Special Working Day</Badge>
                            ) : (
                              <span className="text-slate-600 dark:text-slate-400">Instructional Day</span>
                            )}
                          </td>
                          <td className="hidden px-4 py-3 text-slate-500 md:table-cell dark:text-slate-400">
                            {entry.isUncertain ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
                                <AlertTriangle className="h-3 w-3" />
                                {entry.uncertainReason || 'Needs verification'}
                              </span>
                            ) : (
                              entry.remarks || '—'
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingEntryId(entry.id);
                                setEditForm({
                                  dayOrder: entry.dayOrder,
                                  isHoliday: entry.isHoliday,
                                  holidayName: entry.holidayName,
                                  remarks: entry.remarks,
                                });
                              }}
                              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-[#0878D1] cursor-pointer dark:hover:bg-slate-800"
                              title="Edit entry"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: UPLOAD CALENDAR (PDF / EXCEL / OCR IMAGE)                          */}
      {/* ========================================================================= */}
      {activeTab === 'upload' && (
        <div className="space-y-5">
          {replaceTargetCalendar && (
            <div className="flex flex-col gap-2 rounded-2xl border border-[#0878D1]/25 bg-[#EAF4FC]/70 px-4 py-3 text-xs text-[#005A9E] sm:flex-row sm:items-center sm:justify-between dark:border-[#0878D1]/35 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
              <span>
                <strong>Replacing:</strong> {replaceTargetCalendar.fileName} (v{replaceTargetCalendar.version}). Your current active calendar remains preserved until the replacement is validated and activated.
              </span>
              <button
                type="button"
                onClick={() => setReplaceTargetCalendar(null)}
                className="shrink-0 font-bold underline cursor-pointer"
              >
                Cancel Replacement
              </button>
            </div>
          )}

          <Card>
            <div className="space-y-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Upload College Academic Calendar
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Select your college handbook or calendar file. Repz will extract dates, holidays (*), and day-order sequences automatically.
                </p>
              </div>

              {/* Drag and Drop Upload Area */}
              <div className="relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200/90 bg-[#F8FAFC] p-8 text-center transition-all hover:border-[#0878D1]/45 hover:bg-[#F3F7FC] dark:border-slate-700 dark:bg-[#111B27]/40">
                <input
                  type="file"
                  accept=".pdf, .xlsx, .xls, .csv, .jpg, .jpeg, .png, .webp"
                  onChange={handleFileChange}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#0878D1] ring-1 ring-[#0878D1]/15 dark:bg-[#0878D1] dark:text-white dark:ring-0 dark:shadow-md dark:shadow-[#0878D1]/25">
                  <Upload className="h-7 w-7" />
                </div>
                <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
                  Click to select or drag & drop calendar file
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Supports Digital PDFs, Scanned PDFs (OCR), Excel (.xlsx, .xls), & Calendar Images (JPG, PNG)
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <span className="flex items-center gap-1 rounded-md bg-white px-2 py-1 shadow-2xs dark:bg-slate-800">
                    <FileText className="h-3.5 w-3.5 text-red-500" /> Digital PDF
                  </span>
                  <span className="flex items-center gap-1 rounded-md bg-white px-2 py-1 shadow-2xs dark:bg-slate-800">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Excel (.xlsx)
                  </span>
                  <span className="flex items-center gap-1 rounded-md bg-white px-2 py-1 shadow-2xs dark:bg-slate-800">
                    <ImageIcon className="h-3.5 w-3.5 text-[#0878D1]" /> Scanned Image OCR
                  </span>
                </div>
              </div>

              {/* Extraction Progress Indicator */}
              {isExtracting && (
                <div className="space-y-2 rounded-2xl border border-[#0878D1]/20 bg-[#EAF4FC]/70 p-4 dark:border-slate-700 dark:bg-[#172434]">
                  <div className="flex items-center justify-between text-xs font-bold text-[#005A9E] dark:text-[#7CC4FA]">
                    <span className="flex items-center gap-2">
                      <RefreshCw className="h-4 w-4 animate-spin text-[#0878D1]" />
                      {extractProgress.status}
                    </span>
                    <span>{extractProgress.percent}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div
                      className="h-full bg-[#0878D1] transition-all duration-300"
                      style={{ width: `${extractProgress.percent}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Quick Sample Button */}
              <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500">
                  Want to test right now with official college day orders?
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={handleLoadSample2026Calendar}
                  leftIcon={<Sparkles className="h-3.5 w-3.5 text-[#0878D1]" />}
                >
                  Load Official 2026–2027 Calendar
                </Button>
              </div>
            </div>
          </Card>

          {/* Extracted Draft Review Preview (Before Saving / Activation) */}
          {extractedDraftEntries.length > 0 && extractedMetadata && (
            <Card className="border-emerald-200 bg-emerald-50/20 dark:border-emerald-900/50">
              <div className="space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                      <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                        Validation &amp; Preview ({extractedDraftEntries.length} Dates)
                      </h4>
                      <Badge variant="primary">AY {extractedMetadata.detectedAY}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      File: <strong>{extractedMetadata.fileName}</strong> •{' '}
                      {extractedMetadata.workingDays} Working Days • {extractedMetadata.holidays} Holidays •{' '}
                      {extractedMetadata.uncertainCount} Uncertain
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        setExtractedDraftEntries([]);
                        setExtractedMetadata(null);
                        setPendingUploadFile(null);
                        setReplaceTargetCalendar(null);
                      }}
                      disabled={isSavingDraft}
                    >
                      Discard
                    </Button>
                    <Button
                      onClick={handleSaveExtractedDraft}
                      disabled={isSavingDraft}
                      leftIcon={<FileCheck className="h-4 w-4" />}
                    >
                      {isSavingDraft
                        ? 'Saving...'
                        : extractedMetadata.uncertainCount > 0
                          ? 'Save Draft for Review'
                          : replaceTargetCalendar
                            ? 'Confirm & Replace Calendar'
                            : 'Confirm & Activate Calendar'}
                    </Button>
                  </div>
                </div>

                {/* Preview Table (first 25 entries) */}
                <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#111B27] dark:shadow-none">
                  <table className="repz-table">
                    <thead className="repz-table-head sticky top-0 text-[10px] uppercase dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2.5">Date</th>
                        <th className="px-3 py-2.5">Weekday</th>
                        <th className="px-3 py-2.5">Day Order</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                      {extractedDraftEntries.slice(0, 25).map((entry) => (
                        <tr key={entry.id}>
                          <td className="px-3 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {formatDateDisplayIST(entry.date)}
                          </td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{entry.weekday}</td>
                          <td className="px-3 py-2">
                            {entry.isHoliday ? '—' : entry.dayOrder ? `Day Order ${entry.dayOrder}` : 'Missing'}
                          </td>
                          <td className="px-3 py-2">
                            {entry.isHoliday ? (
                              <span className="font-semibold text-red-600 dark:text-red-400">
                                {entry.holidayName || 'Holiday (*)'}
                              </span>
                            ) : entry.isUncertain ? (
                              <span className="font-semibold text-amber-600 dark:text-amber-400">Needs Verification</span>
                            ) : (
                              <span className="text-slate-600 dark:text-slate-400">Instructional Day</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: SPECIAL CHANGES & DATE-SPECIFIC OVERRIDES                          */}
      {/* ========================================================================= */}
      {activeTab === 'overrides' && (
        <div className="space-y-4">
          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Date-Specific Overrides
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Override priority: <strong>1. Approved Override</strong> &rarr;{' '}
                  <strong>2. Academic Calendar Entry</strong> &rarr;{' '}
                  <strong>3. Not Found</strong>.
                </p>
              </div>

              <Button
                onClick={() => setOverrideModalOpen(true)}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                Add Date Override
              </Button>
            </div>
          </Card>

          <Card padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="repz-table">
                <thead className="repz-table-head dark:border-slate-800 dark:bg-[#172434]/80 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Override Type</th>
                    <th className="px-4 py-3 font-semibold">Day Order / Status</th>
                    <th className="px-4 py-3 font-semibold">Reason</th>
                    <th className="px-4 py-3 font-semibold">Approved By</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                  {overrides.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">
                        No special date overrides active. Regular academic calendar entries apply.
                      </td>
                    </tr>
                  ) : (
                    overrides.map((ovr) => (
                      <tr key={ovr.id} className="hover:bg-slate-50/80 dark:hover:bg-[#172434]/50">
                        <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                          {formatDateDisplayIST(ovr.date)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge
                            variant={
                              ovr.overrideType === 'holiday'
                                ? 'absent'
                                : ovr.overrideType === 'rescheduled_working_day'
                                ? 'success'
                                : 'primary'
                            }
                          >
                            {ovr.overrideType.replace(/_/g, ' ')}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          {ovr.isHoliday ? (
                            <span className="font-semibold text-red-600 dark:text-red-400">
                              HOLIDAY
                            </span>
                          ) : (
                            <Badge variant="primary">Day Order {ovr.dayOrder}</Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                          {ovr.reason}
                        </td>
                        <td className="px-4 py-3 text-slate-500">
                          {ovr.approvedByRepName}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => setOverrideToDelete(ovr)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50 cursor-pointer dark:text-red-400 dark:hover:bg-red-950/50"
                            title="Delete override"
                            aria-label={`Delete override for ${ovr.date}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Delete</span>
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: CALENDAR VERSIONS & ARCHIVES                                       */}
      {/* ========================================================================= */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <Card>
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Calendar Upload History &amp; Versions
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Historical calendars remain permanently preserved. You can inspect previous versions or activate a corrected upload.
            </p>
          </Card>

          <div className="space-y-3">
            {calendars.map((cal) => (
              <div
                key={cal.id}
                className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 transition-all ${
                  cal.status === 'active'
                    ? 'border-emerald-300 bg-emerald-50/30 dark:border-emerald-800/60 dark:bg-emerald-950/20'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111B27]'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                      cal.status === 'active'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <Layers className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        Version {cal.version}: {cal.fileName}
                      </span>
                      <Badge
                        variant={
                          cal.status === 'active'
                            ? 'success'
                            : cal.status === 'verified'
                            ? 'primary'
                            : 'neutral'
                        }
                      >
                        {cal.status.toUpperCase()}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        Academic Year: <strong>{cal.academicYearCode}</strong>
                      </span>
                    </div>

                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Uploaded by {cal.uploadedByRepName} • {cal.workingDays} working days •{' '}
                      {cal.holidays} holidays • {cal.uncertainCount} uncertain
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleSelectCalendarVersion(cal)}
                  >
                    View Entries
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleStartReplaceCalendar(cal)}
                    leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                  >
                    Replace
                  </Button>
                  {cal.status !== 'active' && (
                    <Button
                      size="sm"
                      onClick={() => {
                        setCalendarToActivate(cal);
                        setActivateConfirmOpen(true);
                      }}
                      disabled={cal.uncertainCount > 0}
                    >
                      Activate
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setCalendarToDelete(cal)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: ACTIVATE CONFIRMATION                                            */}
      {/* ========================================================================= */}
      <Modal
        open={activateConfirmOpen}
        onClose={() => setActivateConfirmOpen(false)}
        title="Activate Academic Calendar"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl bg-[#EAF4FC] p-3 text-xs text-[#005A9E] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
            <Info className="h-4.5 w-4.5 shrink-0" />
            <p>
              Activating <strong>Version {calendarToActivate?.version}</strong> will automatically make it the authoritative calendar for Academic Year <strong>{calendarToActivate?.academicYearCode}</strong>. Attendance day orders will strictly follow this calendar.
            </p>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-300">
            Any previously active calendar for this academic year will be safely archived and preserved in history.
          </p>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setActivateConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button onClick={handleConfirmActivate}>
              Confirm &amp; Activate
            </Button>
          </div>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 2: ADD DATE-SPECIFIC OVERRIDE                                       */}
      {/* ========================================================================= */}
      <Modal
        open={overrideModalOpen}
        onClose={() => setOverrideModalOpen(false)}
        title="Add Date-Specific Calendar Override"
        subtitle="Overrides supersede academic calendar entries for unexpected holidays or rescheduled days."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleSaveOverrideSubmit} className="space-y-4">
          <div>
            <label className="repz-label">
              Override Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              required
              value={overrideDate}
              onChange={(e) => setOverrideDate(e.target.value)}
              className="repz-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="repz-label">Override Type</label>
              <select
                value={overrideType}
                onChange={(e) => {
                  const t = e.target.value as CalendarOverrideType;
                  setOverrideType(t);
                  setOverrideIsHoliday(t === 'holiday');
                }}
                className="repz-input"
              >
                <option value="holiday">Holiday (Rain / Local)</option>
                <option value="rescheduled_working_day">Rescheduled Working Day</option>
                <option value="day_order_change">Day Order Change</option>
                <option value="special_event">Special College Event</option>
              </select>
            </div>

            <div>
              <label className="repz-label">Day Order</label>
              <select
                value={overrideDayOrder}
                onChange={(e) => setOverrideDayOrder(e.target.value)}
                disabled={overrideIsHoliday}
                className="repz-input disabled:opacity-50"
              >
                <option value="A">Day Order A</option>
                <option value="B">Day Order B</option>
                <option value="C">Day Order C</option>
                <option value="D">Day Order D</option>
                <option value="E">Day Order E</option>
                <option value="F">Day Order F</option>
              </select>
            </div>
          </div>

          <div>
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={overrideIsHoliday}
                onChange={(e) => setOverrideIsHoliday(e.target.checked)}
                className="h-4 w-4 rounded-md border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>Mark as Holiday (Disables regular attendance)</span>
            </label>
          </div>

          <div>
            <label className="repz-label">
              Reason / Circular Details <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g., Heavy rain holiday declared by District Collector"
              className="repz-input"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOverrideModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">
              Save Override
            </Button>
          </div>
        </form>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 3: CONFIRM MANUAL DELETE ACADEMIC CALENDAR                          */}
      {/* ========================================================================= */}
      <Modal
        open={Boolean(calendarToDelete)}
        onClose={() => setCalendarToDelete(null)}
        title="Delete Academic Calendar"
        subtitle="Manual deletion confirmation — no automatic deletion or expiry is used."
        maxWidthClass="max-w-md"
      >
        {calendarToDelete && (
          <div className="space-y-4">
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <p className="font-bold">
                Delete &ldquo;{calendarToDelete.fileName}&rdquo; (v{calendarToDelete.version} — AY {calendarToDelete.academicYearCode})?
              </p>
              <p className="mt-1 leading-relaxed text-red-700 dark:text-red-300">
                Only this selected academic calendar configuration and its associated uploaded file will be deleted. Student records, attendance history, representative accounts, and reminders will remain completely intact.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCalendarToDelete(null)}
                disabled={isDeletingCalendar}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={handleConfirmDeleteCalendar}
                disabled={isDeletingCalendar}
                leftIcon={<Trash2 className="h-4 w-4" />}
              >
                {isDeletingCalendar ? 'Deleting...' : 'Delete Calendar'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Date Override Confirmation Modal */}
      <Modal
        open={Boolean(overrideToDelete)}
        onClose={() => {
          if (!isDeletingOverride) setOverrideToDelete(null);
        }}
        title="Delete Date Override"
        subtitle={
          overrideToDelete
            ? `Overridden Date: ${formatDateDisplayIST(overrideToDelete.date)} (${overrideToDelete.date})`
            : ''
        }
        maxWidthClass="max-w-md"
      >
        {overrideToDelete && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Are you sure you want to delete this date override? All attendance records associated with this override will also be permanently deleted.
            </p>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOverrideToDelete(null)}
                disabled={isDeletingOverride}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={handleConfirmDeleteOverride}
                disabled={isDeletingOverride}
                leftIcon={<Trash2 className="h-4 w-4" />}
              >
                {isDeletingOverride ? 'Deleting...' : 'Delete Override'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Toast Notification */}
      {toastState && (
        <Toast
          message={toastState.message}
          type={toastState.type}
          onDismiss={() => setToastState(null)}
        />
      )}
    </div>
  );
};
