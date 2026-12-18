import AsyncStorage from '@react-native-async-storage/async-storage';

const PENDING_INVITE_STORAGE_KEY = 'findmycrew_pending_invite_code';

export interface PendingNotificationTarget {
  roomId?: string;
  notificationId?: string;
  eventType?: string;
  messageId?: string;
  screen?: 'RoomChat' | 'Notifications';
}

let inMemoryPendingInviteCode: string | null = null;
let inMemoryPendingNotificationTarget: PendingNotificationTarget | null = null;

function normalizeInvite(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

export async function setPendingInviteCode(rawCode: string | null): Promise<void> {
  const normalized = normalizeInvite(rawCode);
  inMemoryPendingInviteCode = normalized;
  try {
    if (normalized) {
      await AsyncStorage.setItem(PENDING_INVITE_STORAGE_KEY, normalized);
    } else {
      await AsyncStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    }
  } catch {
    // Best-effort persistence across login/registration
  }
}

export function getPendingInviteCodeSync(): string | null {
  return inMemoryPendingInviteCode;
}

export async function peekPendingInviteCode(): Promise<string | null> {
  if (inMemoryPendingInviteCode) {
    return inMemoryPendingInviteCode;
  }
  try {
    const stored = normalizeInvite(await AsyncStorage.getItem(PENDING_INVITE_STORAGE_KEY));
    if (stored) {
      inMemoryPendingInviteCode = stored;
    }
    return stored;
  } catch {
    return inMemoryPendingInviteCode;
  }
}

export async function consumePendingInviteCode(): Promise<string | null> {
  const code = await peekPendingInviteCode();
  await setPendingInviteCode(null);
  return code;
}

export function setPendingNotificationTarget(target: PendingNotificationTarget | null): void {
  inMemoryPendingNotificationTarget = target;
}

export function peekPendingNotificationTarget(): PendingNotificationTarget | null {
  return inMemoryPendingNotificationTarget;
}

export function consumePendingNotificationTarget(): PendingNotificationTarget | null {
  const current = inMemoryPendingNotificationTarget;
  inMemoryPendingNotificationTarget = null;
  return current;
}

export function resetDeepLinkStateForTests(): void {
  inMemoryPendingInviteCode = null;
  inMemoryPendingNotificationTarget = null;
}
