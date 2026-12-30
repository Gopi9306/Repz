import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  ClipboardCheck,
  Clock,
  Edit2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  Moon,
  Plus,
  Sun,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { RepzLogo } from '../components/ui/RepzLogo';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import {
  ADMIN_LIVE_ATTENDANCE_CHANNEL,
  ADMIN_LIVE_ATTENDANCE_EVENT,
  AdminClassOption,
  AdminLiveAttendanceSummary,
  AdminRepUserRecord,
  adminService,
  replaceAdminLiveAttendance,
} from '../services/adminService';
import type { RepSlot } from '../types';
import { formatDateDisplayIST, getTodayDateIST } from '../utils/retentionUtils';
import {
  isValidFourDigitPasscode,
  sanitizeFourDigitInput,
} from '../services/secretPasscodeService';
import { validateStrongPassword } from '../utils/passwordValidation';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { LogoutConfirmModal } from '../components/ui/LogoutConfirmModal';
import { Modal } from '../components/ui/Modal';
import { SearchBar } from '../components/ui/SearchBar';
import { SecretPasscodeSection } from '../components/ui/SecretPasscodeSection';
import { Toast } from '../components/ui/Toast';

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
  const [classSearchQuery, setClassSearchQuery] = useState('');

  // Class Management Modals
  const [createClassModalOpen, setCreateClassModalOpen] = useState(false);
  const [editClassTarget, setEditClassTarget] = useState<AdminClassOption | null>(null);
  const [deleteClassTarget, setDeleteClassTarget] = useState<AdminClassOption | null>(null);
  const [isSavingClass, setIsSavingClass] = useState(false);
  const [classFormError, setClassFormError] = useState<string | null>(null);
  const [classForm, setClassForm] = useState({
    className: '',
    department: '',
    semester: 'Semester 1',
    section: 'Section A',
    academicYear: '2026-2027',
  });

  // Assign Rep to Class Modal (Existing or Create New)
  const [assignClassTarget, setAssignClassTarget] = useState<AdminClassOption | null>(null);
  const [assignTab, setAssignTab] = useState<'existing' | 'new'>('existing');
  const [selectedExistingRepId, setSelectedExistingRepId] = useState('');
  const [assignSlot, setAssignSlot] = useState<RepSlot>('Co-Rep');
  const [removeRepAssignmentTarget, setRemoveRepAssignmentTarget] = useState<{
    classItem: AdminClassOption;
    rep: AdminRepUserRecord;
  } | null>(null);

  // 2. View-Only Current Period Attendance State (replaces previous period on next submission)
  const [currentAttendance, setCurrentAttendance] =
    useState<AdminLiveAttendanceSummary | null>(null);
  const [isLoadingAttendance, setIsLoadingAttendance] = useState(true);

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
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);

  // Rep Create / Edit / Delete Modals
  const [addRepModalOpen, setAddRepModalOpen] = useState(false);
  const [editRep, setEditRep] = useState<AdminRepUserRecord | null>(null);
  const [deleteRepTarget, setDeleteRepTarget] = useState<AdminRepUserRecord | null>(null);
  const [isSavingRep, setIsSavingRep] = useState(false);
  const [repFormError, setRepFormError] = useState<string | null>(null);
  const [showRepPassword, setShowRepPassword] = useState(false);
  const [showRepPasscode, setShowRepPasscode] = useState(false);
  const [showRepConfirmPasscode, setShowRepConfirmPasscode] = useState(false);

  const [repForm, setRepForm] = useState({
    classId: '',
    slot: 'Primary Rep' as RepSlot,
    username: '',
    fullName: '',
    rollNumber: '',
    email: '',
    phone: '',
    password: '',
    secretPasscode: '',
    confirmSecretPasscode: '',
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

  const fetchCurrentAttendance = useCallback(async () => {
    try {
      const latest = await adminService.getCurrentPeriodAttendance(todayDate);
      setCurrentAttendance(replaceAdminLiveAttendance(latest, todayDate));
    } catch (err: unknown) {
      setLoadError(
        err instanceof Error ? err.message : 'Failed to load current period attendance.'
      );
    } finally {
      setIsLoadingAttendance(false);
    }
  }, [todayDate]);

  // Automatically clear stale day state & sync date when a new day starts in IST
  useEffect(() => {
    const syncDate = () => {
      const currentIstDate = getTodayDateIST();
      setTodayDate((prev) => {
        if (prev === currentIstDate) return prev;
        setCurrentAttendance(null);
        return currentIstDate;
      });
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
    fetchCurrentAttendance();

    if (!isSupabaseConfigured || !supabase) return;

    const client = supabase;
    const channel = client
      .channel('repz-admin-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'classes' },
        () => fetchRepUsersAndClasses()
      )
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
        () => fetchCurrentAttendance()
      )
      .subscribe();

    const liveBroadcastChannel = client
      .channel(ADMIN_LIVE_ATTENDANCE_CHANNEL)
      .on('broadcast', { event: ADMIN_LIVE_ATTENDANCE_EVENT }, ({ payload }) => {
        const next = replaceAdminLiveAttendance(payload, todayDate);
        if (next) {
          setCurrentAttendance(next);
          setIsLoadingAttendance(false);
        }
      })
      .subscribe();

    return () => {
      client.removeChannel(channel);
      client.removeChannel(liveBroadcastChannel);
    };
  }, [fetchRepUsersAndClasses, fetchCurrentAttendance, todayDate]);

  const repsByClassId = useMemo(() => {
    const map = new Map<string, AdminRepUserRecord[]>();
    repUsers.forEach((rep) => {
      if (!rep.classId) return;
      const list = map.get(rep.classId) || [];
      list.push(rep);
      map.set(rep.classId, list);
    });
    return map;
  }, [repUsers]);

  const filteredClasses = useMemo(() => {
    const q = classSearchQuery.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter((c) => {
      const assigned = repsByClassId.get(c.id) || [];
      return (
        c.classCode.toLowerCase().includes(q) ||
        c.department.toLowerCase().includes(q) ||
        c.semester.toLowerCase().includes(q) ||
        c.section.toLowerCase().includes(q) ||
        assigned.some(
          (r) =>
            r.fullName.toLowerCase().includes(q) || r.username.toLowerCase().includes(q)
        )
      );
    });
  }, [classes, classSearchQuery, repsByClassId]);

  const assignableExistingReps = useMemo(() => {
    if (!assignClassTarget) return [];
    return repUsers.filter((r) => r.classId !== assignClassTarget.id);
  }, [repUsers, assignClassTarget]);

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

  // --- Class CRUD Handlers ---
  const openCreateClassModal = () => {
    setClassFormError(null);
    setClassForm({
      className: '',
      department: '',
      semester: 'Semester 1',
      section: 'Section A',
      academicYear: '2026-2027',
    });
    setCreateClassModalOpen(true);
  };

  const openEditClassModal = (cls: AdminClassOption) => {
    setClassFormError(null);
    setEditClassTarget(cls);
    setClassForm({
      className: cls.classCode,
      department: cls.department === cls.classCode ? '' : cls.department,
      semester: cls.semester,
      section: cls.section,
      academicYear: cls.academicYear,
    });
  };

  const handleCreateClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setClassFormError(null);

    if (!classForm.className.trim()) {
      setClassFormError('Please enter a class name (e.g. I MCA).');
      return;
    }

    setIsSavingClass(true);
    try {
      await adminService.createClass({
        className: classForm.className,
        department: classForm.department || classForm.className,
        semester: classForm.semester,
        section: classForm.section,
        academicYear: classForm.academicYear,
      });
      await fetchRepUsersAndClasses();
      setCreateClassModalOpen(false);
      setToastMsg(`Created class "${classForm.className.trim()}".`);
    } catch (err: unknown) {
      setClassFormError(err instanceof Error ? err.message : 'Failed to create class.');
    } finally {
      setIsSavingClass(false);
    }
  };

  const handleEditClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editClassTarget) return;
    setClassFormError(null);

    if (!classForm.className.trim()) {
      setClassFormError('Class name cannot be empty.');
      return;
    }

    setIsSavingClass(true);
    try {
      await adminService.renameClass(editClassTarget.id, {
        className: classForm.className,
        department: classForm.department || classForm.className,
        semester: classForm.semester,
        section: classForm.section,
        academicYear: classForm.academicYear,
      });
      await fetchRepUsersAndClasses();
      setEditClassTarget(null);
      setToastMsg(
        `Renamed class to "${classForm.className.trim()}". All linked data and reps are preserved.`
      );
    } catch (err: unknown) {
      setClassFormError(err instanceof Error ? err.message : 'Failed to update class.');
    } finally {
      setIsSavingClass(false);
    }
  };

  const handleDeleteClassConfirm = async () => {
    if (!deleteClassTarget) return;
    setIsSavingClass(true);
    try {
      await adminService.deleteClass(deleteClassTarget.id);
      await fetchRepUsersAndClasses();
      setToastMsg(
        `Deleted class "${deleteClassTarget.classCode}". Representative accounts remain intact.`
      );
      setDeleteClassTarget(null);
    } catch (err: unknown) {
      setToastMsg(err instanceof Error ? err.message : 'Failed to delete class.');
    } finally {
      setIsSavingClass(false);
    }
  };

  // --- Assign / Remove Rep from Class Handlers ---
  const openAssignRepModal = (cls: AdminClassOption) => {
    setRepFormError(null);
    setShowRepPassword(false);
    setShowRepPasscode(false);
    setShowRepConfirmPasscode(false);
    const available = repUsers.filter((r) => r.classId !== cls.id);
    const hasPrimary = (repsByClassId.get(cls.id) || []).some((r) => r.slot === 'Primary Rep');
    setAssignSlot(hasPrimary ? 'Co-Rep' : 'Primary Rep');
    setSelectedExistingRepId(available[0]?.id || '');
    setAssignTab(available.length > 0 ? 'existing' : 'new');
    setRepForm({
      classId: cls.id,
      slot: hasPrimary ? 'Co-Rep' : 'Primary Rep',
      username: '',
      fullName: '',
      rollNumber: '',
      email: '',
      phone: '',
      password: '',
      secretPasscode: '',
      confirmSecretPasscode: '',
    });
    setAssignClassTarget(cls);
  };

  const handleAssignExistingRepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignClassTarget) return;
    setRepFormError(null);

    if (!selectedExistingRepId) {
      setRepFormError('Please select a representative to assign.');
      return;
    }

    const rep = repUsers.find((r) => r.id === selectedExistingRepId);
    setIsSavingRep(true);
    try {
      await adminService.assignRepToClass(assignClassTarget.id, selectedExistingRepId, assignSlot);
      await fetchRepUsersAndClasses();
      setAssignClassTarget(null);
      setToastMsg(
        `Assigned ${rep ? `@${rep.username}` : 'representative'} to "${assignClassTarget.classCode}".`
      );
    } catch (err: unknown) {
      setRepFormError(
        err instanceof Error ? err.message : 'Failed to assign representative.'
      );
    } finally {
      setIsSavingRep(false);
    }
  };

  const handleAssignNewRepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignClassTarget) return;
    setRepFormError(null);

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
    if (!isValidFourDigitPasscode(repForm.secretPasscode)) {
      setRepFormError('Secret Passcode must contain exactly 4 numeric digits.');
      return;
    }
    if (repForm.secretPasscode !== repForm.confirmSecretPasscode) {
      setRepFormError('Secret Passcode and Confirm Secret Passcode do not match.');
      return;
    }

    setIsSavingRep(true);
    try {
      await adminService.createRepUser({
        classId: assignClassTarget.id,
        slot: assignSlot,
        username: repForm.username,
        email: repForm.email,
        fullName: repForm.fullName,
        rollNumber: repForm.rollNumber,
        phone: repForm.phone,
        password: repForm.password,
        secretPasscode: repForm.secretPasscode,
      });
      await fetchRepUsersAndClasses();
      setAssignClassTarget(null);
      setToastMsg(
        `Created "@${repForm.username.trim().toLowerCase()}" and assigned to "${assignClassTarget.classCode}".`
      );
    } catch (err: unknown) {
      setRepFormError(
        err instanceof Error ? err.message : 'Failed to create and assign representative.'
      );
    } finally {
      setIsSavingRep(false);
    }
  };

  const handleRemoveRepAssignmentConfirm = async () => {
    if (!removeRepAssignmentTarget) return;
    setIsSavingRep(true);
    try {
      await adminService.removeRepFromClass(
        removeRepAssignmentTarget.classItem.id,
        removeRepAssignmentTarget.rep.id
      );
      await fetchRepUsersAndClasses();
      setToastMsg(
        `Removed @${removeRepAssignmentTarget.rep.username} from "${removeRepAssignmentTarget.classItem.classCode}". Class data and account remain intact.`
      );
      setRemoveRepAssignmentTarget(null);
    } catch (err: unknown) {
      setToastMsg(err instanceof Error ? err.message : 'Failed to remove representative.');
    } finally {
      setIsSavingRep(false);
    }
  };

  const openAddRepModal = () => {
    setRepFormError(null);
    setShowRepPassword(false);
    setShowRepPasscode(false);
    setShowRepConfirmPasscode(false);
    const defaultClassId = classes[0]?.id || '';
    setRepForm({
      classId: defaultClassId,
      slot: repUsers.some((r) => r.classId === defaultClassId && r.slot === 'Primary Rep')
        ? 'Co-Rep'
        : 'Primary Rep',
      username: '',
      fullName: '',
      rollNumber: '',
      email: '',
      phone: '',
      password: '',
      secretPasscode: '',
      confirmSecretPasscode: '',
    });
    setAddRepModalOpen(true);
  };

  const openEditRepModal = (rep: AdminRepUserRecord) => {
    setRepFormError(null);
    setShowRepPassword(false);
    setShowRepPasscode(false);
    setShowRepConfirmPasscode(false);
    setEditRep(rep);
    setRepForm({
      classId: rep.classId || '',
      slot: rep.slot,
      username: rep.username,
      fullName: rep.fullName,
      rollNumber: rep.rollNumber,
      email: rep.email,
      phone: rep.phone,
      password: '',
      secretPasscode: '',
      confirmSecretPasscode: '',
    });
  };

  const handleCreateRepSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepFormError(null);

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
    if (!isValidFourDigitPasscode(repForm.secretPasscode)) {
      setRepFormError('Secret Passcode must contain exactly 4 numeric digits.');
      return;
    }
    if (repForm.secretPasscode !== repForm.confirmSecretPasscode) {
      setRepFormError('Secret Passcode and Confirm Secret Passcode do not match.');
      return;
    }

    setIsSavingRep(true);
    try {
      await adminService.createRepUser({
        classId: repForm.classId || null,
        slot: repForm.slot,
        username: repForm.username,
        email: repForm.email,
        fullName: repForm.fullName,
        rollNumber: repForm.rollNumber,
        phone: repForm.phone,
        password: repForm.password,
        secretPasscode: repForm.secretPasscode,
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
    const wantsPasscodeUpdate =
      repForm.secretPasscode.length > 0 || repForm.confirmSecretPasscode.length > 0;
    if (wantsPasscodeUpdate) {
      if (!isValidFourDigitPasscode(repForm.secretPasscode)) {
        setRepFormError('Secret Passcode must contain exactly 4 numeric digits.');
        return;
      }
      if (repForm.secretPasscode !== repForm.confirmSecretPasscode) {
        setRepFormError('Secret Passcode and Confirm Secret Passcode do not match.');
        return;
      }
    }

    setIsSavingRep(true);
    try {
      await adminService.updateRepUser(editRep.id, {
        classId: repForm.classId || null,
        slot: repForm.slot,
        username: repForm.username,
        email: repForm.email,
        fullName: repForm.fullName,
        rollNumber: repForm.rollNumber,
        phone: repForm.phone,
        newPassword: repForm.password.trim() || undefined,
      });
      if (wantsPasscodeUpdate) {
        await adminService.setRepSecretPasscode(editRep.id, repForm.secretPasscode);
      }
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

    const validationError = validateStrongPassword(newPassword, confirmNewPassword, [
      adminProfile?.username,
      adminProfile?.email,
    ]);
    if (validationError) {
      setPasswordError(validationError);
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

  const handleConfirmLogout = async () => {
    setLogoutModalOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#F3F6FA] text-slate-900 dark:bg-[#0B111A] dark:text-slate-100">
      {/* Top Admin Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#111B27]/95">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:gap-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <RepzLogo variant="header" alt="Repz Official Logo" className="h-7 min-[360px]:h-8 sm:h-9" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
                <h1 className="truncate font-display text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white">
                  Repz Admin
                </h1>
                <Badge variant="primary" className="shrink-0 px-1.5 min-[360px]:px-2.5">Admin</Badge>
              </div>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {adminProfile?.fullName || adminProfile?.username || 'Administrator'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#172434] cursor-pointer"
              aria-label="Toggle theme"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>

            <Button
              size="sm"
              variant="danger"
              onClick={() => setLogoutModalOpen(true)}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
              className="h-9 shrink-0 px-2.5 whitespace-nowrap sm:px-3.5"
            >
              Log Out
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl space-y-5 px-3 py-5 sm:space-y-6 sm:px-6 sm:py-6 lg:px-8">
        {loadError && (
          <div className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-700 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">{loadError}</span>
          </div>
        )}

        {/* ===================================================================== */}
        {/* 1. CLASS MANAGEMENT (CUSTOMIZABLE NAMES & MULTIPLE ASSIGNED REPS)     */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-col gap-3.5 border-b border-slate-100 px-4 py-4 md:flex-row md:items-center md:justify-between sm:px-6 dark:border-slate-800">
            <div className="flex min-w-0 items-start gap-3 sm:items-center">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
                <GraduationCap className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Class Management
                  </h2>
                  <Badge variant="primary">{classes.length}</Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Create classes, customize names, and assign multiple representatives per class
                </p>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center md:w-auto md:shrink-0">
              <SearchBar
                value={classSearchQuery}
                onChange={setClassSearchQuery}
                placeholder="Search class name or rep..."
                className="w-full sm:flex-1 md:w-60 lg:w-64"
              />
              <Button
                size="md"
                variant="primary"
                onClick={openCreateClassModal}
                leftIcon={<Plus className="h-4 w-4" />}
                className="h-10 w-full shrink-0 px-4 text-xs whitespace-nowrap sm:w-auto"
              >
                Create Class
              </Button>
            </div>
          </div>

          {isLoadingReps ? (
            <div className="space-y-2.5 p-4 sm:p-6">
              {Array.from({ length: 2 }).map((_, i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : filteredClasses.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500 sm:px-6 dark:text-slate-400">
              {classes.length === 0
                ? 'No classes created yet. Click Create Class to add your first class.'
                : 'No classes match your search.'}
            </div>
          ) : (
            <>
              {/* Mobile & Small Tablet Card List (< 768px) — zero horizontal scroll */}
              <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                {filteredClasses.map((cls) => {
                  const assignedReps = repsByClassId.get(cls.id) || [];
                  const metaParts = [
                    cls.department && cls.department !== cls.classCode ? cls.department : '',
                    cls.semester,
                    cls.section,
                  ].filter(Boolean);

                  return (
                    <div key={cls.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="break-words text-sm font-bold text-slate-900 dark:text-slate-100">
                            {cls.classCode}
                          </h3>
                          {metaParts.length > 0 && (
                            <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">
                              {metaParts.join(' • ')}
                            </p>
                          )}
                        </div>
                        <Badge variant="neutral" className="shrink-0">
                          {cls.totalStudents} Students
                        </Badge>
                      </div>

                      <div>
                        <p className="mb-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                          Assigned Representatives
                        </p>
                        {assignedReps.length === 0 ? (
                          <p className="text-xs text-slate-400 dark:text-slate-500">
                            No representatives assigned
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {assignedReps.map((rep) => (
                              <span
                                key={rep.id}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#0878D1]/20 bg-[#EAF4FC] py-1 pr-1.5 pl-2.5 text-xs font-medium text-[#005A9E] dark:border-[#0878D1]/35 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]"
                                title={`${rep.fullName} (@${rep.username}) • ${rep.slot}`}
                              >
                                <span className="truncate font-semibold">{rep.fullName}</span>
                                <span className="shrink-0 font-mono text-[11px] opacity-80">
                                  @{rep.username}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRemoveRepAssignmentTarget({ classItem: cls, rep })
                                  }
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[#005A9E]/75 transition-colors hover:bg-red-100 hover:text-red-600 dark:text-[#7CC4FA]/80 dark:hover:bg-red-950/70 dark:hover:text-red-300 cursor-pointer"
                                  title={`Remove ${rep.fullName} from ${cls.classCode}`}
                                  aria-label={`Remove ${rep.fullName} from ${cls.classCode}`}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => openAssignRepModal(cls)}
                          leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                          className="h-9 flex-1 whitespace-nowrap"
                        >
                          Assign Rep
                        </Button>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditClassModal(cls)}
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#0878D1] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                            title={`Rename or edit ${cls.classCode}`}
                            aria-label={`Edit ${cls.classCode}`}
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteClassTarget(cls)}
                            className="flex h-9 w-9 items-center justify-center rounded-full border border-red-200/70 text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/60 cursor-pointer"
                            title={`Delete ${cls.classCode}`}
                            aria-label={`Delete ${cls.classCode}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Tablet & Desktop Table (>= 768px) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="repz-table">
                  <thead className="repz-table-head uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                    <tr>
                      <th className="px-6 py-3.5">Class Name</th>
                      <th className="px-4 py-3.5">Assigned Representatives</th>
                      <th className="px-4 py-3.5 text-center">Students</th>
                      <th className="px-6 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredClasses.map((cls) => {
                      const assignedReps = repsByClassId.get(cls.id) || [];
                      const metaParts = [
                        cls.department && cls.department !== cls.classCode ? cls.department : '',
                        cls.semester,
                        cls.section,
                      ].filter(Boolean);

                      return (
                        <tr
                          key={cls.id}
                          className="transition-colors hover:bg-slate-50/70 dark:hover:bg-[#172434]/50"
                        >
                          <td className="px-6 py-3.5 align-middle">
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {cls.classCode}
                            </p>
                            {metaParts.length > 0 && (
                              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                {metaParts.join(' • ')}
                              </p>
                            )}
                          </td>

                          <td className="px-4 py-3.5 align-middle">
                            {assignedReps.length === 0 ? (
                              <span className="text-xs text-slate-400 dark:text-slate-500">
                                No representatives assigned
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {assignedReps.map((rep) => (
                                  <span
                                    key={rep.id}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-[#0878D1]/20 bg-[#EAF4FC] py-0.5 pr-1 pl-2.5 text-[11px] font-medium text-[#005A9E] dark:border-[#0878D1]/35 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]"
                                    title={`${rep.fullName} (@${rep.username}) • ${rep.slot}`}
                                  >
                                    <span className="font-semibold">{rep.fullName}</span>
                                    <span className="font-mono text-[10px] opacity-80">
                                      @{rep.username}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRemoveRepAssignmentTarget({ classItem: cls, rep })
                                      }
                                      className="flex h-4 w-4 items-center justify-center rounded-full text-[#005A9E]/75 transition-colors hover:bg-red-100 hover:text-red-600 dark:text-[#7CC4FA]/80 dark:hover:bg-red-950/70 dark:hover:text-red-300 cursor-pointer"
                                      title={`Remove ${rep.fullName} from ${cls.classCode}`}
                                      aria-label={`Remove ${rep.fullName} from ${cls.classCode}`}
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-center align-middle">
                            <Badge variant="neutral">{cls.totalStudents}</Badge>
                          </td>

                          <td className="px-6 py-3.5 text-right align-middle whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openAssignRepModal(cls)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0878D1]/25 bg-[#EAF4FC]/70 px-3 text-[11px] font-semibold text-[#005A9E] whitespace-nowrap transition-colors hover:bg-[#EAF4FC] dark:border-[#0878D1]/35 dark:bg-[#0878D1]/15 dark:text-[#7CC4FA] dark:hover:bg-[#0878D1]/25 cursor-pointer"
                                title={`Assign representative to ${cls.classCode}`}
                              >
                                <UserPlus className="h-3.5 w-3.5 shrink-0" />
                                <span>Assign Rep</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditClassModal(cls)}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-[#0878D1] dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                                title={`Rename or edit ${cls.classCode}`}
                                aria-label={`Edit ${cls.classCode}`}
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteClassTarget(cls)}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/60 dark:hover:text-red-400 cursor-pointer"
                                title={`Delete ${cls.classCode}`}
                                aria-label={`Delete ${cls.classCode}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>

        {/* ===================================================================== */}
        {/* 2. REP USERS MANAGEMENT (CRUD)                                        */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-col gap-3.5 border-b border-slate-100 px-4 py-4 md:flex-row md:items-center md:justify-between sm:px-6 dark:border-slate-800">
            <div className="flex min-w-0 items-start gap-3 sm:items-center">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
                <UserCheck className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Rep Users Management
                  </h2>
                  <Badge variant="primary">{repUsers.length}</Badge>
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Create, edit, or delete class representative accounts
                </p>
              </div>
            </div>

            <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:items-center md:w-auto md:shrink-0">
              <SearchBar
                value={repSearchQuery}
                onChange={setRepSearchQuery}
                placeholder="Search rep name, username, or class..."
                className="w-full sm:flex-1 md:w-60 lg:w-64"
              />
              <Button
                size="md"
                variant="primary"
                onClick={openAddRepModal}
                leftIcon={<UserPlus className="h-4 w-4" />}
                className="h-10 w-full shrink-0 px-4 text-xs whitespace-nowrap sm:w-auto"
              >
                Add Rep User
              </Button>
            </div>
          </div>

          {isLoadingReps ? (
            <div className="space-y-2.5 p-4 sm:p-6">
              {Array.from({ length: 3 }).map((_, i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : filteredReps.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500 sm:px-6 dark:text-slate-400">
              {repUsers.length === 0
                ? 'No representative users found. Click Add Rep User to create one.'
                : 'No representative users match your search.'}
            </div>
          ) : (
            <>
              {/* Mobile & Small Tablet Card List (< 768px) — all details readable without horizontal scroll */}
              <div className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
                {filteredReps.map((rep) => (
                  <div key={rep.id} className="space-y-2.5 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                          {rep.fullName}
                        </p>
                        <p className="truncate font-mono text-xs font-semibold text-[#0878D1] dark:text-[#66B8FA]">
                          @{rep.username}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditRepModal(rep)}
                          className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#0878D1] dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-[#66B8FA] cursor-pointer"
                          title="Edit rep user"
                          aria-label={`Edit ${rep.fullName}`}
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteRepTarget(rep)}
                          className="flex h-9 w-9 items-center justify-center rounded-full border border-red-200/70 text-red-600 transition-colors hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/60 cursor-pointer"
                          title="Delete rep user"
                          aria-label={`Delete ${rep.fullName}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={rep.classCode ? 'neutral' : 'absent'}>
                        {rep.classCode || 'Unassigned'}
                      </Badge>
                      {rep.classCode && (
                        <Badge variant={rep.slot === 'Primary Rep' ? 'primary' : 'neutral'}>
                          {rep.slot}
                        </Badge>
                      )}
                    </div>

                    <div className="space-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                      <p className="break-all">{rep.email}</p>
                      {(rep.rollNumber || rep.phone) && (
                        <p className="text-slate-500 dark:text-slate-400">
                          {[rep.rollNumber, rep.phone].filter(Boolean).join(' • ')}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tablet & Desktop Table (>= 768px) */}
              <div className="hidden overflow-x-auto md:block">
                <table className="repz-table">
                  <thead className="repz-table-head uppercase dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-400">
                    <tr>
                      <th className="px-6 py-3.5">Representative</th>
                      <th className="px-4 py-3.5">Username</th>
                      <th className="px-4 py-3.5">Class &amp; Slot</th>
                      <th className="px-4 py-3.5">Email</th>
                      <th className="hidden px-4 py-3.5 lg:table-cell">Roll / Phone</th>
                      <th className="px-6 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredReps.map((rep) => (
                      <tr
                        key={rep.id}
                        className="transition-colors hover:bg-slate-50/70 dark:hover:bg-[#172434]/50"
                      >
                        <td className="px-6 py-3.5 align-middle font-semibold text-slate-900 dark:text-slate-100">
                          {rep.fullName}
                        </td>
                        <td className="px-4 py-3.5 align-middle font-mono font-bold text-[#0878D1] dark:text-[#66B8FA]">
                          @{rep.username}
                        </td>
                        <td className="px-4 py-3.5 align-middle">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={rep.classCode ? 'neutral' : 'absent'}>
                              {rep.classCode || 'Unassigned'}
                            </Badge>
                            {rep.classCode && (
                              <Badge variant={rep.slot === 'Primary Rep' ? 'primary' : 'neutral'}>
                                {rep.slot}
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="max-w-[220px] truncate px-4 py-3.5 align-middle text-slate-600 dark:text-slate-300">
                          {rep.email}
                        </td>
                        <td className="hidden px-4 py-3.5 align-middle text-slate-500 lg:table-cell dark:text-slate-400">
                          {[rep.rollNumber, rep.phone].filter(Boolean).join(' • ') || '—'}
                        </td>
                        <td className="px-6 py-3.5 text-right align-middle whitespace-nowrap">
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
            </>
          )}
        </Card>

        {/* ===================================================================== */}
        {/* 3. CURRENT PERIOD ATTENDANCE (VIEW-ONLY SUMMARY - NO STUDENT LIST)    */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 dark:border-slate-800">
            <div className="flex min-w-0 items-start gap-3 sm:items-center">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
                <ClipboardCheck className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Attendance
                  </h2>
                  <Badge variant="neutral" className="gap-1">
                    <Lock className="h-3 w-3" />
                    View Only
                  </Badge>
                  {currentAttendance && (
                    <Badge variant="primary">Period {currentAttendance.periodNumber}</Badge>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {currentAttendance
                    ? `Live summary for the current period (${formatDateDisplayIST(todayDate)}). Automatically replaced when the next period is submitted.`
                    : `Displays only the active period summary once submitted by a representative on ${formatDateDisplayIST(todayDate)}.`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300">
                <Calendar className="h-3.5 w-3.5 text-[#0878D1]" />
                {todayDate}
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            {isLoadingAttendance ? (
              <div className="space-y-4">
                <div className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                    />
                  ))}
                </div>
              </div>
            ) : !currentAttendance ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center dark:border-slate-800 dark:bg-[#0E1621]/60">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No active period attendance yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Attendance appears here automatically once a Representative submits today&apos;s period attendance.
                </p>
              </div>
            ) : (
              (() => {
                const resolvedClassCode =
                  currentAttendance.classCode ||
                  classes.find((cls) => cls.id === currentAttendance.classId)?.classCode ||
                  '';
                const total = currentAttendance.totalStudents;
                const presentRate =
                  total > 0 ? Math.round((currentAttendance.presentCount / total) * 100) : 0;

                return (
                  <div className="space-y-4">
                    {/* Current Period Details Bar */}
                    <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4 dark:border-slate-800 dark:bg-[#0E1621]">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="primary">Period {currentAttendance.periodNumber}</Badge>
                          {currentAttendance.dayOrderCode && (
                            <Badge variant="neutral">
                              Day Order {currentAttendance.dayOrderCode}
                            </Badge>
                          )}
                          {resolvedClassCode && (
                            <Badge variant="neutral">{resolvedClassCode}</Badge>
                          )}
                        </div>
                        <div className="flex items-start gap-2 pt-0.5">
                          <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[#0878D1] dark:text-[#7CC4FA]" />
                          <p className="min-w-0 break-words text-sm font-bold text-slate-900 dark:text-white">
                            {currentAttendance.subjectCode
                              ? `${currentAttendance.subjectCode} — ${currentAttendance.subjectName || 'Scheduled Period'}`
                              : currentAttendance.subjectName || 'Scheduled Period'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 sm:justify-end dark:text-slate-400">
                        {currentAttendance.timeRange && (
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <Clock className="h-3.5 w-3.5 text-slate-400" />
                            {currentAttendance.timeRange}
                          </span>
                        )}
                        {currentAttendance.room && (
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <MapPin className="h-3.5 w-3.5 text-slate-400" />
                            {currentAttendance.room}
                          </span>
                        )}
                        {currentAttendance.markedByRepName && (
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            <UserCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                            By {currentAttendance.markedByRepName}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Aggregate Attendance Summary (No Names, Register Numbers, or Roll Numbers) */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 dark:border-emerald-900/50 dark:bg-emerald-950/30">
                        <p className="text-[11px] font-semibold tracking-wide text-emerald-700 uppercase dark:text-emerald-400">
                          Present
                        </p>
                        <p className="mt-1 font-display text-2xl font-extrabold text-emerald-800 dark:text-emerald-300">
                          {currentAttendance.presentCount}
                        </p>
                      </div>

                      <div className="rounded-xl border border-red-200/80 bg-red-50/70 p-3.5 dark:border-red-900/50 dark:bg-red-950/30">
                        <p className="text-[11px] font-semibold tracking-wide text-red-700 uppercase dark:text-red-400">
                          Absent
                        </p>
                        <p className="mt-1 font-display text-2xl font-extrabold text-red-800 dark:text-red-300">
                          {currentAttendance.absentCount}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
                        <div className="flex items-center justify-between gap-1">
                          <p className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                            Total Students
                          </p>
                          <Users className="h-3.5 w-3.5 text-slate-400" />
                        </div>
                        <p className="mt-1 font-display text-2xl font-extrabold text-slate-900 dark:text-white">
                          {total}
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#0878D1]/20 bg-[#EAF4FC]/60 p-3.5 dark:border-[#0878D1]/30 dark:bg-[#0878D1]/10">
                        <p className="text-[11px] font-semibold tracking-wide text-[#0878D1] uppercase dark:text-[#7CC4FA]">
                          Attendance Rate
                        </p>
                        <p className="mt-1 font-display text-2xl font-extrabold text-[#0878D1] dark:text-[#7CC4FA]">
                          {presentRate}%
                        </p>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-[#0878D1] transition-all duration-300 dark:bg-[#3898E8]"
                            style={{ width: `${Math.min(100, Math.max(0, presentRate))}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </Card>

        {/* ===================================================================== */}
        {/* 4. CHANGE PASSWORD (New Password & Confirm New Password only)         */}
        {/* ===================================================================== */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-start gap-3 border-b border-slate-100 px-4 py-4 sm:items-center sm:px-6 dark:border-slate-800">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
              <KeyRound className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Change Password
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Update your administrator account password
              </p>
            </div>
          </div>

          <form onSubmit={handleChangePasswordSubmit} className="space-y-4 p-4 sm:p-6">
            {passwordError && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {passwordError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="min-w-0">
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

              <div className="min-w-0">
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

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isChangingPassword}
                className="h-10 w-full px-5 text-xs sm:w-auto"
              >
                {isChangingPassword ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </Card>

        {/* Standalone Secret Passcode button (reveals Settings Card after 5 taps) */}
        <SecretPasscodeSection role="admin" onNotify={setToastMsg} />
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
              <select
                id="rep-assigned-class"
                value={repForm.classId}
                onChange={(e) => setRepForm({ ...repForm, classId: e.target.value })}
                className="repz-input"
              >
                <option value="">— Unassigned —</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.classCode}
                    {c.semester ? ` (${c.semester})` : ''}
                  </option>
                ))}
              </select>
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

          <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-[#0E1621]/70">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                {editRep
                  ? 'Reset Secret Passcode (Optional — 4 Digits)'
                  : 'Secret Passcode (Required — 4 Digits)'}
              </span>
              {editRep && (
                <Badge variant={editRep.hasPasscode ? 'success' : 'neutral'}>
                  {editRep.hasPasscode ? 'Configured' : 'Not Set'}
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="repz-label">
                  {editRep ? 'New Secret Passcode' : 'Secret Passcode'}
                </label>
                <div className="relative flex items-center">
                  <input
                    type={showRepPasscode ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    required={!editRep}
                    autoComplete="off"
                    placeholder={editRep ? '4 digits (optional)' : '4 digits'}
                    value={repForm.secretPasscode}
                    onChange={(e) =>
                      setRepForm({
                        ...repForm,
                        secretPasscode: sanitizeFourDigitInput(e.target.value),
                      })
                    }
                    className="repz-input pr-10 font-mono tracking-widest"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRepPasscode((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label={showRepPasscode ? 'Hide secret passcode' : 'Show secret passcode'}
                  >
                    {showRepPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="repz-label">Confirm Secret Passcode</label>
                <div className="relative flex items-center">
                  <input
                    type={showRepConfirmPasscode ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="\d{4}"
                    maxLength={4}
                    required={!editRep || repForm.secretPasscode.length > 0}
                    autoComplete="off"
                    placeholder="Re-enter 4 digits"
                    value={repForm.confirmSecretPasscode}
                    onChange={(e) =>
                      setRepForm({
                        ...repForm,
                        confirmSecretPasscode: sanitizeFourDigitInput(e.target.value),
                      })
                    }
                    className="repz-input pr-10 font-mono tracking-widest"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRepConfirmPasscode((prev) => !prev)}
                    className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    aria-label={
                      showRepConfirmPasscode
                        ? 'Hide confirm secret passcode'
                        : 'Show confirm secret passcode'
                    }
                  >
                    {showRepConfirmPasscode ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => {
                setAddRepModalOpen(false);
                setEditRep(null);
              }}
              disabled={isSavingRep}
              className="h-10 w-full text-xs sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSavingRep}
              className="h-10 w-full text-xs sm:w-auto"
            >
              {isSavingRep ? 'Saving...' : editRep ? 'Save Changes' : 'Create Rep User'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* CREATE / RENAME CLASS MODAL                                           */}
      {/* ===================================================================== */}
      <Modal
        open={createClassModalOpen || Boolean(editClassTarget)}
        onClose={() => {
          setCreateClassModalOpen(false);
          setEditClassTarget(null);
        }}
        title={editClassTarget ? 'Edit / Rename Class' : 'Create Class'}
        subtitle={
          editClassTarget
            ? 'Renaming preserves all students, timetable, calendar, attendance, reminders & reps.'
            : 'Create a class with a customizable name and unique internal ID.'
        }
      >
        <form
          onSubmit={editClassTarget ? handleEditClassSubmit : handleCreateClassSubmit}
          className="space-y-4"
        >
          {classFormError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {classFormError}
            </div>
          )}

          <div>
            <label htmlFor="class-name-input" className="repz-label">
              Class Name
            </label>
            <input
              id="class-name-input"
              type="text"
              required
              placeholder="e.g. I MCA, B.Sc CS - A, CSE-3A"
              value={classForm.className}
              onChange={(e) => setClassForm({ ...classForm, className: e.target.value })}
              className="repz-input"
            />
          </div>

          <div>
            <label htmlFor="class-dept-input" className="repz-label">
              Department (Optional)
            </label>
            <input
              id="class-dept-input"
              type="text"
              placeholder="e.g. Computer Applications"
              value={classForm.department}
              onChange={(e) => setClassForm({ ...classForm, department: e.target.value })}
              className="repz-input"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="class-sem-input" className="repz-label">
                Semester
              </label>
              <input
                id="class-sem-input"
                type="text"
                placeholder="Semester 1"
                value={classForm.semester}
                onChange={(e) => setClassForm({ ...classForm, semester: e.target.value })}
                className="repz-input"
              />
            </div>

            <div>
              <label htmlFor="class-sec-input" className="repz-label">
                Section
              </label>
              <input
                id="class-sec-input"
                type="text"
                placeholder="Section A"
                value={classForm.section}
                onChange={(e) => setClassForm({ ...classForm, section: e.target.value })}
                className="repz-input"
              />
            </div>

            <div>
              <label htmlFor="class-year-input" className="repz-label">
                Academic Year
              </label>
              <input
                id="class-year-input"
                type="text"
                placeholder="2026-2027"
                value={classForm.academicYear}
                onChange={(e) => setClassForm({ ...classForm, academicYear: e.target.value })}
                className="repz-input"
              />
            </div>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => {
                setCreateClassModalOpen(false);
                setEditClassTarget(null);
              }}
              disabled={isSavingClass}
              className="h-10 w-full text-xs sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isSavingClass}
              className="h-10 w-full text-xs sm:w-auto"
            >
              {isSavingClass
                ? 'Saving...'
                : editClassTarget
                  ? 'Save Changes'
                  : 'Create Class'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* ===================================================================== */}
      {/* DELETE CLASS CONFIRMATION DIALOG                                      */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(deleteClassTarget)}
        onClose={() => setDeleteClassTarget(null)}
        title="Delete Class"
        subtitle={deleteClassTarget?.classCode || ''}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Are you sure you want to delete{' '}
            <strong className="text-slate-900 dark:text-white">
              {deleteClassTarget?.classCode}
            </strong>
            ? All linked class records ({deleteClassTarget?.totalStudents ?? 0} students,
            timetable, calendar, attendance, and reminders) will be permanently deleted.
          </p>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Assigned representative accounts (
            {deleteClassTarget ? (repsByClassId.get(deleteClassTarget.id) || []).length : 0})
            will <strong className="text-slate-700 dark:text-slate-200">not</strong> be
            deleted—they will simply become unassigned.
          </p>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setDeleteClassTarget(null)}
              disabled={isSavingClass}
              className="h-10 w-full text-xs sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="md"
              onClick={handleDeleteClassConfirm}
              disabled={isSavingClass}
              className="h-10 w-full text-xs sm:w-auto"
            >
              {isSavingClass ? 'Deleting...' : 'Delete Class'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* ===================================================================== */}
      {/* ASSIGN REP TO CLASS MODAL (EXISTING REP OR CREATE NEW REP)            */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(assignClassTarget)}
        onClose={() => setAssignClassTarget(null)}
        title={`Assign Representative`}
        subtitle={
          assignClassTarget
            ? `Class: ${assignClassTarget.classCode} — All assigned reps share identical class data`
            : ''
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/80 bg-slate-50 p-1 dark:border-slate-700 dark:bg-[#0E1621]">
            <button
              type="button"
              onClick={() => {
                setRepFormError(null);
                setAssignTab('existing');
              }}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                assignTab === 'existing'
                  ? 'bg-white text-[#0878D1] shadow-2xs dark:bg-[#172434] dark:text-[#7CC4FA]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Assign Existing Rep
            </button>
            <button
              type="button"
              onClick={() => {
                setRepFormError(null);
                setAssignTab('new');
              }}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                assignTab === 'new'
                  ? 'bg-white text-[#0878D1] shadow-2xs dark:bg-[#172434] dark:text-[#7CC4FA]'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Create New Rep
            </button>
          </div>

          {repFormError && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              {repFormError}
            </div>
          )}

          {assignTab === 'existing' ? (
            <form onSubmit={handleAssignExistingRepSubmit} className="space-y-4">
              {assignableExistingReps.length === 0 ? (
                <p className="rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-400">
                  All existing representatives are already assigned to this class. Switch to{' '}
                  <strong>Create New Rep</strong> to add another representative.
                </p>
              ) : (
                <>
                  <div>
                    <label htmlFor="existing-rep-select" className="repz-label">
                      Select Representative
                    </label>
                    <select
                      id="existing-rep-select"
                      value={selectedExistingRepId}
                      onChange={(e) => setSelectedExistingRepId(e.target.value)}
                      className="repz-input"
                    >
                      {assignableExistingReps.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fullName} (@{r.username}) —{' '}
                          {r.classCode ? `Currently in ${r.classCode}` : 'Unassigned'}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="existing-rep-slot" className="repz-label">
                      Representative Slot Label
                    </label>
                    <select
                      id="existing-rep-slot"
                      value={assignSlot}
                      onChange={(e) => setAssignSlot(e.target.value as RepSlot)}
                      className="repz-input"
                    >
                      <option value="Primary Rep">Primary Rep</option>
                      <option value="Co-Rep">Co-Rep</option>
                    </select>
                  </div>
                </>
              )}

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => setAssignClassTarget(null)}
                  disabled={isSavingRep}
                  className="h-10 w-full text-xs sm:w-auto"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isSavingRep || assignableExistingReps.length === 0}
                  className="h-10 w-full text-xs sm:w-auto"
                >
                  {isSavingRep ? 'Assigning...' : 'Assign Rep'}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAssignNewRepSubmit} className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="repz-label">Username</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. anitha.rep"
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
                    placeholder="e.g. 24MCA003"
                    value={repForm.rollNumber}
                    onChange={(e) =>
                      setRepForm({ ...repForm, rollNumber: e.target.value.toUpperCase() })
                    }
                    className="repz-input uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                <div>
                  <label className="repz-label">Slot Label</label>
                  <select
                    value={assignSlot}
                    onChange={(e) => setAssignSlot(e.target.value as RepSlot)}
                    className="repz-input"
                  >
                    <option value="Primary Rep">Primary Rep</option>
                    <option value="Co-Rep">Co-Rep</option>
                  </select>
                </div>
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
                <label className="repz-label">Password</label>
                <div className="relative flex items-center">
                  <input
                    type={showRepPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    placeholder="Minimum 6 characters"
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

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="repz-label">Secret Passcode (4 Digits)</label>
                  <div className="relative flex items-center">
                    <input
                      type={showRepPasscode ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      required
                      autoComplete="off"
                      placeholder="4 digits"
                      value={repForm.secretPasscode}
                      onChange={(e) =>
                        setRepForm({
                          ...repForm,
                          secretPasscode: sanitizeFourDigitInput(e.target.value),
                        })
                      }
                      className="repz-input pr-10 font-mono tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRepPasscode((prev) => !prev)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showRepPasscode ? 'Hide secret passcode' : 'Show secret passcode'}
                    >
                      {showRepPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="repz-label">Confirm Secret Passcode</label>
                  <div className="relative flex items-center">
                    <input
                      type={showRepConfirmPasscode ? 'text' : 'password'}
                      inputMode="numeric"
                      pattern="\d{4}"
                      maxLength={4}
                      required
                      autoComplete="off"
                      placeholder="Re-enter 4 digits"
                      value={repForm.confirmSecretPasscode}
                      onChange={(e) =>
                        setRepForm({
                          ...repForm,
                          confirmSecretPasscode: sanitizeFourDigitInput(e.target.value),
                        })
                      }
                      className="repz-input pr-10 font-mono tracking-widest"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRepConfirmPasscode((prev) => !prev)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={
                        showRepConfirmPasscode
                          ? 'Hide confirm secret passcode'
                          : 'Show confirm secret passcode'
                      }
                    >
                      {showRepConfirmPasscode ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  onClick={() => setAssignClassTarget(null)}
                  disabled={isSavingRep}
                  className="h-10 w-full text-xs sm:w-auto"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={isSavingRep}
                  className="h-10 w-full text-xs sm:w-auto"
                >
                  {isSavingRep ? 'Creating...' : 'Create & Assign'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* ===================================================================== */}
      {/* REMOVE REP FROM CLASS CONFIRMATION DIALOG                             */}
      {/* ===================================================================== */}
      <Modal
        open={Boolean(removeRepAssignmentTarget)}
        onClose={() => setRemoveRepAssignmentTarget(null)}
        title="Remove Representative from Class"
        subtitle={
          removeRepAssignmentTarget
            ? `${removeRepAssignmentTarget.rep.fullName} → ${removeRepAssignmentTarget.classItem.classCode}`
            : ''
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Remove{' '}
            <strong className="text-slate-900 dark:text-white">
              {removeRepAssignmentTarget?.rep.fullName}
            </strong>{' '}
            (<span className="font-mono">@{removeRepAssignmentTarget?.rep.username}</span>) from{' '}
            <strong className="text-slate-900 dark:text-white">
              {removeRepAssignmentTarget?.classItem.classCode}
            </strong>
            ? The class, all its records, and the representative&apos;s login account will stay
            intact.
          </p>

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setRemoveRepAssignmentTarget(null)}
              disabled={isSavingRep}
              className="h-10 w-full text-xs sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="md"
              onClick={handleRemoveRepAssignmentConfirm}
              disabled={isSavingRep}
              className="h-10 w-full text-xs sm:w-auto"
            >
              {isSavingRep ? 'Removing...' : 'Remove from Class'}
            </Button>
          </div>
        </div>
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

          <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end sm:gap-2.5 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={() => setDeleteRepTarget(null)}
              disabled={isSavingRep}
              className="h-10 w-full text-xs sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="md"
              onClick={handleDeleteRepConfirm}
              disabled={isSavingRep}
              className="h-10 w-full text-xs sm:w-auto"
            >
              {isSavingRep ? 'Deleting...' : 'Confirm Delete'}
            </Button>
          </div>
        </div>
      </Modal>

      <LogoutConfirmModal
        open={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmLogout}
      />

      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
