import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { notificationApiService } from '../api/notificationApi';
import { PendingNotificationTarget } from '../app/deepLinkState';
import { NotificationItem } from '../../types';

export interface PushRegistrationOutcome {
  registered: boolean;
  reason?:
    | 'WEB_UNSUPPORTED'
    | 'PERMISSION_DENIED'
    | 'PROVIDER_NOT_CONFIGURED'
    | 'REGISTERED';
}

export const ALERT_NOTIFICATION_CHANNEL_ID = 'findmycrew-alerts';
const PUSH_DEVICE_ID_STORAGE_KEY = '@findmycrew/push_device_id';

let cachedPushToken: string | null = null;
let cachedDeviceId: string | null = null;
let handlerConfigured = false;
let androidChannelReady = false;
let activeChatRoomIdForSuppression: string | null = null;
const notifiedEventKeys = new Set<string>();
const notifiedMessageIds = new Set<string>();
const handledTapResponseKeys = new Set<string>();

function trackBoundedSet(target: Set<string>, value: string | null | undefined, max = 300): void {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) return;
  target.add(clean);
  if (target.size > max) {
    const oldest = target.values().next().value;
    if (oldest) target.delete(oldest);
  }
}

export function setActiveChatRoomId(roomId: string | null): void {
  activeChatRoomIdForSuppression = roomId;
}

export function getActiveChatRoomId(): string | null {
  return activeChatRoomIdForSuppression;
}

export function markMessageNotified(messageId: string | null | undefined): void {
  trackBoundedSet(notifiedMessageIds, messageId);
}

export function hasMessageBeenNotified(messageId: string | null | undefined): boolean {
  const clean = typeof messageId === 'string' ? messageId.trim() : '';
  return Boolean(clean && notifiedMessageIds.has(clean));
}

export function extractNotificationTargetFromData(
  rawData: unknown
): PendingNotificationTarget | null {
  if (!rawData || typeof rawData !== 'object') {
    return null;
  }
  const record = rawData as Record<string, unknown>;
  const roomId = typeof record.roomId === 'string' ? record.roomId.trim() : '';
  const notificationId =
    typeof record.notificationId === 'string' ? record.notificationId.trim() : '';
  const eventType = typeof record.eventType === 'string' ? record.eventType.trim() : '';
  const messageId = typeof record.messageId === 'string' ? record.messageId.trim() : '';
  const rawScreen = typeof record.screen === 'string' ? record.screen.trim() : '';

  if (!roomId && !notificationId && !eventType && !rawScreen) {
    return null;
  }

  return {
    ...(roomId ? { roomId } : {}),
    ...(notificationId ? { notificationId } : {}),
    ...(eventType ? { eventType } : {}),
    ...(messageId ? { messageId } : {}),
    screen: roomId ? 'RoomChat' : 'Notifications',
  };
}

function shouldSuppressForegroundNotification(notification: Notifications.Notification): boolean {
  const rawData = notification?.request?.content?.data as Record<string, unknown> | undefined;
  const target = extractNotificationTargetFromData(rawData);
  if (!target) {
    return false;
  }

  const isChatEvent =
    !target.eventType ||
    target.eventType === 'CHAT_MESSAGE' ||
    target.eventType === 'CHAT_IMAGE';

  if (
    target.roomId &&
    activeChatRoomIdForSuppression &&
    target.roomId === activeChatRoomIdForSuppression &&
    isChatEvent
  ) {
    return true;
  }

  if (target.messageId && notifiedMessageIds.has(target.messageId)) {
    return true;
  }
  if (target.notificationId && notifiedEventKeys.has(target.notificationId)) {
    return true;
  }

  return false;
}

