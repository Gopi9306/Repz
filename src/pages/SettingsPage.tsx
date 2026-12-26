import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Users2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Avatar } from '../components/ui/Avatar';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { SecretPasscodeSection } from '../components/ui/SecretPasscodeSection';
import { Toast } from '../components/ui/Toast';
import { validateStrongPassword } from '../utils/passwordValidation';

export const SettingsPage: React.FC = () => {
  const { activeRep, coRep, classProfile, changeOwnPassword } = useAuth();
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
    return validateStrongPassword(newPassword, confirmNewPassword, [
      activeRep.username,
      activeRep.email,
    ]);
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

  const hasCoRep = Boolean(coRep.id && !coRep.id.startsWith('unassigned'));
  const assignedReps = classProfile.representatives.filter(
    (rep) => rep.id !== 'unassigned-corep' && !rep.fullName.includes('Unassigned')
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left Column: Class Information & Assigned Representatives */}
      <div className="space-y-5 lg:col-span-6">
        {/* 1. Class Information */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
              <GraduationCap className="h-4.5 w-4.5" />
            </div>
            <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
              Class Information
            </h2>
          </div>

          <dl className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 sm:p-5">
            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Assigned Class
              </dt>
              <dd className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                {classProfile.classCode || '—'}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Department
              </dt>
              <dd className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                {classProfile.department || '—'}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Semester
              </dt>
              <dd className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                {classProfile.semester || '—'}
              </dd>
            </div>

            <div className="min-w-0">
              <dt className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                Section
              </dt>
              <dd className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                {classProfile.section || '—'}
              </dd>
            </div>
          </dl>
        </Card>

        {/* 2. Assigned Representatives */}
        <Card padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
                <Users2 className="h-4.5 w-4.5" />
              </div>
              <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
                Assigned Representatives
              </h2>
            </div>

            <Badge variant={hasCoRep ? 'success' : 'neutral'} className="shrink-0">
              {hasCoRep ? 'Paired' : 'Pending Pairing'}
            </Badge>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {assignedReps.map((rep) => {
              const isCurrent = rep.id === activeRep.id || rep.email === activeRep.email;
              return (
                <div
                  key={rep.id}
                  className="flex items-center justify-between gap-3 px-4 py-3.5 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar
                      name={rep.fullName}
                      size="sm"
                      variant={isCurrent ? 'primary' : 'tint'}
                    />
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {rep.fullName}
                    </p>
                  </div>

                  <Badge
                    variant={rep.slot === 'Primary Rep' ? 'primary' : 'neutral'}
                    className="shrink-0"
                  >
                    {rep.slot}
                  </Badge>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Right Column: 3. Change Password */}
      <div className="lg:col-span-6">
        <Card padding="none" className="overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5 dark:border-slate-800">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
              <KeyRound className="h-4.5 w-4.5" />
            </div>
            <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-slate-100">
              Change Password
            </h2>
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

            <div className="space-y-4">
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

            <div className="flex justify-end pt-1">
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isUpdatingPassword}
                className="h-10 w-full px-5 text-xs sm:w-auto"
              >
                {isUpdatingPassword ? 'Updating...' : 'Update Password'}
              </Button>
            </div>
          </form>
        </Card>
      </div>
      </div>

      {/* Standalone Secret Passcode button (reveals Settings Card after 5 taps) */}
      <SecretPasscodeSection role="rep" onNotify={setToastMsg} />

      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
