import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { assertOnlineForServerAction } from '../utils/networkGuard';

export type PasscodeAccountRole = 'admin' | 'rep';

export interface SecretPasscodeStatus {
  hasPasscode: boolean;
  lockedUntil: string | null;
}

export interface RecoveryVerifyResult {
  verified: boolean;
  resetToken?: string;
  expiresAt?: string;
  locked?: boolean;
  lockedUntil?: string;
  attemptsRemaining?: number;
  error?: string;
}

export interface PasswordResetCompleteResult {
  success: boolean;
  expired?: boolean;
  error?: string;
}

export function sanitizeFourDigitInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, 4);
}

export function isValidFourDigitPasscode(value: string): boolean {
  return /^\d{4}$/.test(value.trim());
}

function isMissingPasscodeRpcError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return (
    err.code === '42883' ||
    err.code === 'PGRST202' ||
    /could not find the function/i.test(err.message || '')
  );
}

function formatPasscodeError(
  err: { code?: string; message?: string } | null,
  fallback: string
): string {
  if (!err) return fallback;
  if (isMissingPasscodeRpcError(err)) {
    return 'Secret passcode functions are not installed in Supabase yet. Run migration 20261227000000_secret_passcode_recovery.sql in Supabase SQL Editor.';
  }
  return err.message || fallback;
}

export const secretPasscodeService = {
  async getMyStatus(role: PasscodeAccountRole): Promise<SecretPasscodeStatus> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }

    const { data, error } = await supabase.rpc('get_my_secret_passcode_status', {
      p_role: role,
    });

    if (error) {
      throw new Error(formatPasscodeError(error, 'Failed to check secret passcode status.'));
    }

    const payload = (data || {}) as { hasPasscode?: boolean; lockedUntil?: string | null };
    return {
      hasPasscode: Boolean(payload.hasPasscode),
      lockedUntil: payload.lockedUntil || null,
    };
  },

  async setupInitialPasscode(role: PasscodeAccountRole, newPasscode: string): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }
    assertOnlineForServerAction('save your secret passcode');

    if (!isValidFourDigitPasscode(newPasscode)) {
      throw new Error('Secret passcode must contain exactly 4 numeric digits.');
    }

    const rpcName =
      role === 'admin' ? 'setup_admin_secret_passcode' : 'setup_rep_secret_passcode';

    const { error } = await supabase.rpc(rpcName, {
      p_new_passcode: newPasscode.trim(),
    });

    if (error) {
      if (isMissingPasscodeRpcError(error) && role === 'rep') {
        throw new Error(
          'Representative self-setup RPC is not installed in Supabase yet. Run migration 20261227000002_rep_self_passcode_setup.sql in Supabase SQL Editor.'
        );
      }
      throw new Error(formatPasscodeError(error, 'Failed to save secret passcode.'));
    }
  },

  async setupAdminInitialPasscode(newPasscode: string): Promise<void> {
    return this.setupInitialPasscode('admin', newPasscode);
  },

  async changeOwnPasscode(
    role: PasscodeAccountRole,
    currentPasscode: string,
    newPasscode: string
  ): Promise<void> {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('Supabase client is not configured.');
    }
    assertOnlineForServerAction('update your secret passcode');

    if (!isValidFourDigitPasscode(currentPasscode)) {
      throw new Error('Current secret passcode must contain exactly 4 numeric digits.');
    }
    if (!isValidFourDigitPasscode(newPasscode)) {
      throw new Error('New secret passcode must contain exactly 4 numeric digits.');
    }

    const { data, error } = await supabase.rpc('change_own_secret_passcode', {
      p_role: role,
      p_current_passcode: currentPasscode.trim(),
      p_new_passcode: newPasscode.trim(),
    });

    if (error) {
      throw new Error(formatPasscodeError(error, 'Failed to update secret passcode.'));
    }

    const payload = (data || {}) as { success?: boolean; error?: string };
    if (!payload.success) {
      throw new Error(payload.error || 'Failed to update secret passcode.');
    }
  },

  async verifyRecoveryPasscode(
    role: PasscodeAccountRole,
    username: string,
    passcode: string
  ): Promise<RecoveryVerifyResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { verified: false, error: 'Supabase client is not configured.' };
    }
    assertOnlineForServerAction('verify your secret passcode');

    const { data, error } = await supabase.rpc('verify_recovery_secret_passcode', {
      p_role: role,
      p_username: username.trim().toLowerCase(),
      p_passcode: passcode.trim(),
    });

    if (error) {
      return {
        verified: false,
        error: formatPasscodeError(error, 'Secret passcode verification failed.'),
      };
    }

    return (data || { verified: false, error: 'Verification failed.' }) as RecoveryVerifyResult;
  },

  async completePasswordReset(
    role: PasscodeAccountRole,
    username: string,
    resetToken: string,
    newPassword: string
  ): Promise<PasswordResetCompleteResult> {
    if (!isSupabaseConfigured || !supabase) {
      return { success: false, error: 'Supabase client is not configured.' };
    }
    assertOnlineForServerAction('reset your password');

    const { data, error } = await supabase.rpc('complete_secret_passcode_password_reset', {
      p_role: role,
      p_username: username.trim().toLowerCase(),
      p_reset_token: resetToken.trim(),
      p_new_password: newPassword,
    });

    if (error) {
      return {
        success: false,
        error: formatPasscodeError(error, 'Failed to reset password.'),
      };
    }

    return (data || { success: false, error: 'Password reset failed.' }) as PasswordResetCompleteResult;
  },
};
