import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import type {
  TrackerColumn,
  TrackerColumnCompatibilityReport,
  TrackerColumnDraft,
  TrackerColumnOption,
  TrackerColumnType,
  TrackerColumnWidth,
  TrackerEntry,
  TrackerOptionTone,
} from '../../types';
import {
  analyzeColumnEditCompatibility,
  createTrackerOptionId,
  TRACKER_COLUMN_TYPE_META,
  TRACKER_TONE_CYCLE,
} from '../../utils/trackerUtils';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { ToggleSwitch } from '../ui/ToggleSwitch';

interface TrackerColumnModalProps {
  open: boolean;
  onClose: () => void;
  editingColumn: TrackerColumn | null;
  existingColumns: TrackerColumn[];
  existingEntries: TrackerEntry[];
  onSave: (
    draft: TrackerColumnDraft,
    renamedOptions: Array<{ from: string; to: string }>
  ) => Promise<void>;
}

const TONE_DOT_CLASSES: Record<TrackerOptionTone, string> = {
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  blue: 'bg-[#0878D1]',
  red: 'bg-red-500',
  violet: 'bg-violet-500',
  slate: 'bg-slate-500',
};

const TONE_LABELS: Record<TrackerOptionTone, string> = {
  emerald: 'Green',
  amber: 'Amber',
  blue: 'Blue',
  red: 'Red',
  violet: 'Violet',
  slate: 'Neutral',
};

const ALL_COLUMN_TYPES: TrackerColumnType[] = [
  'status_buttons',
  'amount',
  'number',
  'text',
  'date',
  'dropdown',
  'checkbox',
];

