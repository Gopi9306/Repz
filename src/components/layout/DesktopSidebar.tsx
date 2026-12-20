import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { GraduationCap, LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Avatar } from '../ui/Avatar';
import { NAV_ITEMS } from './navConfig';

export const DesktopSidebar: React.FC = () => {
  const { activeRep, coRep, classProfile, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const hasCoRep = Boolean(coRep.id && !coRep.id.startsWith('unassigned'));

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-72 lg:shrink-0 lg:flex-col border-r border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#111B27]">
      {/* Brand */}
      <div className="flex h-16 items-center gap-3 border-b border-slate-100 px-5 dark:border-slate-800">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0878D1] text-white shadow-xs">
          <GraduationCap className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <span className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
            Repz
          </span>
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            Class Attendance Desk
          </p>
        </div>
      </div>

      {/* Compact Assigned Class Pill */}
      <div className="px-3.5 pt-3.5 pb-1.5">
        <div className="rounded-xl border border-[#0878D1]/15 bg-[#EAF4FC]/60 px-3 py-2.5 dark:border-[#0878D1]/25 dark:bg-[#0878D1]/12">
          <div className="flex items-center justify-between gap-2">
            <span className="font-display text-xs font-bold text-[#005A9E] dark:text-[#7CC4FA]">
              {classProfile.classCode}
            </span>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              {classProfile.semester}
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-600 dark:text-slate-400">
            {hasCoRep ? `Shared with ${coRep.fullName}` : 'Single Rep Active'}
          </p>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.path}
              to={item.path}
              className={({ isActive }) =>
                `group flex items-center justify-between rounded-full px-3.5 py-2.5 text-sm font-medium transition-all duration-150 ${
                  isActive
                    ? 'bg-[#EAF4FC] text-[#005A9E] font-semibold dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#172434] dark:hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`h-4.5 w-4.5 shrink-0 transition-colors ${
                        isActive
                          ? 'text-[#0878D1] dark:text-[#66B8FA]'
                          : 'text-slate-400 group-hover:text-slate-700 dark:text-slate-400 dark:group-hover:text-slate-200'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        isActive
                          ? 'bg-[#0878D1] text-white'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Active Rep Footer */}
      <div className="border-t border-slate-100 p-3.5 dark:border-slate-800">
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-slate-50/90 p-2.5 dark:bg-[#0E1621]">
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={activeRep.fullName} size="sm" variant="primary" online />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {activeRep.fullName}
              </p>
              <p
                className="truncate text-[11px] text-slate-500 dark:text-slate-400"
                title={`${activeRep.slot} • ${activeRep.rollNumber}`}
              >
                {activeRep.slot}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-white hover:text-[#0878D1] dark:text-slate-400 dark:hover:bg-[#172434] dark:hover:text-[#7CC4FA] cursor-pointer"
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 dark:text-slate-400 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
              title="Sign out"
              aria-label="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
