const COMMON_WEAK_PASSWORDS = new Set([
  '123456',
  '1234567',
  '12345678',
  '123456789',
  'password',
  'password1',
  'qwerty',
  'qwerty123',
  'abc123',
  'repz123',
  'admin123',
]);

/**
 * Validates password complexity, length bounds (6-72 chars for bcrypt),
 * and confirmation match across Representative, Admin, and Recovery forms.
 */
export function validateStrongPassword(
  newPassword: string,
  confirmNewPassword: string,
  disallowedIdentifiers: Array<string | undefined | null> = []
): string | null {
  if (!newPassword) {
    return 'New password is required.';
  }
  if (!newPassword.trim()) {
    return 'New password cannot be blank or spaces only.';
  }
  if (newPassword.length < 6) {
    return 'New password must be at least 6 characters long.';
  }
  if (newPassword.length > 72) {
    return 'New password must be 72 characters or fewer.';
  }
  if (/^(.)\1+$/.test(newPassword)) {
    return 'Please choose a stronger password without repeating a single character.';
  }

  const normalized = newPassword.trim().toLowerCase();
  if (COMMON_WEAK_PASSWORDS.has(normalized)) {
    return 'This password is too common. Please choose a more secure password.';
  }

  for (const id of disallowedIdentifiers) {
    const cleanId = (id || '').trim().toLowerCase();
    if (cleanId && normalized === cleanId) {
      return 'New password cannot be the same as your username or email.';
    }
  }

  if (!confirmNewPassword) {
    return 'Please confirm your new password.';
  }
  if (newPassword !== confirmNewPassword) {
    return 'New Password and Confirm New Password do not match.';
  }

  return null;
}
