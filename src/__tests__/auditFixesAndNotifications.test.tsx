import React from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { ThemeProvider, ToastProvider } from '../context';
import { NotificationsScreen } from '../screens/Notifications/NotificationsScreen';
import {
  ALERT_NOTIFICATION_CHANNEL_ID,
  presentPrivacySafeLocalNotification,
  setActiveChatRoomId,
  smartNotificationService,
} from '../services/notifications/smartNotificationService';
import { LocationWebSocketClient } from '../services/websocket/locationWebSocketClient';
import { requestGallerySavePermission } from '../services/media/chatImageDownload';
import { NotificationItem } from '../types';

const mockMarkNotificationRead = jest.fn(async () => undefined);
const mockRefreshNotifications = jest.fn(async () => undefined);
const mockMarkAllNotificationsRead = jest.fn();

let mockNotifItems: NotificationItem[] = [];

jest.mock('../hooks', () => {
  const actual = jest.requireActual('../hooks');
  return {
    ...actual,
    useCrew: () => ({
      notifications: mockNotifItems,
      unreadNotificationCount: mockNotifItems.filter((n) => !n.isRead).length,
      invitations: [],
      isLoadingNotifications: false,
      notificationsError: null,
      refreshNotifications: mockRefreshNotifications,
      markNotificationRead: mockMarkNotificationRead,
      markAllNotificationsRead: mockMarkAllNotificationsRead,
      respondToInvitation: jest.fn(async () => null),
      approveJoinRequest: jest.fn(async () => undefined),
      declineJoinRequest: jest.fn(async () => undefined),
      isBusy: false,
    }),
  };
});

