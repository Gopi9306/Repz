import React, { memo, useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import type { TrackerColumn, TrackerOptionTone } from '../../types';

interface TrackerCellProps {
  studentId: string;
  column: TrackerColumn;
  value: string;
  onCommit: (studentId: string, column: TrackerColumn, nextValue: string) => void;
}

const ACTIVE_PILL_CLASSES: Record<TrackerOptionTone, string> = {
  emerald:
    'border-emerald-600 bg-emerald-600 text-white shadow-2xs dark:border-emerald-500 dark:bg-emerald-600',
  amber:
    'border-amber-500 bg-amber-500 text-white shadow-2xs dark:border-amber-500 dark:bg-amber-600',
  blue:
    'border-[#0878D1] bg-[#0878D1] text-white shadow-2xs dark:border-[#248BE0] dark:bg-[#0878D1]',
  red:
    'border-red-600 bg-red-600 text-white shadow-2xs dark:border-red-500 dark:bg-red-600',
  violet:
    'border-violet-600 bg-violet-600 text-white shadow-2xs dark:border-violet-500 dark:bg-violet-600',
  slate:
    'border-slate-700 bg-slate-700 text-white shadow-2xs dark:border-slate-500 dark:bg-slate-600',
};

const INACTIVE_PILL_CLASSES: Record<TrackerOptionTone, string> = {
  emerald:
    'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-800 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30',
  amber:
    'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-amber-300 hover:bg-amber-50/70 hover:text-amber-800 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-amber-700 dark:hover:bg-amber-950/30',
  blue:
    'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-[#0878D1]/50 hover:bg-[#EAF4FC]/70 hover:text-[#005A9E] dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-[#0878D1]/60 dark:hover:bg-[#0878D1]/15',
  red:
    'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-red-300 hover:bg-red-50/70 hover:text-red-800 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-red-700 dark:hover:bg-red-950/30',
  violet:
    'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-violet-300 hover:bg-violet-50/70 hover:text-violet-800 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:border-violet-700 dark:hover:bg-violet-950/30',
  slate:
    'border-slate-200/90 bg-slate-50/80 text-slate-600 hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:bg-slate-800',
};

const INPUT_BASE_CLASSES =
  'border-slate-200/90 bg-white dark:border-slate-700 dark:bg-[#0E1621]';

const TrackerCellComponent: React.FC<TrackerCellProps> = ({
  studentId,
  column,
  value,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const [isEditingText, setIsEditingText] = useState(false);

  useEffect(() => {
    if (!isEditingText) {
      setDraft(value);
    }
  }, [value, isEditingText]);

  const commitDraft = () => {
    setIsEditingText(false);
    if (draft.trim() !== value.trim()) {
      onCommit(studentId, column, draft);
    } else if (draft !== value) {
      setDraft(value);
    }
  };

  if (column.columnType === 'status_buttons') {
    return (
      <div className="flex flex-wrap items-center justify-start gap-1.5">
        {column.options.map((opt) => {
          const isSelected = value.trim().toLowerCase() === opt.label.toLowerCase();
          const tone = opt.tone || 'blue';
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onCommit(studentId, column, isSelected ? '' : opt.label)}
              aria-pressed={isSelected}
              className={`inline-flex h-7.5 shrink-0 items-center justify-center rounded-full border px-2.5 text-[11px] font-semibold leading-none whitespace-nowrap transition-all active:scale-95 cursor-pointer ${
                isSelected ? ACTIVE_PILL_CLASSES[tone] : INACTIVE_PILL_CLASSES[tone]
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    );
  }

  if (column.columnType === 'dropdown') {
    return (
      <select
        value={value}
        onChange={(e) => onCommit(studentId, column, e.target.value)}
        aria-label={`${column.name} for student`}
        className={`h-8 w-full md:max-w-[240px] min-w-0 rounded-lg border px-2 text-[11px] sm:text-xs font-medium text-slate-900 focus:border-[#0878D1] focus:outline-none dark:text-slate-100 ${INPUT_BASE_CLASSES}`}
      >
        <option value="">--</option>
        {column.options.map((opt) => (
          <option key={opt.id} value={opt.label}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  if (column.columnType === 'checkbox') {
    const isChecked = value === 'true';
    return (
      <label className="inline-flex min-h-[32px] cursor-pointer items-center justify-start gap-1.5 rounded-lg px-1 py-0.5 transition-colors hover:bg-slate-100/70 dark:hover:bg-slate-800/50 select-none">
        <input
          type="checkbox"
          checked={isChecked}
          onChange={(e) => onCommit(studentId, column, e.target.checked ? 'true' : '')}
          className="sr-only"
          aria-label={column.name}
        />
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
            isChecked
              ? 'border-[#0878D1] bg-[#0878D1] text-white'
              : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-[#0E1621]'
          }`}
        >
          {isChecked && <Check className="h-3.5 w-3.5 stroke-[2.6]" />}
        </span>
        {column.config.checkboxLabel && (
          <span className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-200">
            {column.config.checkboxLabel}
          </span>
        )}
      </label>
    );
  }

  if (column.columnType === 'date') {
    return (
      <input
        type="date"
        value={value}
        onChange={(e) => onCommit(studentId, column, e.target.value)}
        aria-label={column.name}
        className={`h-8 w-full md:max-w-[190px] min-w-0 rounded-lg border px-1.5 sm:px-2 text-[11px] sm:text-xs font-medium text-slate-900 focus:border-[#0878D1] focus:outline-none dark:text-slate-100 ${INPUT_BASE_CLASSES}`}
      />
    );
  }

  if (column.columnType === 'amount') {
    const symbol = column.config.currencySymbol || '₹';
    return (
      <div
        className={`flex h-8 w-full md:max-w-[170px] min-w-0 items-center rounded-lg border px-1.5 sm:px-2 focus-within:border-[#0878D1] ${INPUT_BASE_CLASSES}`}
      >
        <span className="mr-1 shrink-0 text-[11px] sm:text-xs font-semibold text-slate-500 dark:text-slate-400">
          {symbol}
        </span>
        <input
          type="number"
          step="any"
          min="0"
          inputMode="decimal"
          value={draft}
          onFocus={() => setIsEditingText(true)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitDraft}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              (e.currentTarget as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setDraft(value);
              setIsEditingText(false);
            }
          }}
          placeholder={column.config.placeholder || '0'}
          aria-label={column.name}
          className="h-full w-full min-w-0 bg-transparent text-right font-mono text-[11px] sm:text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none dark:text-slate-100 dark:placeholder-slate-500"
        />
      </div>
    );
  }

  if (column.columnType === 'number') {
    return (
      <input
        type="number"
        step="any"
        inputMode="decimal"
        value={draft}
        onFocus={() => setIsEditingText(true)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commitDraft}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(value);
            setIsEditingText(false);
          }
        }}
        placeholder={column.config.placeholder || '0'}
        aria-label={column.name}
        className={`h-8 w-full md:max-w-[150px] min-w-0 rounded-lg border px-1.5 sm:px-2 text-right font-mono text-[11px] sm:text-xs font-semibold text-slate-900 placeholder-slate-400 focus:border-[#0878D1] focus:outline-none dark:text-slate-100 dark:placeholder-slate-500 ${INPUT_BASE_CLASSES}`}
      />
    );
  }

  // Text input
  return (
    <input
      type="text"
      value={draft}
      onFocus={() => setIsEditingText(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commitDraft}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          setIsEditingText(false);
        }
      }}
      placeholder={column.config.placeholder || 'Enter...'}
      maxLength={200}
      aria-label={column.name}
      className={`h-8 w-full md:max-w-[340px] min-w-0 rounded-lg border px-2 text-[11px] sm:text-xs text-slate-900 placeholder-slate-400 focus:border-[#0878D1] focus:outline-none dark:text-slate-100 dark:placeholder-slate-500 ${INPUT_BASE_CLASSES}`}
    />
  );
};

export const TrackerCell = memo(TrackerCellComponent);
