import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  isValidFourDigitPasscode,
  type PasscodeAccountRole,
  sanitizeFourDigitInput,
  secretPasscodeService,
} from '../../services/secretPasscodeService';
import { Button } from './Button';
import { Card } from './Card';

interface SecretPasscodeSectionProps {
  role: PasscodeAccountRole;
  onNotify?: (message: string) => void;
}

const REQUIRED_TAPS = 5;

/**
 * Shared Secret Passcode control for Admin & Representative accounts.
 * Initially renders only a standalone "Secret Passcode" button (not inside a card).
 * After 5 taps, reveals the Secret Passcode Settings card below the button.
 * Tap counter resets automatically when navigating away or refreshing.
 */
export const SecretPasscodeSection: React.FC<SecretPasscodeSectionProps> = ({
  role,
  onNotify,
}) => {
  const location = useLocation();
  const [tapCount, setTapCount] = useState(0);
  const [isRevealed, setIsRevealed] = useState(false);

  const [isLoadingStatus, setIsLoadingStatus] = useState(false);
  const [hasPasscode, setHasPasscode] = useState<boolean | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [currentPasscode, setCurrentPasscode] = useState('');
  const [newPasscode, setNewPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');

  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Reset tap counter & reveal state whenever the route changes
  useEffect(() => {
    setTapCount(0);
    setIsRevealed(false);
    setCurrentPasscode('');
    setNewPasscode('');
    setConfirmPasscode('');
    setFormError(null);
    setFormSuccess(null);
    setStatusError(null);
  }, [location.pathname]);

  const loadPasscodeStatus = async () => {
    setIsLoadingStatus(true);
    setStatusError(null);
    try {
      const status = await secretPasscodeService.getMyStatus(role);
      setHasPasscode(status.hasPasscode);
    } catch (err: unknown) {
      setStatusError(
        err instanceof Error ? err.message : 'Unable to check Secret Passcode status.'
      );
    } finally {
      setIsLoadingStatus(false);
    }
  };

  const handleSecretButtonTap = () => {
    if (isRevealed) return;
    const next = tapCount + 1;
    setTapCount(next);
    if (next >= REQUIRED_TAPS) {
      setIsRevealed(true);
      void loadPasscodeStatus();
    }
  };

  const resetInputs = () => {
    setCurrentPasscode('');
    setNewPasscode('');
    setConfirmPasscode('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
  };

  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!isValidFourDigitPasscode(newPasscode)) {
      setFormError('New Secret Passcode must contain exactly 4 numeric digits.');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      setFormError('New Secret Passcode and Confirm New Secret Passcode do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await secretPasscodeService.setupInitialPasscode(role, newPasscode);
      resetInputs();
      setHasPasscode(true);
      setFormSuccess('Your 4-digit Secret Passcode has been saved securely.');
      onNotify?.('Secret Passcode saved successfully.');
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to save Secret Passcode.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdatePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!isValidFourDigitPasscode(currentPasscode)) {
      setFormError('Current Secret Passcode must contain exactly 4 numeric digits.');
      return;
    }
    if (!isValidFourDigitPasscode(newPasscode)) {
      setFormError('New Secret Passcode must contain exactly 4 numeric digits.');
      return;
    }
    if (newPasscode !== confirmPasscode) {
      setFormError('New Secret Passcode and Confirm New Secret Passcode do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      await secretPasscodeService.changeOwnPasscode(role, currentPasscode, newPasscode);
      resetInputs();
      setFormSuccess('Secret Passcode updated successfully.');
      onNotify?.('Secret Passcode updated successfully.');
    } catch (err: unknown) {
      setFormError(
        err instanceof Error ? err.message : 'Failed to update Secret Passcode.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const isInitialSetup = hasPasscode === false;

  return (
    <div className="space-y-4">
      <div className="flex items-center">
        <button
          type="button"
          onClick={handleSecretButtonTap}
          className="inline-flex h-9 items-center gap-2 rounded-full border border-slate-200/90 bg-white px-4 text-xs font-semibold text-slate-700 shadow-2xs transition-colors hover:border-[#0878D1]/40 hover:text-[#0878D1] active:scale-[0.98] dark:border-slate-700 dark:bg-[#111B27] dark:text-slate-200 dark:hover:border-[#3898E8]/50 dark:hover:text-[#7CC4FA] cursor-pointer"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0878D1]" />
          <span>Secret Passcode</span>
        </button>
      </div>

      {isRevealed && (
        <Card padding="none" className="animate-page-in overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-6 dark:border-slate-800">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF4FC] text-[#0878D1] dark:bg-[#0878D1]/15 dark:text-[#7CC4FA]">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-slate-900 sm:text-base dark:text-white">
                Secret Passcode Settings
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {isInitialSetup
                  ? 'Set your 4-digit Secret Passcode for account recovery'
                  : 'Manage your 4-digit recovery Secret Passcode'}
              </p>
            </div>
          </div>

          <div className="p-4 sm:p-6">
            {isLoadingStatus ? (
              <div className="flex items-center gap-2 py-4 text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-[#0878D1]" />
                <span>Verifying passcode configuration...</span>
              </div>
            ) : statusError ? (
              <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{statusError}</span>
              </div>
            ) : (
              <form
                onSubmit={isInitialSetup ? handleInitialSetup : handleUpdatePasscode}
                noValidate
                className="space-y-4"
              >
                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {formSuccess && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{formSuccess}</span>
                  </div>
                )}

                <div
                  className={`grid grid-cols-1 gap-4 ${
                    isInitialSetup ? 'sm:grid-cols-2' : 'md:grid-cols-3'
                  }`}
                >
                  {!isInitialSetup && (
                    <div className="min-w-0">
                      <label htmlFor={`current-passcode-${role}`} className="repz-label">
                        Current Secret Passcode
                      </label>
                      <div className="relative flex items-center">
                        <input
                          id={`current-passcode-${role}`}
                          type={showCurrent ? 'text' : 'password'}
                          inputMode="numeric"
                          pattern="\d{4}"
                          maxLength={4}
                          required
                          autoComplete="off"
                          value={currentPasscode}
                          onChange={(e) => {
                            setCurrentPasscode(sanitizeFourDigitInput(e.target.value));
                            if (formError) setFormError(null);
                            if (formSuccess) setFormSuccess(null);
                          }}
                          placeholder="4 digits"
                          className="repz-input pr-10 font-mono tracking-widest"
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrent((prev) => !prev)}
                          className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          aria-label={showCurrent ? 'Hide current passcode' : 'Show current passcode'}
                        >
                          {showCurrent ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="min-w-0">
                    <label htmlFor={`new-passcode-${role}`} className="repz-label">
                      New Secret Passcode
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id={`new-passcode-${role}`}
                        type={showNew ? 'text' : 'password'}
                        inputMode="numeric"
                        pattern="\d{4}"
                        maxLength={4}
                        required
                        autoComplete="off"
                        value={newPasscode}
                        onChange={(e) => {
                          setNewPasscode(sanitizeFourDigitInput(e.target.value));
                          if (formError) setFormError(null);
                          if (formSuccess) setFormSuccess(null);
                        }}
                        placeholder="4 digits"
                        className="repz-input pr-10 font-mono tracking-widest"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNew((prev) => !prev)}
                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showNew ? 'Hide new passcode' : 'Show new passcode'}
                      >
                        {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label htmlFor={`confirm-passcode-${role}`} className="repz-label">
                      Confirm New Secret Passcode
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id={`confirm-passcode-${role}`}
                        type={showConfirm ? 'text' : 'password'}
                        inputMode="numeric"
                        pattern="\d{4}"
                        maxLength={4}
                        required
                        autoComplete="off"
                        value={confirmPasscode}
                        onChange={(e) => {
                          setConfirmPasscode(sanitizeFourDigitInput(e.target.value));
                          if (formError) setFormError(null);
                          if (formSuccess) setFormSuccess(null);
                        }}
                        placeholder="4 digits"
                        className="repz-input pr-10 font-mono tracking-widest"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((prev) => !prev)}
                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                        aria-label={showConfirm ? 'Hide confirm passcode' : 'Show confirm passcode'}
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    disabled={isSubmitting}
                    className="h-10 w-full px-5 text-xs sm:w-auto"
                  >
                    {isSubmitting
                      ? 'Saving...'
                      : isInitialSetup
                        ? 'Save Secret Passcode'
                        : 'Update Secret Passcode'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </Card>
      )}
    </div>
  );
};
