import React from 'react';
import { Linking, Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { ThemeProvider, ToastProvider } from '../context';
import { AuthProvider } from '../context/AuthContext';
import { CrewProvider } from '../context/CrewContext';
import { LocationProvider } from '../context/LocationContext';
import { LiveSyncProvider } from '../context/LiveSyncContext';
import { JoinRoomScreen } from '../screens/Rooms/JoinRoomScreen';
import { LoginScreen } from '../screens/Auth/LoginScreen';
import {
  presentPrivacySafeLocalNotification,
  registerDevicePushTokenIfPermitted,
  setActiveChatRoomId,
  subscribeNotificationTaps,
  subscribePushTokenRefresh,
} from '../services/notifications/smartNotificationService';
import {
  consumePendingInviteCode,
  resetDeepLinkStateForTests,
  setPendingInviteCode,
} from '../services/app/deepLinkState';
import { notificationApiService } from '../services/api/notificationApi';
import { roomApiService } from '../services/api/roomApi';
import { restAuthApiService } from '../services/api/restAuthClient';
import { tokenStorage } from '../services/storage/tokenStorage';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockReset = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: mockReplace,
      reset: mockReset,
      goBack: jest.fn(),
      canGoBack: () => true,
    }),
  };
});

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const wrapProviders = (ui: React.ReactElement) =>
  render(
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <ToastProvider>
          <AuthProvider>
            <CrewProvider>
              <LocationProvider>
                <LiveSyncProvider>{ui}</LiveSyncProvider>
              </LocationProvider>
            </CrewProvider>
          </AuthProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </ThemeProvider>
  );

