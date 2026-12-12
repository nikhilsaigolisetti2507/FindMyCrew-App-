import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ToastProvider,
} from '../context';
import { MemberCard } from '../components/cards/MemberCard';
import { RoomCard } from '../components/cards/RoomCard';
import { MemberMarkerPin } from '../components/map/MemberMarkerPin';
import { NotificationPreferenceRows } from '../components/settings/NotificationPreferenceRows';
import { RoomDetailsScreen } from '../screens/Rooms/RoomDetailsScreen';
import {
  ApiRequestError,
  apiRequest,
  getApiErrorBannerTitle,
  subscribeAuthSessionEvents,
} from '../services/api/httpClient';
import { notificationApiService } from '../services/api/notificationApi';
import { restAuthApiService } from '../services/api/restAuthClient';
import { roomApiService } from '../services/api/roomApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import { colors } from '../theme';

const mockNavigate = jest.fn();

jest.mock('../services/api/restAuthClient', () => {
  const actual = jest.requireActual('../services/api/restAuthClient');
  const { mockAuthApiService } = jest.requireActual('../services/api/mockApiClient');
  return {
    ...actual,
    restAuthApiService: {
      ...actual.restAuthApiService,
      getCurrentUser: jest.fn(async () => ({
        ...mockAuthApiService.DEMO_USER,
        id: 'usr-alex',
        fullName: 'Alex Mercer',
        username: 'alex.mercer',
        email: 'alex@findmycrew.app',
        avatarColor: '#789579',
        avatarInitials: 'AM',
        createdAt: '2026-12-10T08:00:00Z',
      })),
    },
  };
});

jest.mock('../services/api/roomApi', () => {
  const actual = jest.requireActual('../services/api/roomApi');
  return {
    ...actual,
    roomApiService: {
      ...actual.roomApiService,
      getRooms: jest.fn(async () => [
        {
          id: 'room-p8-1',
          name: 'Phase 8 Crew',
          description: 'Privacy & Notification Test Room',
          inviteCode: 'SAFE-1234',
          iconName: 'compass',
          accentColor: '#789579',
          createdByUserId: 'usr-alex',
          createdByName: 'Alex Mercer',
          currentUserRole: 'ADMIN',
          currentUserLocationShared: true,
          isActive: true,
          memberCount: 2,
          activeMemberCount: 1,
          createdAt: '2026-12-12T08:00:00Z',
          updatedAt: '2026-12-12T08:00:00Z',
        },
      ]),
      getRoomDetails: jest.fn(async () => ({
        room: {
          id: 'room-p8-1',
          name: 'Phase 8 Crew',
          description: 'Privacy & Notification Test Room',
          inviteCode: 'SAFE-1234',
          iconName: 'compass',
          accentColor: '#789579',
          createdByUserId: 'usr-alex',
          createdByName: 'Alex Mercer',
          currentUserRole: 'ADMIN',
          currentUserLocationShared: true,
          isActive: true,
          memberCount: 2,
          activeMemberCount: 1,
          createdAt: '2026-12-12T08:00:00Z',
          updatedAt: '2026-12-12T08:00:00Z',
        },
        members: [
          {
            id: 'rm-alex',
            roomId: 'room-p8-1',
            userId: 'usr-alex',
            user: {
              id: 'usr-alex',
              fullName: 'Alex Mercer',
              username: 'alex.mercer',
              email: 'alex@findmycrew.app',
              avatarColor: '#789579',
              avatarInitials: 'AM',
              createdAt: '2026-12-10T08:00:00Z',
            },
            role: 'ADMIN',
            membershipStatus: 'ACTIVE',
            joinedAt: '2026-12-12T08:00:00Z',
            presenceStatus: 'SHARING_DISABLED',
            locationStatus: 'SHARING_DISABLED',
            isSharingLocation: false,
            locationShared: true,
            markerColor: '#789579',
            lastSeenAt: '2026-12-12T08:00:00Z',
          },
        ],
        invitations: [],
      })),
      regenerateInviteCode: jest.fn(async () => ({
        id: 'room-p8-1',
        name: 'Phase 8 Crew',
        description: 'Privacy & Notification Test Room',
        inviteCode: 'NEWW-9988',
        iconName: 'compass',
        accentColor: '#789579',
        createdByUserId: 'usr-alex',
        createdByName: 'Alex Mercer',
        currentUserRole: 'ADMIN',
        currentUserLocationShared: true,
        isActive: true,
        memberCount: 2,
        activeMemberCount: 1,
        createdAt: '2026-12-12T08:00:00Z',
        updatedAt: '2026-12-12T09:00:00Z',
      })),
      updateRoomLocationSharing: jest.fn(async (_roomId: string, shared: boolean) => ({
        id: 'rm-alex',
        roomId: 'room-p8-1',
        userId: 'usr-alex',
        user: {
          id: 'usr-alex',
          fullName: 'Alex Mercer',
          username: 'alex.mercer',
          email: 'alex@findmycrew.app',
          avatarColor: '#789579',
          avatarInitials: 'AM',
          createdAt: '2026-12-10T08:00:00Z',
        },
        role: 'ADMIN',
        membershipStatus: 'ACTIVE',
        joinedAt: '2026-12-12T08:00:00Z',
        presenceStatus: 'SHARING_DISABLED',
        locationStatus: 'SHARING_DISABLED',
        isSharingLocation: false,
        locationShared: shared,
        markerColor: '#789579',
        lastSeenAt: '2026-12-12T09:00:00Z',
      })),
    },
  };
});

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    listIncomingInvitations: jest.fn(async () => []),
    listSentInvitations: jest.fn(async () => []),
  },
}));

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: jest.fn(),
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
      isFocused: () => true,
    }),
    useRoute: () => ({ params: { roomId: 'room-p8-1' } }),
  };
});

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    getState: jest.fn(() => 'CONNECTED'),
    isConnected: jest.fn(() => true),
    subscribeConnectionState: jest.fn((cb: (state: string) => void) => {
      cb('CONNECTED');
      return jest.fn();
    }),
    subscribeErrors: jest.fn(() => jest.fn()),
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    reconnectKeepingSubscriptions: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
  },
}));

