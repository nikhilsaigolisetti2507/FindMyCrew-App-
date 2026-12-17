import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
import { Client } from '@stomp/stompjs';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
} from '../context';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import { InviteFriendsScreen } from '../screens/Rooms/InviteFriendsScreen';
import {
  apiRequest,
  destinationApiService,
  invitationApiService,
  LocationWebSocketClient,
  subscribeAuthSessionEvents,
  tokenStorage,
} from '../services';
import { Room, RoomInvitation, User } from '../types';

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
    useRoute: () => ({
      key: 'MapTab-multi',
      name: 'MapTab',
      params: { roomId: 'room-multi-1' },
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-token-a'),
    getRefreshToken: jest.fn(async () => 'refresh-token-a'),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

const mockUserA: User = {
  id: 'usr-a',
  fullName: 'Alex Mercer',
  username: 'alex.mercer',
  email: 'alex@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'AM',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserB: User = {
  id: 'usr-b',
  fullName: 'Maya Lin',
  username: 'maya.lin',
  email: 'maya@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'ML',
  createdAt: '2026-12-10T08:00:00Z',
};

let mockRoomCode = 'CREW-1111';
const mockBuildRoom = (inviteCode: string): Room => ({
  id: 'room-multi-1',
  name: 'Multi Crew Room',
  description: 'Testing routes & invite rotation',
  inviteCode,
  iconName: 'compass',
  accentColor: '#789579',
  createdByUserId: 'usr-a',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
});

let mockInvites: RoomInvitation[] = [
  {
    id: 'inv-1',
    roomId: 'room-multi-1',
    roomName: 'Multi Crew Room',
    roomIconName: 'compass',
    roomAccentColor: '#789579',
    invitedByUserId: 'usr-a',
    invitedByName: 'Alex Mercer',
    invitedUserId: null,
    invitationCode: 'CREW-1111',
    qrPayload: 'findmycrew://join/CREW-1111',
    invitationLink: 'https://findmycrew.app/join/CREW-1111',
    status: 'ACTIVE',
    expiresAt: '2026-12-20T08:00:00Z',
    maxUses: null,
    usageCount: 0,
    createdAt: '2026-12-10T08:00:00Z',
  },
  {
    id: 'inv-old-revoked',
    roomId: 'room-multi-1',
    roomName: 'Multi Crew Room',
    roomIconName: 'compass',
    roomAccentColor: '#789579',
    invitedByUserId: 'usr-a',
    invitedByName: 'Alex Mercer',
    invitedUserId: null,
    invitationCode: 'OLD-0000',
    qrPayload: 'findmycrew://join/OLD-0000',
    invitationLink: 'https://findmycrew.app/join/OLD-0000',
    status: 'REVOKED',
    expiresAt: '2026-12-20T08:00:00Z',
    maxUses: null,
    usageCount: 0,
    createdAt: '2026-12-09T08:00:00Z',
  },
];

jest.mock('../services/api/restAuthClient', () => {
  const actual = jest.requireActual('../services/api/restAuthClient');
  const actualMock = jest.requireActual('../services/api/mockApiClient');
  return {
    ...actual,
    restAuthApiService: {
      ...actualMock.mockAuthApiService,
      getCurrentUser: jest.fn(async () => mockUserA),
      checkHealth: jest.fn(async () => ({
        reachable: true,
        baseUrl: 'http://localhost:8080/api',
        message: 'FindMyCrew Backend is Running!',
        databaseConnected: true,
      })),
    },
  };
});

jest.mock('../services/api/roomApi', () => ({
  roomApiService: {
    getRooms: jest.fn(async () => [mockBuildRoom(mockRoomCode)]),
    getRoomDetails: jest.fn(async () => ({
      room: mockBuildRoom(mockRoomCode),
      members: [
        {
          id: 'mem-a',
          roomId: 'room-multi-1',
          userId: 'usr-a',
          user: mockUserA,
          role: 'ADMIN',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#789579',
          lastSeenAt: '2026-12-15T10:00:00Z',
        },
        {
          id: 'mem-b',
          roomId: 'room-multi-1',
          userId: 'usr-b',
          user: mockUserB,
          role: 'MEMBER',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#4F8460',
          lastSeenAt: '2026-12-15T10:00:00Z',
        },
      ],
      invitations: mockInvites.filter((i) => i.status === 'ACTIVE'),
    })),
    getRecentActivity: jest.fn(async () => []),
    getPendingJoinRequests: jest.fn(async () => []),
    regenerateInviteCode: jest.fn(async () => mockBuildRoom('CREW-2222')),
  },
}));

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    listIncomingInvitations: jest.fn(async () => []),
    listRoomInvitations: jest.fn(async () =>
      mockInvites.filter((i) => i.status === 'ACTIVE')
    ),
    searchInvitableUsers: jest.fn(async () => []),
    createInvitation: jest.fn(async () => {
      mockRoomCode = 'CREW-2222';
      const nextInvite: RoomInvitation = {
        id: 'inv-2',
        roomId: 'room-multi-1',
        roomName: 'Multi Crew Room',
        roomIconName: 'compass',
        roomAccentColor: '#789579',
        invitedByUserId: 'usr-a',
        invitedByName: 'Alex Mercer',
        invitedUserId: null,
        invitationCode: 'CREW-2222',
        qrPayload: 'findmycrew://join/CREW-2222',
        invitationLink: 'https://findmycrew.app/join/CREW-2222',
        status: 'ACTIVE',
        expiresAt: '2026-12-22T08:00:00Z',
        maxUses: null,
        usageCount: 0,
        createdAt: '2026-12-16T08:00:00Z',
      };
      mockInvites = [
        { ...mockInvites[0], status: 'REVOKED' },
        nextInvite,
      ];
      return nextInvite;
    }),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    getNotifications: jest.fn(async () => ({ items: [], unreadCount: 0 })),
    getPreferences: jest.fn(async () => ({
      roomActivityEnabled: true,
      locationSharingEnabled: true,
      offlineSyncAlertsEnabled: true,
    })),
    registerDeviceToken: jest.fn(async () => undefined),
    unregisterDeviceToken: jest.fn(async () => undefined),
  },
}));

