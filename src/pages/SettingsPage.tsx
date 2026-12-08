import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BellRing,
  Copy,
  Database,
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
import { Toast } from '../components/ui/Toast';
import { ToggleSwitch } from '../components/ui/ToggleSwitch';

export const SettingsPage: React.FC = () => {
  const { activeRep, coRep, classProfile, signOut } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();

  const [coRepAlerts, setCoRepAlerts] = useState(true);
  const [periodReminders, setPeriodReminders] = useState(true);
  const [highlightLowAttendance, setHighlightLowAttendance] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(classProfile.classJoinCode);
      setToastMsg(`Copied pairing code ${classProfile.classJoinCode}`);
    } catch {
      setToastMsg(`Pairing code: ${classProfile.classJoinCode}`);
    }
  };

  const handleSignOut = async () => {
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

              <div className="flex items-center justify-between gap-4 px-4 py-4 sm:px-5">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Highlight Students Below 75%
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Show red threshold indicator in attendance &amp; student lists
                  </p>
                </div>
                <ToggleSwitch
                  checked={highlightLowAttendance}
                  onChange={setHighlightLowAttendance}
                  ariaLabel="Highlight Students Below 75%"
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
                      {isSupabaseConfigured ? 'Live Supabase Auth' : 'Ready for Keys'}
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
                onClick={handleSignOut}
                leftIcon={<LogOut className="h-4 w-4" />}
                className="shrink-0 self-start sm:self-center"
              >
                Log Out
              </Button>
            </div>
          </Card>
        </div>
      </div>

      <Toast message={toastMsg} type="success" onDismiss={() => setToastMsg(null)} />
    </div>
  );
};
