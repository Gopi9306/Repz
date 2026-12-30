import React, { useEffect, useState } from 'react';
import { AlertCircle, Loader2, Save } from 'lucide-react';
import type { TrackerActivity } from '../../types';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

interface TrackerActivityModalProps {
  open: boolean;
  onClose: () => void;
  editingActivity: TrackerActivity | null;
  onSave: (payload: { name: string; description: string }) => Promise<void>;
}

export const TrackerActivityModal: React.FC<TrackerActivityModalProps> = ({
  open,
  onClose,
  editingActivity,
  onSave,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(editingActivity?.name || '');
    setDescription(editingActivity?.description || '');
    setError(null);
    setSaving(false);
  }, [open, editingActivity]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Please enter an activity name.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({ name: cleanName, description: description.trim() });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save activity.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={saving ? () => undefined : onClose}
      title={editingActivity ? 'Edit Activity' : 'Create Tracking Activity'}
      subtitle={
        editingActivity
          ? 'Update this activity name or notes without affecting columns or student entries.'
          : 'Create an independent tracking worksheet with your own custom columns.'
      }
      maxWidthClass="max-w-md"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="tracker-activity-form"
            variant="primary"
            size="sm"
            disabled={saving}
            leftIcon={
              saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />
            }
          >
            {saving ? 'Saving...' : editingActivity ? 'Update Activity' : 'Create Activity'}
          </Button>
        </div>
      }
    >
      <form id="tracker-activity-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/60 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="tracker-activity-name" className="repz-label">
            Activity Name *
          </label>
          <input
            id="tracker-activity-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Assignment 1, Department Collection, Record Submission"
            maxLength={80}
            className="repz-input"
            autoFocus
            required
          />
        </div>

        <div>
          <label htmlFor="tracker-activity-desc" className="repz-label">
            Description (Optional)
          </label>
          <textarea
            id="tracker-activity-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note about deadline, purpose, or instructions"
            rows={2}
            maxLength={240}
            className="repz-textarea"
          />
        </div>
      </form>
    </Modal>
  );
};
