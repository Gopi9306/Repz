import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';

export const LoginPage: React.FC = () => {
  const {
    isRepAuthenticated,
    isAdminAuthenticated,
    isLoading,
    loginWithUsername,
    loginAdminWithUsername,
    requestPasswordReset,
    authError,
    clearAuthError,
  } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();

  // Admin Login toggle (strictly triggered by clicking the Repz logo)
  const [isAdminMode, setIsAdminMode] = useState(false);

  // Representative Form State
  const [username, setUsername] = useState(() => {
    return localStorage.getItem('repz_remembered_username') || '';
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(() => {
    return Boolean(localStorage.getItem('repz_remembered_username'));
  });

  // Separate Admin Form State
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Forgot Password Modal State
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState('');
  const [isSendingRecovery, setIsSendingRecovery] = useState(false);
  const [recoverySuccess, setRecoverySuccess] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);

  // If already authenticated, redirect to role-appropriate dashboard
  if (isAdminAuthenticated && !isLoading) {
    return <Navigate to="/admin" replace />;
  }
  if (isRepAuthenticated && !isLoading) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleToggleAdminMode = () => {
    setIsAdminMode((prev) => !prev);
    setActionError(null);
    clearAuthError();
    setAdminPassword('');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    clearAuthError();

    if (isAdminMode) {
      if (!adminUsername.trim()) {
        setActionError('Please enter your admin username.');
        return;
      }
      if (!adminPassword) {
        setActionError('Please enter your admin password.');
        return;
      }

      setIsSubmitting(true);
      try {
        await loginAdminWithUsername(adminUsername.trim(), adminPassword);
        navigate('/admin', { replace: true });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Invalid admin username or password.';
        setActionError(msg);
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!username.trim()) {
      setActionError('Please enter your representative username.');
      return;
    }

    if (!password) {
      setActionError('Please enter your password.');
      return;
    }

    setIsSubmitting(true);
    try {
      await loginWithUsername(username.trim(), password, rememberMe);
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid representative username or password.';
      setActionError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);
    setRecoverySuccess(null);

    if (!recoveryInput.trim()) {
      setRecoveryError('Please enter your representative username or email.');
      return;
    }

    setIsSendingRecovery(true);
    try {
      const res = await requestPasswordReset(recoveryInput.trim());
      setRecoverySuccess(
        `A password recovery link has been dispatched to your registered email (${res.maskedEmail}). Please check your inbox to reset your password.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to send password recovery email.';
      setRecoveryError(msg);
    } finally {
      setIsSendingRecovery(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col justify-center bg-[#F3F6FA] px-4 py-8 text-slate-900 dark:bg-[#0B111A] dark:text-slate-100">
      {/* Theme Toggle */}
      <button
        type="button"
        onClick={toggleTheme}
        className="fixed top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs transition-colors hover:text-[#0878D1] dark:border-slate-800 dark:bg-[#111B27] dark:text-slate-300 cursor-pointer"
        aria-label="Toggle theme"
      >
        {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
      </button>

      <div className="mx-auto w-full max-w-md animate-page-in">
        {/* Brand Header (Clickable Repz Logo switches between Rep Login & Admin Login) */}
        <div className="mb-5 flex flex-col items-center text-center">
          <button
            type="button"
            onClick={handleToggleAdminMode}
            className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0878D1] text-white shadow-sm shadow-[#0878D1]/25 transition-transform active:scale-95 cursor-pointer focus:outline-none"
            aria-label="Repz Logo"
          >
            <GraduationCap className="h-6 w-6" />
          </button>
          <h1 className="mt-3 font-display text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Repz
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {isAdminMode
              ? 'Administrator Portal Login'
              : 'Class Representative Attendance Portal'}
          </p>
        </div>

        {/* Login Surface Card */}
        <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-7 dark:border-slate-800 dark:bg-[#111B27]">
          {/* Error Banner */}
          {(actionError || authError) && (
            <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50/90 p-3.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <ShieldAlert className="h-4.5 w-4.5 shrink-0 text-red-600 dark:text-red-400" />
              <div className="flex-1">
                <p className="font-semibold">Authentication Notice</p>
                <p className="mt-0.5 leading-relaxed">{actionError || authError}</p>
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleLoginSubmit} className="space-y-4">
            {isAdminMode ? (
              <>
                {/* Admin Username */}
                <div>
                  <label htmlFor="admin-username" className="repz-label">
                    Admin Username
                  </label>
                  <div className="relative flex items-center">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <User className="h-4 w-4" />
                    </div>
                    <input
                      id="admin-username"
                      name="adminUsername"
                      type="text"
                      autoComplete="username"
                      required
                      value={adminUsername}
                      onChange={(e) => setAdminUsername(e.target.value)}
                      placeholder="Enter admin username"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50/50 pr-3.5 pl-10 text-sm text-slate-900 transition-colors focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#172434]/60 dark:text-white dark:focus:bg-[#172434]"
                    />
                  </div>
                </div>

                {/* Admin Password */}
                <div>
                  <label htmlFor="admin-password" className="repz-label">
                    Admin Password
                  </label>
                  <div className="relative flex items-center">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id="admin-password"
                      name="adminPassword"
                      type={showAdminPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={adminPassword}
                      onChange={(e) => setAdminPassword(e.target.value)}
                      placeholder="Enter admin password"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50/50 pr-11 pl-10 text-sm text-slate-900 transition-colors focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#172434]/60 dark:text-white dark:focus:bg-[#172434]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAdminPassword(!showAdminPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                    >
                      {showAdminPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <Button
                  type="submit"
                  size="lg"
                  fullWidth
                  className="mt-1 font-bold"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Signing In...' : 'Sign In as Admin'}
                </Button>

                <div className="pt-1 text-center">
                  <button
                    type="button"
                    onClick={handleToggleAdminMode}
                    className="text-xs font-semibold text-[#0878D1] hover:underline cursor-pointer dark:text-[#66B8FA]"
                  >
                    Back to Representative Login
                  </button>
                </div>
              </>
            ) : (
              <>
                {/* 1. Username Input */}
                <div>
                  <label
                    htmlFor="username"
                    className="repz-label"
                  >
                    Representative Username
                  </label>
                  <div className="relative flex items-center">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <User className="h-4 w-4" />
                    </div>
                    <input
                      id="username"
                      name="username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Enter representative username"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50/50 pr-3.5 pl-10 text-sm text-slate-900 transition-colors focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#172434]/60 dark:text-white dark:focus:bg-[#172434]"
                    />
                  </div>
                </div>

                {/* 2. Password Input with Show/Hide */}
                <div>
                  <label
                    htmlFor="password"
                    className="repz-label"
                  >
                    Password
                  </label>
                  <div className="relative flex items-center">
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                      <Lock className="h-4 w-4" />
                    </div>
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your representative password"
                      className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50/50 pr-11 pl-10 text-sm text-slate-900 transition-colors focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#172434]/60 dark:text-white dark:focus:bg-[#172434]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {/* 3. Remember Me & Forgot Password Row */}
                <div className="flex items-center justify-between pt-0.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="h-4 w-4 rounded-md border-slate-300 text-[#0878D1] focus:ring-[#0878D1] dark:border-slate-700 dark:bg-[#172434]"
                    />
                    <span className="text-slate-600 dark:text-slate-400">Remember me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setForgotModalOpen(true);
                      setRecoveryInput(username);
                      setRecoverySuccess(null);
                      setRecoveryError(null);
                    }}
                    className="font-semibold text-[#0878D1] hover:text-[#005A9E] hover:underline cursor-pointer dark:text-[#66B8FA]"
                  >
                    Forgot password?
                  </button>
                </div>

                {/* 4. Login Button */}
                <Button
                  type="submit"
                  size="lg"
                  fullWidth
                  className="mt-1 font-bold"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? 'Signing In...' : 'Sign In'}
                </Button>
              </>
            )}
          </form>

          <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
            <span>
              {isAdminMode
                ? 'Authorized administrators only'
                : 'Authorized class representatives only'}
            </span>
          </p>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* FORGOT PASSWORD MODAL                                                     */}
      {/* ========================================================================= */}
      <Modal
        open={forgotModalOpen}
        onClose={() => setForgotModalOpen(false)}
        title="Reset Representative Password"
        subtitle="Password recovery instructions will be sent to your registered college email."
        maxWidthClass="max-w-md"
      >
        {recoverySuccess ? (
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="text-xs leading-relaxed">
                <p className="font-bold text-sm">Recovery Link Sent</p>
                <p className="mt-1">{recoverySuccess}</p>
              </div>
            </div>

            <Button
              className="w-full justify-center"
              onClick={() => setForgotModalOpen(false)}
            >
              Back to Login
            </Button>
          </div>
        ) : (
          <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
            {recoveryError && (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <p>{recoveryError}</p>
              </div>
            )}

            <div>
              <label
                htmlFor="recoveryInput"
                className="repz-label"
              >
                Representative Username or Email
              </label>
              <div className="relative flex items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400">
                  <Mail className="h-4 w-4" />
                </div>
                <input
                  id="recoveryInput"
                  type="text"
                  required
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  placeholder="Enter representative username or college email"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/70 pr-3 pl-10 text-xs text-slate-900 focus:border-[#0878D1] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-white dark:focus:bg-[#111B27]"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                A verification link will be sent to the official recovery email linked with this username.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                onClick={() => setForgotModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isSendingRecovery}
                leftIcon={<KeyRound className="h-4 w-4" />}
              >
                {isSendingRecovery ? 'Sending...' : 'Send Recovery Link'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
