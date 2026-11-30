import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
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
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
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
import { StatTile } from '../components/ui/StatTile';
import { Toast } from '../components/ui/Toast';

export const AcademicCalendarPage: React.FC = () => {
  const { activeRep, classProfile } = useAuth();
  const classId = classProfile.id;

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
  } | null>(null);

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
  const [toastMessage, setToastMessage] = useState<string | null>(null);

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
      }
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

  // Handle File Upload & Extraction with Automatic Database Persistence
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setPendingUploadFile(file);
    setIsExtracting(true);
    setExtractProgress({ percent: 10, status: 'Analyzing file format...' });

    try {
      const result = await calendarParserService.parseCalendarFile(file, (percent, status) => {
        setExtractProgress({ percent, status });
      });

      if (!result.entries || result.entries.length === 0) {
        throw new Error('No valid dates or day-order rows could be parsed from the uploaded file.');
      }

      const detectedAY = result.detectedAcademicYearCode || selectedAYCode;
      setExtractProgress({ percent: 75, status: 'Saving calendar records permanently to database...' });

      // Automatically persist to Supabase PostgreSQL immediately so data remains across page refreshes
      const ay = await calendarService.ensureAcademicYear(detectedAY);
      const savedCal = await calendarService.saveDraftCalendar(
        classId,
        ay.id,
        ay.code,
        file.name,
        result.fileType,
        file.size,
        result.entries,
        activeRep.id,
        activeRep.fullName,
        file
      );

      // Auto-activate if verified (0 uncertain entries)
      if (savedCal.uncertainCount === 0) {
        try {
          await calendarService.activateCalendar(classId, savedCal.id);
          savedCal.status = 'active';
        } catch (actErr) {
          console.warn('Auto-activation note:', actErr);
        }
      }

      // Update state
      const updatedList = await calendarService.getCalendarsForClass(classId);
      setCalendars(updatedList);
      setSelectedCalendar(savedCal);
      setCalendarEntries(result.entries);
      setSelectedAYCode(detectedAY);
      setExtractedDraftEntries([]);
      setExtractedMetadata(null);
      setPendingUploadFile(null);
      setActiveTab('entries');

      setToastMessage(
        `Successfully imported & saved ${result.summary.totalDays} calendar days into database! ${
          savedCal.status === 'active' ? 'Calendar is now ACTIVE.' : 'Please review and activate.'
        }`
      );
    } catch (err: unknown) {
      console.error('Extraction/Persistence error:', err);
      const msg = err instanceof Error ? err.message : 'Failed to import and save calendar file.';
      setToastMessage(msg);
    } finally {
      setIsExtracting(false);
      // Reset input element so same file can be re-uploaded if needed
      e.target.value = '';
    }
  };

  // Quick Demo: Load Baseline 2026-2027 Calendar and persist permanently
  const handleLoadSample2026Calendar = async () => {
    setPendingUploadFile(null);
    setIsExtracting(true);
    setExtractProgress({ percent: 30, status: 'Generating official 2026-2027 college calendar...' });
    try {
      const sampleEntries = calendarParserService.generateBaselineAcademicYearCalendar('2026-2027');
      setExtractProgress({ percent: 70, status: 'Saving official calendar to database...' });
      const ay = await calendarService.ensureAcademicYear('2026-2027');
      const savedCal = await calendarService.saveDraftCalendar(
        classId,
        ay.id,
        ay.code,
        'College_Academic_Calendar_2026-2027.xlsx',
        'excel',
        48500,
        sampleEntries,
        activeRep.id,
        activeRep.fullName
      );

      await calendarService.activateCalendar(classId, savedCal.id);
      savedCal.status = 'active';

      const updatedList = await calendarService.getCalendarsForClass(classId);
      setCalendars(updatedList);
      setSelectedCalendar(savedCal);
      setCalendarEntries(sampleEntries);
      setSelectedAYCode('2026-2027');
      setActiveTab('entries');
      setToastMessage('Official 2026-2027 college calendar saved to database and activated!');
    } catch (err: unknown) {
      console.error('Error saving baseline calendar:', err);
      setToastMessage(err instanceof Error ? err.message : 'Failed to load official calendar.');
    } finally {
      setIsExtracting(false);
    }
  };

  // Save Extracted Draft Calendar to Database
  const handleSaveExtractedDraft = async () => {
    if (!extractedMetadata || extractedDraftEntries.length === 0) return;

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

      // Refresh list
      const updatedList = await calendarService.getCalendarsForClass(classId);
      setCalendars(updatedList);
      setSelectedCalendar(savedCal);
      setCalendarEntries(extractedDraftEntries);
      setExtractedMetadata(null);
      setExtractedDraftEntries([]);
      setPendingUploadFile(null);
      setActiveTab('entries');

      setToastMessage(`Saved calendar version ${savedCal.version} as DRAFT. Please review and verify.`);
    } catch (err) {
      console.error('Error saving draft calendar:', err);
      setToastMessage('Failed to save calendar.');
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

  // Delete Date Override
  const handleDeleteOverride = async (dateStr: string) => {
    try {
      await calendarService.deleteOverride(classId, dateStr);
      setOverrides((prev) => prev.filter((o) => o.date !== dateStr));
      setToastMessage(`Override for ${dateStr} removed.`);
    } catch (err) {
      console.error('Failed to delete override:', err);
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
    <div className="space-y-5">
      {/* ========================================================================= */}
      {/* 1. TOP HEADER & ACADEMIC YEAR SELECTOR                                     */}
      {/* ========================================================================= */}
      <Card className="overflow-hidden border-[#0878D1]/20 bg-gradient-to-br from-white via-white to-[#EAF4FC] dark:border-[#0878D1]/30 dark:from-[#111B27] dark:via-[#111B27] dark:to-[#0878D1]/15">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="primary">Academic Calendar</Badge>
              {selectedCalendar?.status === 'active' ? (
                <Badge variant="success" dot>
                  Active Calendar (v{selectedCalendar.version})
                </Badge>
              ) : selectedCalendar ? (
                <Badge variant="warning">
                  Draft Version {selectedCalendar.version}
                </Badge>
              ) : (
                <Badge variant="absent">No Calendar Uploaded</Badge>
              )}
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {classProfile.classCode} • {classProfile.department}
              </span>
            </div>

            <h2 className="font-display text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
              Dynamic Day-Order Calendar
            </h2>
            <p className="text-xs text-slate-600 sm:text-sm dark:text-slate-300">
              Upload and manage college day orders (A, B, C...) for each academic year without code changes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Academic Year Switcher Dropdown */}
            <select
              value={selectedAYCode}
              onChange={(e) => handleSelectAcademicYear(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-xs focus:border-[#0878D1] focus:outline-hidden dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-100"
            >
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.code}>
                  AY {ay.code} {ay.isCurrent ? '(Current)' : ''}
                </option>
              ))}
            </select>

            <Button
              onClick={() => setActiveTab('upload')}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              Upload Calendar
            </Button>
            <Button
              variant="secondary"
              onClick={() => setOverrideModalOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Date Override
            </Button>
          </div>
        </div>
      </Card>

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

        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-[#111B27]">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Needs Verification
            </span>
            <AlertCircle
              className={`h-4.5 w-4.5 ${
                uncertainEntriesCount > 0 ? 'text-amber-500' : 'text-emerald-500'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-display text-2xl font-bold ${
                uncertainEntriesCount > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {uncertainEntriesCount}
            </span>
            <span className="text-xs text-slate-400">uncertain entries</span>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {uncertainEntriesCount > 0
              ? 'Resolve before activation'
              : 'All day orders verified'}
          </p>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 3. NAVIGATION TABS                                                        */}
      {/* ========================================================================= */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('entries')}
            className={`flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'entries'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Calendar className="h-4 w-4" />
            <span>Date-Wise Day Orders ({calendarEntries.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('upload')}
            className={`flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'upload'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Upload className="h-4 w-4" />
            <span>Upload Calendar (PDF / Excel / OCR)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('overrides')}
            className={`flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'overrides'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Sparkles className="h-4 w-4" />
            <span>Special Changes & Overrides ({overrides.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'history'
                ? 'border-[#0878D1] text-[#0878D1] dark:text-[#66B8FA]'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <History className="h-4 w-4" />
            <span>Versions & Archives ({calendars.length})</span>
          </button>
        </div>

        {/* Current Active Calendar Badge & Activate Button */}
        {selectedCalendar && (
          <div className="flex items-center gap-2 pb-2">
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
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px]">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search date, day order, holiday..."
                  className="w-full rounded-xl border border-slate-300 bg-white py-1.5 pr-3 pl-9 text-xs text-slate-900 focus:border-[#0878D1] focus:outline-hidden dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
                />
              </div>

              {/* Filter Pills */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEntryFilter('all')}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    entryFilter === 'all'
                      ? 'bg-[#0878D1] text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300'
                  }`}
                >
                  All ({calendarEntries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEntryFilter('uncertain')}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    entryFilter === 'uncertain'
                      ? 'bg-amber-500 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300'
                  }`}
                >
                  Uncertain ({uncertainEntriesCount})
                </button>
                <button
                  type="button"
                  onClick={() => setEntryFilter('working')}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    entryFilter === 'working'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300'
                  }`}
                >
                  Working Days
                </button>
                <button
                  type="button"
                  onClick={() => setEntryFilter('holidays')}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
                    entryFilter === 'holidays'
                      ? 'bg-red-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300'
                  }`}
                >
                  Holidays (*)
                </button>
              </div>
            </div>

            {uncertainEntriesCount > 0 && (
              <div className="flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                <span>
                  {uncertainEntriesCount} day order(s) require verification before activation.
                </span>
              </div>
            )}
          </div>

          {/* Table Container */}
          <Card padding="none" className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#172434]/80 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Weekday</th>
                    <th className="px-4 py-3 font-semibold">Day Order</th>
                    <th className="px-4 py-3 font-semibold">Status / Holiday Indicator</th>
                    <th className="px-4 py-3 font-semibold">Remarks</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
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
                            <td className="px-4 py-3 font-mono font-bold text-slate-900 dark:text-white">
                              {entry.date}
                            </td>
                            <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                              {entry.weekday}
                            </td>
                            <td className="px-4 py-3">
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
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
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
                                    className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
                                  />
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              <input
                                type="text"
                                value={editForm.remarks ?? entry.remarks ?? ''}
                                onChange={(e) => setEditForm((prev) => ({ ...prev, remarks: e.target.value }))}
                                placeholder="Remarks..."
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
                              />
                            </td>
                            <td className="px-4 py-3 text-right">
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
                          <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {formatDateDisplayIST(entry.date)}
                          </td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                            {entry.weekday}
                          </td>
                          <td className="px-4 py-3">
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
                          <td className="px-4 py-3">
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
                          <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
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
        <div className="space-y-6">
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
              <div className="relative flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-[#0878D1]/30 bg-[#EAF4FC]/30 p-8 text-center transition-all hover:border-[#0878D1] hover:bg-[#EAF4FC]/60 dark:border-slate-700 dark:bg-[#111B27]/40">
                <input
                  type="file"
                  accept=".pdf, .xlsx, .xls, .csv, .jpg, .jpeg, .png, .webp"
                  onChange={handleFileChange}
                  className="absolute inset-0 opacity-0 cursor-pointer"
                />
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0878D1] text-white shadow-md shadow-[#0878D1]/25">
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

          {/* Extracted Draft Review Preview (Before Saving) */}
          {extractedDraftEntries.length > 0 && extractedMetadata && (
            <Card className="border-emerald-200 bg-emerald-50/20 dark:border-emerald-900/50">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                    <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Extracted Calendar Review ({extractedDraftEntries.length} Dates)
                    </h4>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                    File: <strong>{extractedMetadata.fileName}</strong> • Detected Academic Year:{' '}
                    <strong>{extractedMetadata.detectedAY}</strong>
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setExtractedDraftEntries([]);
                      setExtractedMetadata(null);
                    }}
                  >
                    Discard
                  </Button>
                  <Button
                    onClick={handleSaveExtractedDraft}
                    leftIcon={<FileCheck className="h-4 w-4" />}
                  >
                    Save Extracted Calendar
                  </Button>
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
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-[#172434]/80 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Override Type</th>
                    <th className="px-4 py-3 font-semibold">Day Order / Status</th>
                    <th className="px-4 py-3 font-semibold">Reason</th>
                    <th className="px-4 py-3 font-semibold">Approved By</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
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
                            onClick={() => handleDeleteOverride(ovr.date)}
                            className="rounded-lg p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Delete override"
                          >
                            <Trash2 className="h-4 w-4" />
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
                className={`flex flex-col gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between transition-all ${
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

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleSelectCalendarVersion(cal)}
                  >
                    View Entries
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

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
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
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Override Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              required
              value={overrideDate}
              onChange={(e) => setOverrideDate(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Override Type
              </label>
              <select
                value={overrideType}
                onChange={(e) => {
                  const t = e.target.value as CalendarOverrideType;
                  setOverrideType(t);
                  setOverrideIsHoliday(t === 'holiday');
                }}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
              >
                <option value="holiday">Holiday (Rain / Local)</option>
                <option value="rescheduled_working_day">Rescheduled Working Day</option>
                <option value="day_order_change">Day Order Change</option>
                <option value="special_event">Special College Event</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Day Order
              </label>
              <select
                value={overrideDayOrder}
                onChange={(e) => setOverrideDayOrder(e.target.value)}
                disabled={overrideIsHoliday}
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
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
                className="rounded-md border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>Mark as Holiday (Disables regular attendance)</span>
            </label>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Reason / Circular Details <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="e.g., Heavy rain holiday declared by District Collector"
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-[#111B27] dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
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

      {/* Toast Notification */}
      {toastMessage && (
        <Toast
          message={toastMessage}
          type="success"
          onDismiss={() => setToastMessage(null)}
        />
      )}
    </div>
  );
};