const mockSharedDest = {
  roomId: 'room-multi-1',
  sharedByUserId: 'usr-a',
  sharedByName: 'Alex Mercer',
  placeId: 'osm-ferry',
  name: 'Ferry Building',
  address: 'Ferry Building, San Francisco, CA',
  latitude: 37.7955,
  longitude: -122.3937,
  messageId: 'msg-dest-ferry',
  updatedAt: '2026-12-16T08:00:00Z',
};

jest.mock('../services/api/destinationApi', () => ({
  destinationApiService: {
    getRoomDestination: jest.fn(async () => mockSharedDest),
    shareRoomDestination: jest.fn(async () => ({
      destination: mockSharedDest,
      message: null,
    })),
    clearRoomDestination: jest.fn(async () => undefined),
  },
}));

const mockSnapshot = {
  roomId: 'room-multi-1',
  roomName: 'Multi Crew Room',
  totalMembers: 2,
  sharingMemberCount: 2,
  liveMemberCount: 2,
  serverTime: '2026-12-16T08:00:00Z',
  activeDestination: mockSharedDest,
  members: [
    {
      userId: 'usr-a',
      fullName: 'Alex Mercer',
      username: 'alex.mercer',
      avatarColor: '#789579',
      avatarInitials: 'AM',
      profileImageUrl: null,
      markerColor: '#789579',
      sharingEnabled: true,
      status: 'LIVE',
      online: true,
      latitude: 37.7749,
      longitude: -122.4194,
      accuracy: 6,
      quality: 'HIGH',
      altitude: 10,
      speed: 1.0,
      heading: 45,
      deviceTimestamp: '2026-12-16T08:00:00Z',
      serverReceivedAt: '2026-12-16T08:00:00Z',
      updateSequence: 1,
      buffered: false,
      batteryLevel: 85,
      placeLabel: 'Civic Center',
    },
    {
      userId: 'usr-b',
      fullName: 'Maya Lin',
      username: 'maya.lin',
      avatarColor: '#4F8460',
      avatarInitials: 'ML',
      profileImageUrl: null,
      markerColor: '#4F8460',
      sharingEnabled: true,
      status: 'LIVE',
      online: true,
      latitude: 37.7897,
      longitude: -122.4014,
      accuracy: 8,
      quality: 'HIGH',
      altitude: 12,
      speed: 0.9,
      heading: 90,
      deviceTimestamp: '2026-12-16T08:00:00Z',
      serverReceivedAt: '2026-12-16T08:00:00Z',
      updateSequence: 1,
      buffered: false,
      batteryLevel: 76,
      placeLabel: 'Financial District',
    },
  ],
};

