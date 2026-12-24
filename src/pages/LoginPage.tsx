import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Moon,
  Quote,
  ShieldAlert,
  Sun,
  User,
} from 'lucide-react';
import classroomHeroImg from '../assets/classroom-hero.jpg';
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
      <div className="relative hidden md:block md:w-[44%] md:shrink-0 lg:w-[55%] xl:w-[60%] 2xl:w-[62%]">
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
      <div
        className="relative flex w-full flex-1 flex-col items-center justify-center px-4 py-14 sm:px-6 md:w-[56%] md:px-6 md:py-8 lg:w-[45%] lg:px-8 xl:w-[40%] xl:px-10 2xl:w-[38%]"
        style={{
          paddingTop: 'max(3.5rem, calc(env(safe-area-inset-top) + 2.75rem))',
          paddingBottom: 'max(3.5rem, calc(env(safe-area-inset-bottom) + 2.75rem))',
        }}
      >
        {/* Sweeping Curved Navy + Golden Divider on Tablet/Desktop Left Edge (768px+) */}
        <svg
          viewBox="0 0 140 1000"
          preserveAspectRatio="none"
          className="pointer-events-none absolute top-0 bottom-0 -left-12 hidden h-full w-16 md:block lg:-left-16 lg:w-20 xl:-left-20 xl:w-24 2xl:-left-24 2xl:w-28"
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
            {/* Graduation Cap Logo (Clickable to toggle Admin Login mode) */}
            <div className="flex flex-col items-center text-center">
              <button
                type="button"
                onClick={handleToggleAdminMode}
                className="group flex h-13 w-15 items-center justify-center rounded-2xl transition-transform hover:scale-105 active:scale-95 sm:h-14 sm:w-16 cursor-pointer focus:outline-none"
                aria-label="Repz Logo"
              >
                <svg
                  viewBox="0 0 64 52"
                  className="h-11 w-13 drop-shadow-xs sm:h-12 sm:w-14"
                  aria-hidden="true"
                >
                  {/* Mortarboard top */}
                  <polygon
                    points="32,4 4,18 32,32 60,18"
                    className="fill-[#192B4D] dark:fill-[#3B82F6]"
                  />
                  {/* Cap base */}
                  <path
                    d="M16,25.5 L16,37 C16,41.5 23.2,45 32,45 C40.8,45 48,41.5 48,37 L48,25.5 L32,33.5 Z"
                    className="fill-[#192B4D] dark:fill-[#2563EB]"
                  />
                  {/* Golden Tassel */}
                  <path
                    d="M52,21.5 L52,36"
                    stroke="#EAB34B"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                  />
                  <circle cx="52" cy="38.5" r="3" fill="#EAB34B" />
                  <path
                    d="M49.5,39.5 L49,45.5 L55,45.5 L54.5,39.5 Z"
                    fill="#EAB34B"
                  />
                </svg>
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

            {/* Error Banner */}
            {(actionError || authError) && (
              <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 sm:mt-5 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Authentication Notice</p>
                  <p className="mt-0.5 leading-relaxed break-words">{actionError || authError}</p>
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
                    <span>{isSubmitting ? 'Signing In...' : 'Sign In as Admin'}</span>
                    {!isSubmitting && <ArrowRight className="h-4 w-4" />}
                  </button>

                  <div className="text-center">
                    <button
                      type="button"
                      onClick={handleToggleAdminMode}
                      className="inline-flex min-h-[44px] items-center px-2 text-xs font-semibold text-[#192B4D] hover:underline cursor-pointer dark:text-[#7CC4FA]"
                    >
                      Back to Representative Login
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
                      onClick={() => {
                        setForgotModalOpen(true);
                        setRecoveryInput(username);
                        setRecoverySuccess(null);
                        setRecoveryError(null);
                      }}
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
              <div className="relative flex w-full items-center">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex w-10 items-center justify-center text-slate-400">
                  <Mail className="h-4 w-4" />
                </div>
                <input
                  id="recoveryInput"
                  type="text"
                  required
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  placeholder="Enter username or college email"
                  className="box-border h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/70 pr-3 pl-10 text-xs text-slate-900 focus:border-[#0866D6] focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-[#0E1621] dark:text-white dark:focus:bg-[#111B27]"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                A verification link will be sent to the official recovery email linked with this username.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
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
