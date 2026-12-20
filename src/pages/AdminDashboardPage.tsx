import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  Edit2,
  GraduationCap,
  LogOut,
  Moon,
  Sun,
  Trash2,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  AdminAbsenteeRecord,
  AdminClassOption,
  AdminStudentRecord,
  adminService,
} from '../services/adminService';
import { formatDateDisplayIST, getTodayDateIST } from '../utils/retentionUtils';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { Toast } from '../components/ui/Toast';

export const AdminDashboardPage: React.FC = () => {
  const { adminProfile, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const todayDate = useMemo(() => getTodayDateIST(), []);

  // State: Classes, Students, Today's Absentees
  const [classes, setClasses] = useState<AdminClassOption[]>([]);
  const [students, setStudents] = useState<AdminStudentRecord[]>([]);
  const [absentees, setAbsentees] = useState<AdminAbsenteeRecord[]>([]);
  const [isLoadingStudents, setIsLoadingStudents] = useState(true);
  const [isLoadingAbsentees, setIsLoadingAbsentees] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add / Edit / Delete Modals
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editStudent, setEditStudent] = useState<AdminStudentRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminStudentRecord | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [formState, setFormState] = useState({
    classId: '',
    registerNumber: '',
    name: '',
    rollNumber: '',
    email: '',
    phone: '',
  });

  const fetchStudentsAndClasses = useCallback(async () => {
    try {
      const [clsList, stuList] = await Promise.all([
        adminService.getClasses(),
        adminService.getAllStudents(),
      ]);
      setClasses(clsList);
      setStudents(stuList);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load students.');
    } finally {
      setIsLoadingStudents(false);
    }
  }, []);

  const fetchAbsentees = useCallback(async () => {
    try {
      const list = await adminService.getTodaysAbsentees(todayDate);
      setAbsentees(list);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load today’s absentees.');
    } finally {
      setIsLoadingAbsentees(false);
    }
  }, [todayDate]);

  useEffect(() => {
    fetchStudentsAndClasses();
    fetchAbsentees();

    if (!isSupabaseConfigured || !supabase) return;

    const client = supabase;
    const channel = client
      .channel('repz-admin-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'students' },
        () => {
          fetchStudentsAndClasses();
          fetchAbsentees();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_sessions' },
        () => {
          fetchAbsentees();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_entries' },
        () => {
          fetchAbsentees();
        }
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [fetchStudentsAndClasses, fetchAbsentees]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.registerNumber.toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        s.classCode.toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const openAddModal = () => {
    setFormError(null);
    setFormState({
      classId: classes[0]?.id || '',
      registerNumber: '',
      name: '',
      rollNumber: '',
      email: '',
      phone: '',
    });
    setAddModalOpen(true);
  };

  const openEditModal = (stu: AdminStudentRecord) => {
    setFormError(null);
    setEditStudent(stu);
    setFormState({
      classId: stu.classId,
      registerNumber: stu.registerNumber,
      name: stu.name,
      rollNumber: stu.rollNumber,
      email: stu.email,
      phone: stu.phone,
    });
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formState.classId) {
      setFormError('No class found to assign the student.');
      return;
    }
    if (!formState.registerNumber.trim() || !formState.name.trim()) {
      setFormError('Register Number and Student Name are required.');
      return;
    }

    setIsSaving(true);
    try {
      const created = await adminService.createStudent(formState);
      setStudents((prev) =>
        [...prev, created].sort((a, b) =>
          a.registerNumber.localeCompare(b.registerNumber, undefined, { numeric: true })
        )
      );
      setAddModalOpen(false);
      setToastMsg(`Added student "${created.name}".`);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to create student.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent) return;
    setFormError(null);

    if (!formState.registerNumber.trim() || !formState.name.trim()) {
      setFormError('Register Number and Student Name are required.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await adminService.updateStudent(editStudent.id, formState);
      setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      setEditStudent(null);
      setToastMsg(`Updated student "${updated.name}".`);
      fetchAbsentees();
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Failed to update student.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsSaving(true);
    try {
      await adminService.deleteStudent(deleteTarget.id);
      setStudents((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      setAbsentees((prev) => prev.filter((a) => a.studentId !== deleteTarget.id));
      setToastMsg(`Deleted student "${deleteTarget.name}".`);
      setDeleteTarget(null);
    } catch (err: unknown) {
      setToastMsg(err instanceof Error ? err.message : 'Failed to delete student.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-[#F3F6FA] text-slate-900 dark:bg-[#0B111A] dark:text-slate-100">
      {/* Top Admin Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#111B27]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0878D1] text-white shadow-xs">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white">
                  Repz Admin
                </h1>
                <Badge variant="primary">Admin</Badge>
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {adminProfile?.fullName || adminProfile?.username || 'Administrator'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#172434] cursor-pointer"
              aria-label="Toggle theme"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>

            <Button
              size="sm"
              variant="danger"
              onClick={handleLogout}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              Log Out
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content: ONLY Student Management (CRUD) & Today's Absentees */}
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-5 sm:px-6 sm:py-6">
        {loadError && (
          <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {/* ===================================================================== */}
        {/* SECTION A: STUDENT MANAGEMENT (CRUD)                                  */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Users className="h-4.5 w-4.5 shrink-0 text-[#0878D1]" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Student Management
                  </h2>
                  <Badge variant="primary">{students.length}</Badge>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Add, edit, or remove registered students
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <SearchBar
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search register no. or name..."
                className="w-full sm:w-64"
              />
              <Button
                size="sm"
                variant="primary"
                onClick={openAddModal}
                leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                className="shrink-0"
              >
                Add Student
              </Button>
            </div>
          </div>

          {isLoadingStudents ? (
            <div className="space-y-2.5 p-4 sm:p-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : filteredStudents.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {students.length === 0
                ? 'No students registered yet. Click Add Student to register your first student.'
                : 'No students match your search.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 sm:px-5">Register No.</th>
                    <th className="px-4 py-3">Student Name</th>
                    <th className="hidden px-4 py-3 sm:table-cell">Roll No.</th>
                    <th className="hidden px-4 py-3 md:table-cell">Class / Dept</th>
                    <th className="hidden px-4 py-3 lg:table-cell">Contact</th>
                    <th className="px-4 py-3 text-right sm:px-5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredStudents.map((stu) => (
                    <tr
                      key={stu.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-[#172434]/50"
                    >
                      <td className="px-4 py-3 font-mono font-bold text-[#0878D1] sm:px-5 dark:text-[#66B8FA]">
                        {stu.registerNumber}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {stu.name}
                        </p>
                        <p className="text-[11px] text-slate-500 sm:hidden">
                          {[stu.classCode, stu.rollNumber].filter(Boolean).join(' • ')}
                        </p>
                      </td>
                      <td className="hidden px-4 py-3 text-slate-600 sm:table-cell dark:text-slate-300">
                        {stu.rollNumber || '—'}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-600 md:table-cell dark:text-slate-300">
                        {[stu.classCode, stu.department].filter(Boolean).join(' • ') || '—'}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-500 lg:table-cell dark:text-slate-400">
                        {[stu.email, stu.phone].filter(Boolean).join(' • ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-right sm:px-5">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(stu)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0878D1] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                            title="Edit student"
                            aria-label={`Edit ${stu.name}`}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(stu)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400 cursor-pointer"
                            title="Delete student"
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
          )}
        </Card>

        {/* ===================================================================== */}
        {/* SECTION B: TODAY'S ABSENTEES                                          */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <UserX className="h-4.5 w-4.5 shrink-0 text-red-600 dark:text-red-400" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Today&apos;s Absentees
                  </h2>
                  <Badge variant={absentees.length > 0 ? 'absent' : 'success'}>
                    {absentees.length}
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Students marked absent on {formatDateDisplayIST(todayDate)}
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
              <Calendar className="h-3.5 w-3.5 text-[#0878D1]" />
              {todayDate}
            </span>
          </div>

          {isLoadingAbsentees ? (
            <div className="space-y-2.5 p-4 sm:p-5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : absentees.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              No students marked absent today ({formatDateDisplayIST(todayDate)}).
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/80 text-[11px] font-semibold text-slate-500 uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 sm:px-5">Student Name</th>
                    <th className="px-4 py-3">Register No.</th>
                    <th className="px-4 py-3">Department / Class</th>
                    <th className="px-4 py-3 sm:px-5">Attendance Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {absentees.map((abs) => (
                    <tr
                      key={abs.studentId}
                      className="transition-colors hover:bg-red-50/40 dark:hover:bg-red-950/20"
                    >
                      <td className="px-4 py-3 font-semibold text-slate-900 sm:px-5 dark:text-slate-100">
                        {abs.studentName}
                        {abs.periodsAbsent.length > 0 && (
                          <span className="ml-2 text-[10px] font-medium text-red-600 dark:text-red-400">
                            (P{abs.periodsAbsent.join(', P')})
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#0878D1] dark:text-[#66B8FA]">
                        {abs.registerNumber}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                        {abs.departmentClass || '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600 sm:px-5 dark:text-slate-300">
                        {formatDateDisplayIST(abs.attendanceDate)} ({abs.attendanceDate})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </main>

      {/* ===================================================================== */}
      {/* ADD / EDIT STUDENT MODAL                                              */}
      {/* ===================================================================== */}
      <Modal
        open={addModalOpen || Boolean(editStudent)}
        onClose={() => {
          setAddModalOpen(false);
          setEditStudent(null);
        }}
        title={editStudent ? 'Edit Student' : 'Add Student'}
        subtitle={editStudent ? editStudent.registerNumber : 'Register a new student record'}
      >
        <form
          onSubmit={editStudent ? handleEditSubmit : handleCreateSubmit}
          className="space-y-4"
        >
          {formError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {formError}
            </div>
          )}

          {classes.length > 1 && (
            <div>
              <label className="repz-label">Class / Department</label>
              <select
                value={formState.classId}
                onChange={(e) => setFormState({ ...formState, classId: e.target.value })}
                className="repz-input"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.classCode} — {c.department}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">Register Number</label>
              <input
                type="text"
                required
                placeholder="e.g. 24CSE001"
                value={formState.registerNumber}
                onChange={(e) =>
                  setFormState({ ...formState, registerNumber: e.target.value.toUpperCase() })
                }
                className="repz-input font-mono uppercase"
              />
            </div>

            <div>
              <label className="repz-label">Roll Number</label>
              <input
                type="text"
                placeholder="Optional"
                value={formState.rollNumber}
                onChange={(e) =>
                  setFormState({ ...formState, rollNumber: e.target.value.toUpperCase() })
                }
                className="repz-input uppercase"
              />
            </div>
          </div>

          <div>
            <label className="repz-label">Student Name</label>
            <input
              type="text"
              required
              placeholder="Full name"
              value={formState.name}
              onChange={(e) => setFormState({ ...formState, name: e.target.value })}
              className="repz-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">Email</label>
              <input
                type="email"
                placeholder="Optional"
                value={formState.email}
                onChange={(e) => setFormState({ ...formState, email: e.target.value })}
                className="repz-input"
              />
            </div>
            <div>
              <label className="repz-label">Phone</label>
              <input
                type="tel"
                placeholder="Optional"
                value={formState.phone}
                onChange={(e) => setFormState({ ...formState, phone: e.target.value })}
                className="repz-input"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddModalOpen(false);
                setEditStudent(null);
              }}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isSaving}>
              {isSaving ? 'Saving...' : editStudent ? 'Save Changes' : 'Add Student'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* DELETE CONFIRMATION DIALOG                                            */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Student"
        subtitle={
          deleteTarget
            ? `${deleteTarget.name} (${deleteTarget.registerNumber})`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Are you sure you want to permanently remove{' '}
            <strong className="text-slate-900 dark:text-white">
              {deleteTarget?.name}
            </strong>{' '}
            (<span className="font-mono">{deleteTarget?.registerNumber}</span>)? This action cannot be undone.
          </p>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleDeleteConfirm}
              disabled={isSaving}
            >
              {isSaving ? 'Deleting...' : 'Confirm Delete'}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
