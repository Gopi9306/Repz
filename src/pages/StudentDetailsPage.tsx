import React, { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowDownAZ,
  ArrowUpZA,
  Check,
  Download,
  Edit2,
  FileSpreadsheet,
  Filter,
  RefreshCw,
  Save,
  Table as TableIcon,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { repzKeys } from '../lib/queryClient';
import { useStudentsQuery } from '../hooks/useRepzQueries';
import { Student } from '../types';
import { studentService } from '../services/studentService';
import {
  downloadImportTemplate,
  exportStudentsToExcel,
  ImportPreviewRow,
  parseStudentFile,
} from '../utils/excelUtils';
import {
  HOSTEL_DAY_SCHOLAR_OPTIONS,
  normalizeHostelOrDayScholar,
  validateStudentEmail,
  validateStudentPhone,
} from '../utils/studentValidation';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { Toast } from '../components/ui/Toast';

type SortField =
  | 'registerNumber'
  | 'name'
  | 'rollNumber'
  | 'umis'
  | 'emis'
  | 'hostelOrDayScholar';
type SortOrder = 'asc' | 'desc';
type ViewMode = 'table' | 'spreadsheet';
type ResidenceFilter = 'all' | 'Hostel' | 'Day Scholar' | 'unspecified';

interface StudentFormState {
  registerNumber: string;
  name: string;
  rollNumber: string;
  email: string;
  phone: string;
  umis: string;
  emis: string;
  hostelOrDayScholar: string;
}

const EMPTY_FORM_STATE: StudentFormState = {
  registerNumber: '',
  name: '',
  rollNumber: '',
  email: '',
  phone: '',
  umis: '',
  emis: '',
  hostelOrDayScholar: '',
};

interface StudentImportBatch {
  batchId: string;
  fileName: string;
  importedAt: string;
  studentCount: number;
}

export const StudentDetailsPage: React.FC = () => {
  const { classProfile } = useAuth();
  const classId = classProfile.id;
  const qc = useQueryClient();

  const {
    data: students = [],
    isLoading: isStudentsLoading,
    isFetching: isStudentsFetching,
    refetch: refetchStudents,
  } = useStudentsQuery(classId);

  const isLoading = isStudentsLoading && students.length === 0;
  const isRefreshing = isStudentsFetching;
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'info' | 'error' } | null>(
    null
  );

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
  };

  // Search, filter, sorting & view mode
  const [searchQuery, setSearchQuery] = useState('');
  const [residenceFilter, setResidenceFilter] = useState<ResidenceFilter>('all');
  const [sortField, setSortField] = useState<SortField>('registerNumber');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  const [viewMode, setViewMode] = useState<ViewMode>('table');

  // Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editStudent, setEditStudent] = useState<Student | null>(null);
  const [viewStudent, setViewStudent] = useState<Student | null>(null);
  const [deleteConfirmStudent, setDeleteConfirmStudent] = useState<Student | null>(null);
  const [deleteBatchTarget, setDeleteBatchTarget] = useState<StudentImportBatch | null>(null);
  const [deleteImportedModalOpen, setDeleteImportedModalOpen] = useState(false);
  const [selectedImportDeleteScope, setSelectedImportDeleteScope] = useState<string>('all');
  const [selectedLegacyIds, setSelectedLegacyIds] = useState<Set<string>>(new Set());
  const [legacyBatchName, setLegacyBatchName] = useState('Legacy Excel Import');
  const [isTaggingLegacy, setIsTaggingLegacy] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);

  // Form states
  const [newStudentData, setNewStudentData] = useState<StudentFormState>(EMPTY_FORM_STATE);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Import State
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importParsing, setImportParsing] = useState(false);
  const [importValidRows, setImportValidRows] = useState<ImportPreviewRow[]>([]);
  const [importInvalidRows, setImportInvalidRows] = useState<ImportPreviewRow[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Spreadsheet inline edits buffer
  const [spreadsheetEdits, setSpreadsheetEdits] = useState<Record<string, Partial<Student>>>({});
  const [isSavingSpreadsheet, setIsSavingSpreadsheet] = useState(false);

  const loadData = async () => {
    await refetchStudents();
    qc.invalidateQueries({ queryKey: repzKeys.studentRegisterList(classId) });
    qc.invalidateQueries({ queryKey: repzKeys.studentCount(classId) });
  };

  // Derive uploaded Excel import batches directly from existing student records
  const importBatches = useMemo<StudentImportBatch[]>(() => {
    const batchMap = new Map<string, StudentImportBatch>();
    for (const stu of students) {
      const batchId = String(stu.extraData?.import_batch_id || '').trim();
      if (!batchId) continue;
      const existingBatch = batchMap.get(batchId);
      if (existingBatch) {
        existingBatch.studentCount += 1;
      } else {
        batchMap.set(batchId, {
          batchId,
          fileName: String(stu.extraData?.import_file_name || 'Uploaded Excel').trim(),
          importedAt: String(stu.extraData?.imported_at || ''),
          studentCount: 1,
        });
      }
    }
    return Array.from(batchMap.values()).sort((a, b) =>
      (b.importedAt || '').localeCompare(a.importedAt || '')
    );
  }, [students]);

  const totalImportedCount = useMemo(
    () => importBatches.reduce((sum, b) => sum + b.studentCount, 0),
    [importBatches]
  );

  // Pre-tracking records without import_batch_id (never silently assumed to be Excel-imported)
  const untaggedStudents = useMemo(
    () =>
      students.filter((s) => !String(s.extraData?.import_batch_id || '').trim()),
    [students]
  );

  // Derived filtered & sorted list
  const processedStudents = useMemo(() => {
    let result = [...students];

    // Search across all 8 student detail fields
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (s) =>
          s.registerNumber.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          (s.rollNumber && s.rollNumber.toLowerCase().includes(q)) ||
          (s.email && s.email.toLowerCase().includes(q)) ||
          (s.phone && s.phone.toLowerCase().includes(q)) ||
          (s.umis && s.umis.toLowerCase().includes(q)) ||
          (s.emis && s.emis.toLowerCase().includes(q)) ||
          (s.hostelOrDayScholar && s.hostelOrDayScholar.toLowerCase().includes(q))
      );
    }

    // Hostel / Day Scholar filter
    if (residenceFilter !== 'all') {
      if (residenceFilter === 'unspecified') {
        result = result.filter((s) => !(s.hostelOrDayScholar || '').trim());
      } else {
        result = result.filter(
          (s) =>
            normalizeHostelOrDayScholar(s.hostelOrDayScholar).toLowerCase() ===
            residenceFilter.toLowerCase()
        );
      }
    }

    // Sorting
    result.sort((a, b) => {
      const valA = String(a[sortField] || '').toLowerCase();
      const valB = String(b[sortField] || '').toLowerCase();
      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    return result;
  }, [students, searchQuery, residenceFilter, sortField, sortOrder]);

  // Add Student
  const handleAddStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const reg = newStudentData.registerNumber.trim().toUpperCase();
    const name = newStudentData.name.trim();
    const email = newStudentData.email.trim();
    const phone = newStudentData.phone.trim();

    if (!reg) {
      setFormError('Register Number is required.');
      return;
    }
    if (!name) {
      setFormError('Student Name is required.');
      return;
    }

    const emailErr = validateStudentEmail(email);
    if (emailErr) {
      setFormError(emailErr);
      return;
    }

    const phoneErr = validateStudentPhone(phone);
    if (phoneErr) {
      setFormError(phoneErr);
      return;
    }

    const duplicate = students.find((s) => s.registerNumber.trim().toUpperCase() === reg);
    if (duplicate) {
      setFormError(
        `Duplicate Register Number: A student named "${duplicate.name}" already has register number "${reg}".`
      );
      return;
    }

    setIsSavingForm(true);
    try {
      const added = await studentService.addStudent(classId, {
        registerNumber: reg,
        name,
        rollNumber: newStudentData.rollNumber.trim().toUpperCase(),
        email,
        phone,
        umis: newStudentData.umis.trim(),
        emis: newStudentData.emis.trim(),
        hostelOrDayScholar: normalizeHostelOrDayScholar(newStudentData.hostelOrDayScholar),
      });

      qc.setQueryData<Student[]>(repzKeys.students(classId), (prev = []) => [added, ...prev]);
      qc.invalidateQueries({ queryKey: repzKeys.studentRegisterList(classId) });
      qc.invalidateQueries({ queryKey: repzKeys.studentCount(classId) });
      setAddModalOpen(false);
      setNewStudentData(EMPTY_FORM_STATE);
      showToast(`Student "${added.name}" added successfully.`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to save student.');
    } finally {
      setIsSavingForm(false);
    }
  };

  // Edit Student
  const handleEditStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent) return;
    setFormError(null);

    const reg = editStudent.registerNumber.trim().toUpperCase();
    const name = editStudent.name.trim();
    const email = (editStudent.email || '').trim();
    const phone = (editStudent.phone || '').trim();

    if (!reg || !name) {
      setFormError('Register Number and Student Name cannot be empty.');
      return;
    }

    const emailErr = validateStudentEmail(email);
    if (emailErr) {
      setFormError(emailErr);
      return;
    }

    const phoneErr = validateStudentPhone(phone);
    if (phoneErr) {
      setFormError(phoneErr);
      return;
    }

    const duplicate = students.find(
      (s) => s.id !== editStudent.id && s.registerNumber.trim().toUpperCase() === reg
    );
    if (duplicate) {
      setFormError(
        `Duplicate Register Number: "${reg}" is already assigned to ${duplicate.name}.`
      );
      return;
    }

    setIsSavingForm(true);
    try {
      const updated = await studentService.updateStudent(classId, editStudent.id, {
        registerNumber: reg,
        name,
        rollNumber: (editStudent.rollNumber || '').trim().toUpperCase(),
        email,
        phone,
        umis: (editStudent.umis || '').trim(),
        emis: (editStudent.emis || '').trim(),
        hostelOrDayScholar: normalizeHostelOrDayScholar(editStudent.hostelOrDayScholar),
      });

      qc.setQueryData<Student[]>(repzKeys.students(classId), (prev = []) =>
        prev.map((s) => (s.id === updated.id ? updated : s))
      );
      qc.invalidateQueries({ queryKey: repzKeys.studentRegisterList(classId) });
      qc.invalidateQueries({ queryKey: repzKeys.studentCount(classId) });
      setEditStudent(null);
      showToast(`Updated details for "${updated.name}".`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to update student.');
    } finally {
      setIsSavingForm(false);
    }
  };

  // Delete Student
  const handleDeleteConfirm = async () => {
    if (!deleteConfirmStudent) return;
    try {
      await studentService.deleteStudent(classId, deleteConfirmStudent.id);
      qc.setQueryData<Student[]>(repzKeys.students(classId), (prev = []) =>
        prev.filter((s) => s.id !== deleteConfirmStudent.id)
      );
      qc.invalidateQueries({ queryKey: repzKeys.studentRegisterList(classId) });
      qc.invalidateQueries({ queryKey: repzKeys.studentCount(classId) });
      showToast(`Deleted student record for "${deleteConfirmStudent.name}".`);
    } catch (err) {
      console.error(err);
      showToast('Failed to delete student.', 'error');
    } finally {
      setDeleteConfirmStudent(null);
      if (viewStudent?.id === deleteConfirmStudent.id) {
        setViewStudent(null);
      }
    }
  };

  // File Upload for Import
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFormError(null);
    setImportFile(file);
    setImportParsing(true);
    setImportValidRows([]);
    setImportInvalidRows([]);

    try {
      const existingRegs = new Set(students.map((s) => s.registerNumber.trim().toUpperCase()));
      const res = await parseStudentFile(file, existingRegs);
      setImportValidRows(res.validRows);
      setImportInvalidRows(res.invalidRows);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Error reading file.');
    } finally {
      setImportParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (importValidRows.length === 0) return;
    setIsImporting(true);

    try {
      const payload = importValidRows.map((r) => ({
        registerNumber: r.registerNumber,
        name: r.name,
        rollNumber: r.rollNumber,
        email: r.email,
        phone: r.phone,
        umis: r.umis,
        emis: r.emis,
        hostelOrDayScholar: r.hostelOrDayScholar,
      }));

      const res = await studentService.bulkImportStudents(classId, payload, {
        fileName: importFile?.name,
      });
      await loadData();
      setImportModalOpen(false);
      setImportFile(null);
      setImportValidRows([]);
      setImportInvalidRows([]);
      showToast(
        `Successfully imported ${res.added} students.${res.skipped > 0 ? ` (${res.skipped} skipped/duplicates)` : ''}`
      );
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Import failed.', 'error');
    } finally {
      setIsImporting(false);
    }
  };

  // Delete all unreferenced students belonging to a specific Excel upload batch
  const handleConfirmDeleteBatch = async () => {
    if (!deleteBatchTarget) return;
    setIsDeletingBatch(true);
    try {
      const res = await studentService.deleteImportBatch(classId, deleteBatchTarget.batchId);
      await loadData();
      setDeleteBatchTarget(null);

      if (res.deletedCount === 0 && res.skippedWithAttendanceCount > 0) {
        showToast(
          `No records deleted from "${deleteBatchTarget.fileName}" because all ${res.skippedWithAttendanceCount} student(s) have existing attendance records.`,
          'error'
        );
      } else if (res.skippedWithAttendanceCount > 0) {
        showToast(
          `Deleted ${res.deletedCount} uploaded student record(s). Kept ${res.skippedWithAttendanceCount} student(s) with existing attendance records.`,
          'info'
        );
      } else {
        showToast(
          `Deleted ${res.deletedCount} uploaded student record(s) from "${deleteBatchTarget.fileName}".`
        );
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Failed to delete uploaded student records.',
        'error'
      );
    } finally {
      setIsDeletingBatch(false);
    }
  };

  // Toolbar "Delete Imported" confirmation handler (supports all tracked uploads or a selected batch)
  const handleConfirmDeleteImported = async () => {
    setIsDeletingBatch(true);
    try {
      if (selectedImportDeleteScope === 'all') {
        const res = await studentService.deleteAllImportedStudents(classId);
        await loadData();
        setDeleteImportedModalOpen(false);

        if (res.totalImported === 0) {
          showToast('No tracked imported student records found to delete.', 'info');
        } else if (res.deletedCount === 0 && res.skippedWithAttendanceCount > 0) {
          showToast(
            `No records deleted because all ${res.skippedWithAttendanceCount} imported student(s) have existing attendance records.`,
            'error'
          );
        } else if (res.skippedWithAttendanceCount > 0) {
          showToast(
            `Deleted ${res.deletedCount} imported student record(s). Kept ${res.skippedWithAttendanceCount} student(s) with existing attendance records.`,
            'info'
          );
        } else {
          showToast(`Deleted ${res.deletedCount} imported student record(s).`);
        }
      } else {
        const batch = importBatches.find((b) => b.batchId === selectedImportDeleteScope);
        const res = await studentService.deleteImportBatch(classId, selectedImportDeleteScope);
        await loadData();
        setDeleteImportedModalOpen(false);

        if (res.deletedCount === 0 && res.skippedWithAttendanceCount > 0) {
          showToast(
            `No records deleted from "${batch?.fileName || 'selected upload'}" because all ${res.skippedWithAttendanceCount} student(s) have existing attendance records.`,
            'error'
          );
        } else if (res.skippedWithAttendanceCount > 0) {
          showToast(
            `Deleted ${res.deletedCount} imported student record(s). Kept ${res.skippedWithAttendanceCount} student(s) with existing attendance records.`,
            'info'
          );
        } else {
          showToast(
            `Deleted ${res.deletedCount} imported student record(s) from "${batch?.fileName || 'selected upload'}".`
          );
        }
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Failed to delete imported student records.',
        'error'
      );
    } finally {
      setIsDeletingBatch(false);
    }
  };

  const handleToggleLegacySelection = (studentId: string) => {
    setSelectedLegacyIds((prev) => {
      const next = new Set(prev);
      if (next.has(studentId)) {
        next.delete(studentId);
      } else {
        next.add(studentId);
      }
      return next;
    });
  };

  const handleToggleAllLegacy = () => {
    if (selectedLegacyIds.size === untaggedStudents.length) {
      setSelectedLegacyIds(new Set());
    } else {
      setSelectedLegacyIds(new Set(untaggedStudents.map((s) => s.id)));
    }
  };

  // Explicitly designate selected untagged students as a Legacy Excel Import batch in Supabase
  const handleTagLegacyBatch = async () => {
    if (selectedLegacyIds.size === 0) {
      showToast('Select at least one student to designate as a legacy Excel import batch.', 'error');
      return;
    }

    setIsTaggingLegacy(true);
    try {
      const res = await studentService.tagLegacyImportBatch(
        classId,
        Array.from(selectedLegacyIds),
        legacyBatchName.trim() || 'Legacy Excel Import'
      );
      await loadData();
      setSelectedLegacyIds(new Set());
      setSelectedImportDeleteScope(res.batchId);
      showToast(
        `Tagged ${res.taggedCount} student record(s) as "${res.fileName}". You can now delete this batch below.`
      );
    } catch (err: unknown) {
      showToast(
        err instanceof Error ? err.message : 'Failed to tag legacy imported records.',
        'error'
      );
    } finally {
      setIsTaggingLegacy(false);
    }
  };

  // Spreadsheet Cell Edit Buffer
  const handleSpreadsheetCellChange = (
    studentId: string,
    field: keyof StudentFormState,
    value: string
  ) => {
    setSpreadsheetEdits((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        [field]: value,
      },
    }));
  };

  // Save all spreadsheet changes
  const handleSaveSpreadsheet = async () => {
    const editEntries = Object.entries(spreadsheetEdits);
    if (editEntries.length === 0) return;

    setIsSavingSpreadsheet(true);
    let successCount = 0;
    const errors: string[] = [];

    for (const [sId, updates] of editEntries) {
      try {
        await studentService.updateStudent(classId, sId, updates);
        successCount++;
      } catch (err: unknown) {
        errors.push(err instanceof Error ? err.message : 'Error updating row');
      }
    }

    await loadData();
    setSpreadsheetEdits({});
    setIsSavingSpreadsheet(false);

    if (errors.length > 0) {
      showToast(`Saved ${successCount} row(s). ${errors.length} failed: ${errors[0]}`, 'error');
    } else {
      showToast(`All ${successCount} row modifications saved successfully.`);
    }
  };

  const renderResidenceBadge = (value?: string) => {
    const normalized = normalizeHostelOrDayScholar(value);
    if (!normalized) {
      return <span className="text-slate-400">—</span>;
    }
    const isHostel = normalized === 'Hostel';
    return (
      <span
        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
          isHostel
            ? 'bg-[#EAF4FC] text-[#005A9E] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
        }`}
      >
        {normalized}
      </span>
    );
  };

  const editResidenceValue = normalizeHostelOrDayScholar(editStudent?.hostelOrDayScholar);
  const editHasCustomResidence =
    Boolean(editResidenceValue) &&
    !(HOSTEL_DAY_SCHOLAR_OPTIONS as readonly string[]).includes(editResidenceValue);

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Compact Roster Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <Badge variant="primary">{students.length} Students</Badge>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {classProfile.classCode}
          </span>
        </div>

        {/* Action Buttons: View Toggle, Import, Export, Add Student */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex h-9 items-center rounded-full border border-slate-200/80 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-[#0E1621]">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              title="Student Details Table View"
              className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'table'
                  ? 'bg-white text-[#0878D1] shadow-xs dark:bg-[#172434] dark:text-[#7CC4FA]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('spreadsheet')}
              title="Spreadsheet Quick Edit Mode"
              className={`flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all cursor-pointer ${
                viewMode === 'spreadsheet'
                  ? 'bg-white text-[#0878D1] shadow-xs dark:bg-[#172434] dark:text-[#7CC4FA]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <TableIcon className="h-3.5 w-3.5" />
              <span>Quick Edit</span>
            </button>
          </div>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setFormError(null);
              setImportFile(null);
              setImportValidRows([]);
              setImportInvalidRows([]);
              setImportModalOpen(true);
            }}
            leftIcon={<Upload className="h-3.5 w-3.5 text-[#0878D1]" />}
          >
            Import
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => exportStudentsToExcel(processedStudents, classProfile.classCode)}
            leftIcon={<Download className="h-3.5 w-3.5 text-emerald-600" />}
          >
            Export
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSelectedImportDeleteScope('all');
              setSelectedLegacyIds(new Set());
              setLegacyBatchName('Legacy Excel Import');
              setDeleteImportedModalOpen(true);
            }}
            leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />}
            className="border-red-200 text-red-600 hover:border-red-300 hover:bg-red-50 dark:border-red-900/60 dark:text-red-400 dark:hover:bg-red-950/50"
          >
            Delete Imported
          </Button>

          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setFormError(null);
              setNewStudentData(EMPTY_FORM_STATE);
              setAddModalOpen(true);
            }}
            leftIcon={<UserPlus className="h-3.5 w-3.5" />}
          >
            Add Student
          </Button>
        </div>
      </div>

      {/* Search, Filter & Sort Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:flex-row lg:items-center lg:justify-between lg:px-4 dark:border-slate-800 dark:bg-[#111B27]">
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search by Register No, Name, Roll No, Email, Phone, UMIS, EMIS..."
          className="flex-1"
        />

        <div className="flex flex-wrap items-center gap-2">
          {/* Hostel / Day Scholar Filter */}
          <div className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/70 px-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
            <Filter className="h-3.5 w-3.5 text-slate-400" />
            <select
              value={residenceFilter}
              onChange={(e) => setResidenceFilter(e.target.value as ResidenceFilter)}
              aria-label="Filter by Hostel or Day Scholar"
              className="bg-transparent font-semibold text-[#0878D1] focus:outline-none dark:text-[#66B8FA]"
            >
              <option value="all">All Students</option>
              <option value="Hostel">Hostel</option>
              <option value="Day Scholar">Day Scholar</option>
              <option value="unspecified">Unspecified</option>
            </select>
          </div>

          {/* Sort Dropdown */}
          <div className="inline-flex h-10 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50/70 px-3.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
            <span className="font-medium text-slate-500">Sort:</span>
            <select
              value={sortField}
              onChange={(e) => setSortField(e.target.value as SortField)}
              aria-label="Sort students"
              className="bg-transparent font-semibold text-[#0878D1] focus:outline-none dark:text-[#66B8FA]"
            >
              <option value="registerNumber">Register Number</option>
              <option value="name">Student Name</option>
              <option value="rollNumber">Roll Number</option>
              <option value="umis">UMIS</option>
              <option value="emis">EMIS</option>
              <option value="hostelOrDayScholar">Hostel / Day Scholar</option>
            </select>
            <button
              type="button"
              onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
              className="text-slate-500 hover:text-[#0878D1] cursor-pointer"
              title={sortOrder === 'asc' ? 'Ascending' : 'Descending'}
            >
              {sortOrder === 'asc' ? (
                <ArrowDownAZ className="h-3.5 w-3.5" />
              ) : (
                <ArrowUpZA className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Refresh */}
          <button
            type="button"
            onClick={loadData}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-[#0878D1] dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-400 dark:hover:bg-[#172434] cursor-pointer"
            title="Refresh list from Supabase"
            aria-label="Refresh students"
          >
            <RefreshCw className={`h-4 w-4 ${isLoading || isRefreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Uploaded Excel Import Batches (shown only when imported records exist) */}
      {importBatches.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-[#111B27]">
          <div className="flex flex-col gap-2">
            {importBatches.map((batch) => {
              const formattedTime = batch.importedAt
                ? new Date(batch.importedAt).toLocaleString(undefined, {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';

              return (
                <div
                  key={batch.batchId}
                  className="flex flex-col gap-2 rounded-xl bg-slate-50/80 px-3 py-2 sm:flex-row sm:items-center sm:justify-between dark:bg-[#0E1621]"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#0878D1]" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {batch.fileName}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {batch.studentCount} imported student{batch.studentCount === 1 ? '' : 's'}
                        {formattedTime ? ` • ${formattedTime}` : ''}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteBatchTarget(batch)}
                    leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    className="shrink-0 self-end sm:self-auto"
                  >
                    Delete
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content */}
      {students.length === 0 ? (
        <Card className="px-5 py-12 text-center">
          <Users className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="mt-3 text-base font-bold text-slate-800 dark:text-slate-100">
            No students added yet
          </p>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
            Add individual student records or import your class roster from an Excel (.xlsx) file.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setFormError(null);
                setNewStudentData(EMPTY_FORM_STATE);
                setAddModalOpen(true);
              }}
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              Add Student
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setFormError(null);
                setImportModalOpen(true);
              }}
              leftIcon={<FileSpreadsheet className="h-4 w-4 text-[#0878D1]" />}
            >
              Import Excel / CSV
            </Button>
          </div>
        </Card>
      ) : processedStudents.length === 0 ? (
        <Card className="px-5 py-12 text-center">
          <Users className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
            No students match your search
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Try adjusting your search query or Hostel / Day Scholar filter.
          </p>
        </Card>
      ) : viewMode === 'table' ? (
        /* STUDENT DETAILS TABLE VIEW (Desktop Table + Responsive Mobile Cards) */
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 text-xs font-semibold text-slate-500 sm:px-5 dark:border-slate-800 dark:text-slate-400">
            <span>
              Showing {processedStudents.length} of {students.length} Students
            </span>
            <span className="hidden sm:inline">Click any row to view full student details</span>
          </div>

          {/* Mobile & Tablet Responsive Cards (< xl: 1 col mobile, 2 cols tablet) */}
          <div className="grid grid-cols-1 divide-y divide-slate-100 md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-4 xl:hidden dark:divide-slate-800">
            {processedStudents.map((stu, index) => (
              <div
                key={stu.id}
                onClick={() => setViewStudent(stu)}
                className="space-y-2.5 px-4 py-3.5 transition-colors hover:bg-slate-50/90 md:rounded-2xl md:border md:border-slate-200/80 md:bg-white md:p-3.5 dark:md:border-slate-800 dark:md:bg-[#0E1621] dark:hover:bg-[#172434]/60 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 px-1.5 font-mono text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {stu.name}
                      </p>
                      <p className="font-mono text-xs font-semibold text-[#0878D1] dark:text-[#66B8FA]">
                        {stu.registerNumber}
                      </p>
                    </div>
                  </div>

                  <div
                    className="flex shrink-0 items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setEditStudent(stu);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-[#0878D1] dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                      title="Edit Student"
                      aria-label={`Edit ${stu.name}`}
                    >
                      <Edit2 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmStudent(stu)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                      title="Delete Student"
                      aria-label={`Delete ${stu.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 rounded-xl bg-slate-50/80 p-2.5 text-xs dark:bg-[#0E1621]">
                  <div>
                    <span className="block text-[10px] text-slate-400">Roll Number</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {stu.rollNumber || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">Phone</span>
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {stu.phone || '—'}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="block text-[10px] text-slate-400">Email</span>
                    <span className="block truncate font-medium text-slate-800 dark:text-slate-200">
                      {stu.email || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">UMIS</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {stu.umis || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-[10px] text-slate-400">EMIS</span>
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {stu.emis || '—'}
                    </span>
                  </div>
                  <div className="col-span-2 flex items-center justify-between pt-0.5">
                    <span className="text-[10px] text-slate-400">Hostel / Day Scholar</span>
                    {renderResidenceBadge(stu.hostelOrDayScholar)}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Laptop & Desktop Table (>= xl) — Exact Column Order */}
          <div className="hidden overflow-x-auto xl:block">
            <table className="repz-table">
              <thead className="repz-table-head uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                <tr>
                  <th className="w-10 px-2 py-2.5 text-center">S.No.</th>
                  <th className="min-w-[92px] px-2 py-2.5">Register No.</th>
                  <th className="min-w-[115px] px-2 py-2.5">Student Name</th>
                  <th className="min-w-[74px] px-2 py-2.5">Roll No.</th>
                  <th className="min-w-[110px] max-w-[160px] px-2 py-2.5">Email</th>
                  <th className="min-w-[92px] px-2 py-2.5">Phone</th>
                  <th className="min-w-[84px] px-2 py-2.5">UMIS</th>
                  <th className="min-w-[84px] px-2 py-2.5">EMIS</th>
                  <th className="min-w-[96px] px-2 py-2.5">Hostel / Day</th>
                  <th className="w-16 px-2 py-2.5 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                {processedStudents.map((stu, index) => (
                  <tr
                    key={stu.id}
                    onClick={() => setViewStudent(stu)}
                    className="repz-table-row dark:hover:bg-[#172434]/50 cursor-pointer"
                  >
                    <td className="px-2 py-2.5 text-center font-mono font-medium text-slate-500 dark:text-slate-400">
                      {index + 1}
                    </td>
                    <td className="px-2 py-2.5 font-mono font-semibold text-[#0878D1] whitespace-nowrap dark:text-[#66B8FA]">
                      {stu.registerNumber}
                    </td>
                    <td className="px-2 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                      {stu.name}
                    </td>
                    <td className="px-2 py-2.5 text-slate-700 dark:text-slate-300">
                      {stu.rollNumber || '—'}
                    </td>
                    <td className="max-w-[160px] truncate px-2 py-2.5 text-slate-600 dark:text-slate-300">
                      {stu.email || '—'}
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap text-slate-700 dark:text-slate-300">
                      {stu.phone || '—'}
                    </td>
                    <td className="px-2 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                      {stu.umis || '—'}
                    </td>
                    <td className="px-2 py-2.5 font-mono text-slate-700 dark:text-slate-300">
                      {stu.emis || '—'}
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      {renderResidenceBadge(stu.hostelOrDayScholar)}
                    </td>
                    <td
                      className="px-2 py-2 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setFormError(null);
                            setEditStudent(stu);
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-[#0878D1] dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                          title="Edit Student"
                          aria-label={`Edit ${stu.name}`}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmStudent(stu)}
                          className="flex h-7 w-7 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                          title="Delete Student"
                          aria-label={`Delete ${stu.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        /* SPREADSHEET QUICK EDITING INTERFACE — Exact Column Order */
        <Card padding="none" className="overflow-hidden">
          <div className="repz-table-toolbar flex min-h-[52px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5 dark:border-slate-800 dark:bg-[#0E1621]">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <FileSpreadsheet className="h-4 w-4 text-[#0878D1]" />
              <span>Quick Edit Mode — Edit cells directly and save changes</span>
              {Object.keys(spreadsheetEdits).length > 0 && (
                <Badge variant="warning">
                  {Object.keys(spreadsheetEdits).length} Unsaved Rows
                </Badge>
              )}
            </div>
            <div className="flex items-center gap-2">
              {Object.keys(spreadsheetEdits).length > 0 && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={handleSaveSpreadsheet}
                  disabled={isSavingSpreadsheet}
                  leftIcon={<Save className="h-3.5 w-3.5" />}
                >
                  {isSavingSpreadsheet ? 'Saving...' : 'Save All Changes'}
                </Button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="repz-table">
              <thead className="repz-table-head uppercase tracking-wider dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-400">
                <tr>
                  <th className="w-10 px-2 py-2.5 text-center">S.No.</th>
                  <th className="min-w-[100px] px-2 py-2.5">Register No. *</th>
                  <th className="min-w-[125px] px-2 py-2.5">Student Name *</th>
                  <th className="min-w-[80px] px-2 py-2.5">Roll No.</th>
                  <th className="min-w-[125px] px-2 py-2.5">Email</th>
                  <th className="min-w-[100px] px-2 py-2.5">Phone</th>
                  <th className="min-w-[92px] px-2 py-2.5">UMIS</th>
                  <th className="min-w-[92px] px-2 py-2.5">EMIS</th>
                  <th className="min-w-[110px] px-2 py-2.5">Hostel / Day</th>
                  <th className="w-16 px-2 py-2.5 text-center">Action</th>
                </tr>
              </thead>
              <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                {processedStudents.map((stu, index) => {
                  const studentEdits = spreadsheetEdits[stu.id] || {};
                  const currentReg =
                    studentEdits.registerNumber !== undefined
                      ? studentEdits.registerNumber
                      : stu.registerNumber;
                  const currentName =
                    studentEdits.name !== undefined ? studentEdits.name : stu.name;
                  const currentRoll =
                    studentEdits.rollNumber !== undefined
                      ? studentEdits.rollNumber
                      : stu.rollNumber || '';
                  const currentEmail =
                    studentEdits.email !== undefined ? studentEdits.email : stu.email || '';
                  const currentPhone =
                    studentEdits.phone !== undefined ? studentEdits.phone : stu.phone || '';
                  const currentUmis =
                    studentEdits.umis !== undefined ? studentEdits.umis : stu.umis || '';
                  const currentEmis =
                    studentEdits.emis !== undefined ? studentEdits.emis : stu.emis || '';
                  const currentResidence =
                    studentEdits.hostelOrDayScholar !== undefined
                      ? studentEdits.hostelOrDayScholar
                      : stu.hostelOrDayScholar || '';

                  return (
                    <tr
                      key={stu.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-[#172434]/40"
                    >
                      <td className="px-3 py-2 text-center font-mono text-slate-400">
                        {index + 1}
                      </td>

                      {/* Register Number */}
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={currentReg}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(
                              stu.id,
                              'registerNumber',
                              e.target.value.toUpperCase()
                            )
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-xs font-semibold uppercase text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* Student Name */}
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={currentName}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(stu.id, 'name', e.target.value)
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* Roll Number */}
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={currentRoll}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(stu.id, 'rollNumber', e.target.value)
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* Email */}
                      <td className="px-2 py-1.5">
                        <input
                          type="email"
                          value={currentEmail}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(stu.id, 'email', e.target.value)
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* Phone */}
                      <td className="px-2 py-1.5">
                        <input
                          type="tel"
                          value={currentPhone}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(stu.id, 'phone', e.target.value)
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* UMIS */}
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={currentUmis}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(stu.id, 'umis', e.target.value)
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* EMIS */}
                      <td className="px-2 py-1.5">
                        <input
                          type="text"
                          value={currentEmis}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(stu.id, 'emis', e.target.value)
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        />
                      </td>

                      {/* Hostel / Day Scholar */}
                      <td className="px-2 py-1.5">
                        <select
                          value={currentResidence}
                          onChange={(e) =>
                            handleSpreadsheetCellChange(
                              stu.id,
                              'hostelOrDayScholar',
                              e.target.value
                            )
                          }
                          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-[#0878D1] focus:ring-1 focus:ring-[#0878D1] focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100"
                        >
                          <option value="">Select</option>
                          <option value="Hostel">Hostel</option>
                          <option value="Day Scholar">Day Scholar</option>
                          {currentResidence &&
                            !(HOSTEL_DAY_SCHOLAR_OPTIONS as readonly string[]).includes(
                              currentResidence
                            ) && <option value={currentResidence}>{currentResidence}</option>}
                        </select>
                      </td>

                      {/* Delete Action */}
                      <td className="px-3 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmStudent(stu)}
                          className="text-slate-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          title="Delete row"
                        >
                          <Trash2 className="mx-auto h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: ADD STUDENT                                                  */}
      {/* ===================================================================== */}
      <Modal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Add Student"
        subtitle={`Enrolling to class ${classProfile.classCode}`}
      >
        <form onSubmit={handleAddStudentSubmit} className="space-y-4">
          {formError && (
            <div className="flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">
                Register Number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 24MCA001"
                value={newStudentData.registerNumber}
                onChange={(e) =>
                  setNewStudentData({
                    ...newStudentData,
                    registerNumber: e.target.value.toUpperCase(),
                  })
                }
                className="repz-input font-mono uppercase"
              />
              <span className="mt-1 block text-[10px] text-slate-400">
                Unique ID per student in class
              </span>
            </div>

            <div>
              <label className="repz-label">
                Student Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Rahul Sharma"
                value={newStudentData.name}
                onChange={(e) =>
                  setNewStudentData({ ...newStudentData, name: e.target.value })
                }
                className="repz-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="repz-label">Roll Number</label>
              <input
                type="text"
                placeholder="24CS001"
                value={newStudentData.rollNumber}
                onChange={(e) =>
                  setNewStudentData({ ...newStudentData, rollNumber: e.target.value })
                }
                className="repz-input uppercase"
              />
            </div>
            <div>
              <label className="repz-label">Email</label>
              <input
                type="email"
                placeholder="student@college.edu"
                value={newStudentData.email}
                onChange={(e) =>
                  setNewStudentData({ ...newStudentData, email: e.target.value })
                }
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">Phone</label>
              <input
                type="tel"
                placeholder="+91 98450 00000"
                value={newStudentData.phone}
                onChange={(e) =>
                  setNewStudentData({ ...newStudentData, phone: e.target.value })
                }
                className="repz-input"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">UMIS</label>
              <input
                type="text"
                placeholder="Enter UMIS number"
                value={newStudentData.umis}
                onChange={(e) =>
                  setNewStudentData({ ...newStudentData, umis: e.target.value })
                }
                className="repz-input font-mono"
              />
            </div>
            <div>
              <label className="repz-label">EMIS</label>
              <input
                type="text"
                placeholder="Enter EMIS number"
                value={newStudentData.emis}
                onChange={(e) =>
                  setNewStudentData({ ...newStudentData, emis: e.target.value })
                }
                className="repz-input font-mono"
              />
            </div>
          </div>

          <div>
            <label className="repz-label">Hostel / Day Scholar</label>
            <select
              value={newStudentData.hostelOrDayScholar}
              onChange={(e) =>
                setNewStudentData({
                  ...newStudentData,
                  hostelOrDayScholar: e.target.value,
                })
              }
              className="repz-input"
            >
              <option value="">Select Hostel / Day Scholar</option>
              <option value="Hostel">Hostel</option>
              <option value="Day Scholar">Day Scholar</option>
            </select>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={() => setAddModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSavingForm}
              leftIcon={<UserPlus className="h-4 w-4" />}
            >
              {isSavingForm ? 'Adding...' : 'Add Student'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL 2: EDIT STUDENT INFORMATION                                     */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(editStudent)}
        onClose={() => setEditStudent(null)}
        title="Edit Student Details"
        subtitle={`Updating student details in ${classProfile.classCode}`}
      >
        {editStudent && (
          <form onSubmit={handleEditStudentSubmit} className="space-y-4">
            {formError && (
              <div className="flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="repz-label">
                  Register Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editStudent.registerNumber}
                  onChange={(e) =>
                    setEditStudent({
                      ...editStudent,
                      registerNumber: e.target.value.toUpperCase(),
                    })
                  }
                  className="repz-input font-mono uppercase"
                />
              </div>

              <div>
                <label className="repz-label">
                  Student Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editStudent.name}
                  onChange={(e) => setEditStudent({ ...editStudent, name: e.target.value })}
                  className="repz-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="repz-label">Roll Number</label>
                <input
                  type="text"
                  value={editStudent.rollNumber || ''}
                  onChange={(e) =>
                    setEditStudent({ ...editStudent, rollNumber: e.target.value })
                  }
                  className="repz-input uppercase"
                />
              </div>
              <div>
                <label className="repz-label">Email</label>
                <input
                  type="email"
                  value={editStudent.email || ''}
                  onChange={(e) =>
                    setEditStudent({ ...editStudent, email: e.target.value })
                  }
                  className="repz-input"
                />
              </div>
              <div>
                <label className="repz-label">Phone</label>
                <input
                  type="tel"
                  value={editStudent.phone || ''}
                  onChange={(e) =>
                    setEditStudent({ ...editStudent, phone: e.target.value })
                  }
                  className="repz-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="repz-label">UMIS</label>
                <input
                  type="text"
                  placeholder="Enter UMIS number"
                  value={editStudent.umis || ''}
                  onChange={(e) =>
                    setEditStudent({ ...editStudent, umis: e.target.value })
                  }
                  className="repz-input font-mono"
                />
              </div>
              <div>
                <label className="repz-label">EMIS</label>
                <input
                  type="text"
                  placeholder="Enter EMIS number"
                  value={editStudent.emis || ''}
                  onChange={(e) =>
                    setEditStudent({ ...editStudent, emis: e.target.value })
                  }
                  className="repz-input font-mono"
                />
              </div>
            </div>

            <div>
              <label className="repz-label">Hostel / Day Scholar</label>
              <select
                value={editResidenceValue}
                onChange={(e) =>
                  setEditStudent({
                    ...editStudent,
                    hostelOrDayScholar: e.target.value,
                  })
                }
                className="repz-input"
              >
                <option value="">Select Hostel / Day Scholar</option>
                <option value="Hostel">Hostel</option>
                <option value="Day Scholar">Day Scholar</option>
                {editHasCustomResidence && (
                  <option value={editResidenceValue}>{editResidenceValue}</option>
                )}
              </select>
            </div>

            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button type="button" variant="outline" onClick={() => setEditStudent(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSavingForm}>
                {isSavingForm ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL 3: VIEW STUDENT DETAILS CARD                                    */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(viewStudent)}
        onClose={() => setViewStudent(null)}
        title={viewStudent?.name || ''}
        subtitle={viewStudent ? `${viewStudent.registerNumber} • ${classProfile.classCode}` : ''}
      >
        {viewStudent && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
              <div className="flex items-center gap-3">
                <Avatar name={viewStudent.name} size="lg" variant="primary" />
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Attendance Average
                  </p>
                  <p className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    {viewStudent.attendancePercentage || 0}%
                  </p>
                </div>
              </div>
              <Badge variant="primary">
                {viewStudent.classesAttended || 0} / {viewStudent.totalClasses || 0} Sessions
              </Badge>
            </div>

            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">Register Number</span>
                <span className="font-mono font-bold text-[#0878D1] dark:text-[#66B8FA]">
                  {viewStudent.registerNumber}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">Student Name</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {viewStudent.name}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">Roll Number</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  {viewStudent.rollNumber || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">Email</span>
                <span className="text-slate-800 dark:text-slate-200">
                  {viewStudent.email || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">Phone</span>
                <span className="text-slate-800 dark:text-slate-200">
                  {viewStudent.phone || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">UMIS</span>
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {viewStudent.umis || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">EMIS</span>
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {viewStudent.emis || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 text-xs">
                <span className="text-slate-500">Hostel / Day Scholar</span>
                {renderResidenceBadge(viewStudent.hostelOrDayScholar)}
              </div>
            </div>

            <div className="flex justify-between gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
              <Button
                variant="danger"
                size="sm"
                onClick={() => setDeleteConfirmStudent(viewStudent)}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              >
                Delete Student
              </Button>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const stu = viewStudent;
                    setViewStudent(null);
                    setFormError(null);
                    setEditStudent(stu);
                  }}
                  leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                >
                  Edit
                </Button>
                <Button size="sm" onClick={() => setViewStudent(null)}>
                  Done
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL 4: DELETE CONFIRMATION                                          */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(deleteConfirmStudent)}
        onClose={() => setDeleteConfirmStudent(null)}
        title="Confirm Student Deletion"
        subtitle="This action removes the record from both representatives' views."
      >
        {deleteConfirmStudent && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Are you sure you want to delete{' '}
              <strong className="text-slate-900 dark:text-white">
                {deleteConfirmStudent.name}
              </strong>{' '}
              ({deleteConfirmStudent.registerNumber})? This student&apos;s records will be removed
              from the class roster.
            </p>

            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button variant="outline" onClick={() => setDeleteConfirmStudent(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={handleDeleteConfirm}>
                Yes, Delete Record
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL 5: IMPORT STUDENTS VIA EXCEL / CSV                              */}
      {/* ===================================================================== */}
      <Modal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        title="Import Students from Excel / CSV"
        subtitle="Columns: Register Number, Student Name, Roll Number, Email, Phone, UMIS, EMIS, Hostel / Day Scholar"
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          {formError && (
            <div className="flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs font-medium text-red-700 dark:bg-red-950/60 dark:text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-6 text-center dark:border-slate-700 dark:bg-[#0E1621]">
            <Upload className="h-8 w-8 text-[#0878D1]" />
            <p className="mt-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Upload student Excel or CSV file
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Supports .xlsx, .xls, and .csv with automatic duplicate Register Number &amp; contact validation
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <Button
                size="sm"
                type="button"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
              >
                Choose File
              </Button>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                onClick={downloadImportTemplate}
                leftIcon={<Download className="h-3 w-3" />}
              >
                Download Sample Template
              </Button>
            </div>
            {importFile && (
              <p className="mt-2 text-xs font-medium text-[#0878D1]">
                Selected: {importFile.name} ({(importFile.size / 1024).toFixed(1)} KB)
              </p>
            )}
          </div>

          {importParsing && (
            <p className="text-center text-xs text-slate-500">Validating spreadsheet rows...</p>
          )}

          {(importValidRows.length > 0 || importInvalidRows.length > 0) && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-emerald-700 dark:text-emerald-300">
                  {importValidRows.length} Valid Records Ready to Import
                </span>
                {importInvalidRows.length > 0 && (
                  <span className="text-red-600 dark:text-red-400">
                    {importInvalidRows.length} Records with Validation Errors
                  </span>
                )}
              </div>

              {importInvalidRows.length > 0 && (
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300">
                  <p className="font-bold">Errors in uploaded file (will be skipped):</p>
                  {importInvalidRows.map((inv, idx) => (
                    <p key={idx} className="text-[11px]">
                      Row {inv.rowNumber}: {inv.name || inv.registerNumber || 'Unknown'} —{' '}
                      {inv.validationError}
                    </p>
                  ))}
                </div>
              )}

              <div className="max-h-56 overflow-auto rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-transparent dark:shadow-none">
                <table className="repz-table">
                  <thead className="repz-table-head sticky top-0 text-[10px] uppercase dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <tr>
                      <th className="p-2.5">S.No.</th>
                      <th className="p-2.5">Register Number</th>
                      <th className="p-2.5">Student Name</th>
                      <th className="p-2.5">Roll Number</th>
                      <th className="p-2.5">Email</th>
                      <th className="p-2.5">Phone</th>
                      <th className="p-2.5">UMIS</th>
                      <th className="p-2.5">EMIS</th>
                      <th className="p-2.5">Hostel / Day Scholar</th>
                    </tr>
                  </thead>
                  <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                    {importValidRows.map((r, i) => (
                      <tr key={i} className="hover:bg-slate-50 dark:hover:bg-[#172434]/40">
                        <td className="p-2 font-mono text-slate-400">{i + 1}</td>
                        <td className="p-2 font-mono font-bold text-[#0878D1]">
                          {r.registerNumber}
                        </td>
                        <td className="p-2 font-medium">{r.name}</td>
                        <td className="p-2 text-slate-500">{r.rollNumber || '—'}</td>
                        <td className="p-2 text-slate-500">{r.email || '—'}</td>
                        <td className="p-2 text-slate-500">{r.phone || '—'}</td>
                        <td className="p-2 font-mono text-slate-500">{r.umis || '—'}</td>
                        <td className="p-2 font-mono text-slate-500">{r.emis || '—'}</td>
                        <td className="p-2 text-slate-600">
                          {r.hostelOrDayScholar || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setImportModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={handleConfirmImport}
                  disabled={importValidRows.length === 0 || isImporting}
                  leftIcon={<Check className="h-4 w-4" />}
                >
                  {isImporting
                    ? 'Importing...'
                    : `Import ${importValidRows.length} Students`}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: DELETE IMPORTED STUDENTS (TOOLBAR BUTTON)                      */}
      {/* ===================================================================== */}
      <Modal
        open={deleteImportedModalOpen}
        onClose={() => {
          if (!isDeletingBatch && !isTaggingLegacy) setDeleteImportedModalOpen(false);
        }}
        title="Delete Imported Students"
        subtitle={
          totalImportedCount > 0
            ? `${totalImportedCount} tracked imported student record(s)`
            : untaggedStudents.length > 0
              ? `${untaggedStudents.length} untagged existing record(s) found`
              : 'No student records found'
        }
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          {/* SECTION 1: TRACKED EXCEL UPLOAD BATCHES */}
          {totalImportedCount > 0 &&
            (() => {
              const selectedBatch = importBatches.find(
                (b) => b.batchId === selectedImportDeleteScope
              );
              const deleteCount =
                selectedImportDeleteScope === 'all'
                  ? totalImportedCount
                  : selectedBatch?.studentCount || 0;

              return (
                <div className="space-y-3 rounded-2xl border border-red-200/80 bg-red-50/40 p-4 dark:border-red-900/50 dark:bg-red-950/20">
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    Are you sure you want to delete{' '}
                    <strong className="text-red-600 dark:text-red-400">
                      {deleteCount} imported student record{deleteCount === 1 ? '' : 's'}
                    </strong>
                    {selectedImportDeleteScope === 'all'
                      ? ' from your tracked Excel uploads?'
                      : ` from "${selectedBatch?.fileName || 'selected upload'}"?`}
                  </p>

                  {importBatches.length > 1 && (
                    <div>
                      <label className="repz-label">Select Upload Batch</label>
                      <select
                        value={selectedImportDeleteScope}
                        onChange={(e) => setSelectedImportDeleteScope(e.target.value)}
                        className="repz-input bg-white dark:bg-[#111B27]"
                      >
                        <option value="all">
                          All imported uploads ({totalImportedCount} students)
                        </option>
                        {importBatches.map((b) => (
                          <option key={b.batchId} value={b.batchId}>
                            {b.fileName} ({b.studentCount} student{b.studentCount === 1 ? '' : 's'})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {importBatches.length === 1 && (
                    <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      Batch: <strong>{importBatches[0].fileName}</strong> ({importBatches[0].studentCount}{' '}
                      student{importBatches[0].studentCount === 1 ? '' : 's'})
                    </p>
                  )}

                  <p className="rounded-xl bg-white/80 px-3 py-2 text-[11px] text-slate-500 dark:bg-[#0E1621] dark:text-slate-400">
                    Only students in the selected import batch without existing attendance history will be deleted. Manually added students, other batches, and attendance history remain untouched.
                  </p>

                  <div className="flex justify-end gap-2.5 pt-1">
                    <Button
                      variant="outline"
                      disabled={isDeletingBatch || isTaggingLegacy}
                      onClick={() => setDeleteImportedModalOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      variant="danger"
                      disabled={isDeletingBatch || isTaggingLegacy || deleteCount === 0}
                      onClick={handleConfirmDeleteImported}
                      leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                    >
                      {isDeletingBatch
                        ? 'Deleting...'
                        : `Delete ${deleteCount} Imported`}
                    </Button>
                  </div>
                </div>
              );
            })()}

          {/* SECTION 2: LEGACY UNTAGGED EXISTING RECORDS (EXPLICIT SELECTION) */}
          {untaggedStudents.length > 0 && (
            <div className="space-y-3 rounded-2xl border border-amber-200/80 bg-amber-50/50 p-4 dark:border-amber-900/50 dark:bg-amber-950/20">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {untaggedStudents.length} existing student record
                    {untaggedStudents.length === 1 ? '' : 's'} without upload batch tracking
                  </p>
                  <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                    These students were added before automatic Excel batch tracking existed. Select only the records that were imported through Excel to designate them as a legacy upload batch so they can be safely deleted without affecting manually added students.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label className="repz-label">Legacy Batch Name</label>
                  <input
                    type="text"
                    value={legacyBatchName}
                    onChange={(e) => setLegacyBatchName(e.target.value)}
                    placeholder="Legacy Excel Import"
                    className="repz-input bg-white dark:bg-[#111B27]"
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isTaggingLegacy || isDeletingBatch || selectedLegacyIds.size === 0}
                  onClick={handleTagLegacyBatch}
                  leftIcon={<Check className="h-3.5 w-3.5 text-[#0878D1]" />}
                  className="h-10 bg-white dark:bg-[#111B27]"
                >
                  {isTaggingLegacy
                    ? 'Tagging...'
                    : `Tag ${selectedLegacyIds.size} as Legacy Batch`}
                </Button>
              </div>

              <div className="max-h-56 overflow-auto rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] dark:border-slate-800 dark:bg-[#111B27] dark:shadow-none">
                <table className="repz-table">
                  <thead className="repz-table-head sticky top-0 text-[10px] uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                    <tr>
                      <th className="w-9 p-2 text-center">
                        <input
                          type="checkbox"
                          checked={
                            untaggedStudents.length > 0 &&
                            selectedLegacyIds.size === untaggedStudents.length
                          }
                          onChange={handleToggleAllLegacy}
                          aria-label="Select all untagged students"
                          className="h-3.5 w-3.5 rounded accent-[#0878D1] cursor-pointer"
                        />
                      </th>
                      <th className="p-2">Register No</th>
                      <th className="p-2">Student Name</th>
                      <th className="p-2">Roll No</th>
                      <th className="p-2 text-right">Attendance</th>
                    </tr>
                  </thead>
                  <tbody className="repz-table-body dark:divide-slate-800 dark:bg-transparent">
                    {untaggedStudents.map((stu) => {
                      const checked = selectedLegacyIds.has(stu.id);
                      const hasAttendance = (stu.totalClasses || 0) > 0;
                      return (
                        <tr
                          key={stu.id}
                          onClick={() => handleToggleLegacySelection(stu.id)}
                          className={`cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#EAF4FC]/70 dark:bg-[#0878D1]/15'
                              : 'hover:bg-slate-50 dark:hover:bg-[#172434]/40'
                          }`}
                        >
                          <td
                            className="p-2 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleLegacySelection(stu.id)}
                              aria-label={`Select ${stu.name}`}
                              className="h-3.5 w-3.5 rounded accent-[#0878D1] cursor-pointer"
                            />
                          </td>
                          <td className="p-2 font-mono font-semibold text-[#0878D1] dark:text-[#66B8FA]">
                            {stu.registerNumber}
                          </td>
                          <td className="p-2 font-medium text-slate-800 dark:text-slate-200">
                            {stu.name}
                          </td>
                          <td className="p-2 text-slate-500">{stu.rollNumber || '—'}</td>
                          <td className="p-2 text-right">
                            {hasAttendance ? (
                              <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                Protected ({stu.totalClasses})
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">None</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {totalImportedCount === 0 && (
                <div className="flex justify-end pt-1">
                  <Button
                    variant="outline"
                    disabled={isTaggingLegacy}
                    onClick={() => setDeleteImportedModalOpen(false)}
                  >
                    Close
                  </Button>
                </div>
              )}
            </div>
          )}

          {totalImportedCount === 0 && untaggedStudents.length === 0 && (
            <div className="space-y-4">
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                No student records exist in this class yet.
              </p>
              <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button variant="outline" onClick={() => setDeleteImportedModalOpen(false)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* ===================================================================== */}
      {/* MODAL: DELETE UPLOADED EXCEL BATCH CONFIRMATION                       */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(deleteBatchTarget)}
        onClose={() => {
          if (!isDeletingBatch) setDeleteBatchTarget(null);
        }}
        title="Delete Uploaded Student Records"
        subtitle={
          deleteBatchTarget
            ? `${deleteBatchTarget.fileName} • ${deleteBatchTarget.studentCount} student(s)`
            : ''
        }
      >
        {deleteBatchTarget && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              Are you sure you want to delete the uploaded student records?
            </p>
            <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500 dark:bg-[#0E1621] dark:text-slate-400">
              Only records from <strong className="text-slate-700 dark:text-slate-200">{deleteBatchTarget.fileName}</strong> without existing attendance history will be removed. Manually added students, other uploads, and attendance records will not be affected.
            </p>

            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button
                variant="outline"
                disabled={isDeletingBatch}
                onClick={() => setDeleteBatchTarget(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                disabled={isDeletingBatch}
                onClick={handleConfirmDeleteBatch}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              >
                {isDeletingBatch ? 'Deleting...' : 'Delete'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Global Toast Message */}
      <Toast
        message={toast?.message || null}
        type={toast?.type || 'success'}
        onDismiss={() => setToast(null)}
      />
    </div>
  );
};
