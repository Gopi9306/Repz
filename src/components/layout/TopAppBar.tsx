import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  LogOut,
  Moon,
  Settings,
  Sun,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useRemindersQuery } from '../../hooks/useRepzQueries';
import { Avatar } from '../ui/Avatar';
import { LogoutConfirmModal } from '../ui/LogoutConfirmModal';
import { RepzLogo } from '../ui/RepzLogo';

interface TopAppBarProps {
  title: string;
  subtitle: string;
}

export const TopAppBar: React.FC<TopAppBarProps> = ({ title, subtitle }) => {
  const { activeRep, coRep, classProfile, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { data: reminders = [] } = useRemindersQuery(classProfile.id);
  const pendingRemindersCount = reminders.filter((r) => !r.completed).length;

  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const handleRequestSignOut = () => {
    setMenuOpen(false);
    setLogoutModalOpen(true);
  };

  const handleConfirmSignOut = async () => {
    setLogoutModalOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#111B27]/95">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6 lg:px-8">
        {/* Left: Mobile Brand + Title / Desktop Page Title */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <Link
            to="/dashboard"
            className="flex shrink-0 items-center lg:hidden"
            aria-label="Repz Home"
          >
            <RepzLogo
              variant="header"
              alt="Repz Official Logo"
              className="h-7 min-[360px]:h-8 sm:h-9"
            />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-base font-bold tracking-tight text-slate-900 sm:text-xl dark:text-slate-100">
                {title}
              </h1>
              <span className="hidden rounded-full bg-[#EAF4FC] px-2 py-0.5 text-[11px] font-semibold text-[#005A9E] sm:inline-flex lg:hidden dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
                {classProfile.classCode}
              </span>
            </div>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              <span className="lg:hidden">{classProfile.classCode} • </span>
              {subtitle}
            </p>
          </div>
        </div>

        {/* Right (Mobile < 1024px): Theme Mode -> Profile Avatar -> Sign Out */}
        <div className="flex shrink-0 items-center gap-1 min-[360px]:gap-1.5 sm:gap-2 lg:hidden">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#172434] cursor-pointer"
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {isDark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
          </button>

          <Link
            to="/settings"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-90 active:scale-95"
            aria-label={`Profile (${activeRep.fullName})`}
            title={`${activeRep.fullName} • Profile`}
          >
            <Avatar name={activeRep.fullName} size="sm" variant="primary" />
          </Link>

          <button
            type="button"
            onClick={() => setLogoutModalOpen(true)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-300 dark:hover:bg-red-950/40 dark:hover:text-red-400 cursor-pointer"
            aria-label="Sign out"
            title="Sign Out"
          >
            <LogOut className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Right (Desktop/Laptop >= 1024px): Existing Status, Notification Bell & User Profile Dropdown */}
        <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
          {coRep.id && !coRep.id.startsWith('unassigned') ? (
            <div
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-800/50 dark:bg-emerald-950/60 dark:text-emerald-300"
              title={`Shared live with Co-Rep ${coRep.fullName}`}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Co-Rep Synced</span>
            </div>
          ) : (
            <div
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50/90 px-3 py-1 text-xs font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300"
              title="Awaiting appointment of second representative"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span>Single Rep Active</span>
            </div>
          )}

          <Link
            to="/reminders"
            className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#172434]"
            aria-label="Reminders"
            title={
              pendingRemindersCount > 0
                ? `${pendingRemindersCount} pending reminder(s)`
                : 'Reminders'
            }
          >
            <Bell className="h-4.5 w-4.5" />
            {pendingRemindersCount > 0 && (
              <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#0866D6] ring-2 ring-white dark:ring-[#111B27]" />
            )}
          </Link>

          {/* Profile Trigger + Dropdown */}
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 rounded-full py-1 pr-1.5 pl-1 transition-colors hover:bg-slate-100 dark:hover:bg-[#172434] cursor-pointer"
              title={`${activeRep.fullName} (${activeRep.slot})`}
            >
              <Avatar name={activeRep.fullName} size="sm" variant="primary" />
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {activeRep.fullName.split(' ')[0]}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                className="absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-lg dark:border-slate-800 dark:bg-[#111B27]"
              >
                <div className="border-b border-slate-100 px-3.5 py-2.5 dark:border-slate-800">
                  <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                    {activeRep.fullName}
                  </p>
                  <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {activeRep.slot} • {classProfile.classCode}
                  </p>
                </div>

                <div className="p-1.5 space-y-0.5">
                  <Link
                    to="/settings"
                    role="menuitem"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#172434]"
                  >
                    <Settings className="h-3.5 w-3.5 text-[#0866D6]" />
                    <span>Account &amp; Password Settings</span>
                  </Link>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      toggleTheme();
                      setMenuOpen(false);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#172434] cursor-pointer"
                  >
                    {isDark ? (
                      <Sun className="h-3.5 w-3.5 text-amber-500" />
                    ) : (
                      <Moon className="h-3.5 w-3.5 text-slate-500" />
                    )}
                    <span>{isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleRequestSignOut}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <LogoutConfirmModal
        open={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmSignOut}
      />
    </header>
  );
};
