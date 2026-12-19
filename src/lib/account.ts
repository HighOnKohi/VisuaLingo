/**
 * Pure validation & formatting helpers for personal account management.
 * Keeps zero app/React imports so it can run under plain Node (`--experimental-strip-types`).
 */

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too short' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  hint: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateDisplayName(raw: string): ValidationResult<string> {
  const value = raw.trim();
  if (!value) {
    return { ok: false, error: 'Display name cannot be empty.' };
  }
  if (value.length > 60) {
    return { ok: false, error: 'Display name must be 60 characters or fewer.' };
  }
  return { ok: true, value };
}

export function validateEmailChange(
  currentEmail: string | null | undefined,
  rawNext: string,
): ValidationResult<string> {
  const next = rawNext.trim().toLowerCase();
  if (!next) {
    return { ok: false, error: 'Enter your new email address.' };
  }
  if (!EMAIL_RE.test(next)) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (currentEmail && next === currentEmail.trim().toLowerCase()) {
    return { ok: false, error: 'New email must be different from your current email.' };
  }
  return { ok: true, value: next };
}

export function validatePasswordChange(input: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  requireCurrent?: boolean;
}): { ok: true } | { ok: false; error: string } {
  const requireCurrent = input.requireCurrent !== false;
  if (requireCurrent && !input.currentPassword) {
    return { ok: false, error: 'Enter your current password.' };
  }
  if (input.newPassword.length < 6) {
    return { ok: false, error: 'New password must be at least 6 characters.' };
  }
  if (input.newPassword.length > 128) {
    return { ok: false, error: 'New password must be 128 characters or fewer.' };
  }
  if (requireCurrent && input.newPassword === input.currentPassword) {
    return { ok: false, error: 'New password must be different from your current password.' };
  }
  if (input.newPassword !== input.confirmPassword) {
    return { ok: false, error: 'New passwords do not match.' };
  }
  return { ok: true };
}

export function evaluatePasswordStrength(password: string): PasswordStrength {
  if (password.length < 6) {
    return {
      score: 0,
      label: 'Too short',
      hint: 'Use at least 6 characters.',
    };
  }

  let points = 0;
  if (password.length >= 8) points += 1;
  if (password.length >= 12) points += 1;
  const hasLower = /[a-z]/.test(password);
  const hasUpper = /[A-Z]/.test(password);
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^A-Za-z0-9]/.test(password);

  if (hasLower && hasUpper) points += 1;
  if (hasDigit) points += 1;
  if (hasSymbol) points += 1;

  const score = Math.max(1, Math.min(4, Math.ceil((points / 5) * 4))) as 1 | 2 | 3 | 4;

  if (score === 1) {
    return {
      score,
      label: 'Weak',
      hint: 'Try 8+ characters with numbers or uppercase letters.',
    };
  }
  if (score === 2) {
    return {
      score,
      label: 'Fair',
      hint: 'Add uppercase letters, a number, or a symbol to strengthen.',
    };
  }
  if (score === 3) {
    return {
      score,
      label: 'Good',
      hint: 'Solid password. Longer passphrases add extra safety.',
    };
  }
  return {
    score,
    label: 'Strong',
    hint: 'Strong password.',
  };
}

export function formatAccountDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string') return msg;
  }
  return String(err ?? '');
}

export function isReauthRequiredError(err: unknown): boolean {
  const msg = getErrorMessage(err).toLowerCase();
  return msg.includes('reauth') || msg.includes('nonce');
}

export function isInvalidCredentialsError(err: unknown): boolean {
  const msg = getErrorMessage(err).toLowerCase();
  return (
    msg.includes('invalid login credentials') ||
    msg.includes('invalid credentials') ||
    msg.includes('wrong password')
  );
}
