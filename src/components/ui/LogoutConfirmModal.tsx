import React, { useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from './Button';
import { Modal } from './Modal';

interface LogoutConfirmModalProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

/**
 * Shared confirmation dialog shown before manually logging out an Admin or
 * Representative account. Preserves the active session if cancelled.
 */
export const LogoutConfirmModal: React.FC<LogoutConfirmModalProps> = ({
  open,
  onCancel,
  onConfirm,
}) => {
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const handleConfirm = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await onConfirm();
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isLoggingOut) onCancel();
      }}
      title="Confirm Logout"
      maxWidthClass="max-w-sm"
      centeredOnMobile
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Are you sure you want to log out?
        </p>

        <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 sm:flex sm:flex-row sm:justify-end dark:border-slate-800">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={onCancel}
            disabled={isLoggingOut}
            className="h-10 w-full px-3 text-xs whitespace-nowrap sm:w-auto sm:px-4"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="danger"
            size="md"
            onClick={handleConfirm}
            disabled={isLoggingOut}
            leftIcon={<LogOut className="h-3.5 w-3.5" />}
            className="h-10 w-full px-3 text-xs whitespace-nowrap sm:w-auto sm:px-4"
          >
            {isLoggingOut ? 'Logging out...' : 'Logout'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
