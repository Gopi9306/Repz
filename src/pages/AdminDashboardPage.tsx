import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Calendar,
  Edit2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { RepzLogo } from '../components/ui/RepzLogo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  AdminClassOption,
  AdminRepUserRecord,
  adminService,
} from '../services/adminService';
import type { RepSlot } from '../types';
import { formatDateDisplayIST, getTodayDateIST } from '../utils/retentionUtils';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { Toast } from '../components/ui/Toast';

const ABSENTEE_CARD_PALETTES = [
  'border-red-200/90 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200',
  'border-orange-200/90 bg-orange-50 text-orange-900 dark:border-orange-900/60 dark:bg-orange-950/50 dark:text-orange-200',
  'border-blue-200/90 bg-blue-50 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-200',
  'border-emerald-200/90 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200',
  'border-purple-200/90 bg-purple-50 text-purple-900 dark:border-purple-900/60 dark:bg-purple-950/50 dark:text-purple-200',
] as const;

export const AdminDashboardPage: React.FC = () => {
  const { adminProfile, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [todayDate, setTodayDate] = useState(() => getTodayDateIST());

  // 1. Rep Users & Classes State
  const [classes, setClasses] = useState<AdminClassOption[]>([]);
  const [repUsers, setRepUsers] = useState<AdminRepUserRecord[]>([]);
  const [isLoadingReps, setIsLoadingReps] = useState(true);
  const [repSearchQuery, setRepSearchQuery] = useState('');

  // 2. Today's Absentees Card State (latest submitted period absentees only)
  const [latestAttendance, setLatestAttendance] = useState<{
    periodNumber: number | null;
    presentCount: number;
    absentCount: number;
    hasSubmission: boolean;
    absentRegisterNumbers: string[];
  }>({
    periodNumber: null,
    presentCount: 0,
    absentCount: 0,
    hasSubmission: false,
    absentRegisterNumbers: [],
  });
  const [isLoadingAbsentees, setIsLoadingAbsentees] = useState(true);

  // 3. Admin Change Password State (New Password and Confirm New Password only)
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Shared UI Feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Rep Create / Edit / Delete Modals
  const [addRepModalOpen, setAddRepModalOpen] = useState(false);
  const [editRep, setEditRep] = useState<AdminRepUserRecord | null>(null);
  const [deleteRepTarget, setDeleteRepTarget] = useState<AdminRepUserRecord | null>(null);
  const [isSavingRep, setIsSavingRep] = useState(false);
  const [repFormError, setRepFormError] = useState<string | null>(null);
  const [showRepPassword, setShowRepPassword] = useState(false);

  const [repForm, setRepForm] = useState({
    className: '',
    slot: 'Primary Rep' as RepSlot,
    username: '',
    fullName: '',
    rollNumber: '',
    email: '',
    phone: '',
    password: '',
  });

  const fetchRepUsersAndClasses = useCallback(async () => {
    try {
      const [clsList, repsList] = await Promise.all([
        adminService.getClasses(),
        adminService.getRepUsers(),
      ]);
      setClasses(clsList);
      setRepUsers(repsList);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load Rep users.');
    } finally {
      setIsLoadingReps(false);
    }
  }, []);

  const fetchAbsentees = useCallback(async () => {
    try {
      const latest = await adminService.getLatestPeriodAttendance(todayDate);
      setLatestAttendance(latest);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load latest period attendance.');
    } finally {
      setIsLoadingAbsentees(false);
    }
  }, [todayDate]);

  // Automatically reset date & absentee count when a new day starts in IST
  useEffect(() => {
    const syncDate = () => {
      const currentIstDate = getTodayDateIST();
      setTodayDate((prev) => (prev === currentIstDate ? prev : currentIstDate));
    };

    const interval = window.setInterval(syncDate, 60_000);
    document.addEventListener('visibilitychange', syncDate);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', syncDate);
    };
  }, []);

  useEffect(() => {
    fetchRepUsersAndClasses();
    fetchAbsentees();

    if (!isSupabaseConfigured || !supabase) return;

    const client = supabase;
    const channel = client
      .channel('repz-admin-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'representatives' },
        () => fetchRepUsersAndClasses()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'class_representatives' },
        () => fetchRepUsersAndClasses()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_sessions' },
        () => fetchAbsentees()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_entries' },
        () => fetchAbsentees()
      )
      .subscribe();

    return () => {
      client.removeChannel(channel);
    };
  }, [fetchRepUsersAndClasses, fetchAbsentees]);

  const filteredReps = useMemo(() => {
    const q = repSearchQuery.trim().toLowerCase();
    if (!q) return repUsers;
    return repUsers.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) ||
        r.username.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.rollNumber.toLowerCase().includes(q) ||
        r.classCode.toLowerCase().includes(q)
    );
  }, [repUsers, repSearchQuery]);

  const openAddRepModal = () => {
    setRepFormError(null);
    setShowRepPassword(false);
    setRepForm({
      className: classes[0]?.classCode || '',
      slot: repUsers.some((r) => r.classId === classes[0]?.id && r.slot === 'Primary Rep')
        ? 'Co-Rep'
        : 'Primary Rep',
      username: '',
      fullName: '',
      rollNumber: '',
      email: '',
      phone: '',
      password: '',
    });
    setAddRepModalOpen(true);
  };

  const openEditRepModal = (rep: AdminRepUserRecord) => {
    setRepFormError(null);
    setShowRepPassword(false);
    setEditRep(rep);
    setRepForm({
      className: rep.classCode || classes[0]?.classCode || '',
      slot: rep.slot,
      username: rep.username,
      fullName: rep.fullName,
      rollNumber: rep.rollNumber,
      email: rep.email,
      phone: rep.phone,
      password: '',
    });
  };

  const handleCreateRepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepFormError(null);

    if (!repForm.className.trim()) {
      setRepFormError('Please enter an assigned class (e.g. I MCA).');
      return;
    }
    if (
      !repForm.username.trim() ||
      !repForm.fullName.trim() ||
      !repForm.rollNumber.trim() ||
      !repForm.email.trim()
    ) {
      setRepFormError('Username, full name, roll number, and email are required.');
      return;
    }
    if (repForm.password.length < 6) {
      setRepFormError('Password must be at least 6 characters.');
      return;
    }

    setIsSavingRep(true);
    try {
      const resolvedClassId = await adminService.resolveOrCreateClass(repForm.className);
      await adminService.createRepUser({
        classId: resolvedClassId,
        slot: repForm.slot,
        username: repForm.username,
        email: repForm.email,
        fullName: repForm.fullName,
        rollNumber: repForm.rollNumber,
        phone: repForm.phone,
        password: repForm.password,
      });
      await fetchRepUsersAndClasses();
      setAddRepModalOpen(false);
      setToastMsg(`Created Rep user "${repForm.username.trim().toLowerCase()}".`);
    } catch (err: unknown) {
      setRepFormError(err instanceof Error ? err.message : 'Failed to create Rep user.');
    } finally {
      setIsSavingRep(false);
    }
  };

  const handleEditRepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editRep) return;
    setRepFormError(null);

    if (!repForm.className.trim()) {
      setRepFormError('Please enter an assigned class (e.g. I MCA).');
      return;
    }
    if (
      !repForm.username.trim() ||
      !repForm.fullName.trim() ||
      !repForm.rollNumber.trim() ||
      !repForm.email.trim()
    ) {
      setRepFormError('Username, full name, roll number, and email are required.');
      return;
    }
    if (repForm.password.trim() && repForm.password.trim().length < 6) {
      setRepFormError('New password must be at least 6 characters.');
      return;
    }

    setIsSavingRep(true);
    try {
      const resolvedClassId = await adminService.resolveOrCreateClass(repForm.className);
      await adminService.updateRepUser(editRep.id, {
        classId: resolvedClassId,
        slot: repForm.slot,
        username: repForm.username,
        email: repForm.email,
        fullName: repForm.fullName,
        rollNumber: repForm.rollNumber,
        phone: repForm.phone,
        newPassword: repForm.password.trim() || undefined,
      });
      await fetchRepUsersAndClasses();
      setEditRep(null);
      setToastMsg(`Updated Rep user "${repForm.fullName.trim()}".`);
    } catch (err: unknown) {
      setRepFormError(err instanceof Error ? err.message : 'Failed to update Rep user.');
    } finally {
      setIsSavingRep(false);
    }
  };

  const handleDeleteRepConfirm = async () => {
    if (!deleteRepTarget) return;
    setIsSavingRep(true);
    try {
      await adminService.deleteRepUser(deleteRepTarget.id);
      setRepUsers((prev) => prev.filter((r) => r.id !== deleteRepTarget.id));
      setToastMsg(`Deleted Rep user "${deleteRepTarget.fullName}".`);
      setDeleteRepTarget(null);
    } catch (err: unknown) {
      setToastMsg(err instanceof Error ? err.message : 'Failed to delete Rep user.');
    } finally {
      setIsSavingRep(false);
    }
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);

    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New password and confirm password do not match.');
      return;
    }

    setIsChangingPassword(true);
    try {
      await adminService.changeAdminPassword(newPassword);
      setNewPassword('');
      setConfirmNewPassword('');
      setToastMsg('Admin password updated successfully.');
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : 'Failed to update admin password.');
    } finally {
      setIsChangingPassword(false);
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
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <RepzLogo variant="header" alt="Repz Official Logo" />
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

      {/* Main Content: ONLY Rep Users Management, Today's Absentees, and Change Password */}
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-5 sm:px-6 sm:py-6">
        {loadError && (
          <div className="flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </div>
        )}

        {/* ===================================================================== */}
        {/* 1. REP USERS MANAGEMENT (CRUD)                                        */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <UserCheck className="h-4.5 w-4.5 shrink-0 text-[#0878D1]" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Rep Users Management
                  </h2>
                  <Badge variant="primary">{repUsers.length}</Badge>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Create, edit, or delete class representative accounts
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <SearchBar
                value={repSearchQuery}
                onChange={setRepSearchQuery}
                placeholder="Search rep name, username, or class..."
                className="w-full sm:w-64"
              />
              <Button
                size="sm"
                variant="primary"
                onClick={openAddRepModal}
                leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                className="shrink-0"
              >
                Add Rep User
              </Button>
            </div>
          </div>

          {isLoadingReps ? (
            <div className="space-y-2.5 p-4 sm:p-5">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : filteredReps.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              {repUsers.length === 0
                ? 'No representative users found. Click Add Rep User to create one.'
                : 'No representative users match your search.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="repz-table">
                <thead className="repz-table-head uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 sm:px-5">Representative</th>
                    <th className="px-4 py-3">Username</th>
                    <th className="hidden px-4 py-3 sm:table-cell">Class &amp; Slot</th>
                    <th className="hidden px-4 py-3 md:table-cell">Email</th>
                    <th className="hidden px-4 py-3 lg:table-cell">Roll / Phone</th>
                    <th className="px-4 py-3 text-right sm:px-5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredReps.map((rep) => (
                    <tr
                      key={rep.id}
                      className="transition-colors hover:bg-slate-50/70 dark:hover:bg-[#172434]/50"
                    >
                      <td className="px-4 py-3 sm:px-5">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {rep.fullName}
                        </p>
                        <p className="text-[11px] text-slate-500 sm:hidden">
                          {[rep.classCode, rep.slot].filter(Boolean).join(' • ')}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono font-bold text-[#0878D1] dark:text-[#66B8FA]">
                        @{rep.username}
                      </td>
                      <td className="hidden px-4 py-3 sm:table-cell">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="neutral">{rep.classCode || 'Unassigned'}</Badge>
                          <Badge variant={rep.slot === 'Primary Rep' ? 'primary' : 'neutral'}>
                            {rep.slot}
                          </Badge>
                        </div>
                      </td>
                      <td className="hidden px-4 py-3 text-slate-600 md:table-cell dark:text-slate-300">
                        {rep.email}
                      </td>
                      <td className="hidden px-4 py-3 text-slate-500 lg:table-cell dark:text-slate-400">
                        {[rep.rollNumber, rep.phone].filter(Boolean).join(' • ') || '—'}
                      </td>
                      <td className="px-4 py-3 text-right sm:px-5">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditRepModal(rep)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0878D1] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                            title="Edit rep user"
                            aria-label={`Edit ${rep.fullName}`}
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteRepTarget(rep)}
                            className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400 cursor-pointer"
                            title="Delete rep user"
                            aria-label={`Delete ${rep.fullName}`}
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
        {/* 2. TODAY'S ABSENTEES (COLORFUL REGISTER NUMBER CARDS - LATEST PERIOD) */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-4 sm:px-5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <UserX className="h-4.5 w-4.5 shrink-0 text-red-600 dark:text-red-400" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Today&apos;s Absentees
                  </h2>
                  <Badge variant={latestAttendance.absentCount > 0 ? 'absent' : 'success'}>
                    {latestAttendance.absentCount} Absent
                  </Badge>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {latestAttendance.hasSubmission && latestAttendance.periodNumber !== null
                    ? `Latest submitted period: Period ${latestAttendance.periodNumber} (${formatDateDisplayIST(todayDate)})`
                    : `Latest submitted period absentees on ${formatDateDisplayIST(todayDate)}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {latestAttendance.hasSubmission && latestAttendance.periodNumber !== null && (
                <Badge variant="primary">Period {latestAttendance.periodNumber}</Badge>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
                <Calendar className="h-3.5 w-3.5 text-[#0878D1]" />
                {todayDate}
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5">
            {isLoadingAbsentees ? (
              <div className="grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-11 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            ) : !latestAttendance.hasSubmission ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No attendance has been submitted today yet.
              </p>
            ) : latestAttendance.absentRegisterNumbers.length === 0 ? (
              <p className="py-6 text-center text-xs font-medium text-emerald-700 dark:text-emerald-400">
                No absentees in Period {latestAttendance.periodNumber} (0 Absent).
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5 min-[480px]:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
                {latestAttendance.absentRegisterNumbers.map((regNo, idx) => (
                  <div
                    key={regNo}
                    className={`flex items-center justify-center rounded-xl border px-3 py-2.5 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-transform hover:-translate-y-0.5 ${
                      ABSENTEE_CARD_PALETTES[idx % ABSENTEE_CARD_PALETTES.length]
                    }`}
                  >
                    <span className="truncate font-mono text-xs font-bold tracking-tight sm:text-sm">
                      {regNo}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        {/* ===================================================================== */}
        {/* 3. CHANGE PASSWORD (New Password & Confirm New Password only)         */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-4 sm:px-5 dark:border-slate-800">
            <KeyRound className="h-4.5 w-4.5 shrink-0 text-[#0878D1]" />
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Change Password
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Update your administrator account password
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePasswordSubmit} className="space-y-4 p-4 sm:p-5">
            {passwordError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {passwordError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="admin-new-password" className="repz-label">
                  New Password
                </label>
                <div className="relative flex items-center">
                  <input
                    id="admin-new-password"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password"
                    className="repz-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="admin-confirm-password" className="repz-label">
                  Confirm New Password
                </label>
                <div className="relative flex items-center">
                  <input
                    id="admin-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Confirm new password"
                    className="repz-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" size="sm" disabled={isChangingPassword}>
                {isChangingPassword ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </Card>
      </main>

      {/* ===================================================================== */}
      {/* ADD / EDIT REP USER MODAL                                             */}
      {/* ===================================================================== */}
      <Modal
        open={addRepModalOpen || Boolean(editRep)}
        onClose={() => {
          setAddRepModalOpen(false);
          setEditRep(null);
        }}
        title={editRep ? 'Edit Rep User' : 'Add Rep User'}
        subtitle={
          editRep
            ? `Editing @${editRep.username}`
            : 'Create a class representative account in Supabase'
        }
      >
        <form
          onSubmit={editRep ? handleEditRepSubmit : handleCreateRepSubmit}
          className="space-y-4"
        >
          {repFormError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {repFormError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="rep-assigned-class" className="repz-label">
                Assigned Class
              </label>
              <input
                id="rep-assigned-class"
                type="text"
                required
                list="repz-class-options"
                placeholder="e.g. I MCA"
                value={repForm.className}
                onChange={(e) => setRepForm({ ...repForm, className: e.target.value })}
                className="repz-input"
              />
              <datalist id="repz-class-options">
                {classes.map((c) => (
                  <option key={c.id} value={c.classCode} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="repz-label">Representative Slot</label>
              <select
                value={repForm.slot}
                onChange={(e) => setRepForm({ ...repForm, slot: e.target.value as RepSlot })}
                className="repz-input"
              >
                <option value="Primary Rep">Primary Rep</option>
                <option value="Co-Rep">Co-Rep</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">Username</label>
              <input
                type="text"
                required
                placeholder="e.g. priya.rep"
                value={repForm.username}
                onChange={(e) =>
                  setRepForm({ ...repForm, username: e.target.value.toLowerCase() })
                }
                className="repz-input font-mono lowercase"
              />
            </div>

            <div>
              <label className="repz-label">Roll Number</label>
              <input
                type="text"
                required
                placeholder="e.g. 24CSE002"
                value={repForm.rollNumber}
                onChange={(e) =>
                  setRepForm({ ...repForm, rollNumber: e.target.value.toUpperCase() })
                }
                className="repz-input uppercase"
              />
            </div>
          </div>

          <div>
            <label className="repz-label">Full Name</label>
            <input
              type="text"
              required
              placeholder="Representative full name"
              value={repForm.fullName}
              onChange={(e) => setRepForm({ ...repForm, fullName: e.target.value })}
              className="repz-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="repz-label">Email</label>
              <input
                type="email"
                required
                placeholder="rep@college.edu"
                value={repForm.email}
                onChange={(e) => setRepForm({ ...repForm, email: e.target.value })}
                className="repz-input"
              />
            </div>

            <div>
              <label className="repz-label">Phone</label>
              <input
                type="tel"
                placeholder="Optional"
                value={repForm.phone}
                onChange={(e) => setRepForm({ ...repForm, phone: e.target.value })}
                className="repz-input"
              />
            </div>
          </div>

          <div>
            <label className="repz-label">
              {editRep ? 'New Password (leave blank to keep current)' : 'Password'}
            </label>
            <div className="relative flex items-center">
              <input
                type={showRepPassword ? 'text' : 'password'}
                required={!editRep}
                minLength={6}
                placeholder={editRep ? 'Optional — minimum 6 characters' : 'Minimum 6 characters'}
                value={repForm.password}
                onChange={(e) => setRepForm({ ...repForm, password: e.target.value })}
                className="repz-input pr-10"
              />
              <button
                type="button"
                onClick={() => setShowRepPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                aria-label={showRepPassword ? 'Hide password' : 'Show password'}
              >
                {showRepPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddRepModalOpen(false);
                setEditRep(null);
              }}
              disabled={isSavingRep}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isSavingRep}>
              {isSavingRep ? 'Saving...' : editRep ? 'Save Changes' : 'Create Rep User'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* DELETE REP USER CONFIRMATION DIALOG                                   */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(deleteRepTarget)}
        onClose={() => setDeleteRepTarget(null)}
        title="Delete Rep User"
        subtitle={
          deleteRepTarget
            ? `${deleteRepTarget.fullName} (@${deleteRepTarget.username})`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Are you sure you want to permanently remove Rep user{' '}
            <strong className="text-slate-900 dark:text-white">
              {deleteRepTarget?.fullName}
            </strong>{' '}
            (<span className="font-mono">@{deleteRepTarget?.username}</span>)? Attendance records and student data will remain intact.
          </p>

          <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteRepTarget(null)}
              disabled={isSavingRep}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={handleDeleteRepConfirm}
              disabled={isSavingRep}
            >
              {isSavingRep ? 'Deleting...' : 'Confirm Delete'}
            </Button>
          </div>
        </div>
      </Modal>

      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