async function getOrCreatePushDeviceId(): Promise<string> {
  if (cachedDeviceId) {
    return cachedDeviceId;
  }
  try {
    const existing = await AsyncStorage.getItem(PUSH_DEVICE_ID_STORAGE_KEY);
    if (existing && existing.trim()) {
      cachedDeviceId = existing.trim();
      return cachedDeviceId;
    }
  } catch {
    // Fallback to in-memory generated ID if storage is unavailable
  }
  const generated = `${Platform.OS}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  cachedDeviceId = generated;
  try {
    await AsyncStorage.setItem(PUSH_DEVICE_ID_STORAGE_KEY, generated);
  } catch {
    // Ignore storage write failure in ephemeral test environments
  }
  return generated;
}

export async function ensureNotificationChannelAndHandler(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  if (!handlerConfigured && typeof Notifications?.setNotificationHandler === 'function') {
    handlerConfigured = true;
    try {
      Notifications.setNotificationHandler({
        handleNotification: async (notification) => {
          const data = notification?.request?.content?.data as
            | Record<string, unknown>
            | undefined;
          const target = extractNotificationTargetFromData(data);
          const suppress = shouldSuppressForegroundNotification(notification);
          if (target?.messageId) {
            trackBoundedSet(notifiedMessageIds, target.messageId);
          }
          if (target?.notificationId) {
            trackBoundedSet(notifiedEventKeys, target.notificationId);
          }
          return {
            shouldShowAlert: !suppress,
            shouldPlaySound: !suppress,
            shouldSetBadge: true,
            shouldShowBanner: !suppress,
            shouldShowList: !suppress,
          };
        },
      });
    } catch {
      // Ignore handler registration error in unsupported environments
    }
  }

  if (
    Platform.OS === 'android' &&
    !androidChannelReady &&
    typeof Notifications?.setNotificationChannelAsync === 'function'
  ) {
    try {
      await Notifications.setNotificationChannelAsync(ALERT_NOTIFICATION_CHANNEL_ID, {
        name: 'FindMyCrew Crew & Chat Alerts',
        importance: Notifications.AndroidImportance?.HIGH ?? 4,
        sound: 'default',
        vibrationPattern: [0, 200, 150, 200],
        enableVibrate: true,
        showBadge: true,
      });
      androidChannelReady = true;
    } catch {
      // Ignore Android channel errors in test runners / web shims
    }
  }
}

export async function requestSmartNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    await ensureNotificationChannelAndHandler();
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return Boolean(requested.granted);
  } catch {
    return false;
  }
}

async function uploadDevicePushToken(
  rawToken: string,
  provider: 'EXPO_PUSH' | 'FCM' | 'APNS',
  force = false
): Promise<boolean> {
  const trimmed = rawToken.trim();
  if (!trimmed) {
    return false;
  }
  if (!force && cachedPushToken === trimmed) {
    return true;
  }
  const deviceId = await getOrCreatePushDeviceId();
  await notificationApiService.registerPushToken({
    platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
    pushToken: trimmed,
    provider,
    deviceId,
    deviceName: typeof Constants?.deviceName === 'string' ? Constants.deviceName : undefined,
  });
  cachedPushToken = trimmed;
  return true;
}

export async function registerDevicePushTokenIfPermitted(options?: {
  promptIfNeeded?: boolean;
}): Promise<PushRegistrationOutcome> {
  if (Platform.OS === 'web') {
    return { registered: false, reason: 'WEB_UNSUPPORTED' };
  }

  try {
    await ensureNotificationChannelAndHandler();
    const existing = await Notifications.getPermissionsAsync();
    let granted = Boolean(existing.granted);
    if (!granted && options?.promptIfNeeded) {
      granted = await requestSmartNotificationPermission();
    }
    if (!granted) {
      return { registered: false, reason: 'PERMISSION_DENIED' };
    }

    let rawToken = '';
    let provider: 'EXPO_PUSH' | 'FCM' | 'APNS' = Platform.OS === 'ios' ? 'APNS' : 'FCM';

    const easProjectId =
      (Constants?.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas
        ?.projectId ??
      (Constants as { easConfig?: { projectId?: string } } | undefined)?.easConfig?.projectId;

    if (easProjectId && typeof Notifications?.getExpoPushTokenAsync === 'function') {
      try {
        const expoToken = await Notifications.getExpoPushTokenAsync({ projectId: easProjectId });
        if (typeof expoToken?.data === 'string' && expoToken.data.trim()) {
          rawToken = expoToken.data.trim();
          provider = 'EXPO_PUSH';
        }
      } catch {
        // Fallback to native device push token below when EAS project token is unavailable
      }
    }

    if (!rawToken) {
      const tokenResult = await Notifications.getDevicePushTokenAsync();
      rawToken =
        tokenResult && typeof tokenResult.data === 'string'
          ? tokenResult.data.trim()
          : '';
    }
    if (!rawToken) {
      return { registered: false, reason: 'PROVIDER_NOT_CONFIGURED' };
    }

    await uploadDevicePushToken(rawToken, provider, false);
    return { registered: true, reason: 'REGISTERED' };
  } catch {
    // Missing Firebase google-services.json / APNs entitlements fails gracefully
    return { registered: false, reason: 'PROVIDER_NOT_CONFIGURED' };
  }
}

export function subscribePushTokenRefresh(): () => void {
  if (Platform.OS === 'web' || typeof Notifications?.addPushTokenListener !== 'function') {
    return () => undefined;
  }
  const subscription = Notifications.addPushTokenListener((tokenEvent) => {
    const nextToken =
      typeof tokenEvent?.data === 'string' ? tokenEvent.data.trim() : '';
    if (!nextToken) return;
    const provider: 'EXPO_PUSH' | 'FCM' | 'APNS' =
      nextToken.startsWith('ExponentPushToken[') || nextToken.startsWith('ExpoPushToken[')
        ? 'EXPO_PUSH'
        : Platform.OS === 'ios'
        ? 'APNS'
        : 'FCM';
    void uploadDevicePushToken(nextToken, provider, true).catch(() => undefined);
  });
  return () => {
    subscription?.remove?.();
  };
}

export function subscribeNotificationTaps(
  onTarget: (target: PendingNotificationTarget) => void
): () => void {
  if (Platform.OS === 'web') {
    return () => undefined;
  }

  let active = true;
  const handleResponse = (response: Notifications.NotificationResponse | null | undefined) => {
    if (!active || !response?.notification) return;
    const reqId = response.notification.request?.identifier;
    const actionId = response.actionIdentifier || 'default';
    const dedupTapKey = `${reqId || 'anon'}:${actionId}`;
    if (handledTapResponseKeys.has(dedupTapKey)) {
      return;
    }
    const data = response.notification.request?.content?.data;
    const target = extractNotificationTargetFromData(data);
    if (!target) return;
    trackBoundedSet(handledTapResponseKeys, dedupTapKey, 100);
    onTarget(target);
  };

  if (typeof Notifications?.getLastNotificationResponseAsync === 'function') {
    Notifications.getLastNotificationResponseAsync()
      .then((initialResponse) => {
        handleResponse(initialResponse);
      })
      .catch(() => undefined);
  }

  const sub =
    typeof Notifications?.addNotificationResponseReceivedListener === 'function'
      ? Notifications.addNotificationResponseReceivedListener((response) => {
          handleResponse(response);
        })
      : null;

  return () => {
    active = false;
    sub?.remove?.();
  };
}

export async function unregisterDevicePushToken(): Promise<void> {
  const token = cachedPushToken;
  cachedPushToken = null;
  if (!token) {
    return;
  }
  await notificationApiService.deletePushToken(token).catch(() => undefined);
}

/**
 * Displays a privacy-safe local banner for unread smart notifications while preventing duplicates.
 * Never includes latitude or longitude values in the notification body.
 */
export async function presentPrivacySafeLocalNotification(
  item: Pick<NotificationItem, 'id' | 'title' | 'message'> & {
    relatedRoomId?: string | null;
    eventType?: string;
    relatedMessageId?: string | null;
  }
): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }
  if (notifiedEventKeys.has(item.id)) {
    return;
  }
  if (item.relatedMessageId && notifiedMessageIds.has(item.relatedMessageId)) {
    return;
  }
  trackBoundedSet(notifiedEventKeys, item.id);
  if (item.relatedMessageId) {
    trackBoundedSet(notifiedMessageIds, item.relatedMessageId);
  }

  try {
    await ensureNotificationChannelAndHandler();
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: item.title,
        body: item.message,
        sound: 'default',
        data: {
          notificationId: item.id,
          roomId: item.relatedRoomId ?? undefined,
          eventType: item.eventType ?? undefined,
          messageId: item.relatedMessageId ?? undefined,
          screen: item.relatedRoomId ? 'RoomChat' : 'Notifications',
        },
        ...(Platform.OS === 'android'
          ? { channelId: ALERT_NOTIFICATION_CHANNEL_ID }
          : {}),
      },
      trigger: null,
    });
  } catch {
    // Ignore local notification scheduling errors in headless / simulator environments
  }
}

export const smartNotificationService = {
  requestPermission: requestSmartNotificationPermission,
  registerDevicePushTokenIfPermitted,
  unregisterDevicePushToken,
  subscribePushTokenRefresh,
  subscribeNotificationTaps,
  presentPrivacySafeLocalNotification,
  extractNotificationTargetFromData,
  markMessageNotified,
  hasMessageBeenNotified,
  setActiveChatRoomId,
  getActiveChatRoomId,
};
