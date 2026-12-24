import React from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, GraduationCap, Layers, LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { isNavItemActive, NAV_ITEMS } from './navConfig';

export const DesktopSidebar: React.FC = () => {
  const { activeRep, classProfile, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col border-r border-[#081A3A] bg-[#0B2249] text-white dark:border-slate-800 dark:bg-[#071630]">
      {/* Brand */}
      <div className="flex h-16 items-center gap-3 px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white ring-1 ring-white/15">
          <GraduationCap className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <span className="font-display text-base font-extrabold tracking-tight text-white">
            Repz
          </span>
          <p className="truncate text-[11px] text-slate-300/80">
            Class Attendance Desk
          </p>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3.5 py-2" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const itemActive = isNavItemActive(item, location.pathname);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              className={() =>
                `group flex items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 ${
                  itemActive
                    ? 'bg-[#0866D6] text-white font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <>
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4.5 w-4.5 shrink-0 transition-colors ${
                      itemActive ? 'text-white' : 'text-slate-300/80 group-hover:text-white'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      itemActive
                        ? 'bg-white/20 text-white'
                        : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </>
            </NavLink>
          );
        })}

        {/* Class / Section Indicator (Matching reference sidebar Class block) */}
        <div className="pt-5">
          <p className="px-2 pb-2 text-[11px] font-medium text-slate-400">Class</p>
          <Link
            to="/settings"
            className="flex items-center justify-between gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-xs font-medium text-white transition-colors hover:bg-white/10"
            title={`${classProfile.classCode} • ${classProfile.semester} (${activeRep.slot})`}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Layers className="h-4 w-4 shrink-0 text-slate-300" />
              <span className="truncate">
                {classProfile.classCode} ({classProfile.semester})
              </span>
            </span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-300" />
          </Link>
        </div>
      </nav>

      {/* Bottom Theme Toggle & Sign Out Footer */}
      <div className="border-t border-white/10 px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center gap-2.5 rounded-xl py-1 pr-2 text-xs font-medium text-slate-200 transition-colors hover:text-white cursor-pointer"
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle theme"
          >
            <span
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                isDark ? 'bg-[#0866D6]' : 'bg-white/25'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#0B2249] shadow-xs transition-transform ${
                  isDark ? 'translate-x-5' : 'translate-x-0'
                }`}
              >
                {isDark ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
              </span>
            </span>
            <span>{isDark ? 'Dark Mode' : 'Light Mode'}</span>
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