describe('Production FCM Push Notifications, App Links & Web Invite Fallback', () => {
  const origOs = Platform.OS;

  beforeEach(async () => {
    jest.clearAllMocks();
    resetDeepLinkStateForTests();
    setActiveChatRoomId(null);
    await tokenStorage.clearToken();
    jest.spyOn(restAuthApiService, 'checkHealth').mockResolvedValue({
      reachable: true,
      baseUrl: 'https://findmycrew-app-production.up.railway.app/api',
      message: 'UP',
    });
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: origOs });
    setActiveChatRoomId(null);
    jest.restoreAllMocks();
  });

  it('registers Android FCM device token with deviceId, handles rotation, suppresses active room alerts, and deduplicates WS vs FCM', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const registerSpy = jest
      .spyOn(notificationApiService, 'registerPushToken')
      .mockResolvedValue(undefined);

    const outcome = await registerDevicePushTokenIfPermitted({ promptIfNeeded: true });
    expect(outcome).toEqual({ registered: true, reason: 'REGISTERED' });
    expect(registerSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        platform: 'ANDROID',
        pushToken: 'mock-fcm-device-token',
        provider: 'FCM',
        deviceId: expect.any(String),
      })
    );

    // Token refresh listener sends updated FCM token using the same deviceId
    let capturedTokenCallback: Notifications.PushTokenListener | undefined;
    jest.spyOn(Notifications, 'addPushTokenListener').mockImplementation((cb) => {
      capturedTokenCallback = cb;
      return { remove: jest.fn() } as any;
    });
    const unsubRefresh = subscribePushTokenRefresh();
    expect(capturedTokenCallback).toBeDefined();
    capturedTokenCallback?.({ type: 'android', data: 'rotated-fcm-token-xyz' });
    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          pushToken: 'rotated-fcm-token-xyz',
          provider: 'FCM',
        })
      );
    });
    unsubRefresh();

    // Foreground handler suppresses push notifications belonging to actively open chat room
    const handlerCall = (Notifications.setNotificationHandler as jest.Mock).mock.calls[0]?.[0];
    expect(handlerCall).toBeDefined();
    setActiveChatRoomId('room-active-1');
    const activeDecision = await handlerCall.handleNotification({
      request: {
        identifier: 'req-1',
        content: {
          title: 'Active Room',
          body: 'Alex: Hello',
          data: {
            roomId: 'room-active-1',
            eventType: 'CHAT_MESSAGE',
            messageId: 'msg-fcm-only-1',
            notificationId: 'notif-fcm-1',
          },
        },
      },
    });
    expect(activeDecision.shouldShowAlert).toBe(false);
    expect(activeDecision.shouldPlaySound).toBe(false);

    // WebSocket local notification with the same relatedMessageId is deduplicated
    await presentPrivacySafeLocalNotification({
      id: 'notif-ws-duplicate-1',
      title: 'Active Room',
      message: 'Alex: Hello',
      relatedRoomId: 'room-active-1',
      eventType: 'CHAT_MESSAGE',
      relatedMessageId: 'msg-fcm-only-1',
    });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();

    // Background / other room notification displays alert and opens RoomChat on cold-start & tap
    setActiveChatRoomId('room-active-1');
    const otherDecision = await handlerCall.handleNotification({
      request: {
        identifier: 'req-2',
        content: {
          title: 'Roadtrip',
          body: 'Maya: See you at noon',
          data: {
            roomId: 'room-other-2',
            eventType: 'CHAT_MESSAGE',
            messageId: 'msg-other-2',
            notificationId: 'notif-other-2',
          },
        },
      },
    });
    expect(otherDecision.shouldShowAlert).toBe(true);
    expect(otherDecision.shouldPlaySound).toBe(true);

    jest.spyOn(Notifications, 'getLastNotificationResponseAsync').mockResolvedValue({
      actionIdentifier: 'default',
      notification: {
        request: {
          identifier: 'cold-req-1',
          content: {
            data: {
              roomId: 'room-cold-9',
              notificationId: 'notif-cold-9',
              eventType: 'CHAT_MESSAGE',
            },
          },
        },
      },
    } as any);

    const targets: any[] = [];
    const unsubTap = subscribeNotificationTaps((target) => targets.push(target));
    await waitFor(() => {
      expect(targets).toHaveLength(1);
    });
    expect(targets[0]).toEqual(
      expect.objectContaining({
        roomId: 'room-cold-9',
        notificationId: 'notif-cold-9',
        screen: 'RoomChat',
      })
    );
    unsubTap();
  });

  it('displays unauthenticated web invite preview for /join/:code, opens native scheme, and preserves pending code across Login', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    jest.spyOn(roomApiService, 'getInvitationPreview').mockResolvedValue({
      valid: true,
      status: 'ACTIVE',
      invitationCode: 'CREW-8899',
      roomName: 'Mountain Squad',
      roomIconName: 'compass',
      roomAccentColor: '#789579',
      requireApproval: false,
      memberCount: 4,
      expiresAt: '2026-12-30T00:00:00Z',
      message: 'Sign in with FindMyCrew to join this private room.',
    });
    const openUrlSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue();

    const view = await wrapProviders(
      <JoinRoomScreen
        navigation={{
          navigate: mockNavigate,
          replace: mockReplace,
          reset: mockReset,
          goBack: jest.fn(),
          canGoBack: () => false,
        } as any}
        route={{
          key: 'JoinRoom',
          name: 'JoinRoom',
          params: { prefilledCode: 'CREW-8899' },
        }}
      />
    );

    await waitFor(() => {
      expect(view.getByText('Mountain Squad')).toBeTruthy();
      expect(view.getByTestId('invite-signin-to-join-btn')).toBeTruthy();
      expect(view.getByTestId('invite-open-app-btn')).toBeTruthy();
      expect(view.getByTestId('invite-download-apk-btn')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('invite-open-app-btn'));
    expect(openUrlSpy).toHaveBeenCalledWith('findmycrew://join/CREW-8899');

    await fireEvent.press(view.getByTestId('invite-signin-to-join-btn'));
    await waitFor(() => {
      expect(mockNavigate).toHaveBeenCalledWith('Login');
    });
    expect(await consumePendingInviteCode()).toBe('CREW-8899');

    // Re-queue invite code and verify Login redirects straight to JoinRoom instead of MainTabs
    await setPendingInviteCode('CREW-8899');
    jest.spyOn(restAuthApiService, 'login').mockResolvedValue({
      user: {
        id: 'usr-1',
        fullName: 'Alex Mercer',
        username: 'alex',
        email: 'alex@findmycrew.app',
        avatarColor: '#789579',
        avatarInitials: 'AM',
        createdAt: '2026-12-01T00:00:00Z',
      },
      accessToken: 'jwt-abc',
      tokenType: 'Bearer',
      expiresAt: '2026-12-30T00:00:00Z',
    });

    const loginView = await wrapProviders(
      <LoginScreen
        navigation={{
          navigate: mockNavigate,
          replace: mockReplace,
          reset: mockReset,
          goBack: jest.fn(),
          canGoBack: () => false,
        } as any}
        route={{ key: 'Login', name: 'Login' }}
      />
    );

    await fireEvent.changeText(
      loginView.getByPlaceholderText('Enter your email address'),
      'alex@findmycrew.app'
    );
    await fireEvent.changeText(
      loginView.getByPlaceholderText('Enter your password'),
      'crewpass123'
    );
    await fireEvent.press(loginView.getByTestId('login-submit-btn'));

    await waitFor(() => {
      expect(mockReset).toHaveBeenCalledWith({
        index: 1,
        routes: [
          { name: 'MainTabs' },
          { name: 'JoinRoom', params: { prefilledCode: 'CREW-8899' } },
        ],
      });
    });
  });

  it('shows warning banner for revoked or expired invitation codes on unauthenticated preview', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    jest.spyOn(roomApiService, 'getInvitationPreview').mockResolvedValue({
      valid: false,
      status: 'REVOKED',
      invitationCode: 'OLD0-1234',
      roomName: 'Mountain Squad',
      roomIconName: 'compass',
      roomAccentColor: '#789579',
      requireApproval: false,
      memberCount: 0,
      expiresAt: '2026-12-30T00:00:00Z',
      message: 'This invitation link has been revoked or replaced by a newer code.',
    });

    const view = await wrapProviders(
      <JoinRoomScreen
        navigation={{
          navigate: mockNavigate,
          replace: mockReplace,
          reset: mockReset,
          goBack: jest.fn(),
          canGoBack: () => false,
        } as any}
        route={{
          key: 'JoinRoom',
          name: 'JoinRoom',
          params: { prefilledCode: 'OLD0-1234' },
        }}
      />
    );

    await waitFor(() => {
      expect(view.getByText('Invitation REVOKED')).toBeTruthy();
      expect(
        view.getByText(
          'This invitation link has been revoked or replaced by a newer code.'
        )
      ).toBeTruthy();
    });
  });
});