function createFakeJwt(sub: string, sid = 'sid-notif-1') {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub, sid, exp: Math.floor(Date.now() / 1000) + 3600 })
  ).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('Audit fixes & real-time chat/photo/invitation notifications', () => {
  const originalOs = Platform.OS;
  const originalVersion = Platform.Version;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOs });
    Object.defineProperty(Platform, 'Version', { configurable: true, value: originalVersion });
    setActiveChatRoomId(null);
    jest.clearAllMocks();
  });

  it('configures notification channel and dispatches privacy-safe local alerts for text, photo, and invite without duplicating IDs', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });

    await presentPrivacySafeLocalNotification({
      id: 'notif-chat-msg-1',
      title: 'Roadtrip Crew',
      message: 'Sam: Meet us near the cafe!',
      relatedRoomId: 'room-1',
      eventType: 'CHAT_MESSAGE',
    });

    await presentPrivacySafeLocalNotification({
      id: 'notif-chat-msg-1',
      title: 'Roadtrip Crew',
      message: 'Duplicate should be ignored',
      relatedRoomId: 'room-1',
      eventType: 'CHAT_MESSAGE',
    });

    await presentPrivacySafeLocalNotification({
      id: 'notif-chat-img-1',
      title: 'Roadtrip Crew • Photo',
      message: 'Sam sent a photo: Sunset overlook',
      relatedRoomId: 'room-1',
      eventType: 'CHAT_IMAGE',
    });

    expect(Notifications.setNotificationHandler).toHaveBeenCalledTimes(1);
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      ALERT_NOTIFICATION_CHANNEL_ID,
      expect.objectContaining({
        name: expect.any(String),
        sound: 'default',
      })
    );
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(2);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.objectContaining({
          channelId: ALERT_NOTIFICATION_CHANNEL_ID,
          sound: 'default',
        }),
      })
    );
  });

  it('tracks active chat room ID cleanly for in-chat alert suppression', () => {
    expect(smartNotificationService.getActiveChatRoomId()).toBeNull();
    smartNotificationService.setActiveChatRoomId('room-active-99');
    expect(smartNotificationService.getActiveChatRoomId()).toBe('room-active-99');
    smartNotificationService.setActiveChatRoomId(null);
    expect(smartNotificationService.getActiveChatRoomId()).toBeNull();
  });

  it('subscribes to /topic/users/{userId}/notifications on LocationWebSocketClient and delivers incoming alerts', async () => {
    const callbacks: Record<string, (msg: { body: string }) => void> = {};
    let configRef: { onConnect?: (frame?: any) => void } | null = null;
    const clientMock = {
      connected: true,
      activate: jest.fn(() => {
        configRef?.onConnect?.();
      }),
      deactivate: jest.fn(async () => undefined),
      subscribe: jest.fn((dest: string, cb: (msg: { body: string }) => void) => {
        callbacks[dest] = cb;
        return { unsubscribe: jest.fn() };
      }),
      publish: jest.fn(),
    };

    const wsClient = new LocationWebSocketClient({
      getBrokerUrl: () => 'ws://localhost:8080/ws',
      getAuthToken: async () => createFakeJwt('user-receiver-1'),
      refreshAuthToken: async () => createFakeJwt('user-receiver-1'),
      createClient: (cfg) => {
        configRef = cfg ?? null;
        return clientMock as any;
      },
    });

    const received: NotificationItem[] = [];
    const unsub = wsClient.subscribeUserNotifications((item) => {
      received.push(item);
    });

    await wsClient.connect();
    expect(callbacks['/topic/users/user-receiver-1/notifications']).toBeDefined();

    callbacks['/topic/users/user-receiver-1/notifications']({
      body: JSON.stringify({
        id: 'ws-notif-photo-1',
        title: 'Trail Crew • Photo',
        message: 'Maya sent a photo in Trail Crew.',
        timestamp: '2026-12-16T12:00:00Z',
        isRead: false,
        type: 'CHAT',
        eventType: 'CHAT_IMAGE',
        relatedRoomId: 'room-trail',
      }),
    });

    expect(received).toHaveLength(1);
    expect(received[0].eventType).toBe('CHAT_IMAGE');
    expect(received[0].relatedRoomId).toBe('room-trail');

    unsub();
    await wsClient.disconnect(true);
  });

  it('navigates from NotificationsScreen to RoomChat for CHAT notifications and RoomDetails for ROOM_INVITATION', async () => {
    mockNotifItems = [
      {
        id: 'n-photo-1',
        title: 'Summit Crew • Photo',
        message: 'Maya sent a photo in Summit Crew.',
        timestamp: '2026-12-16T12:00:00Z',
        isRead: false,
        type: 'CHAT',
        eventType: 'CHAT_IMAGE',
        relatedRoomId: 'room-summit',
      },
      {
        id: 'n-invite-1',
        title: 'Room Invitation',
        message: 'Alex invited you to join Weekend Trip.',
        timestamp: '2026-12-16T11:55:00Z',
        isRead: false,
        type: 'INVITE',
        eventType: 'ROOM_INVITATION',
        relatedRoomId: 'room-weekend',
      },
    ];

    const navigateMock = jest.fn();
    const screen = await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, left: 0, right: 0, bottom: 0 },
        }}
      >
        <ThemeProvider>
          <ToastProvider>
            <NotificationsScreen
              navigation={{ navigate: navigateMock, goBack: jest.fn() } as any}
              route={{ key: 'Notifications', name: 'Notifications' }}
            />
          </ToastProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Summit Crew • Photo')).toBeTruthy();
      expect(screen.getByText('Room Invitation')).toBeTruthy();
    });

    await fireEvent.press(screen.getByText('Summit Crew • Photo'));
    expect(mockMarkNotificationRead).toHaveBeenCalledWith('n-photo-1');
    expect(navigateMock).toHaveBeenCalledWith('RoomChat', { roomId: 'room-summit' });

    await fireEvent.press(screen.getByText('Room Invitation'));
    expect(mockMarkNotificationRead).toHaveBeenCalledWith('n-invite-1');
    expect(navigateMock).toHaveBeenCalledWith('RoomDetails', { roomId: 'room-weekend' });
  });

  it('does not block gallery MediaStore save on READ_EXTERNAL_STORAGE for Android API 29-32', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    Object.defineProperty(Platform, 'Version', { configurable: true, value: 30 });
    const reqSpy = jest.spyOn(PermissionsAndroid, 'request');

    const result = await requestGallerySavePermission();
    expect(result.granted).toBe(true);
    expect(reqSpy).not.toHaveBeenCalled();
  });
});