export const TrackerColumnModal: React.FC<TrackerColumnModalProps> = ({
  open,
  onClose,
  editingColumn,
  existingColumns,
  existingEntries,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [columnType, setColumnType] = useState<TrackerColumnType>('status_buttons');
  const [options, setOptions] = useState<TrackerColumnOption[]>([]);
  const [newOptionLabel, setNewOptionLabel] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('₹');
  const [expectedAmountInput, setExpectedAmountInput] = useState('');
  const [checkboxLabel, setCheckboxLabel] = useState('');
  const [placeholder, setPlaceholder] = useState('');
  const [columnWidth, setColumnWidth] = useState<TrackerColumnWidth>('auto');
  const [isMandatory, setIsMandatory] = useState(false);
  const [position, setPosition] = useState(1);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingWarningReport, setPendingWarningReport] =
    useState<TrackerColumnCompatibilityReport | null>(null);

  const maxPosition = editingColumn ? existingColumns.length : existingColumns.length + 1;

  useEffect(() => {
    if (!open) return;
    if (editingColumn) {
      setName(editingColumn.name);
      setColumnType(editingColumn.columnType);
      setOptions(editingColumn.options.map((o) => ({ ...o })));
      setCurrencySymbol(editingColumn.config.currencySymbol || '₹');
      setExpectedAmountInput(
        editingColumn.config.expectedAmount ? String(editingColumn.config.expectedAmount) : ''
      );
      setCheckboxLabel(editingColumn.config.checkboxLabel || '');
      setPlaceholder(editingColumn.config.placeholder || '');
      setColumnWidth(editingColumn.config.width || 'auto');
      setIsMandatory(editingColumn.isMandatory);
      const currentIdx = existingColumns
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .findIndex((c) => c.id === editingColumn.id);
      setPosition(currentIdx >= 0 ? currentIdx + 1 : 1);
    } else {
      setName('');
      setColumnType('status_buttons');
      setOptions([]);
      setCurrencySymbol('₹');
      setExpectedAmountInput('');
      setCheckboxLabel('');
      setPlaceholder('');
      setColumnWidth('auto');
      setIsMandatory(false);
      setPosition(existingColumns.length + 1);
    }
    setNewOptionLabel('');
    setError(null);
    setPendingWarningReport(null);
    setSaving(false);
  }, [open, editingColumn, existingColumns]);

  const usesOptions = columnType === 'status_buttons' || columnType === 'dropdown';

  const currentDraft = useMemo<TrackerColumnDraft>(
    () => ({
      name: name.trim(),
      columnType,
      options: usesOptions ? options : [],
      config: {
        currencySymbol: columnType === 'amount' ? currencySymbol.trim() || '₹' : undefined,
        expectedAmount:
          columnType === 'amount' &&
          expectedAmountInput.trim() &&
          Number.isFinite(Number(expectedAmountInput)) &&
          Number(expectedAmountInput) > 0
            ? Math.round(Number(expectedAmountInput) * 100) / 100
            : undefined,
        checkboxLabel: columnType === 'checkbox' ? checkboxLabel.trim() || undefined : undefined,
        placeholder:
          columnType === 'text' || columnType === 'number' || columnType === 'amount'
            ? placeholder.trim() || undefined
            : undefined,
        width: columnWidth,
      },
      isMandatory,
      position,
    }),
    [
      name,
      columnType,
      usesOptions,
      options,
      currencySymbol,
      expectedAmountInput,
      checkboxLabel,
      placeholder,
      columnWidth,
      isMandatory,
      position,
    ]
  );

  const handleAddOption = () => {
    const clean = newOptionLabel.trim();
    if (!clean) return;
    if (options.some((o) => o.label.toLowerCase() === clean.toLowerCase())) {
      setError(`Option "${clean}" already exists.`);
      return;
    }
    setError(null);
    setPendingWarningReport(null);
    setOptions((prev) => [
      ...prev,
      {
        id: createTrackerOptionId(),
        label: clean,
        tone: TRACKER_TONE_CYCLE[prev.length % TRACKER_TONE_CYCLE.length],
      },
    ]);
    setNewOptionLabel('');
  };

  const handleRenameOption = (optId: string, nextLabel: string) => {
    setError(null);
    setPendingWarningReport(null);
    setOptions((prev) => prev.map((o) => (o.id === optId ? { ...o, label: nextLabel } : o)));
  };

  const handleCycleTone = (optId: string) => {
    setOptions((prev) =>
      prev.map((o) => {
        if (o.id !== optId) return o;
        const currIdx = TRACKER_TONE_CYCLE.indexOf(o.tone || 'blue');
        const nextTone = TRACKER_TONE_CYCLE[(currIdx + 1) % TRACKER_TONE_CYCLE.length];
        return { ...o, tone: nextTone };
      })
    );
  };

  const handleMoveOption = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= options.length) return;
    setOptions((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleRemoveOption = (optId: string) => {
    setPendingWarningReport(null);
    setOptions((prev) => prev.filter((o) => o.id !== optId));
  };

  const validateBeforeSave = (): TrackerColumnDraft | null => {
    const cleanName = currentDraft.name;
    if (!cleanName) {
      setError('Column name is required.');
      return null;
    }

    const duplicateCol = existingColumns.find(
      (c) =>
        c.id !== editingColumn?.id &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (duplicateCol) {
      setError(`Another column named "${cleanName}" already exists in this activity.`);
      return null;
    }

    if (usesOptions) {
      const cleanedOptions: TrackerColumnOption[] = [];
      const seen = new Set<string>();
      for (const opt of options) {
        const cleanLabel = opt.label.trim();
        if (!cleanLabel) {
          setError('Option labels cannot be blank. Please fill or remove empty options.');
          return null;
        }
        const key = cleanLabel.toLowerCase();
        if (seen.has(key)) {
          setError(`Duplicate option "${cleanLabel}". Each option must be unique.`);
          return null;
        }
        seen.add(key);
        cleanedOptions.push({ ...opt, label: cleanLabel });
      }
      if (cleanedOptions.length === 0) {
        setError('Please add at least one custom option for this column.');
        return null;
      }
      return { ...currentDraft, options: cleanedOptions };
    }

    return currentDraft;
  };

  const executeSave = async (
    draftToSave: TrackerColumnDraft,
    renamedOptions: Array<{ from: string; to: string }>
  ) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(draftToSave, renamedOptions);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save column.');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validatedDraft = validateBeforeSave();
    if (!validatedDraft) return;

    if (editingColumn) {
      const report = analyzeColumnEditCompatibility(
        editingColumn,
        validatedDraft,
        existingEntries
      );
      if (!report.isCompatible && !pendingWarningReport) {
        setPendingWarningReport(report);
        return;
      }
      await executeSave(validatedDraft, report.renamedOptions);
      return;
    }

    await executeSave(validatedDraft, []);
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={editingColumn ? `Edit Column: ${editingColumn.name}` : 'Add Custom Column'}
      subtitle="Configure the exact field type, custom options, and placement for this activity."
      maxWidthClass="max-w-xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          {pendingWarningReport && !pendingWarningReport.isCompatible ? (
            <Button
              type="submit"
              form="tracker-column-form"
              variant="danger"
              size="sm"
              disabled={saving}
              leftIcon={
                saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )
              }
            >
              {saving ? 'Applying...' : 'Proceed & Clear Incompatible'}
            </Button>
          ) : (
            <Button
              type="submit"
              form="tracker-column-form"
              variant="primary"
              size="sm"
              disabled={saving}
              leftIcon={
                saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )
              }
            >
              {saving ? 'Saving...' : editingColumn ? 'Save Column' : 'Add Column'}
            </Button>
          )}
        </div>
      }
    >
      <form id="tracker-column-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/60 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Column Name, Width & Position */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <label htmlFor="tracker-col-name" className="repz-label">
              Column Name *
            </label>
            <input
              id="tracker-col-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder="e.g. Submission Status, Fee Paid, Remarks"
              maxLength={60}
              className="repz-input"
              autoFocus
              required
            />
          </div>

          <div>
            <label htmlFor="tracker-col-width" className="repz-label">
              Column Width
            </label>
            <select
              id="tracker-col-width"
              value={columnWidth}
              onChange={(e) => setColumnWidth(e.target.value as TrackerColumnWidth)}
              className="repz-input"
            >
              <option value="auto">Auto (Fit content)</option>
              <option value="compact">Compact</option>
              <option value="standard">Standard</option>
              <option value="wide">Wide</option>
            </select>
          </div>

          <div>
            <label htmlFor="tracker-col-position" className="repz-label">
              Position
            </label>
            <select
              id="tracker-col-position"
              value={position}
              onChange={(e) => setPosition(Number(e.target.value))}
              className="repz-input"
            >
              {Array.from({ length: Math.max(1, maxPosition) }, (_, idx) => idx + 1).map((pos) => (
                <option key={pos} value={pos}>
                  #{pos}
                  {pos === 1 ? ' (First)' : pos === maxPosition ? ' (End)' : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Column Type */}
        <div>
          <label className="repz-label">Column Type *</label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {ALL_COLUMN_TYPES.map((typeKey) => {
              const meta = TRACKER_COLUMN_TYPE_META[typeKey];
              const selected = columnType === typeKey;
              return (
                <button
                  key={typeKey}
                  type="button"
                  onClick={() => {
                    setColumnType(typeKey);
                    setError(null);
                    setPendingWarningReport(null);
                  }}
                  className={`flex flex-col items-start rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                    selected
                      ? 'border-[#0878D1] bg-[#EAF4FC]/90 text-[#005A9E] ring-1 ring-[#0878D1]/30 dark:border-[#3B9DF0] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-300 dark:hover:bg-[#172434]'
                  }`}
                >
                  <span className="text-xs font-semibold">{meta.label}</span>
                  <span className="mt-0.5 line-clamp-2 text-[10px] leading-tight text-slate-500 dark:text-slate-400">
                    {meta.shortLabel}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            {TRACKER_COLUMN_TYPE_META[columnType].description}
          </p>
        </div>

        {/* Custom Options Builder for Status Buttons / Dropdown */}
        {usesOptions && (
          <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#0E1621]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {columnType === 'status_buttons'
                    ? 'Customize Status Buttons'
                    : 'Customize Dropdown Options'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Add, rename inline, reorder, or remove options for this column.
                </p>
              </div>
              <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 border border-slate-200 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300">
                {options.length} option{options.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newOptionLabel}
                onChange={(e) => setNewOptionLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddOption();
                  }
                }}
                placeholder={
                  columnType === 'status_buttons'
                    ? 'Type status label (e.g. Completed, Not Completed)'
                    : 'Type option label'
                }
                maxLength={40}
                className="repz-input flex-1 bg-white dark:bg-[#111B27]"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleAddOption}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                className="shrink-0"
              >
                Add
              </Button>
            </div>

            {options.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-300 px-3 py-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                No options added yet. Add your own options above.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                {options.map((opt, idx) => (
                  <div
                    key={opt.id}
                    className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-1.5 dark:border-slate-700 dark:bg-[#111B27]"
                  >
                    {columnType === 'status_buttons' && (
                      <button
                        type="button"
                        onClick={() => handleCycleTone(opt.id)}
                        title={`Color: ${TONE_LABELS[opt.tone || 'blue']} (click to change)`}
                        aria-label={`Change color for ${opt.label}`}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <span
                          className={`h-3 w-3 rounded-full ${
                            TONE_DOT_CLASSES[opt.tone || 'blue']
                          }`}
                        />
                      </button>
                    )}

                    <input
                      type="text"
                      value={opt.label}
                      onChange={(e) => handleRenameOption(opt.id, e.target.value)}
                      aria-label={`Option ${idx + 1} label`}
                      maxLength={40}
                      className="h-7 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-xs font-medium text-slate-900 focus:bg-slate-50 focus:outline-none dark:text-slate-100 dark:focus:bg-[#0E1621]"
                    />

                    <button
                      type="button"
                      onClick={() => handleMoveOption(idx, -1)}
                      disabled={idx === 0}
                      title="Move up"
                      aria-label="Move option up"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveOption(idx, 1)}
                      disabled={idx === options.length - 1}
                      title="Move down"
                      aria-label="Move option down"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(opt.id)}
                      title="Remove option"
                      aria-label={`Remove option ${opt.label}`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Type-specific extra settings */}
        {columnType === 'amount' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="tracker-col-currency" className="repz-label">
                Currency Symbol
              </label>
              <input
                id="tracker-col-currency"
                type="text"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                maxLength={5}
                placeholder="₹"
                className="repz-input"
              />
            </div>
            <div>
              <label htmlFor="tracker-col-expected" className="repz-label">
                Expected Total (Optional)
              </label>
              <input
                id="tracker-col-expected"
                type="number"
                min="0"
                step="any"
                value={expectedAmountInput}
                onChange={(e) => setExpectedAmountInput(e.target.value)}
                placeholder="e.g. 6000"
                className="repz-input"
              />
            </div>
            <div>
              <label htmlFor="tracker-col-placeholder" className="repz-label">
                Placeholder (Optional)
              </label>
              <input
                id="tracker-col-placeholder"
                type="text"
                value={placeholder}
                onChange={(e) => setPlaceholder(e.target.value)}
                maxLength={40}
                placeholder="0"
                className="repz-input"
              />
            </div>
          </div>
        )}

        {columnType === 'checkbox' && (
          <div>
            <label htmlFor="tracker-col-cb-label" className="repz-label">
              Checkbox Inline Label (Optional)
            </label>
            <input
              id="tracker-col-cb-label"
              type="text"
              value={checkboxLabel}
              onChange={(e) => setCheckboxLabel(e.target.value)}
              maxLength={30}
              placeholder="e.g. Done, Verified"
              className="repz-input"
            />
          </div>
        )}

        {(columnType === 'text' || columnType === 'number') && (
          <div>
            <label htmlFor="tracker-col-ph" className="repz-label">
              Placeholder Hint (Optional)
            </label>
            <input
              id="tracker-col-ph"
              type="text"
              value={placeholder}
              onChange={(e) => setPlaceholder(e.target.value)}
              maxLength={50}
              placeholder={columnType === 'number' ? 'e.g. 0 - 100' : 'e.g. Enter remarks'}
              className="repz-input"
            />
          </div>
        )}

        {/* Mandatory / Optional Toggle */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 dark:border-slate-800 dark:bg-[#0E1621]">
          <div>
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Mandatory Field
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Highlight unfilled student cells and track missing entries in summaries.
            </p>
          </div>
          <ToggleSwitch
            checked={isMandatory}
            onChange={setIsMandatory}
            ariaLabel="Toggle mandatory field"
          />
        </div>

        {/* Compatibility Warning Banner when editing column introduces incompatible values */}
        {pendingWarningReport && !pendingWarningReport.isCompatible && (
          <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-bold">Incompatible existing entries detected</p>
                {pendingWarningReport.warnings.map((w, idx) => (
                  <p key={idx}>{w}</p>
                ))}
                <p className="text-[11px] opacity-90">
                  {pendingWarningReport.preservedCount} compatible student{' '}
                  {pendingWarningReport.preservedCount === 1 ? 'entry' : 'entries'} will be
                  preserved. Confirm below to proceed and clear only incompatible entries.
                </p>
              </div>
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
};