jest.mock('../services/api/locationApi', () => {
  const actual = jest.requireActual('../services/api/locationApi');
  return {
    ...actual,
    locationApiService: {
      getSharingStatus: jest.fn(async () => ({
        sharingEnabled: true,
        activeRoomCount: 1,
        activeRoomIds: ['room-multi-1'],
        status: 'LIVE',
        lastUpdated: '2026-12-16T08:00:00Z',
        latestLocation: null,
      })),
      getRoomLocationsSnapshot: jest.fn(async () => mockSnapshot),
    },
  };
});

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => []),
    getRoomMessages: jest.fn(async () => ({
      roomId: 'room-multi-1',
      messages: [],
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 0,
    })),
  },
}));

let mockCapturedLocListener: ((event: any) => void) | null = null;
jest.mock('../services/websocket/locationWebSocketClient', () => {
  const actual = jest.requireActual('../services/websocket/locationWebSocketClient');
  return {
    ...actual,
    locationWebSocketClient: {
      getState: jest.fn(() => 'CONNECTED'),
      getRetryAttempt: jest.fn(() => 0),
      getMaxRetryAttempts: jest.fn(() => 6),
      isConnected: jest.fn(() => true),
      hasLocationListeners: jest.fn(() => false),
      setNetworkOnline: jest.fn(),
      subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
        cb('CONNECTED');
        return jest.fn();
      }),
      subscribeErrors: jest.fn(() => jest.fn()),
      subscribeSessionReplaced: jest.fn(() => jest.fn()),
      connect: jest.fn(async () => undefined),
      ensureConnected: jest.fn(async () => undefined),
      retryConnection: jest.fn(async () => undefined),
      disconnect: jest.fn(async () => undefined),
      reconnectKeepingSubscriptions: jest.fn(async () => undefined),
      subscribeRoomLocations: jest.fn((_roomId: string, cb: (evt: any) => void) => {
        mockCapturedLocListener = cb;
        return jest.fn();
      }),
      subscribeRoomChat: jest.fn(() => jest.fn()),
      publishLocationUpdate: jest.fn(() => true),
      publishStartSharing: jest.fn(() => true),
      publishStopSharing: jest.fn(() => true),
    },
  };
});

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SafeAreaProvider initialMetrics={safeAreaMetrics}>
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>
                <ChatProvider>
                  <NavigationContainer>{children}</NavigationContainer>
                </ChatProvider>
              </LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  </SafeAreaProvider>
);

