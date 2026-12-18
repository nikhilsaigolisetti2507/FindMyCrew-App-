import {
  NotificationPageResponse,
  NotificationPreference,
} from '../../types';
import { apiRequest } from './httpClient';

export interface UpdateNotificationPreferencePayload {
  notificationsEnabled?: boolean;
  roomMembershipAlerts?: boolean;
  locationSharingAlerts?: boolean;
  offlineSyncAlerts?: boolean;
  extendedOfflineAlerts?: boolean;
}

export interface RegisterPushTokenPayload {
  pushToken: string;
  platform: string;
  provider?: string;
  deviceId?: string;
  deviceName?: string;
}

export interface RoomChatMuteResponse {
  muted: boolean;
}

export const notificationApiService = {
  async listNotifications(page = 0, size = 30): Promise<NotificationPageResponse> {
    return apiRequest<NotificationPageResponse>(
      `/notifications?page=${encodeURIComponent(String(page))}&size=${encodeURIComponent(String(size))}`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
  },

  async markRead(notificationId: string): Promise<void> {
    await apiRequest(`/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'POST',
      authenticated: true,
    });
  },

  async markAllRead(): Promise<void> {
    await apiRequest('/notifications/read-all', {
      method: 'POST',
      authenticated: true,
    });
  },

  async getPreferences(): Promise<NotificationPreference> {
    return apiRequest<NotificationPreference>('/notifications/preferences', {
      method: 'GET',
      authenticated: true,
    });
  },

  async updatePreferences(
    payload: UpdateNotificationPreferencePayload
  ): Promise<NotificationPreference> {
    return apiRequest<NotificationPreference>('/notifications/preferences', {
      method: 'PUT',
      authenticated: true,
      body: payload,
    });
  },

  async registerPushToken(payload: RegisterPushTokenPayload): Promise<void> {
    await apiRequest('/push-tokens', {
      method: 'POST',
      authenticated: true,
      body: payload,
    });
  },

  async deletePushToken(pushToken?: string): Promise<void> {
    const query = pushToken ? `?pushToken=${encodeURIComponent(pushToken)}` : '';
    await apiRequest(`/push-tokens${query}`, {
      method: 'DELETE',
      authenticated: true,
    });
  },

  async getRoomChatMute(roomId: string): Promise<boolean> {
    const res = await apiRequest<RoomChatMuteResponse>(
      `/rooms/${encodeURIComponent(roomId)}/notifications/mute`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
    return Boolean(res?.muted);
  },

  async updateRoomChatMute(roomId: string, muted: boolean): Promise<boolean> {
    const res = await apiRequest<RoomChatMuteResponse>(
      `/rooms/${encodeURIComponent(roomId)}/notifications/mute`,
      {
        method: 'PUT',
        authenticated: true,
        body: { muted },
      }
    );
    return Boolean(res?.muted);
  },
};
