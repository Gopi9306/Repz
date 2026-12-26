import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Copy,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  Users2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isSupabaseConfigured } from '../lib/supabase';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { LogoutConfirmModal } from '../components/ui/LogoutConfirmModal';
import { Toast } from '../components/ui/Toast';
import { ToggleSwitch } from '../components/ui/ToggleSwitch';

const WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  'password',
  'password1',
  'qwerty',
  'qwerty123',
  'abc123',
  'repz123',
]);

export const SettingsPage: React.FC = () => {
  const { activeRep, coRep, classProfile, signOut, changeOwnPassword } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();

  const [coRepAlerts, setCoRepAlerts] = useState(true);
  const [periodReminders, setPeriodReminders] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Representative Change Password form state (New Password & Confirm New Password only)
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  const validatePasswordForm = (): string | null => {
    if (!newPassword) {
      return 'New password is required.';
    }
    if (!newPassword.trim()) {
      return 'New password cannot be blank or spaces only.';
    }
    if (newPassword.length < 6) {
      return 'New password must be at least 6 characters long.';
    }
    if (newPassword.length > 72) {
      return 'New password must be 72 characters or fewer.';
    }
    if (/^(.)\1+$/.test(newPassword)) {
      return 'Please choose a stronger password without repeating a single character.';
    }
    const lowerNew = newPassword.trim().toLowerCase();
    if (WEAK_PASSWORDS.has(lowerNew)) {
      return 'This password is too common. Please choose a more secure password.';
    }
    if (
      (activeRep.username && lowerNew === activeRep.username.toLowerCase()) ||
      (activeRep.email && lowerNew === activeRep.email.toLowerCase())
    ) {
      return 'New password cannot be the same as your username or email.';
    }
    if (!confirmNewPassword) {
      return 'Please confirm your new password.';
    }
    if (newPassword !== confirmNewPassword) {
      return 'New Password and Confirm New Password do not match.';
    }
    return null;
  };

  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    const validationError = validatePasswordForm();
    if (validationError) {
      setPasswordError(validationError);
      return;
    }

    setIsUpdatingPassword(true);
    try {
      await changeOwnPassword(newPassword);
      setNewPassword('');
      setConfirmNewPassword('');
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setPasswordSuccess('Your password has been updated. Use your new password for future logins.');
      setToastMsg('Password updated successfully.');
    } catch (err: unknown) {
      setPasswordError(
        err instanceof Error ? err.message : 'Unable to update password. Please try again.'
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(classProfile.classJoinCode);
      setToastMsg(`Copied pairing code ${classProfile.classJoinCode}`);
    } catch {
      setToastMsg(`Pairing code: ${classProfile.classJoinCode}`);
    }
  };

  const [logoutModalOpen, setLogoutModalOpen] = useState(false);

  const handleConfirmSignOut = async () => {
    setLogoutModalOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  const hasCoRep = Boolean(coRep.id && !coRep.id.startsWith('unassigned'));

  return (
    <div className="space-y-5">
      {/* Assigned Class Banner */}
      <Card>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold text-slate-900 sm:text-xl dark:text-white">
                {classProfile.classCode}
              </h2>
              <Badge variant="primary">{classProfile.semester}</Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-600 sm:text-sm dark:text-slate-300">
              {classProfile.department} • {classProfile.section} ({classProfile.academicYear})
            </p>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="inline-flex h-9 shrink-0 items-center gap-2 self-start rounded-full border border-[#0878D1]/25 bg-[#EAF4FC] px-3.5 text-xs font-semibold text-[#005A9E] transition-colors hover:bg-[#DCEDFB] sm:self-center dark:border-[#0878D1]/35 dark:bg-[#0878D1]/20 dark:text-[#7CC4FA] cursor-pointer"
          >
            <span className="font-mono">{classProfile.classJoinCode}</span>
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-6">
          {/* Two Representatives Sharing Same Class */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2.5">
                <Users2 className="h-4.5 w-4.5 shrink-0 text-[#0878D1]" />
                <div className="min-w-0">
                  <h3 className="truncate font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Paired Class Representatives ({hasCoRep ? '2/2' : '1/2'})
                  </h3>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    Real-time shared access to {classProfile.classCode}
                  </p>
                </div>
              </div>
              <Badge variant="success" dot>
                Synced
              </Badge>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {classProfile.representatives.map((rep) => {
                const isCurrent = rep.id === activeRep.id || rep.email === activeRep.email;
                const isUnassigned = rep.id === 'unassigned-corep' || rep.fullName.includes('Unassigned');
                return (
                  <div
                    key={rep.id}
                    className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        name={isUnassigned ? 'CR' : rep.fullName}
                        size="md"
                        variant={isCurrent ? 'primary' : 'tint'}
                        online={!isUnassigned && rep.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {rep.fullName}
                          </p>
                          <Badge variant={isCurrent ? 'primary' : 'neutral'}>{rep.slot}</Badge>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                          {isUnassigned ? 'Awaiting Co-Representative assignment' : `${rep.rollNumber} • ${rep.email}`}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 self-start sm:self-center">
                      {isCurrent ? (
                        <Badge variant="success">Active Session</Badge>
                      ) : isUnassigned ? (
                        <Badge variant="neutral">Pending Pairing</Badge>
                      ) : (
                        <Badge variant="neutral">Appointed Co-Rep</Badge>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Theme Appearance */}
          <Card padding="none" className="overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Appearance
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Choose between Light and Dark interface themes
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 p-4 sm:px-5">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                  theme === 'light'
                    ? 'border-[#0878D1] bg-[#EAF4FC]/70 text-[#005A9E]'
                    : 'border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-300'
                }`}
              >
                <Sun className="h-5 w-5 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">Light Theme</p>
                  <p className="truncate text-[11px] opacity-80">#F3F6FA &amp; White</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`flex items-center gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer ${
                  theme === 'dark'
                    ? 'border-[#0878D1] bg-[#0878D1]/20 text-[#7CC4FA]'
                    : 'border-slate-200 bg-slate-50/70 text-slate-600 dark:border-slate-800 dark:bg-[#0E1621] dark:text-slate-300'
                }`}
              >
                <Moon className="h-5 w-5 shrink-0" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">Dark Theme</p>
                  <p className="truncate text-[11px] opacity-80">Low-glare Slate</p>
                </div>
              </button>
            </div>
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-6">
          {/* Change Password (Own Account Only) */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <KeyRound className="h-4.5 w-4.5 shrink-0 text-[#0878D1]" />
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Change Password
                </h3>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  Update login password for {activeRep.fullName}
                  {activeRep.username ? ` (@${activeRep.username})` : ''}
                </p>
              </div>
            </div>

            <form onSubmit={handleChangePasswordSubmit} noValidate className="space-y-4 p-4 sm:p-5">
              {passwordError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{passwordError}</span>
                </div>
              )}

              {passwordSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="rep-new-password" className="repz-label">
                    New Password
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="rep-new-password"
                      name="new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      aria-required="true"
                      value={newPassword}
                      onChange={(e) => {
                        setNewPassword(e.target.value);
                        if (passwordError) setPasswordError(null);
                        if (passwordSuccess) setPasswordSuccess(null);
                      }}
                      placeholder="Enter new password"
                      className="repz-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    >
                      {showNewPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="rep-confirm-password" className="repz-label">
                    Confirm New Password
                  </label>
                  <div className="relative flex items-center">
                    <input
                      id="rep-confirm-password"
                      name="confirm-new-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      aria-required="true"
                      value={confirmNewPassword}
                      onChange={(e) => {
                        setConfirmNewPassword(e.target.value);
                        if (passwordError) setPasswordError(null);
                        if (passwordSuccess) setPasswordSuccess(null);
                      }}
                      placeholder="Confirm new password"
                      className="repz-input pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={
                        showConfirmPassword ? 'Hide confirm new password' : 'Show confirm new password'
                      }
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Minimum 6 characters. Changes only your own account password.
                </p>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={isUpdatingPassword}
                  className="shrink-0 self-start sm:self-auto"
                >
                  {isUpdatingPassword ? 'Updating...' : 'Update Password'}
                </Button>
              </div>
            </form>
          </Card>

          {/* Notification & Register Preferences */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
              <BellRing className="h-4.5 w-4.5 shrink-0 text-[#0878D1]" />
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Representative Preferences
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage class notifications &amp; highlight rules
                </p>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Co-Rep Submission Alerts
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Notify when your paired representative {hasCoRep ? `(${coRep.fullName})` : ''} marks a period
                  </p>
                </div>
                <ToggleSwitch
                  checked={coRepAlerts}
                  onChange={setCoRepAlerts}
                  ariaLabel="Co-Rep Submission Alerts"
                />
              </div>

              <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Period Start Reminders
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Remind 5 minutes before scheduled timetable periods
                  </p>
                </div>
                <ToggleSwitch
                  checked={periodReminders}
                  onChange={setPeriodReminders}
                  ariaLabel="Period Start Reminders"
                />
              </div>
            </div>
          </Card>

          {/* Access Scope & Backend Readiness Info */}
          <Card>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                  <Database className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Supabase Auth &amp; RLS Status
                    </p>
                    <Badge variant={isSupabaseConfigured ? 'success' : 'primary'}>
                      {isSupabaseConfigured ? 'Connected' : 'Local Mode'}
                    </Badge>
                  </div>
                  <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
                    <span>RLS enforced: Representatives can only read their assigned class.</span>
                  </p>
                </div>
              </div>

              <Button
                variant="danger"
                size="sm"
                onClick={() => setLogoutModalOpen(true)}
                leftIcon={<LogOut className="h-4 w-4" />}
                className="shrink-0 self-start sm:self-center"
              >
                Log Out
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <LogoutConfirmModal
        open={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmSignOut}
      />

      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
