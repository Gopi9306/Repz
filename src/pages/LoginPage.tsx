import React, { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Moon,
  Quote,
  ShieldAlert,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import classroomHeroImg from '../assets/classroom-hero.jpg';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  isValidFourDigitPasscode,
  type PasscodeAccountRole,
  sanitizeFourDigitInput,
  secretPasscodeService,
} from '../services/secretPasscodeService';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { RepzLogo } from '../components/ui/RepzLogo';
import { validateStrongPassword } from '../utils/passwordValidation';

export const LoginPage: React.FC = () => {
  const {
    isRepAuthenticated,
    isAdminAuthenticated,
    isLoading,
    loginWithUsername,
    loginAdminWithUsername,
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
  const isSubmittingRef = useRef(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Forgot Password Recovery State (Role-preserved: Admin or Representative)
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [recoveryRole, setRecoveryRole] = useState<PasscodeAccountRole>('rep');
  const [recoveryStep, setRecoveryStep] = useState<'verify' | 'reset' | 'done'>('verify');
  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [recoveryPasscode, setRecoveryPasscode] = useState('');
  const [showRecoveryPasscode, setShowRecoveryPasscode] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryNewPassword, setShowRecoveryNewPassword] = useState(false);
  const [showRecoveryConfirmPassword, setShowRecoveryConfirmPassword] = useState(false);
  const [isRecoverySubmitting, setIsRecoverySubmitting] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoverySuccess, setRecoverySuccess] = useState<string | null>(null);

  // If already authenticated, redirect to role-appropriate dashboard
  if (isAdminAuthenticated && !isLoading) {
    return <Navigate to="/admin" replace />;
  }
  if (isRepAuthenticated && !isLoading) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleToggleAdminMode = () => {
    setIsAdminMode((prev) => {
      const next = !prev;
      if (next) {
        void import('./AdminDashboardPage');
      }
      return next;
    });
    setActionError(null);
    clearAuthError();
    setAdminPassword('');
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current || isSubmitting) return;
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

      isSubmittingRef.current = true;
      setIsSubmitting(true);
      try {
        // Preload AdminDashboardPage chunk in parallel with auth so redirect is instant
        void import('./AdminDashboardPage');
        await loginAdminWithUsername(adminUsername.trim(), adminPassword);
        navigate('/admin', { replace: true });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Invalid admin username or password.';
        setActionError(msg);
      } finally {
        isSubmittingRef.current = false;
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

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    try {
      await loginWithUsername(username.trim(), password, rememberMe);
      navigate('/dashboard', { replace: true });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Invalid representative username or password.';
      setActionError(msg);
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const openForgotPasswordModal = (role: PasscodeAccountRole) => {
    setRecoveryRole(role);
    setRecoveryStep('verify');
    setRecoveryUsername(role === 'admin' ? adminUsername : username);
    setRecoveryPasscode('');
    setShowRecoveryPasscode(false);
    setResetToken('');
    setRecoveryNewPassword('');
    setRecoveryConfirmPassword('');
    setShowRecoveryNewPassword(false);
    setShowRecoveryConfirmPassword(false);
    setRecoveryError(null);
    setRecoverySuccess(null);
    setForgotModalOpen(true);
  };

  const closeForgotPasswordModal = () => {
    if (isRecoverySubmitting) return;
    if (recoveryStep === 'done') {
      setIsAdminMode(recoveryRole === 'admin');
    }
    setForgotModalOpen(false);
    setRecoveryPasscode('');
    setResetToken('');
    setRecoveryNewPassword('');
    setRecoveryConfirmPassword('');
    setRecoveryError(null);
  };

  const handleVerifyRecoveryPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);

    if (!recoveryUsername.trim()) {
      setRecoveryError(
        recoveryRole === 'admin'
          ? 'Please enter your admin username.'
          : 'Please enter your representative username.'
      );
      return;
    }

    if (!isValidFourDigitPasscode(recoveryPasscode)) {
      setRecoveryError('Secret passcode must contain exactly 4 numeric digits.');
      return;
    }

    setIsRecoverySubmitting(true);
    try {
      const result = await secretPasscodeService.verifyRecoveryPasscode(
        recoveryRole,
        recoveryUsername.trim(),
        recoveryPasscode
      );

      if (!result.verified || !result.resetToken) {
        setRecoveryError(result.error || 'Invalid username or secret passcode.');
        return;
      }

      setResetToken(result.resetToken);
      setRecoveryPasscode('');
      setRecoveryStep('reset');
    } catch (err: unknown) {
      setRecoveryError(
        err instanceof Error ? err.message : 'Unable to verify secret passcode.'
      );
    } finally {
      setIsRecoverySubmitting(false);
    }
  };

  const handleCompletePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);

    const validationError = validateStrongPassword(
      recoveryNewPassword,
      recoveryConfirmPassword,
      [recoveryUsername]
    );
    if (validationError) {
      setRecoveryError(validationError);
      return;
    }

    setIsRecoverySubmitting(true);
    try {
      const result = await secretPasscodeService.completePasswordReset(
        recoveryRole,
        recoveryUsername.trim(),
        resetToken,
        recoveryNewPassword
      );

      if (!result.success) {
        if (result.expired) {
          setResetToken('');
          setRecoveryStep('verify');
        }
        setRecoveryError(result.error || 'Unable to reset password.');
        return;
      }

      const cleanUser = recoveryUsername.trim().toLowerCase();
      if (recoveryRole === 'admin') {
        setIsAdminMode(true);
        setAdminUsername(cleanUser);
        setAdminPassword('');
      } else {
        setIsAdminMode(false);
        setUsername(cleanUser);
        setPassword('');
      }
      setActionError(null);
      clearAuthError();
      setResetToken('');
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoverySuccess(
        `Your ${recoveryRole === 'admin' ? 'Administrator' : 'Representative'} password has been reset successfully. You can now sign in with your existing username and new password.`
      );
      setRecoveryStep('done');
    } catch (err: unknown) {
      setRecoveryError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setIsRecoverySubmitting(false);
    }
  };

  return (
    <div
      className="relative box-border flex min-h-dvh w-full flex-col overflow-x-hidden bg-[#192B4D] text-slate-900 md:flex-row dark:bg-[#0D182E] dark:text-slate-100"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      {/* ===================================================================== */}
      {/* DESKTOP & TABLET LEFT SIDE: CLASSROOM ILLUSTRATION (768px+ / md+)     */}
      {/* Completely hidden on mobile (320px–767px) with zero reserved space     */}
      {/* ===================================================================== */}
      <div className="relative hidden md:block md:w-[40%] md:shrink-0 lg:w-[50%] xl:w-[56%] 2xl:w-[60%]">
        <img
          src={classroomHeroImg}
          alt="College classroom with highlighted Class Representative"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#192B4D]/35 dark:to-[#0D182E]/45"
          aria-hidden="true"
        />
      </div>

      {/* ===================================================================== */}
      {/* MOBILE CLEAN NAVY CANVAS (< 768px) / TABLET & DESKTOP RIGHT PANEL     */}
      {/* ===================================================================== */}
      <div className="relative flex w-full flex-1 flex-col items-center justify-center px-4 pt-[max(3.5rem,calc(env(safe-area-inset-top)+2.5rem))] pb-[max(2.75rem,calc(env(safe-area-inset-bottom)+2rem))] sm:px-6 md:w-[60%] md:px-8 md:py-8 lg:w-[50%] lg:px-10 lg:py-8 xl:w-[44%] xl:px-12 2xl:w-[40%]">
        {/* Sweeping Curved Navy + Golden Divider on Tablet/Desktop Left Edge (768px+) */}
        <svg
          viewBox="0 0 140 1000"
          preserveAspectRatio="none"
          className="pointer-events-none absolute top-0 bottom-0 -left-10 hidden h-full w-14 md:block lg:-left-14 lg:w-18 xl:-left-18 xl:w-22 2xl:-left-24 2xl:w-28"
          aria-hidden="true"
        >
          <path
            d="M110,0 C10,310 10,690 95,1000 L140,1000 L140,0 Z"
            className="fill-[#192B4D] dark:fill-[#0D182E]"
          />
          <path
            d="M110,0 C10,310 10,690 95,1000"
            fill="none"
            stroke="#EAB34B"
            strokeWidth="4.5"
          />
        </svg>

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          className="fixed top-3 right-3 z-30 flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[#13223F]/85 text-white shadow-sm backdrop-blur-sm transition-colors hover:bg-[#1E3560] md:top-5 md:right-5 cursor-pointer"
          style={{
            marginTop: 'env(safe-area-inset-top)',
            marginRight: 'env(safe-area-inset-right)',
          }}
          aria-label="Toggle theme"
        >
          {isDark ? <Sun className="h-5 w-5 text-[#F5B942]" /> : <Moon className="h-5 w-5" />}
        </button>

        {/* Centered White Login Card */}
        <main className="relative z-10 mx-auto w-full max-w-[390px]">
          <div className="box-border w-full rounded-[22px] border border-white/80 bg-[#F8FAFC] px-5 py-6 shadow-[0_22px_50px_rgba(7,16,35,0.45)] min-[360px]:rounded-[24px] min-[360px]:px-6 min-[360px]:py-6 sm:px-8 sm:py-8 dark:border-slate-700/80 dark:bg-[#111B27]">
            {/* Official Repz Logo (Clickable to toggle Admin Login mode) */}
            <div className="flex flex-col items-center text-center">
              <button
                type="button"
                onClick={handleToggleAdminMode}
                className="group flex items-center justify-center rounded-2xl p-1 transition-transform hover:scale-105 active:scale-95 cursor-pointer focus:outline-none"
                aria-label="Repz Logo"
              >
                <RepzLogo variant="login" alt="Repz Official Logo" />
              </button>

              <h1 className="mt-2 font-display text-[19px] font-extrabold tracking-tight text-[#142342] min-[360px]:text-[21px] sm:text-2xl dark:text-white">
                {isAdminMode ? 'Administrator' : 'Class Representative'}
              </h1>

              {/* Hairline Portal Subtitle */}
              <div className="mt-2 flex w-full items-center gap-2 sm:gap-2.5">
                <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
                <span className="shrink-0 text-[10.5px] font-medium tracking-wide text-slate-500 min-[360px]:text-[11px] dark:text-slate-400">
                  {isAdminMode ? 'Repz Admin Portal' : 'Repz • Class Management Portal'}
                </span>
                <span className="h-px flex-1 bg-slate-200 dark:bg-slate-700" />
              </div>
            </div>

            {/* Error Banner (never show session-expired banner on login page) */}
            {(actionError || (authError && !/session has expired/i.test(authError))) && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 sm:mt-5 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Authentication Notice</p>
                  <p className="mt-0.5 leading-relaxed break-words">
                    {actionError || authError}
                  </p>
                </div>
              </div>
            )}

            {/* Form */}
            <form onSubmit={handleLoginSubmit} className="mt-5 space-y-3.5 sm:mt-6">
              {isAdminMode ? (
                <>
                  {/* Admin Username */}
                  <div className="w-full">
                    <label htmlFor="admin-username" className="sr-only">
                      Admin Username
                    </label>
                    <div className="relative flex w-full items-center">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center text-slate-400">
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
                        placeholder="Admin Username"
                        className="box-border h-11 min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 bg-white pr-4 pl-11 text-base text-slate-900 placeholder-slate-400 shadow-2xs transition-colors focus:border-[#192B4D] focus:ring-2 focus:ring-[#192B4D]/10 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-[#172434] dark:text-white dark:placeholder-slate-400 dark:focus:border-[#EAB34B]"
                      />
                    </div>
                  </div>

                  {/* Admin Password */}
                  <div className="w-full">
                    <label htmlFor="admin-password" className="sr-only">
                      Admin Password
                    </label>
                    <div className="relative flex w-full items-center">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center text-slate-400">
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
                        placeholder="Admin Password"
                        className="box-border h-11 min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 bg-white pr-11 pl-11 text-base text-slate-900 placeholder-slate-400 shadow-2xs transition-colors focus:border-[#192B4D] focus:ring-2 focus:ring-[#192B4D]/10 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-[#172434] dark:text-white dark:placeholder-slate-400 dark:focus:border-[#EAB34B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowAdminPassword(!showAdminPassword)}
                        className="absolute inset-y-0 right-0 flex h-11 w-11 items-center justify-center text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showAdminPassword ? 'Hide password' : 'Show password'}
                      >
                        {showAdminPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex h-11 min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#192B4D] px-5 text-sm font-bold text-white shadow-sm transition-all duration-150 hover:bg-[#13223F] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60 cursor-pointer dark:bg-[#0866D6] dark:hover:bg-[#0757B8]"
                  >
                    {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{isSubmitting ? 'Signing In...' : 'Sign In as Admin'}</span>
                    {!isSubmitting && <ArrowRight className="h-4 w-4" />}
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={handleToggleAdminMode}
                      className="inline-flex min-h-[44px] items-center font-semibold text-[#192B4D] hover:underline cursor-pointer dark:text-[#7CC4FA]"
                    >
                      Back to Representative Login
                    </button>

                    <button
                      type="button"
                      onClick={() => openForgotPasswordModal('admin')}
                      className="inline-flex min-h-[44px] items-center font-semibold text-[#192B4D] hover:underline cursor-pointer dark:text-[#7CC4FA]"
                    >
                      Forgot password?
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* 1. Username Input */}
                  <div className="w-full">
                    <label htmlFor="username" className="sr-only">
                      Representative Username
                    </label>
                    <div className="relative flex w-full items-center">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center text-slate-400">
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
                        placeholder="Username"
                        className="box-border h-11 min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 bg-white pr-4 pl-11 text-base text-slate-900 placeholder-slate-400 shadow-2xs transition-colors focus:border-[#192B4D] focus:ring-2 focus:ring-[#192B4D]/10 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-[#172434] dark:text-white dark:placeholder-slate-400 dark:focus:border-[#EAB34B]"
                      />
                    </div>
                  </div>

                  {/* 2. Password Input with Show/Hide */}
                  <div className="w-full">
                    <label htmlFor="password" className="sr-only">
                      Password
                    </label>
                    <div className="relative flex w-full items-center">
                      <div className="pointer-events-none absolute inset-y-0 left-0 flex w-11 items-center justify-center text-slate-400">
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
                        placeholder="Password"
                        className="box-border h-11 min-h-[44px] w-full min-w-0 rounded-xl border border-slate-200 bg-white pr-11 pl-11 text-base text-slate-900 placeholder-slate-400 shadow-2xs transition-colors focus:border-[#192B4D] focus:ring-2 focus:ring-[#192B4D]/10 focus:outline-none sm:text-sm dark:border-slate-700 dark:bg-[#172434] dark:text-white dark:placeholder-slate-400 dark:focus:border-[#EAB34B]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 flex h-11 w-11 items-center justify-center text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                      </button>
                    </div>
                  </div>

                  {/* 3. Login Button */}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="inline-flex h-11 min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#192B4D] px-5 text-sm font-bold text-white shadow-sm transition-all duration-150 hover:bg-[#13223F] active:scale-[0.99] disabled:pointer-events-none disabled:opacity-60 cursor-pointer dark:bg-[#0866D6] dark:hover:bg-[#0757B8]"
                  >
                    {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    <span>{isSubmitting ? 'Signing In...' : 'Login'}</span>
                    {!isSubmitting && <ArrowRight className="h-4 w-4" />}
                  </button>

                  {/* 4. Remember Me & Forgot Password Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className="inline-flex min-h-[44px] items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-[#192B4D] focus:ring-[#192B4D] dark:border-slate-700 dark:bg-[#172434]"
                      />
                      <span className="text-slate-500 dark:text-slate-400">Remember me</span>
                    </label>

                    <button
                      type="button"
                      onClick={() => openForgotPasswordModal('rep')}
                      className="inline-flex min-h-[44px] items-center font-semibold text-[#192B4D] hover:underline cursor-pointer dark:text-[#7CC4FA]"
                    >
                      Forgot password?
                    </button>
                  </div>
                </>
              )}
            </form>
          </div>

          {/* Minimal Representative Quote directly below the login card */}
          <p className="mt-3.5 flex items-center justify-center gap-1.5 px-3 text-center text-[12.5px] font-normal leading-relaxed text-slate-300/85 lg:text-[13.5px]">
            <Quote className="h-3.5 w-3.5 shrink-0 text-[#EAB34B]/80" aria-hidden="true" />
            <span>Great leaders bring everyone together.</span>
          </p>
        </main>
      </div>

      {/* ========================================================================= */}
      {/* FORGOT PASSWORD RECOVERY MODAL (SECRET PASSCODE VERIFICATION)             */}
      {/* ========================================================================= */}
      <Modal
        open={forgotModalOpen}
        onClose={closeForgotPasswordModal}
        title={
          recoveryRole === 'admin'
            ? 'Reset Admin Password'
            : 'Reset Representative Password'
        }
        subtitle={
          recoveryStep === 'verify'
            ? `Verify your ${
                recoveryRole === 'admin' ? 'admin' : 'representative'
              } username and 4-digit Secret Passcode.`
            : recoveryStep === 'reset'
              ? `Create a new password for @${recoveryUsername.trim().toLowerCase()}`
              : 'Password Reset Complete'
        }
        maxWidthClass="max-w-md"
        centeredOnMobile
      >
        {recoveryStep === 'done' && recoverySuccess ? (
          <div className="space-y-4 py-1">
            <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <div className="text-xs leading-relaxed">
                <p className="text-sm font-bold">Password Reset Successful</p>
                <p className="mt-1">{recoverySuccess}</p>
              </div>
            </div>

            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={closeForgotPasswordModal}
              className="h-10 w-full justify-center text-xs"
            >
              {recoveryRole === 'admin'
                ? 'Back to Admin Login'
                : 'Back to Representative Login'}
            </Button>
          </div>
        ) : recoveryStep === 'verify' ? (
          <form onSubmit={handleVerifyRecoveryPasscode} noValidate className="space-y-4">
            {recoveryError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <p>{recoveryError}</p>
              </div>
            )}

            <div>
              <label htmlFor="recovery-username" className="repz-label">
                {recoveryRole === 'admin' ? 'Admin Username' : 'Representative Username'}
              </label>
              <div className="relative flex w-full items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center justify-center text-slate-400">
                  <User className="h-4 w-4" />
                </div>
                <input
                  id="recovery-username"
                  type="text"
                  required
                  autoComplete="username"
                  value={recoveryUsername}
                  onChange={(e) => {
                    setRecoveryUsername(e.target.value);
                    if (recoveryError) setRecoveryError(null);
                  }}
                  placeholder={
                    recoveryRole === 'admin'
                      ? 'Enter admin username'
                      : 'Enter representative username'
                  }
                  className="box-border h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 pr-3 pl-10 text-xs text-slate-900 focus:border-[#0866D6] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-white dark:focus:bg-[#111B27]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="recovery-passcode" className="repz-label">
                4-Digit Secret Passcode
              </label>
              <div className="relative flex w-full items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center justify-center text-slate-400">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <input
                  id="recovery-passcode"
                  type={showRecoveryPasscode ? 'text' : 'password'}
                  inputMode="numeric"
                  pattern="\d{4}"
                  maxLength={4}
                  required
                  autoComplete="off"
                  value={recoveryPasscode}
                  onChange={(e) => {
                    setRecoveryPasscode(sanitizeFourDigitInput(e.target.value));
                    if (recoveryError) setRecoveryError(null);
                  }}
                  placeholder="Enter 4-digit passcode"
                  className="box-border h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 pr-10 pl-10 font-mono text-xs tracking-widest text-slate-900 focus:border-[#0866D6] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-white dark:focus:bg-[#111B27]"
                />
                <button
                  type="button"
                  onClick={() => setShowRecoveryPasscode((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showRecoveryPasscode ? 'Hide passcode' : 'Show passcode'}
                >
                  {showRecoveryPasscode ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 sm:flex sm:flex-row sm:justify-end dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={closeForgotPasswordModal}
                disabled={isRecoverySubmitting}
                className="h-10 w-full text-xs sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isRecoverySubmitting}
                leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                className="h-10 w-full text-xs whitespace-nowrap sm:w-auto"
              >
                {isRecoverySubmitting ? 'Verifying...' : 'Verify Passcode'}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleCompletePasswordReset} noValidate className="space-y-4">
            {recoveryError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <p>{recoveryError}</p>
              </div>
            )}

            <div>
              <label htmlFor="recovery-new-password" className="repz-label">
                New Password
              </label>
              <div className="relative flex w-full items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center justify-center text-slate-400">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  id="recovery-new-password"
                  type={showRecoveryNewPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={recoveryNewPassword}
                  onChange={(e) => {
                    setRecoveryNewPassword(e.target.value);
                    if (recoveryError) setRecoveryError(null);
                  }}
                  placeholder="Enter new password"
                  className="box-border h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 pr-10 pl-10 text-xs text-slate-900 focus:border-[#0866D6] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-white dark:focus:bg-[#111B27]"
                />
                <button
                  type="button"
                  onClick={() => setShowRecoveryNewPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={showRecoveryNewPassword ? 'Hide new password' : 'Show new password'}
                >
                  {showRecoveryNewPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="recovery-confirm-password" className="repz-label">
                Confirm New Password
              </label>
              <div className="relative flex w-full items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center justify-center text-slate-400">
                  <Lock className="h-4 w-4" />
                </div>
                <input
                  id="recovery-confirm-password"
                  type={showRecoveryConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={recoveryConfirmPassword}
                  onChange={(e) => {
                    setRecoveryConfirmPassword(e.target.value);
                    if (recoveryError) setRecoveryError(null);
                  }}
                  placeholder="Confirm new password"
                  className="box-border h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 pr-10 pl-10 text-xs text-slate-900 focus:border-[#0866D6] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-white dark:focus:bg-[#111B27]"
                />
                <button
                  type="button"
                  onClick={() => setShowRecoveryConfirmPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  aria-label={
                    showRecoveryConfirmPassword
                      ? 'Hide confirm password'
                      : 'Show confirm password'
                  }
                >
                  {showRecoveryConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 sm:flex sm:flex-row sm:justify-end dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                size="md"
                onClick={closeForgotPasswordModal}
                disabled={isRecoverySubmitting}
                className="h-10 w-full text-xs sm:w-auto"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isRecoverySubmitting}
                leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                className="h-10 w-full text-xs whitespace-nowrap sm:w-auto"
              >
                {isRecoverySubmitting ? 'Resetting...' : 'Reset Password'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
