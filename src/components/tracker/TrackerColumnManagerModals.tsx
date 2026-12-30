import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Edit2,
  Plus,
  Trash2,
} from 'lucide-react';
import type { TrackerColumn } from '../../types';
import { TRACKER_COLUMN_TYPE_META } from '../../utils/trackerUtils';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface TrackerColumnActionModalProps {
  column: TrackerColumn | null;
  columnIndex: number;
  totalColumns: number;
  onClose: () => void;
  onMove: (columnId: string, direction: -1 | 1) => void;
  onEdit: (column: TrackerColumn) => void;
  onDelete: (column: TrackerColumn) => void;
}

export const TrackerColumnActionModal: React.FC<TrackerColumnActionModalProps> = ({
  column,
  columnIndex,
  totalColumns,
  onClose,
  onMove,
  onEdit,
  onDelete,
}) => {
  if (!column) return null;

  return (
    <Modal
      open={Boolean(column)}
      onClose={onClose}
      title={column.name}
      subtitle={`${TRACKER_COLUMN_TYPE_META[column.columnType].label}${
        column.isMandatory ? ' • Mandatory' : ' • Optional'
      } • Column ${columnIndex + 1} of ${totalColumns}`}
      maxWidthClass="max-w-sm"
    >
      <div className="space-y-2 pb-1">
        <button
          type="button"
          onClick={() => {
            onClose();
            onEdit(column);
          }}
          className="flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-100 dark:hover:bg-[#172434] cursor-pointer"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/20 dark:text-[#7CC4FA]">
            <Edit2 className="h-4 w-4" />
          </span>
          <span>Edit Column Settings</span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={columnIndex <= 0}
            onClick={() => {
              onMove(column.id, -1);
              onClose();
            }}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-200 dark:hover:bg-[#172434] cursor-pointer"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Move Left</span>
          </button>
          <button
            type="button"
            disabled={columnIndex >= totalColumns - 1}
            onClick={() => {
              onMove(column.id, 1);
              onClose();
            }}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-[#0E1621] dark:text-slate-200 dark:hover:bg-[#172434] cursor-pointer"
          >
            <span>Move Right</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onDelete(column);
          }}
          className="flex min-h-[46px] w-full items-center gap-3 rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-2.5 text-left text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 dark:hover:bg-red-950/70 cursor-pointer"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-100 text-red-600 dark:bg-red-900/60 dark:text-red-300">
            <Trash2 className="h-4 w-4" />
          </span>
          <span>Delete Column</span>
        </button>
      </div>
    </Modal>
  );
};

interface TrackerManageColumnsModalProps {
  open: boolean;
  onClose: () => void;
  columns: TrackerColumn[];
  onAddColumn: () => void;
  onEditColumn: (col: TrackerColumn) => void;
  onDeleteColumn: (col: TrackerColumn) => void;
  onMoveColumn: (columnId: string, direction: -1 | 1) => void;
}

export const TrackerManageColumnsModal: React.FC<TrackerManageColumnsModalProps> = ({
  open,
  onClose,
  columns,
  onAddColumn,
  onEditColumn,
  onDeleteColumn,
  onMoveColumn,
}) => {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Manage Columns"
      subtitle="Reorder, edit, or delete tracking columns. Register Number & Student Name stay fixed."
      maxWidthClass="max-w-lg"
      footer={
        <div className="flex items-center justify-between gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
          >
            Done
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              onClose();
              onAddColumn();
            }}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            Add Column
          </Button>
        </div>
      }
    >
      {columns.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center dark:border-slate-700">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            No custom columns yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Add your first custom column to start tracking student records.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {columns.map((col, idx) => (
            <div
              key={col.id}
              className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/90 bg-white p-2.5 dark:border-slate-800 dark:bg-[#0E1621]"
            >
              <div className="min-w-0 flex-1 pl-1">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-slate-100 px-1 font-mono text-[10px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {idx + 1}
                  </span>
                  <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                    {col.name}
                  </p>
                  {col.isMandatory && (
                    <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                      Required
                    </span>
                  )}
                </div>
                <p className="mt-0.5 pl-6 text-[11px] text-slate-500 dark:text-slate-400">
                  {TRACKER_COLUMN_TYPE_META[col.columnType].label}
                  {col.options.length > 0 ? ` • ${col.options.length} options` : ''}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => onMoveColumn(col.id, -1)}
                  title="Move earlier"
                  aria-label={`Move ${col.name} earlier`}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300 cursor-pointer"
                >
                  <ArrowUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={idx === columns.length - 1}
                  onClick={() => onMoveColumn(col.id, 1)}
                  title="Move later"
                  aria-label={`Move ${col.name} later`}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50/70 text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-300 cursor-pointer"
                >
                  <ArrowDown className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEditColumn(col);
                  }}
                  title={`Edit ${col.name}`}
                  aria-label={`Edit ${col.name}`}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-[#0878D1] hover:bg-[#EAF4FC] dark:border-slate-700 dark:bg-[#111B27] dark:text-[#7CC4FA] cursor-pointer"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onDeleteColumn(col);
                  }}
                  title={`Delete ${col.name}`}
                  aria-label={`Delete ${col.name}`}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-red-200 bg-red-50/60 text-red-600 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
};