jest.mock('../services/api/locationApi', () => ({
  locationApiService: {
    getSharingStatus: jest.fn(async () => ({
      sharingEnabled: false,
      lastUpdated: null,
      latestLocation: null,
    })),
    getRoomLocationsSnapshot: jest.fn(async (roomId: string) => ({
      roomId,
      roomName: 'Phase 8 Crew',
      totalMembers: 1,
      activeSharingCount: 0,
      offlineCount: 0,
      serverTime: '2026-12-12T09:00:00Z',
      members: [],
    })),
    stopSharing: jest.fn(async () => ({
      sharingEnabled: false,
      lastUpdated: null,
      latestLocation: null,
    })),
  },
  memberLocationDtoToMapLocation: jest.fn(() => undefined),
}));

const renderWithProviders = (node: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>{node}</LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  );

describe('Phase 8: Security, Token Rotation, Smart Notifications & Room Privacy', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    globalThis.fetch = originalFetch;
    await tokenStorage.clearToken();
    jest.clearAllMocks();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('performs single-flight refresh token rotation on concurrent 401 responses and notifies listeners', async () => {
    await tokenStorage.saveTokens('expired-jwt-1', 'refresh-token-1', true);

    const rotatedEvents: Array<{ accessToken: string; refreshToken: string | null }> = [];
    const unsubscribe = subscribeAuthSessionEvents({
      onTokensRotated: (payload) => rotatedEvents.push(payload),
    });

    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const targetUrl = String(url);
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;

      if (targetUrl.endsWith('/auth/refresh')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              accessToken: 'rotated-jwt-2',
              refreshToken: 'refresh-token-2',
            }),
        };
      }

      if (authHeader === 'Bearer expired-jwt-1') {
        return {
          ok: false,
          status: 401,
          text: async () =>
            JSON.stringify({
              status: 401,
              code: 'TOKEN_EXPIRED',
              message: 'Token expired',
            }),
        };
      }

      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ path: targetUrl, ok: true }),
      };
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const [resA, resB] = await Promise.all([
        apiRequest<{ ok: boolean }>('/rooms', { authenticated: true }),
        apiRequest<{ ok: boolean }>('/notifications', { authenticated: true }),
      ]);

      expect(resA.ok).toBe(true);
      expect(resB.ok).toBe(true);
      expect(await tokenStorage.getToken()).toBe('rotated-jwt-2');
      expect(await tokenStorage.getRefreshToken()).toBe('refresh-token-2');
      expect(rotatedEvents).toEqual([
        { accessToken: 'rotated-jwt-2', refreshToken: 'refresh-token-2' },
      ]);

      const refreshCalls = fetchMock.mock.calls.filter(([url]) =>
        String(url).endsWith('/auth/refresh')
      );
      expect(refreshCalls).toHaveLength(1);
    } finally {
      unsubscribe();
    }
  });

  it('clears tokens and emits session invalidation when refresh token fails with 403', async () => {
    await tokenStorage.saveTokens('expired-jwt-a', 'reused-refresh-token', true);

    const invalidatedReasons: string[] = [];
    const unsubscribe = subscribeAuthSessionEvents({
      onSessionInvalidated: (reason) => invalidatedReasons.push(reason),
    });

    globalThis.fetch = jest.fn(async (url: RequestInfo | URL) => {
      const targetUrl = String(url);
      if (targetUrl.endsWith('/auth/refresh')) {
        return {
          ok: false,
          status: 403,
          text: async () =>
            JSON.stringify({
              status: 403,
              code: 'TOKEN_REUSE_DETECTED',
              message: 'Refresh token reuse detected. Please sign in again.',
            }),
        };
      }
      return {
        ok: false,
        status: 401,
        text: async () =>
          JSON.stringify({
            status: 401,
            code: 'TOKEN_EXPIRED',
            message: 'Session expired.',
          }),
      };
    }) as unknown as typeof fetch;

    try {
      await expect(
        apiRequest('/users/me', { authenticated: true })
      ).rejects.toMatchObject({ errorType: 'TOKEN_EXPIRED', status: 401 });

      expect(await tokenStorage.getToken()).toBeNull();
      expect(await tokenStorage.getRefreshToken()).toBeNull();
      expect(invalidatedReasons).toEqual([
        'Refresh token reuse detected. Please sign in again.',
      ]);
    } finally {
      unsubscribe();
    }
  });

  it('submits refreshToken on logout, clears storage, and classifies 429 & TOKEN_REVOKED errors', async () => {
    await tokenStorage.saveTokens('active-jwt', 'active-refresh', true);
    const fetchMock = jest.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ message: 'Logged out' }),
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await restAuthApiService.logout();

    expect(await tokenStorage.getToken()).toBeNull();
    expect(await tokenStorage.getRefreshToken()).toBeNull();
    const logoutCall = fetchMock.mock.calls[0] as unknown as [
      RequestInfo | URL,
      RequestInit | undefined
    ];
    const logoutBody = JSON.parse(String(logoutCall[1]?.body ?? '{}'));
    expect(logoutBody).toEqual({ refreshToken: 'active-refresh' });

    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 429,
      text: async () =>
        JSON.stringify({
          status: 429,
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests. Please wait before trying again.',
        }),
    })) as unknown as typeof fetch;

    await expect(
      apiRequest('/auth/login', {
        method: 'POST',
        body: { email: 'a@b.com', password: 'pw' },
      })
    ).rejects.toMatchObject({ errorType: 'RATE_LIMIT_EXCEEDED', status: 429 });

    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('Limited', 429, false, undefined, 'RATE_LIMIT_EXCEEDED')
      )
    ).toBe('Too Many Requests');

    expect(
      getApiErrorBannerTitle(
        new ApiRequestError('Revoked', 401, false, undefined, 'TOKEN_REVOKED')
      )
    ).toBe('Session Signed Out');
  });

  it('calls backend smart notification and push token APIs with authenticated Bearer headers', async () => {
    await tokenStorage.saveTokens('notif-jwt', 'notif-refresh', true);
    const fetchMock = jest.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          items: [
            {
              id: 'n-1',
              title: 'Maya Lin started sharing',
              message: 'Maya Lin is now sharing live GPS location.',
              timestamp: '2026-12-12T10:00:00Z',
              isRead: false,
              type: 'PRIVACY',
              eventType: 'SHARING_STARTED',
              relatedRoomId: 'room-p8-1',
            },
          ],
          unreadCount: 1,
          page: 0,
          size: 30,
          totalElements: 1,
          totalPages: 1,
          hasMore: false,
        }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const page = await notificationApiService.listNotifications(0, 30);
    expect(page.items).toHaveLength(1);
    expect(page.items[0].message).not.toMatch(/28\.6139|77\.209/);

    await notificationApiService.registerPushToken({
      pushToken: 'fcm-device-token-123',
      platform: 'ANDROID',
      provider: 'FCM',
    });
    await notificationApiService.deletePushToken('fcm-device-token-123');

    const call1 = fetchMock.mock.calls[1] as unknown as [RequestInfo | URL];
    const call2 = fetchMock.mock.calls[2] as unknown as [RequestInfo | URL];
    expect(String(call1[0])).toContain('/push-tokens');
    expect(String(call2[0])).toContain(
      '/push-tokens?pushToken=fcm-device-token-123'
    );
  });

  it('renders per-room privacy toggle & invite code regeneration in RoomDetailsScreen and updates prefs in NotificationPreferenceRows', async () => {
    await tokenStorage.saveTokens('jwt-ui-p8', 'refresh-ui-p8', true);

    const listNotifsSpy = jest
      .spyOn(notificationApiService, 'listNotifications')
      .mockResolvedValue({
        items: [],
        unreadCount: 0,
        page: 0,
        size: 30,
        totalElements: 0,
        totalPages: 0,
        hasMore: false,
      });

    const getPrefsSpy = jest
      .spyOn(notificationApiService, 'getPreferences')
      .mockResolvedValue({
        notificationsEnabled: true,
        roomMembershipAlerts: true,
        locationSharingAlerts: true,
        offlineSyncAlerts: true,
        extendedOfflineAlerts: true,
      });
    const updatePrefsSpy = jest
      .spyOn(notificationApiService, 'updatePreferences')
      .mockResolvedValue({
        notificationsEnabled: true,
        roomMembershipAlerts: true,
        locationSharingAlerts: false,
        offlineSyncAlerts: true,
        extendedOfflineAlerts: true,
      });

    const route = {
      key: 'RoomDetails-p8',
      name: 'RoomDetails' as const,
      params: { roomId: 'room-p8-1' },
    };
    const navigation = {
      navigate: mockNavigate,
      goBack: jest.fn(),
      setOptions: jest.fn(),
    } as never;

    const { getByLabelText, getByText } = await renderWithProviders(
      <RoomDetailsScreen route={route} navigation={navigation} />
    );

    await waitFor(() => expect(getByText('Phase 8 Crew')).toBeTruthy());

    await act(async () => {
      fireEvent.press(getByLabelText('Room settings'));
    });

    await waitFor(() =>
      expect(getByText('Share Location with This Room')).toBeTruthy()
    );

    await act(async () => {
      fireEvent(getByLabelText('Toggle room location sharing'), 'valueChange', false);
    });
    expect(roomApiService.updateRoomLocationSharing).toHaveBeenCalledWith(
      'room-p8-1',
      false
    );

    await act(async () => {
      fireEvent.press(getByText('Regenerate Invite Code'));
    });
    await waitFor(() =>
      expect(getByText('Regenerate Invite Code?')).toBeTruthy()
    );
    await act(async () => {
      fireEvent.press(getByText('Regenerate Code'));
    });
    expect(roomApiService.regenerateInviteCode).toHaveBeenCalledWith('room-p8-1');

    const prefTree = await renderWithProviders(<NotificationPreferenceRows />);
    await waitFor(() => expect(getPrefsSpy).toHaveBeenCalled());
    await act(async () => {
      fireEvent(
        prefTree.getByLabelText('Toggle Sharing Activity Alerts'),
        'valueChange',
        false
      );
    });
    expect(updatePrefsSpy).toHaveBeenCalledWith({ locationSharingAlerts: false });

    getPrefsSpy.mockRestore();
    updatePrefsSpy.mockRestore();
    listNotifsSpy.mockRestore();
  });

  it('memoizes high-frequency UI cards and preserves customized theme colors', () => {
    const memoSymbol = Symbol.for('react.memo');
    expect((MemberCard as { $$typeof?: symbol }).$$typeof).toBe(memoSymbol);
    expect((RoomCard as { $$typeof?: symbol }).$$typeof).toBe(memoSymbol);
    expect((MemberMarkerPin as { $$typeof?: symbol }).$$typeof).toBe(memoSymbol);

    expect(colors.backgroundPrimary).toBe('#F8F7F2');
    expect(colors.accentPrimary).toBe('#789579');
    expect(colors.accentSecondary).toBe('#2D402E');
    expect(colors.success).toBe('#4F8460');
  });
});