function buildJwt(sub: string, sid: string): string {
  const b64 = (obj: object) =>
    Buffer.from(JSON.stringify(obj))
      .toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${b64({ alg: 'HS256' })}.${b64({ sub, sid, exp })}.sig`;
}

describe('Crew Destination Routes, Invite Code Management & Single-Device Eviction', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    mockCapturedLocListener = null;
    mockRoomCode = 'CREW-1111';
    mockInvites = [
      {
        id: 'inv-1',
        roomId: 'room-multi-1',
        roomName: 'Multi Crew Room',
        roomIconName: 'compass',
        roomAccentColor: '#789579',
        invitedByUserId: 'usr-a',
        invitedByName: 'Alex Mercer',
        invitedUserId: null,
        invitationCode: 'CREW-1111',
        qrPayload: 'findmycrew://join/CREW-1111',
        invitationLink: 'https://findmycrew.app/join/CREW-1111',
        status: 'ACTIVE',
        expiresAt: '2026-12-20T08:00:00Z',
        maxUses: null,
        usageCount: 0,
        createdAt: '2026-12-10T08:00:00Z',
      },
      {
        id: 'inv-old-revoked',
        roomId: 'room-multi-1',
        roomName: 'Multi Crew Room',
        roomIconName: 'compass',
        roomAccentColor: '#789579',
        invitedByUserId: 'usr-a',
        invitedByName: 'Alex Mercer',
        invitedUserId: null,
        invitationCode: 'OLD-0000',
        qrPayload: 'findmycrew://join/OLD-0000',
        invitationLink: 'https://findmycrew.app/join/OLD-0000',
        status: 'REVOKED',
        expiresAt: '2026-12-20T08:00:00Z',
        maxUses: null,
        usageCount: 0,
        createdAt: '2026-12-09T08:00:00Z',
      },
    ];
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('calculates road route solely from current user own GPS without requesting peer routes, and recalculates after clear & re-share', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 37.7749,
        longitude: -122.4194,
        accuracy: 6,
        altitude: 10,
        speed: 1,
        heading: 45,
      },
      timestamp: Date.now(),
    });

    const directionsQueries: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/directions')) {
        directionsQueries.push(url);
        const isMemberA = url.includes('37.7749');
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              source: 'osrm',
              mode: 'driving',
              routes: [
                {
                  routeId: isMemberA ? 'route-a' : 'route-b',
                  routeIndex: 0,
                  selected: true,
                  color: '#2979FF',
                  summary: isMemberA ? 'Route A' : 'Route B',
                  distanceMeters: isMemberA ? 3200 : 1450,
                  durationSeconds: isMemberA ? 420 : 180,
                  coordinates: isMemberA
                    ? [
                        { latitude: 37.7749, longitude: -122.4194 },
                        { latitude: 37.7955, longitude: -122.3937 },
                      ]
                    : [
                        { latitude: 37.7897, longitude: -122.4014 },
                        { latitude: 37.7955, longitude: -122.3937 },
                      ],
                },
              ],
            }),
        };
      }
      return { ok: true, status: 200, text: async () => '{}' };
    }) as unknown as typeof fetch;

    const mapView = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(directionsQueries.some((q) => q.includes('37.7749'))).toBe(true);
      expect(mapView.getAllByText(/Your Route · 3\.2 km.*7 min/).length).toBeGreaterThanOrEqual(1);
    });

    // Never compute or leak peer member Maya Lin's route on User A's map
    expect(directionsQueries.some((q) => q.includes('37.7897'))).toBe(false);
    expect(mapView.queryByTestId('map-crew-routes-strip')).toBeNull();
    expect(mapView.queryByText(/Maya Lin.*(1\.5|1\.4) km/)).toBeNull();

    // Clear and re-share the exact same destination -> must recalculate cleanly instead of serving stale empty state
    const countBeforeClear = directionsQueries.length;
    await act(async () => {
      mockCapturedLocListener?.({
        eventType: 'DESTINATION_CLEARED',
        roomId: 'room-multi-1',
        userId: 'usr-a',
        destination: null,
        eventTimestamp: '2026-12-16T08:02:00Z',
      });
    });
    await waitFor(() => {
      expect(mapView.queryByTestId('map-destination-banner')).toBeNull();
    });

    await act(async () => {
      mockCapturedLocListener?.({
        eventType: 'DESTINATION_UPDATED',
        roomId: 'room-multi-1',
        userId: 'usr-a',
        destination: mockSharedDest,
        eventTimestamp: '2026-12-16T08:03:00Z',
      });
    });

    await waitFor(() => {
      expect(directionsQueries.length).toBeGreaterThan(countBeforeClear);
      expect(mapView.getAllByText(/Your Route · 3\.2 km.*7 min/).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('shows self-GPS guidance & Enable GPS CTA without falling back to peer location when viewer GPS is unavailable', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
      granted: false,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);

    const routeCalls: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      routeCalls.push(typeof input === 'string' ? input : input.toString());
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            source: 'osrm',
            mode: 'driving',
            routes: [
              {
                routeId: 'route-b',
                routeIndex: 0,
                selected: true,
                color: '#2979FF',
                summary: 'Route B',
                distanceMeters: 1450,
                durationSeconds: 180,
                coordinates: [
                  { latitude: 37.7897, longitude: -122.4014 },
                  { latitude: 37.7955, longitude: -122.3937 },
                ],
              },
            ],
          }),
      };
    }) as unknown as typeof fetch;

    const mapView = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(mapView.getByTestId('map-route-enable-gps-btn')).toBeTruthy();
      expect(mapView.getByTestId('map-self-route-gps-prompt')).toBeTruthy();
    });
    expect(routeCalls.filter((u) => u.includes('/directions'))).toHaveLength(0);
    expect(mapView.queryByText(/1\.5 km|1\.4 km/)).toBeNull();
  });

  it('simplifies InviteFriendsScreen by hiding Revoke, Generate New Code, Max uses presets, and redundant invite lists', async () => {
    const view = await render(
      <Providers>
        <InviteFriendsScreen
          navigation={{ navigate: jest.fn(), goBack: jest.fn() } as any}
          route={{
            key: 'InviteFriends-1',
            name: 'InviteFriends',
            params: { roomId: 'room-multi-1' },
          }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(view.getAllByText('CREW-1111').length).toBeGreaterThanOrEqual(1);
    });
    expect(view.queryByText('Revoke')).toBeNull();
    expect(view.queryByText('Generate New Code')).toBeNull();
    expect(view.queryByText('Max uses for new code:')).toBeNull();
    expect(view.queryByText('OLD-0000')).toBeNull();
    expect(view.getAllByText('Copy Code').length).toBeGreaterThanOrEqual(1);
    expect(view.getByText('Share Link')).toBeTruthy();
  });

  it('skips token refresh and triggers immediate invalidation on 401 SESSION_REPLACED', async () => {
    const fetchMock = jest.fn(async () => ({
      ok: false,
      status: 401,
      text: async () =>
        JSON.stringify({
          code: 'SESSION_REPLACED',
          message: 'Your account was logged in on another device. You have been logged out.',
        }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const invalidatedReasons: string[] = [];
    const unsub = subscribeAuthSessionEvents({
      onSessionInvalidated: (reason) => invalidatedReasons.push(reason),
    });

    await expect(
      apiRequest('/users/me', { authenticated: true })
    ).rejects.toMatchObject({
      errorType: 'SESSION_REPLACED',
      message: 'Your account was logged in on another device. You have been logged out.',
    });

    unsub();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(tokenStorage.clearToken).toHaveBeenCalled();
    expect(invalidatedReasons).toEqual([
      'Your account was logged in on another device. You have been logged out.',
    ]);
  });

  it('handles STOMP SESSION_REPLACED push for old sid while ignoring current sid self-events', async () => {
    const subCallbacks = new Map<string, (msg: { body: string }) => void>();
    const deactivateMock = jest.fn(async () => undefined);
    let capturedCfg: ConstructorParameters<typeof Client>[0] | null = null;

    const wsClient = new LocationWebSocketClient({
      getBrokerUrl: () => 'ws://localhost:8080/ws',
      getAuthToken: async () => buildJwt('usr-a', 'sid-device-a'),
      createClient: (cfg) => {
        capturedCfg = cfg;
        return {
          connected: true,
          activate: jest.fn(() => {
            cfg?.onConnect?.({} as any);
          }),
          deactivate: deactivateMock,
          subscribe: jest.fn((dest: string, cb: (msg: { body: string }) => void) => {
            subCallbacks.set(dest, cb);
            return { unsubscribe: jest.fn() };
          }),
          publish: jest.fn(),
        } as unknown as Client;
      },
    });

    const received: string[] = [];
    wsClient.subscribeSessionReplaced((evt) => received.push(evt.message));
    await wsClient.connect({ resetRetries: true });

    const sessionTopicCb = subCallbacks.get('/topic/users/usr-a/session');
    expect(sessionTopicCb).toBeDefined();
    expect(capturedCfg).not.toBeNull();

    // Event referencing our own sid must be ignored
    sessionTopicCb!({
      body: JSON.stringify({
        eventType: 'SESSION_REPLACED',
        userId: 'usr-a',
        activeSessionId: 'sid-device-a',
        message: 'Self should stay connected',
      }),
    });
    expect(received).toHaveLength(0);

    // Event from Device B login with sid-device-b immediately kicks Device A
    sessionTopicCb!({
      body: JSON.stringify({
        eventType: 'SESSION_REPLACED',
        userId: 'usr-a',
        activeSessionId: 'sid-device-b',
        previousSessionId: 'sid-device-a',
        message: 'Your account was logged in on another device. You have been logged out.',
      }),
    });

    expect(received).toEqual([
      'Your account was logged in on another device. You have been logged out.',
    ]);
    expect(deactivateMock).toHaveBeenCalled();
  });
});
