/**
 * Frontend form validation helpers (Phase 1 client-side checks).
 */

export interface ValidationResult {
  isValid: boolean;
  error?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,24}$/;
const INVITE_CODE_REGEX = /^[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export function validateEmail(email: string): ValidationResult {
  const trimmed = email.trim();
  if (!trimmed) {
    return { isValid: false, error: 'Email address is required.' };
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return { isValid: false, error: 'Email address is invalid.' };
  }
  return { isValid: true };
}

export function validatePassword(password: string): ValidationResult {
  if (!password) {
    return { isValid: false, error: 'Password is required.' };
  }
  if (password.length < 6) {
    return {
      isValid: false,
      error: 'Password must be at least 6 characters long.',
    };
  }
  return { isValid: true };
}

export function validateConfirmPassword(
  password: string,
  confirmPassword: string
): ValidationResult {
  if (!confirmPassword) {
    return { isValid: false, error: 'Please confirm your password.' };
  }
  if (password !== confirmPassword) {
    return { isValid: false, error: 'Passwords do not match.' };
  }
  return { isValid: true };
}

export function validateFullName(fullName: string): ValidationResult {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return { isValid: false, error: 'Full name is required.' };
  }
  if (trimmed.length < 2) {
    return { isValid: false, error: 'Full name must be at least 2 characters.' };
  }
  return { isValid: true };
}

export function validateUsername(username: string): ValidationResult {
  const trimmed = username.trim();
  if (!trimmed) {
    return { isValid: false, error: 'Username is required.' };
  }
  if (!USERNAME_REGEX.test(trimmed)) {
    return {
      isValid: false,
      error: 'Use 3–24 letters, numbers, dots, hyphens, or underscores.',
    };
  }
  return { isValid: true };
}

export function validateRoomName(roomName: string): ValidationResult {
  const trimmed = roomName.trim();
  if (!trimmed) {
    return { isValid: false, error: 'Room name is required.' };
  }
  if (trimmed.length < 3) {
    return { isValid: false, error: 'Room name must be at least 3 characters.' };
  }
  if (trimmed.length > 40) {
    return { isValid: false, error: 'Room name must be 40 characters or less.' };
  }
  return { isValid: true };
}

export function extractInviteCodeFromQrPayload(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      const candidate =
        parsed.invitationCode ?? parsed.inviteCode ?? parsed.code;
      if (typeof candidate === 'string' && candidate.trim()) {
        return normalizeInviteCode(candidate);
      }
    } catch {
      // Ignore malformed JSON and inspect URI/string patterns below
    }
  }
  const queryMatch = trimmed.match(
    /[?&](?:code|inviteCode|invitationCode)=([A-Za-z0-9-]+)/i
  );
  if (queryMatch?.[1]) {
    return normalizeInviteCode(queryMatch[1]);
  }
  const pathMatch = trimmed.match(/(?:\/join\/|:\/\/join\/)([A-Za-z0-9-]+)/i);
  if (pathMatch?.[1]) {
    return normalizeInviteCode(pathMatch[1]);
  }
  return normalizeInviteCode(trimmed);
}

export function normalizeInviteCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (cleaned.length > 4) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return cleaned;
}

export function validateInviteCode(code: string): ValidationResult {
  const normalized = normalizeInviteCode(code);
  if (!normalized) {
    return { isValid: false, error: 'Invitation code is required.' };
  }
  if (!INVITE_CODE_REGEX.test(normalized)) {
    return {
      isValid: false,
      error: 'Enter an 8-character code like CREW-7492.',
    };
  }
  return { isValid: true };
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
