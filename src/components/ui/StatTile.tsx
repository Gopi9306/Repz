import React from 'react';

interface StatTileProps {
  label: string;
  value: React.ReactNode;
  helper?: string;
  icon: React.ReactNode;
  tone?: 'primary' | 'absent' | 'neutral' | 'success' | 'warning';
  accentColor?: 'none' | 'emerald' | 'red' | 'primary';
}

export const StatTile: React.FC<StatTileProps> = ({
  label,
  value,
  helper,
  icon,
  tone = 'primary',
  accentColor = 'none',
}) => {
  const iconTone =
    tone === 'absent'
      ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400'
      : tone === 'success'
        ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
        : tone === 'warning'
          ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
          : tone === 'neutral'
            ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            : 'bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#66B8FA]';

  const accentBorder =
    accentColor === 'emerald'
      ? 'border-l-4 border-l-emerald-500'
      : accentColor === 'red'
        ? 'border-l-4 border-l-red-500'
        : accentColor === 'primary'
          ? 'border-l-4 border-l-[#0866D6]'
          : '';

  return (
    <div
      className={`flex h-full flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors dark:border-slate-800 dark:bg-[#111B27] ${accentBorder}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium leading-snug text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <div className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {value}
          </div>
          {helper && (
            <p className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400">
              {helper}
            </p>
          )}
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${iconTone}`}>
          {icon}
        </div>
      </div>
    </div>
  );
};
