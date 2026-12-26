import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  CalendarClock,
  Check,
  ChevronRight,
  Clock,
  Download,
  Edit2,
  FileSpreadsheet,
  Info,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repzKeys } from '../lib/queryClient';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DayOrder,
  PeriodSlot,
  Semester,
  Subject,
} from '../types';
import {
  DEFAULT_PERIOD_TIMES,
  TIMETABLE_PERIOD_COUNT,
  getDefaultPeriodTiming,
  timetableService,
} from '../services/timetableService';
import {
  downloadTimetableTemplate,
  parseTimetableExcelFile,
  TimetableImportPreview,
} from '../services/timetableParserService';
import { downloadExportedTimetable } from '../services/timetableTemplateBuilder';
import { formatDateDisplayIST } from '../utils/retentionUtils';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { Toast } from '../components/ui/Toast';

export const TimetableSetupPage: React.FC = () => {
  const { classProfile } = useAuth();
  const classId = classProfile.id;
  const qc = useQueryClient();
  const hasMountedRef = useRef(false);

  // State
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [activeSemester, setActiveSemester] = useState<Semester | null>(null);
  const [dayOrders, setDayOrders] = useState<DayOrder[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [periodSlots, setPeriodSlots] = useState<PeriodSlot[]>([]);
  const [_isLoading, setIsLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Selected Day Order for mobile / tabbed view
  const [selectedDayOrderCode, setSelectedDayOrderCode] = useState<string>('A');

  // Modals
  const [createSemesterModalOpen, setCreateSemesterModalOpen] = useState(false);
  const [subjectsModalOpen, setSubjectsModalOpen] = useState(false);
  const [dayOrdersModalOpen, setDayOrdersModalOpen] = useState(false);
  const [editSlotModalOpen, setEditSlotModalOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<PeriodSlot | null>(null);
  const [excelModalOpen, setExcelModalOpen] = useState(false);
  const [replaceTargetSemester, setReplaceTargetSemester] = useState<Semester | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [isDeletingSemester, setIsDeletingSemester] = useState(false);

  // Excel Import / Replace Preview State
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [excelPreview, setExcelPreview] = useState<TimetableImportPreview | null>(null);
  const [excelParsing, setExcelParsing] = useState(false);
  const [isActivatingExcel, setIsActivatingExcel] = useState(false);
  const [excelError, setExcelError] = useState<string | null>(null);
  const [excelMeta, setExcelMeta] = useState({
    name: 'Semester 6 (Spring 2027)',
    academicYear: '2026-2027',
    startDate: '2027-01-05',
    endDate: '2027-05-30',
  });

  // Forms
  const [newSemesterForm, setNewSemesterForm] = useState({
    name: 'Semester 6 (Spring 2027)',
    academicYear: '2026-2027',
    startDate: '2027-01-05',
    endDate: '2027-05-30',
    totalPeriodsPerDay: 5,
    dayOrderList: 'A, B, C, D, E, F',
  });

  const [newSubjectForm, setNewSubjectForm] = useState({
    code: '',
    name: '',
    sessionType: 'Lecture' as Subject['sessionType'],
    facultyName: '',
    color: '#0878D1',
  });
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);

  const [newDayOrderCode, setNewDayOrderCode] = useState('');

  // Load semester data
  const loadSemesterData = async (targetSemId?: string) => {
    setIsLoading(true);
    try {
      const sems = await timetableService.getSemesters(classId);
      setSemesters(sems);

      const current = targetSemId
        ? sems.find((s) => s.id === targetSemId) || sems[0]
        : sems.find((s) => s.isActive) || sems[0];

      setActiveSemester(current || null);

      if (current) {
        const [dos, subs, slots] = await Promise.all([
          timetableService.getDayOrders(current.id),
          timetableService.getSubjects(current.id),
          timetableService.getPeriodSlots(current.id),
        ]);
        setDayOrders(dos);
        setSubjects(subs);
        setPeriodSlots(slots);
        if (dos.length > 0 && !dos.some((d) => d.code === selectedDayOrderCode)) {
          setSelectedDayOrderCode(dos[0].code);
        }
      } else {
        setDayOrders([]);
        setSubjects([]);
        setPeriodSlots([]);
      }
      if (hasMountedRef.current) {
        qc.invalidateQueries({ queryKey: repzKeys.semesters(classId) });
        qc.invalidateQueries({ queryKey: ['repz', 'semester'] });
      }
      hasMountedRef.current = true;
    } catch (err) {
      console.error('Failed to load timetable:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSemesterData();

    const client = supabase;
    if (isSupabaseConfigured && client) {
      const channel = client
        .channel(`timetable-realtime-${classId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'semesters', filter: `class_id=eq.${classId}` },
          () => loadSemesterData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'day_orders' },
          () => loadSemesterData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'subjects' },
          () => loadSemesterData()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'timetable_periods' },
          () => loadSemesterData()
        )
        .subscribe();

      return () => {
        client.removeChannel(channel);
      };
    }
  }, [classId]);

  // Selected Day Order Object
  const currentDayOrder = useMemo(() => {
    return (
      dayOrders.find((d) => d.code === selectedDayOrderCode) ||
      dayOrders[0] || { id: '', code: 'A', name: 'Day Order A', sortOrder: 0 }
    );
  }, [dayOrders, selectedDayOrderCode]);

  // Slots for currently selected Day Order (normalized to Periods 1–5 with canonical timings)
  const currentDaySlots = useMemo(() => {
    if (!currentDayOrder.id) return [];
    const existingByPeriod = new Map(
      periodSlots
        .filter((s) => s.dayOrderId === currentDayOrder.id && s.periodNumber >= 1 && s.periodNumber <= TIMETABLE_PERIOD_COUNT)
        .map((s) => [s.periodNumber, s])
    );

    return DEFAULT_PERIOD_TIMES.map((t) => {
      const existing = existingByPeriod.get(t.periodNumber);
      if (existing) {
        return {
          ...existing,
          startTime: t.startTime,
          endTime: t.endTime,
        };
      }
      return {
        id: `slot-${currentDayOrder.id}-${t.periodNumber}`,
        semesterId: activeSemester?.id || '',
        dayOrderId: currentDayOrder.id,
        periodNumber: t.periodNumber,
        startTime: t.startTime,
        endTime: t.endTime,
        room: 'LH-302',
      } as PeriodSlot;
    });
  }, [periodSlots, currentDayOrder.id, activeSemester?.id]);

  // Handlers: Semester Switch & Creation
  const handleCreateSemester = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSemesterForm.name.trim()) return;

    try {
      const codes = newSemesterForm.dayOrderList
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);

      const created = await timetableService.createSemester(
        classId,
        {
          name: newSemesterForm.name.trim(),
          academicYear: newSemesterForm.academicYear.trim(),
          startDate: newSemesterForm.startDate,
          endDate: newSemesterForm.endDate,
          totalPeriodsPerDay: Number(newSemesterForm.totalPeriodsPerDay) || 5,
        },
        codes.length > 0 ? codes : ['A', 'B', 'C', 'D', 'E', 'F']
      );

      setCreateSemesterModalOpen(false);
      setToastMsg(`Created semester "${created.name}" with day orders.`);
      await loadSemesterData(created.id);
    } catch (err) {
      console.error(err);
      setToastMsg('Failed to create semester.');
    }
  };

  // Handlers: Save Subject
  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSemester || !newSubjectForm.code.trim() || !newSubjectForm.name.trim()) return;

    try {
      await timetableService.saveSubject(activeSemester.id, {
        id: editingSubjectId || undefined,
        code: newSubjectForm.code.trim().toUpperCase(),
        name: newSubjectForm.name.trim(),
        sessionType: newSubjectForm.sessionType,
        facultyName: newSubjectForm.facultyName.trim(),
        color: newSubjectForm.color,
      });

      const updatedSubs = await timetableService.getSubjects(activeSemester.id);
      setSubjects(updatedSubs);
      setNewSubjectForm({ code: '', name: '', sessionType: 'Lecture', facultyName: '', color: '#0878D1' });
      setEditingSubjectId(null);
      setToastMsg(editingSubjectId ? 'Subject updated.' : 'New subject added.');
    } catch (err) {
      console.error(err);
      setToastMsg('Failed to save subject.');
    }
  };

  const handleDeleteSubject = async (subId: string) => {
    if (!activeSemester) return;
    try {
      await timetableService.deleteSubject(activeSemester.id, subId);
      setSubjects((prev) => prev.filter((s) => s.id !== subId));
      setToastMsg('Subject removed.');
    } catch (err) {
      console.error(err);
      setToastMsg('Failed to delete subject.');
    }
  };

  // Handlers: Add Day Order
  const handleAddDayOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSemester || !newDayOrderCode.trim()) return;

    try {
      const code = newDayOrderCode.trim().toUpperCase();
      const added = await timetableService.addDayOrder(activeSemester.id, code, `Day Order ${code}`);
      setDayOrders((prev) => [...prev, added]);
      setNewDayOrderCode('');
      setToastMsg(`Added Day Order ${code}.`);
    } catch (err) {
      console.error(err);
      setToastMsg('Failed to add day order.');
    }
  };

  // Handlers: Period Slot Edit
  const openEditSlot = (slot: PeriodSlot) => {
    setEditingSlot({ ...slot });
    setEditSlotModalOpen(true);
  };

  const handleSaveSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSemester || !editingSlot) return;

    try {
      const selectedSub = subjects.find((s) => s.id === editingSlot.subjectId);
      const slotToSave: PeriodSlot = {
        ...editingSlot,
        subjectCode: selectedSub?.code,
        subjectName: selectedSub?.name,
        sessionType: selectedSub?.sessionType,
      };

      await timetableService.updatePeriodSlot(activeSemester.id, slotToSave);
      setPeriodSlots((prev) =>
        prev.map((s) =>
          s.dayOrderId === slotToSave.dayOrderId && s.periodNumber === slotToSave.periodNumber
            ? slotToSave
            : s
        )
      );
      setEditSlotModalOpen(false);
      setEditingSlot(null);
      setToastMsg(`Period ${slotToSave.periodNumber} updated for Day Order ${currentDayOrder.code}.`);
    } catch (err) {
      console.error(err);
      setToastMsg('Failed to save period.');
    }
  };

  // Handlers: Excel Timetable Upload & Replace (Preview before Activation)
  const openExcelModal = (replaceTarget: Semester | null = null) => {
    setReplaceTargetSemester(replaceTarget);
    setExcelFile(null);
    setExcelPreview(null);
    setExcelError(null);
    setExcelMeta({
      name: replaceTarget?.name || `Semester Timetable (${classProfile.semester})`,
      academicYear: replaceTarget?.academicYear || classProfile.academicYear || '2026-2027',
      startDate: replaceTarget?.startDate || '2026-07-01',
      endDate: replaceTarget?.endDate || '2026-12-31',
    });
    setExcelModalOpen(true);
  };

  const handleExcelFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setExcelFile(file);
    setExcelParsing(true);
    setExcelError(null);
    setExcelPreview(null);

    try {
      const parsed = await parseTimetableExcelFile(file);
      setExcelPreview(parsed);
      setExcelMeta((prev) => ({
        name:
          parsed.detectedSemester ||
          prev.name,
        academicYear: parsed.detectedAcademicYear || prev.academicYear,
        startDate: parsed.detectedStartDate || prev.startDate,
        endDate: parsed.detectedEndDate || prev.endDate,
      }));
      if (!parsed.isValid && parsed.errors.length > 0) {
        setExcelError(parsed.errors[0]);
      }
    } catch (err: unknown) {
      setExcelError(err instanceof Error ? err.message : 'Failed to parse timetable Excel file.');
    } finally {
      setExcelParsing(false);
      e.target.value = '';
    }
  };

  const handleActivateExcelTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!excelPreview || !excelPreview.isValid || !excelMeta.name.trim()) return;

    setIsActivatingExcel(true);
    setExcelError(null);
    try {
      const savedSem = await timetableService.importExcelTimetable(
        classId,
        excelMeta,
        excelPreview,
        excelFile || undefined,
        replaceTargetSemester?.id
      );

      setExcelModalOpen(false);
      setReplaceTargetSemester(null);
      setExcelFile(null);
      setExcelPreview(null);
      await loadSemesterData(savedSem.id);
      setToastMsg(
        replaceTargetSemester
          ? `Replaced timetable with "${savedSem.name}" (${excelPreview.dayOrderCodes.join('–')} Day Orders).`
          : `Uploaded and activated "${savedSem.name}" (${excelPreview.dayOrderCodes.join('–')} Day Orders).`
      );
    } catch (err: unknown) {
      setExcelError(err instanceof Error ? err.message : 'Failed to save timetable.');
    } finally {
      setIsActivatingExcel(false);
    }
  };

  // Handler: Manual Delete Semester Timetable
  const handleConfirmDeleteSemester = async () => {
    if (!activeSemester) return;
    setIsDeletingSemester(true);
    try {
      const deletedName = activeSemester.name;
      await timetableService.deleteSemester(classId, activeSemester.id);
      setDeleteConfirmOpen(false);
      await loadSemesterData();
      setToastMsg(`Deleted Semester Timetable "${deletedName}". Attendance history and students were preserved.`);
    } catch (err: unknown) {
      setToastMsg(err instanceof Error ? err.message : 'Failed to delete semester timetable.');
    } finally {
      setIsDeletingSemester(false);
    }
  };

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
      {/* Compact Semester & Configuration Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg dark:text-white">
              {activeSemester?.name || 'Semester Timetable'}
            </h2>
            <Badge variant="primary">{activeSemester?.academicYear || '2026-2027'}</Badge>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
            {/* Semester Dropdown Switcher */}
            {semesters.length > 1 && (
              <select
                value={activeSemester?.id || ''}
                onChange={(e) => loadSemesterData(e.target.value)}
                className="h-9 rounded-full border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-800 shadow-xs focus:border-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-200"
              >
                {semesters.map((sem) => (
                  <option key={sem.id} value={sem.id}>
                    {sem.name}
                  </option>
                ))}
              </select>
            )}

            <Button
              size="sm"
              variant="outline"
              onClick={() => setSubjectsModalOpen(true)}
              leftIcon={<BookOpen className="h-3.5 w-3.5 text-[#0878D1]" />}
            >
              Subjects ({subjects.length})
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={() => setDayOrdersModalOpen(true)}
              leftIcon={<Layers className="h-3.5 w-3.5 text-[#0878D1]" />}
            >
              Day Orders ({dayOrders.length})
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={() => downloadTimetableTemplate()}
              leftIcon={<Download className="h-3.5 w-3.5 text-[#0878D1]" />}
            >
              Download Sample Format
            </Button>

            {activeSemester && (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  downloadExportedTimetable({
                    semester: activeSemester,
                    classCode: classProfile.classCode,
                    dayOrders,
                    subjects,
                    slots: periodSlots,
                  })
                }
                leftIcon={<FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />}
              >
                Export
              </Button>
            )}

            <Button
              size="sm"
              variant="outline"
              onClick={() => openExcelModal(null)}
              leftIcon={<Upload className="h-3.5 w-3.5 text-[#0878D1]" />}
            >
              Upload Timetable
            </Button>

            <Button
              size="sm"
              variant="primary"
              onClick={() => setCreateSemesterModalOpen(true)}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              New Semester
            </Button>
        </div>
      </div>

      {!activeSemester ? (
        <Card className="px-5 py-12 text-center">
          <CalendarClock className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <h3 className="mt-3 font-display text-base font-bold text-slate-900 dark:text-white">
            No Semester Configuration Available
          </h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Upload your Semester Timetable Excel (A–F day orders) or configure periods manually. Configurations stay saved until you manually delete or replace them.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <Button
              size="sm"
              variant="primary"
              onClick={() => openExcelModal(null)}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              Upload Timetable
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => downloadTimetableTemplate()}
              leftIcon={<Download className="h-4 w-4" />}
            >
              Download Sample Format
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCreateSemesterModalOpen(true)}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              Manual Semester Setup
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* Active Configuration Details & Lifecycle Bar (6 Months Expected Usage — Informational Only) */}
          <Card>
            <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {activeSemester.sourceFileName || `${activeSemester.name} (Manual Configuration)`}
                    </span>
                    <Badge variant="primary">Expected Usage: 6 Months</Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Uploaded{' '}
                    <strong className="text-slate-800 dark:text-slate-100">
                      {formatDateDisplayIST((activeSemester.uploadedAt || activeSemester.createdAt || activeSemester.startDate).split('T')[0])}
                    </strong>{' '}
                    • Day Orders: <strong>{dayOrders.map((d) => d.code).join(', ') || 'A–F'}</strong> •{' '}
                    {TIMETABLE_PERIOD_COUNT} Periods/Day • {subjects.length} Subjects
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openExcelModal(activeSemester)}
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                >
                  Replace
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setDeleteConfirmOpen(true)}
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                >
                  Delete
                </Button>
              </div>
            </div>
          </Card>

          {/* Day Order Horizontal Tabs (WhatsApp Android pill style) */}
          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200">
                <CalendarClock className="h-4 w-4 text-[#0878D1]" />
                <span>Select Day Order to View or Edit Schedule</span>
              </div>
              <span className="text-[11px] text-slate-400">
                {TIMETABLE_PERIOD_COUNT} Periods / Day (8:30 AM – 1:00 PM)
              </span>
            </div>

            <div className="no-scrollbar flex items-center gap-2 overflow-x-auto py-0.5">
              {dayOrders.map((dOrder) => {
                const isSelected = dOrder.code === selectedDayOrderCode;
                return (
                  <button
                    key={dOrder.id}
                    type="button"
                    onClick={() => setSelectedDayOrderCode(dOrder.code)}
                    className={`inline-flex h-8 shrink-0 items-center gap-2 rounded-full px-3.5 text-xs font-bold transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#0878D1] text-white shadow-xs'
                        : 'border border-slate-200/80 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:bg-[#172434]'
                    }`}
                  >
                    <span>{dOrder.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                        isSelected ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {dOrder.code}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Periods List for the Selected Day Order */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EAF4FC] font-display text-xs font-extrabold text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                  {currentDayOrder.code}
                </div>
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {currentDayOrder.name} Schedule
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Click any period to modify subject or timing
                  </p>
                </div>
              </div>
              <Badge variant="primary">
                {currentDaySlots.length} Periods Configured
              </Badge>
            </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {currentDaySlots.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No periods found for this day order. Click below to add period slots.
            </div>
          ) : (
            currentDaySlots.map((slot) => {
              const hasSubject = Boolean(slot.subjectName);
              return (
                <div
                  key={slot.id}
                  onClick={() => openEditSlot(slot)}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-slate-50/90 sm:px-5 dark:hover:bg-[#172434]/60 cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    {/* Period badge */}
                    <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#005A9E] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                      <span className="text-[10px] font-medium opacity-75">Period</span>
                      <span className="text-xs font-extrabold">{slot.periodNumber}</span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {hasSubject ? (
                          <>
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {slot.subjectName}
                            </p>
                            <Badge variant="neutral">{slot.subjectCode}</Badge>
                            {slot.sessionType && (
                              <Badge
                                variant={slot.sessionType === 'Lab' ? 'warning' : 'primary'}
                              >
                                {slot.sessionType}
                              </Badge>
                            )}
                          </>
                        ) : (
                          <span className="text-xs font-semibold text-slate-400 italic">
                            Free Period / Unassigned
                          </span>
                        )}
                      </div>

                      <p className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#0878D1]" />
                          {slot.startTime} – {slot.endTime}
                        </span>
                        <span>•</span>
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3 w-3" />
                          {slot.room || 'LH-302'}
                        </span>
                        {slot.facultyName && (
                          <>
                            <span>•</span>
                            <span className="font-medium text-slate-700 dark:text-slate-300">
                              {slot.facultyName}
                            </span>
                          </>
                        )}
                      </p>

                      {slot.allocations &&
                        (slot.allocations.length > 1 || slot.allocations.some((a) => Boolean(a.batchGroup))) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {slot.allocations.map((alloc, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 rounded-full border border-[#0878D1]/20 bg-[#EAF4FC]/70 px-2 py-0.5 text-[10px] font-semibold text-[#005A9E] dark:border-[#0878D1]/30 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]"
                            >
                              <span>{alloc.courseAbbreviation || alloc.courseCode}</span>
                              {(alloc.facultyFullName || alloc.facultyInitial) && (
                                <span className="text-slate-600 dark:text-slate-300">
                                  • {alloc.facultyFullName || alloc.facultyInitial}
                                </span>
                              )}
                              {alloc.batchGroup && <span>({alloc.batchGroup})</span>}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditSlot(slot);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-[#0878D1] dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <ChevronRight className="h-4 w-4 text-slate-300" />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* Complete Semester Timetable Matrix Grid (All Day Orders side by side) */}
      <Card padding="none" className="overflow-hidden">
        <div className="repz-table-toolbar flex flex-wrap items-center justify-between gap-2 px-4 py-3.5 sm:px-5 dark:border-slate-800 dark:bg-[#0E1621]">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-200">
            <FileSpreadsheet className="h-4 w-4 text-[#0878D1]" />
            <span>Complete Semester Timetable Matrix</span>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">Reusable across the semester</span>
        </div>

        <div className="overflow-x-auto">
          <table className="repz-table">
            <thead className="repz-table-head uppercase tracking-wider dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400">
              <tr>
                <th className="px-3 py-3 w-28 text-center">Day Order</th>
                {DEFAULT_PERIOD_TIMES.map((t) => (
                  <th key={t.periodNumber} className="px-3 py-3 min-w-[160px]">
                    <div>Period {t.periodNumber}</div>
                    <div className="mt-0.5 text-[10px] font-medium normal-case text-slate-500 dark:text-slate-400">
                      {t.startTime} – {t.endTime}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
              {dayOrders.map((dOrder) => {
                const isSelected = dOrder.code === selectedDayOrderCode;
                return (
                  <tr
                    key={dOrder.id}
                    onClick={() => setSelectedDayOrderCode(dOrder.code)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#EAF4FC]/60 dark:bg-[#0878D1]/15'
                        : 'hover:bg-slate-50/70 dark:hover:bg-[#172434]/40'
                    }`}
                  >
                    <td className="px-3 py-3 text-center">
                      <div className="font-display text-xs font-bold text-[#0878D1] dark:text-[#7CC4FA]">
                        {dOrder.name}
                      </div>
                      <div className="text-[10px] text-slate-400">Order {dOrder.code}</div>
                    </td>

                    {DEFAULT_PERIOD_TIMES.map((t) => {
                      const slot = periodSlots.find(
                        (s) => s.dayOrderId === dOrder.id && s.periodNumber === t.periodNumber
                      );
                      return (
                        <td key={t.periodNumber} className="px-3 py-2.5 align-top">
                          {slot?.subjectName ? (
                            <div className="rounded-xl border border-slate-200/80 bg-white p-2 shadow-2xs dark:border-slate-700 dark:bg-[#0E1621]">
                              <p className="font-semibold text-slate-900 truncate dark:text-slate-100">
                                {slot.subjectCode}
                              </p>
                              <p className="text-[10px] text-slate-600 truncate dark:text-slate-300">
                                {slot.subjectName}
                              </p>
                              {slot.facultyName && (
                                <p className="mt-0.5 text-[10px] font-medium text-slate-500 line-clamp-2 dark:text-slate-400">
                                  {slot.facultyName}
                                </p>
                              )}
                              <p className="mt-0.5 text-[9px] font-medium text-[#0878D1] dark:text-[#7CC4FA]">
                                {getDefaultPeriodTiming(t.periodNumber).label} • {slot.room || 'LH-302'}
                              </p>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      </>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: EDIT PERIOD SLOT                                                */}
      {/* ========================================================================= */}
      <Modal
        open={editSlotModalOpen}
        onClose={() => setEditSlotModalOpen(false)}
        title={`Edit Period ${editingSlot?.periodNumber || ''} — Day Order ${currentDayOrder.code}`}
        subtitle="Changes are automatically saved for the entire semester"
      >
        {editingSlot && (
          <form onSubmit={handleSaveSlot} className="space-y-4">
            <div>
              <label className="repz-label">
                Assigned Subject
              </label>
              <select
                value={editingSlot.subjectId || ''}
                onChange={(e) => {
                  const sId = e.target.value;
                  const found = subjects.find((s) => s.id === sId);
                  setEditingSlot({
                    ...editingSlot,
                    subjectId: sId || undefined,
                    subjectCode: found?.code,
                    subjectName: found?.name,
                    sessionType: found?.sessionType,
                  });
                }}
                className="repz-input font-medium"
              >
                <option value="">-- No Subject (Free Period) --</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name} ({s.sessionType})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="repz-label">Start Time</label>
                <input
                  type="text"
                  value={editingSlot.startTime}
                  onChange={(e) =>
                    setEditingSlot({ ...editingSlot, startTime: e.target.value })
                  }
                  className="repz-input"
                />
              </div>
              <div>
                <label className="repz-label">End Time</label>
                <input
                  type="text"
                  value={editingSlot.endTime}
                  onChange={(e) =>
                    setEditingSlot({ ...editingSlot, endTime: e.target.value })
                  }
                  className="repz-input"
                />
              </div>
            </div>

            <div>
              <label className="repz-label">Classroom / Lab Venue</label>
              <input
                type="text"
                value={editingSlot.room || ''}
                onChange={(e) =>
                  setEditingSlot({ ...editingSlot, room: e.target.value })
                }
                placeholder="e.g. LH-302 or Lab-1"
                className="repz-input"
              />
            </div>

            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditSlotModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit">Save Period</Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 2: MANAGE SUBJECTS                                                  */}
      {/* ========================================================================= */}
      <Modal
        open={subjectsModalOpen}
        onClose={() => setSubjectsModalOpen(false)}
        title="Semester Subjects Master"
        subtitle={`Configure course codes & types for ${activeSemester?.name || ''}`}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          {/* Active subjects list */}
          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {subjects.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                No subjects created yet.
              </div>
            ) : (
              subjects.map((sub) => (
                <div
                  key={sub.id}
                  className="flex items-center justify-between p-3 text-xs hover:bg-slate-50 dark:hover:bg-[#172434]/40"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-[#0878D1] dark:text-[#7CC4FA]">
                        {sub.code}
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {sub.name}
                      </span>
                    </div>
                    {sub.facultyName && (
                      <p className="text-[11px] text-slate-400">Faculty: {sub.facultyName}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={sub.sessionType === 'Lab' ? 'warning' : 'primary'}>
                      {sub.sessionType}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSubjectId(sub.id);
                        setNewSubjectForm({
                          code: sub.code,
                          name: sub.name,
                          sessionType: sub.sessionType,
                          facultyName: sub.facultyName || '',
                          color: sub.color,
                        });
                      }}
                      className="text-slate-400 hover:text-[#0878D1]"
                      title="Edit Subject"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSubject(sub.id)}
                      className="text-slate-400 hover:text-red-600"
                      title="Remove Subject"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Add / Edit subject form */}
          <form
            onSubmit={handleSaveSubject}
            className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-3 dark:border-slate-800 dark:bg-[#0E1621]"
          >
            <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {editingSubjectId ? 'Edit Subject' : 'Add New Subject'}
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="repz-label">Subject Code</label>
                <input
                  type="text"
                  required
                  placeholder="CS506"
                  value={newSubjectForm.code}
                  onChange={(e) =>
                    setNewSubjectForm({ ...newSubjectForm, code: e.target.value.toUpperCase() })
                  }
                  className="repz-input bg-white uppercase dark:bg-[#111B27]"
                />
              </div>
              <div>
                <label className="repz-label">Subject Name</label>
                <input
                  type="text"
                  required
                  placeholder="Artificial Intelligence"
                  value={newSubjectForm.name}
                  onChange={(e) =>
                    setNewSubjectForm({ ...newSubjectForm, name: e.target.value })
                  }
                  className="repz-input bg-white dark:bg-[#111B27]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="repz-label">Session Type</label>
                <select
                  value={newSubjectForm.sessionType}
                  onChange={(e) =>
                    setNewSubjectForm({
                      ...newSubjectForm,
                      sessionType: e.target.value as Subject['sessionType'],
                    })
                  }
                  className="repz-input bg-white dark:bg-[#111B27]"
                >
                  <option value="Lecture">Lecture</option>
                  <option value="Lab">Lab</option>
                  <option value="Tutorial">Tutorial</option>
                </select>
              </div>
              <div>
                <label className="repz-label">Faculty / Teacher</label>
                <input
                  type="text"
                  placeholder="Dr. Smith"
                  value={newSubjectForm.facultyName}
                  onChange={(e) =>
                    setNewSubjectForm({ ...newSubjectForm, facultyName: e.target.value })
                  }
                  className="repz-input bg-white dark:bg-[#111B27]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              {editingSubjectId && (
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setEditingSubjectId(null);
                    setNewSubjectForm({
                      code: '',
                      name: '',
                      sessionType: 'Lecture',
                      facultyName: '',
                      color: '#0878D1',
                    });
                  }}
                >
                  Cancel
                </Button>
              )}
              <Button size="sm" type="submit">
                {editingSubjectId ? 'Update Subject' : 'Add Subject'}
              </Button>
            </div>
          </form>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 3: MANAGE DAY ORDERS                                                */}
      {/* ========================================================================= */}
      <Modal
        open={dayOrdersModalOpen}
        onClose={() => setDayOrdersModalOpen(false)}
        title="Customizable Day Orders"
        subtitle={`Day Orders configured for ${activeSemester?.name || ''}`}
      >
        <div className="space-y-4">
          <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {dayOrders.map((dOrder) => (
              <div
                key={dOrder.id}
                className="flex items-center justify-between p-3 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#EAF4FC] font-bold text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                    {dOrder.code}
                  </span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {dOrder.name}
                  </span>
                </div>
                {dayOrders.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      timetableService.deleteDayOrder(activeSemester!.id, dOrder.id);
                      setDayOrders((prev) => prev.filter((d) => d.id !== dOrder.id));
                    }}
                    className="text-slate-400 hover:text-red-600"
                    title="Remove Day Order"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          {/* Add custom day order */}
          <form onSubmit={handleAddDayOrder} className="flex items-center gap-2.5">
            <input
              type="text"
              required
              maxLength={2}
              placeholder="e.g. G"
              value={newDayOrderCode}
              onChange={(e) => setNewDayOrderCode(e.target.value.toUpperCase())}
              className="repz-input w-24 font-mono uppercase"
            />
            <Button size="md" type="submit" leftIcon={<Plus className="h-3.5 w-3.5" />}>
              Add Day Order
            </Button>
          </form>
        </div>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 4: CREATE SEMESTER                                                  */}
      {/* ========================================================================= */}
      <Modal
        open={createSemesterModalOpen}
        onClose={() => setCreateSemesterModalOpen(false)}
        title="Configure New Semester"
        subtitle="Set academic dates, day orders, and number of daily periods"
      >
        <form onSubmit={handleCreateSemester} className="space-y-4">
          <div>
            <label className="repz-label">Semester Name</label>
            <input
              type="text"
              required
              placeholder="e.g. Semester 6 (Spring 2027)"
              value={newSemesterForm.name}
              onChange={(e) =>
                setNewSemesterForm({ ...newSemesterForm, name: e.target.value })
              }
              className="repz-input"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="repz-label">Academic Year</label>
              <input
                type="text"
                required
                placeholder="2026-2027"
                value={newSemesterForm.academicYear}
                onChange={(e) =>
                  setNewSemesterForm({ ...newSemesterForm, academicYear: e.target.value })
                }
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">Periods Per Day</label>
              <input
                type="number"
                min={5}
                max={5}
                readOnly
                value={TIMETABLE_PERIOD_COUNT}
                className="repz-input bg-slate-50 dark:bg-[#0E1621]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="repz-label">Start Date</label>
              <input
                type="date"
                required
                value={newSemesterForm.startDate}
                onChange={(e) =>
                  setNewSemesterForm({ ...newSemesterForm, startDate: e.target.value })
                }
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">End Date</label>
              <input
                type="date"
                required
                value={newSemesterForm.endDate}
                onChange={(e) =>
                  setNewSemesterForm({ ...newSemesterForm, endDate: e.target.value })
                }
                className="repz-input"
              />
            </div>
          </div>

          <div>
            <label className="repz-label">Day Orders (Comma-separated)</label>
            <input
              type="text"
              value={newSemesterForm.dayOrderList}
              onChange={(e) =>
                setNewSemesterForm({ ...newSemesterForm, dayOrderList: e.target.value })
              }
              placeholder="A, B, C, D, E, F"
              className="repz-input"
            />
            <span className="mt-1 block text-[10px] text-slate-400">
              Representatives choose the day order manually for each calendar day
            </span>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreateSemesterModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Create Semester Timetable</Button>
          </div>
        </form>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 5: UPLOAD / REPLACE EXCEL TIMETABLE (VALIDATE & PREVIEW FIRST)     */}
      {/* ========================================================================= */}
      <Modal
        open={excelModalOpen}
        onClose={() => {
          setExcelModalOpen(false);
          setReplaceTargetSemester(null);
        }}
        title={replaceTargetSemester ? 'Replace Semester Timetable (Excel)' : 'Upload Semester Timetable (Excel)'}
        subtitle={
          replaceTargetSemester
            ? `Existing configuration ("${replaceTargetSemester.name}") remains active until replacement is confirmed.`
            : 'Upload an Excel (.xlsx/.xls/.csv) file with A–F day orders to validate and preview.'
        }
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleActivateExcelTimetable} className="space-y-4">
          {excelError && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{excelError}</span>
            </div>
          )}

          {/* File Picker */}
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#0878D1]/30 bg-[#EAF4FC]/30 p-5 text-center dark:border-slate-700 dark:bg-[#0E1621]">
            <FileSpreadsheet className="h-8 w-8 text-[#0878D1]" />
            <p className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Select Timetable Excel (.xlsx, .xls)
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Reads Timetable, Course Master, Faculty Master &amp; Instructions sheets and preserves multi-faculty batch allocations
            </p>
            <input
              ref={excelInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleExcelFileSelect}
              className="hidden"
            />
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => excelInputRef.current?.click()}
                leftIcon={<Upload className="h-3.5 w-3.5" />}
              >
                {excelParsing ? 'Parsing...' : 'Choose Excel File'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => downloadTimetableTemplate()}
                leftIcon={<Download className="h-3.5 w-3.5" />}
              >
                Download Sample Format
              </Button>
            </div>
            {excelFile && (
              <p className="mt-2 text-xs font-semibold text-[#0878D1] dark:text-[#7CC4FA]">
                Selected: {excelFile.name} ({(excelFile.size / 1024).toFixed(1)} KB)
              </p>
            )}
          </div>

          {/* Auto-detected Semester Details (editable before confirmation) */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">Semester Title</label>
              <input
                type="text"
                required
                value={excelMeta.name}
                onChange={(e) => setExcelMeta({ ...excelMeta, name: e.target.value })}
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">Academic Year</label>
              <input
                type="text"
                required
                value={excelMeta.academicYear}
                onChange={(e) => setExcelMeta({ ...excelMeta, academicYear: e.target.value })}
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">Start Date</label>
              <input
                type="date"
                required
                value={excelMeta.startDate}
                onChange={(e) => setExcelMeta({ ...excelMeta, startDate: e.target.value })}
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">End Date</label>
              <input
                type="date"
                required
                value={excelMeta.endDate}
                onChange={(e) => setExcelMeta({ ...excelMeta, endDate: e.target.value })}
                className="repz-input"
              />
            </div>
          </div>

          {/* Preview Before Activation */}
          {excelPreview && (
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Validation &amp; Preview Summary
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {excelPreview.detectedClassCode && (
                    <Badge variant="primary">Class: {excelPreview.detectedClassCode}</Badge>
                  )}
                  <Badge variant="primary">Day Orders: {excelPreview.dayOrderCodes.join(', ')}</Badge>
                  <Badge variant="neutral">{excelPreview.coursesCount} Courses</Badge>
                  {excelPreview.facultyCount > 0 && (
                    <Badge variant="neutral">{excelPreview.facultyCount} Faculty</Badge>
                  )}
                  <Badge variant="success">
                    {excelPreview.slots.length} Period Sessions ({excelPreview.allocationCount} Allocations)
                  </Badge>
                </div>
              </div>

              {excelPreview.errors.length > 0 && (
                <div className="max-h-24 overflow-y-auto rounded-xl border border-red-200 bg-red-50 p-2 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  {excelPreview.errors.map((err, idx) => (
                    <p key={idx}>{err}</p>
                  ))}
                </div>
              )}

              {excelPreview.warnings.length > 0 && (
                <div className="max-h-20 overflow-y-auto rounded-xl bg-amber-50 p-2 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  {excelPreview.warnings.slice(0, 5).map((w, idx) => (
                    <p key={idx}>{w}</p>
                  ))}
                </div>
              )}

              <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#111B27] dark:shadow-none">
                <table className="repz-table">
                  <thead className="repz-table-head sticky top-0 text-[10px] uppercase dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5">Day / Period</th>
                      <th className="p-2.5">Course(s) &amp; Type</th>
                      <th className="p-2.5">Faculty &amp; Batch Allocations</th>
                    </tr>
                  </thead>
                  <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                    {excelPreview.slots.map((slot, idx) => (
                      <tr key={idx}>
                        <td className="p-2 align-top whitespace-nowrap font-bold text-[#0878D1]">
                          DO {slot.dayOrderCode} • P{slot.periodNumber}
                          <div className="text-[10px] font-normal text-slate-500">
                            {slot.startTime} – {slot.endTime}
                          </div>
                        </td>
                        <td className="p-2 align-top font-medium text-slate-800 dark:text-slate-200">
                          <div>{slot.subjectCode} — {slot.subjectName}</div>
                          <div className="mt-0.5 text-[10px] text-slate-500">
                            {slot.allocations[0]?.sessionType || slot.sessionType} • {slot.room}
                          </div>
                        </td>
                        <td className="p-2 align-top text-slate-600 dark:text-slate-300">
                          {slot.allocations.length > 0 ? (
                            <div className="space-y-0.5">
                              {slot.allocations.map((a, aIdx) => (
                                <div key={aIdx} className="text-[11px]">
                                  <span className="font-semibold">
                                    {a.facultyFullName || a.facultyInitial || 'Unassigned'}
                                  </span>
                                  {a.batchGroup && (
                                    <span className="ml-1 text-[#0878D1] dark:text-[#66B8FA]">
                                      ({a.batchGroup})
                                    </span>
                                  )}
                                  {a.notes && (
                                    <span className="ml-1 text-slate-400">
                                      • {a.notes}
                                    </span>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            slot.facultyName || '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-xl bg-[#EAF4FC]/70 p-3 text-[11px] text-[#005A9E] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Expected usage: <strong>6 months</strong> (informational only). Timetable data stays saved permanently until manually deleted or replaced.
            </span>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setExcelModalOpen(false);
                setReplaceTargetSemester(null);
              }}
              disabled={isActivatingExcel}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!excelPreview?.isValid || isActivatingExcel}
              leftIcon={<Check className="h-4 w-4" />}
            >
              {isActivatingExcel
                ? 'Saving...'
                : replaceTargetSemester
                  ? 'Confirm & Replace Timetable'
                  : 'Confirm & Activate Timetable'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ========================================================================= */}
      {/* MODAL 6: CONFIRM MANUAL DELETE SEMESTER TIMETABLE                         */}
      {/* ========================================================================= */}
      <Modal
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        title="Delete Semester Timetable"
        subtitle="Manual deletion confirmation — no automatic deletion or expiry is used."
        maxWidthClass="max-w-md"
      >
        {activeSemester && (
          <div className="space-y-4">
            <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200">
              <p className="font-bold">
                Delete &ldquo;{activeSemester.name}&rdquo;
                {activeSemester.sourceFileName ? ` (${activeSemester.sourceFileName})` : ''}?
              </p>
              <p className="mt-1 leading-relaxed text-red-700 dark:text-red-300">
                Only this timetable configuration (day orders, subjects, period slots) and its uploaded Excel file will be removed. Student records, attendance history, representative accounts, and reminders will remain completely intact.
              </p>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDeleteConfirmOpen(false)}
                disabled={isDeletingSemester}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={handleConfirmDeleteSemester}
                disabled={isDeletingSemester}
                leftIcon={<Trash2 className="h-4 w-4" />}
              >
                {isDeletingSemester ? 'Deleting...' : 'Delete Timetable'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Global Toast */}
      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
