import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronDown, Layers, LogOut, Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { LogoutConfirmModal } from '../ui/LogoutConfirmModal';
import { RepzLogo } from '../ui/RepzLogo';
import { isNavItemActive, NAV_ITEMS } from './navConfig';

const SIDEBAR_STORAGE_KEY = 'repz-sidebar-collapsed';

interface SidebarTooltipState {
  label: string;
  top: number;
  left: number;
}

export const DesktopSidebar: React.FC = () => {
  const { activeRep, classProfile, signOut } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [tooltip, setTooltip] = useState<SidebarTooltipState | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(isCollapsed));
    } catch {
      // Ignore storage write failures
    }
    setTooltip(null);
  }, [isCollapsed]);

  const toggleSidebar = () => setIsCollapsed((prev) => !prev);

  const showCollapsedTooltip = (el: HTMLElement, label: string) => {
    if (!isCollapsed) return;
    const rect = el.getBoundingClientRect();
    setTooltip({
      label,
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  };

  const hideTooltip = () => setTooltip(null);

  const handleConfirmSignOut = async () => {
    setLogoutModalOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  const toggleLabel = isCollapsed ? 'Expand Sidebar' : 'Collapse Sidebar';

  return (
    <aside
      className={`hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:shrink-0 lg:flex-col overflow-x-hidden border-r border-[#081A3A] bg-[#0B2249] text-white transition-[width] duration-200 ease-in-out dark:border-slate-800 dark:bg-[#071630] ${
        isCollapsed ? 'lg:w-[76px]' : 'lg:w-60 xl:w-64'
      }`}
    >
      {/* Brand & Sidebar Toggle Header */}
      <div
        className={`flex h-16 shrink-0 items-center border-b border-white/10 ${
          isCollapsed ? 'justify-center px-2' : 'justify-between gap-2 px-4'
        }`}
      >
        {!isCollapsed && (
          <div className="flex min-w-0 items-center gap-3">
            <RepzLogo variant="sidebar" alt="Repz Official Logo" />
            <div className="min-w-0">
              <span className="font-display block truncate text-base font-extrabold tracking-tight text-white">
                Repz
              </span>
              <p className="truncate text-[11px] text-slate-300/80">
                Class Attendance Desk
              </p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={toggleSidebar}
          onMouseEnter={(e) => showCollapsedTooltip(e.currentTarget, toggleLabel)}
          onMouseLeave={hideTooltip}
          onFocus={(e) => showCollapsedTooltip(e.currentTarget, toggleLabel)}
          onBlur={hideTooltip}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={!isCollapsed}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-300 transition-all duration-150 hover:bg-white/10 hover:text-white active:scale-95 cursor-pointer"
        >
          {isCollapsed ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
        </button>
      </div>

      {/* Navigation Links */}
      <nav
        className={`flex-1 space-y-1.5 overflow-y-auto overflow-x-hidden py-3 ${
          isCollapsed ? 'px-2.5' : 'px-3.5'
        }`}
        aria-label="Primary Navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const itemActive = isNavItemActive(item, location.pathname);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              title={isCollapsed ? item.label : undefined}
              aria-label={item.label}
              onMouseEnter={(e) => showCollapsedTooltip(e.currentTarget, item.label)}
              onMouseLeave={hideTooltip}
              onFocus={(e) => showCollapsedTooltip(e.currentTarget, item.label)}
              onBlur={hideTooltip}
              className={() =>
                `group flex h-10 items-center rounded-xl text-sm font-medium transition-colors duration-150 ${
                  isCollapsed ? 'justify-center px-0' : 'justify-between px-3.5'
                } ${
                  itemActive
                    ? 'bg-[#0866D6] text-white font-semibold shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <span
                className={`flex min-w-0 items-center ${
                  isCollapsed ? 'justify-center' : 'gap-3'
                }`}
              >
                <Icon
                  className={`h-4.5 w-4.5 shrink-0 transition-colors ${
                    itemActive ? 'text-white' : 'text-slate-300/80 group-hover:text-white'
                  }`}
                />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!isCollapsed && item.badge && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    itemActive ? 'bg-white/20 text-white' : 'bg-white/10 text-slate-200'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </NavLink>
          );
        })}

        {/* Class / Section Indicator */}
        <div className={isCollapsed ? 'pt-3' : 'pt-5'}>
          {!isCollapsed && (
            <p className="px-2 pb-2 text-[11px] font-medium text-slate-400">Class</p>
          )}
          <Link
            to="/settings"
            title={`${classProfile.classCode} • ${classProfile.semester} (${activeRep.slot})`}
            aria-label={`Class ${classProfile.classCode}`}
            onMouseEnter={(e) =>
              showCollapsedTooltip(
                e.currentTarget,
                `${classProfile.classCode} (${classProfile.semester})`
              )
            }
            onMouseLeave={hideTooltip}
            onFocus={(e) =>
              showCollapsedTooltip(
                e.currentTarget,
                `${classProfile.classCode} (${classProfile.semester})`
              )
            }
            onBlur={hideTooltip}
            className={`flex h-10 items-center rounded-xl border border-white/15 bg-white/5 text-xs font-medium text-white transition-colors hover:bg-white/10 ${
              isCollapsed ? 'justify-center px-0' : 'justify-between gap-2 px-3'
            }`}
          >
            <span
              className={`flex min-w-0 items-center ${
                isCollapsed ? 'justify-center' : 'gap-2.5'
              }`}
            >
              <Layers className="h-4 w-4 shrink-0 text-slate-300" />
              {!isCollapsed && (
                <span className="truncate">
                  {classProfile.classCode} ({classProfile.semester})
                </span>
              )}
            </span>
            {!isCollapsed && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-300" />}
          </Link>
        </div>
      </nav>

      {/* Bottom Theme Toggle & Sign Out Footer */}
      <div
        className={`shrink-0 border-t border-white/10 ${
          isCollapsed ? 'px-2.5 py-3' : 'px-4 py-3.5'
        }`}
      >
        <div
          className={`flex items-center ${
            isCollapsed ? 'flex-col gap-2' : 'justify-between gap-2'
          }`}
        >
          {isCollapsed ? (
            <button
              type="button"
              onClick={toggleTheme}
              onMouseEnter={(e) =>
                showCollapsedTooltip(
                  e.currentTarget,
                  isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'
                )
              }
              onMouseLeave={hideTooltip}
              onFocus={(e) =>
                showCollapsedTooltip(
                  e.currentTarget,
                  isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'
                )
              }
              onBlur={hideTooltip}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-slate-200 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
              title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              aria-label="Toggle theme"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          ) : (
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
              <span className="whitespace-nowrap">{isDark ? 'Dark Mode' : 'Light Mode'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setLogoutModalOpen(true)}
            onMouseEnter={(e) => showCollapsedTooltip(e.currentTarget, 'Logout')}
            onMouseLeave={hideTooltip}
            onFocus={(e) => showCollapsedTooltip(e.currentTarget, 'Logout')}
            onBlur={hideTooltip}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
            title="Logout"
            aria-label="Logout"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Unclipped Fixed Hover Tooltip for Collapsed State */}
      {isCollapsed &&
        tooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: tooltip.top, left: tooltip.left }}
            className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-lg border border-slate-700/80 bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-white shadow-lg"
          >
            {tooltip.label}
          </div>,
          document.body
        )}

      <LogoutConfirmModal
        open={logoutModalOpen}
        onCancel={() => setLogoutModalOpen(false)}
        onConfirm={handleConfirmSignOut}
      />
    </aside>
  );
};
