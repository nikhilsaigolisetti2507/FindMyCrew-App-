import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { notificationApiService } from '../api/notificationApi';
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

let cachedPushToken: string | null = null;
let handlerConfigured = false;
let androidChannelReady = false;
let activeChatRoomIdForSuppression: string | null = null;
const notifiedEventKeys = new Set<string>();

export function setActiveChatRoomId(roomId: string | null): void {
  activeChatRoomIdForSuppression = roomId;
}

export function getActiveChatRoomId(): string | null {
  return activeChatRoomIdForSuppression;
}

export async function ensureNotificationChannelAndHandler(): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  if (!handlerConfigured && typeof Notifications?.setNotificationHandler === 'function') {
    handlerConfigured = true;
    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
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

    if (cachedPushToken !== rawToken) {
      await notificationApiService.registerPushToken({
        platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
        pushToken: rawToken,
        provider,
      });
      cachedPushToken = rawToken;
    }
    return { registered: true, reason: 'REGISTERED' };
  } catch {
    // Missing Firebase google-services.json / APNs entitlements fails gracefully
    return { registered: false, reason: 'PROVIDER_NOT_CONFIGURED' };
  }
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
  }
): Promise<void> {
  if (Platform.OS === 'web' || notifiedEventKeys.has(item.id)) {
    return;
  }
  notifiedEventKeys.add(item.id);
  if (notifiedEventKeys.size > 200) {
    const first = notifiedEventKeys.values().next().value;
    if (first) notifiedEventKeys.delete(first);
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
          roomId: item.relatedRoomId ?? undefined,
          eventType: item.eventType ?? undefined,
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
  presentPrivacySafeLocalNotification,
  setActiveChatRoomId,
  getActiveChatRoomId,
};
