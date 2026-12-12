import { Platform } from 'react-native';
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

let cachedPushToken: string | null = null;
const notifiedEventKeys = new Set<string>();

export async function requestSmartNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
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
    const existing = await Notifications.getPermissionsAsync();
    let granted = Boolean(existing.granted);
    if (!granted && options?.promptIfNeeded) {
      granted = await requestSmartNotificationPermission();
    }
    if (!granted) {
      return { registered: false, reason: 'PERMISSION_DENIED' };
    }

    const tokenResult = await Notifications.getDevicePushTokenAsync();
    const rawToken =
      tokenResult && typeof tokenResult.data === 'string'
        ? tokenResult.data.trim()
        : '';
    if (!rawToken) {
      return { registered: false, reason: 'PROVIDER_NOT_CONFIGURED' };
    }

    if (cachedPushToken !== rawToken) {
      await notificationApiService.registerPushToken({
        platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID',
        pushToken: rawToken,
        provider: Platform.OS === 'ios' ? 'APNS' : 'FCM',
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
  item: Pick<NotificationItem, 'id' | 'title' | 'message'>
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
    const perm = await Notifications.getPermissionsAsync();
    if (!perm.granted) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: item.title,
        body: item.message,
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
};
