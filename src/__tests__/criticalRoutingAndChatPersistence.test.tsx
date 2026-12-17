import React from 'react';
import { Image } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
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
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import {
  chatApiService,
  chatStateStorage,
  destinationApiService,
  locationWebSocketClient,
  restAuthApiService,
  tokenStorage,
} from '../services';
import { ChatAttachmentImage } from '../components';
import {
  ChatRoomSummary,
  Room,
  RoomChatEvent,
  RoomChatMessage,
  RoomDestination,
  User,
} from '../types';

const mockNavigate = jest.fn();
let mockRouteParams: Record<string, unknown> = { roomId: 'room-crit-1' };

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
    useRoute: () => ({
      key: `MapTab-${JSON.stringify(mockRouteParams)}`,
      name: 'MapTab',
      params: mockRouteParams,
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-crit-token'),
    getRefreshToken: jest.fn(async () => null),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

const mockUserA: User = {
  id: 'usr-a',
  fullName: 'Alex Mercer',
  username: 'alex',
  email: 'alex@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'AM',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserB: User = {
  id: 'usr-b',
  fullName: 'Maya Lin',
  username: 'maya',
  email: 'maya@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'ML',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserC: User = {
  id: 'usr-c',
  fullName: 'Ravi Rao',
  username: 'ravi',
  email: 'ravi@findmycrew.app',
  avatarColor: '#2979FF',
  avatarInitials: 'RR',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockRoom1: Room = {
  id: 'room-crit-1',
  name: 'Hyderabad Crew',
  description: 'Routing and chat persistence room 1',
  inviteCode: 'HYD-1111',
  iconName: 'compass',
  accentColor: '#789579',
  createdByUserId: 'usr-a',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 3,
  activeMemberCount: 3,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
};

const mockRoom2: Room = {
  id: 'room-crit-2',
  name: 'Campus Study Group',
  description: 'Routing and chat persistence room 2',
  inviteCode: 'STU-2222',
  iconName: 'walk',
  accentColor: '#4F8460',
  createdByUserId: 'usr-a',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
};

const mockSharedDestNew: RoomDestination = {
  roomId: 'room-crit-1',
  sharedByUserId: 'usr-a',
  sharedByName: 'Alex Mercer',
  placeId: 'osm-hitec',
  name: 'HITEC City Hub',
  address: 'Madhapur, Hyderabad',
  latitude: 17.4435,
  longitude: 78.3772,
  messageId: 'msg-dest-new',
  updatedAt: '2026-12-16T10:00:00Z',
};

let mockActiveAuthUser: User = mockUserB;
let mockActiveRoomDestination: RoomDestination | null = mockSharedDestNew;
let mockMessagesByRoom: Record<string, RoomChatMessage[]> = {};
let mockChatListeners = new Map<string, Set<(evt: RoomChatEvent) => void>>();
let mockWatchCallback: ((loc: any) => void) | null = null;

jest.mock('../services/api/restAuthClient', () => {
  const actual = jest.requireActual('../services/api/restAuthClient');
  const actualMock = jest.requireActual('../services/api/mockApiClient');
  return {
    ...actual,
    restAuthApiService: {
      ...actualMock.mockAuthApiService,
      getCurrentUser: jest.fn(async () => mockActiveAuthUser),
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
    getRooms: jest.fn(async () => [mockRoom1, mockRoom2]),
    getRoomDetails: jest.fn(async (roomId: string) => ({
      room: roomId === 'room-crit-2' ? mockRoom2 : mockRoom1,
      members: [
        {
          id: 'm-a',
          roomId,
          userId: 'usr-a',
          user: mockUserA,
          role: 'ADMIN',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#789579',
          lastSeenAt: '2026-12-16T10:00:00Z',
        },
        {
          id: 'm-b',
          roomId,
          userId: 'usr-b',
          user: mockUserB,
          role: 'MEMBER',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#4F8460',
          lastSeenAt: '2026-12-16T10:00:00Z',
        },
        {
          id: 'm-c',
          roomId,
          userId: 'usr-c',
          user: mockUserC,
          role: 'MEMBER',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'ONLINE',
          isSharingLocation: true,
          online: true,
          markerColor: '#2979FF',
          lastSeenAt: '2026-12-16T10:00:00Z',
        },
      ],
      invitations: [],
    })),
    getRecentActivity: jest.fn(async () => []),
    getPendingJoinRequests: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/locationApi', () => {
  const actual = jest.requireActual('../services/api/locationApi');
  return {
    ...actual,
    locationApiService: {
      ...actual.locationApiService,
      getRoomLocationsSnapshot: jest.fn(async (roomId: string) => ({
        roomId,
        roomName: roomId === 'room-crit-2' ? mockRoom2.name : mockRoom1.name,
        totalMembers: 3,
        sharingMemberCount: 3,
        liveMemberCount: 3,
        serverTime: '2026-12-16T10:00:00Z',
        activeDestination: roomId === 'room-crit-1' ? mockActiveRoomDestination : null,
        members: [
          {
            userId: 'usr-a',
            fullName: 'Alex Mercer',
            username: 'alex',
            avatarColor: '#789579',
            avatarInitials: 'AM',
            markerColor: '#789579',
            sharingEnabled: true,
            status: 'LIVE',
            online: true,
            latitude: 17.4401,
            longitude: 78.3489,
            accuracy: 6,
            quality: 'HIGH',
            altitude: 510,
            speed: 0,
            heading: 0,
            deviceTimestamp: '2026-12-16T10:00:00Z',
            serverReceivedAt: '2026-12-16T10:00:00Z',
            updateSequence: 1,
            buffered: false,
            placeLabel: 'Gachibowli',
          },
          {
            userId: 'usr-b',
            fullName: 'Maya Lin',
            username: 'maya',
            avatarColor: '#4F8460',
            avatarInitials: 'ML',
            markerColor: '#4F8460',
            sharingEnabled: false,
            status: 'SHARING_DISABLED',
            online: false,
            latitude: null,
            longitude: null,
            accuracy: null,
            quality: 'UNAVAILABLE',
            altitude: null,
            speed: null,
            heading: null,
            deviceTimestamp: null,
            serverReceivedAt: null,
            updateSequence: 0,
            buffered: false,
            placeLabel: null,
          },
        ],
      })),
      getSharingStatus: jest.fn(async () => ({
        sharingEnabled: false,
        activeRoomCount: 1,
        activeRoomIds: ['room-crit-1'],
        status: 'SHARING_DISABLED',
        lastUpdated: null,
        latestLocation: null,
      })),
      updateLocation: jest.fn(async () => undefined),
      startSharing: jest.fn(async () => undefined),
      stopSharing: jest.fn(async () => undefined),
    },
  };
});

jest.mock('../services/api/destinationApi', () => ({
  destinationApiService: {
    getRoomDestination: jest.fn(async (roomId: string) =>
      roomId === 'room-crit-1' ? mockActiveRoomDestination : null
    ),
    shareRoomDestination: jest.fn(async () => ({
      destination: mockActiveRoomDestination ?? mockSharedDestNew,
      message: null,
    })),
    clearRoomDestination: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async (): Promise<ChatRoomSummary[]> => [
      {
        roomId: 'room-crit-1',
        roomName: 'Hyderabad Crew',
        description: 'Routing and chat persistence room 1',
        iconName: 'compass',
        accentColor: '#789579',
        currentUserRole: 'ADMIN',
        memberCount: 3,
        activeMemberCount: 3,
        onlineMemberCount: 2,
        lastMessage:
          mockMessagesByRoom['room-crit-1']?.[
            (mockMessagesByRoom['room-crit-1']?.length ?? 0) - 1
          ] ?? null,
        unreadCount: 0,
        lastReadSeq: 45,
        latestActivityAt: '2026-12-16T10:00:00Z',
      },
      {
        roomId: 'room-crit-2',
        roomName: 'Campus Study Group',
        description: 'Room 2',
        iconName: 'walk',
        accentColor: '#4F8460',
        currentUserRole: 'ADMIN',
        memberCount: 2,
        activeMemberCount: 2,
        onlineMemberCount: 1,
        lastMessage:
          mockMessagesByRoom['room-crit-2']?.[
            (mockMessagesByRoom['room-crit-2']?.length ?? 0) - 1
          ] ?? null,
        unreadCount: 0,
        lastReadSeq: 5,
        latestActivityAt: '2026-12-16T09:00:00Z',
      },
    ]),
    getRoomMessages: jest.fn(
      async (
        roomId: string,
        opts: { beforeSeq?: number | null; limit?: number } = {}
      ) => {
        const list = [...(mockMessagesByRoom[roomId] ?? [])].sort(
          (a, b) => a.messageSeq - b.messageSeq
        );
        const limit = opts.limit ?? 35;
        const eligible =
          opts.beforeSeq != null
            ? list.filter((m) => m.messageSeq < (opts.beforeSeq ?? 0))
            : list;
        const startIdx = Math.max(0, eligible.length - limit);
        const slice = eligible.slice(startIdx);
        return {
          roomId,
          messages: slice,
          hasMore: startIdx > 0,
          nextCursorSeq: slice.length > 0 && startIdx > 0 ? slice[0].messageSeq : null,
          unreadCount: 0,
          lastReadSeq: slice.length > 0 ? slice[slice.length - 1].messageSeq : 0,
        };
      }
    ),
    sendMessage: jest.fn(),
    markRoomAsRead: jest.fn(async (roomId: string, upToSeq?: number) => ({
      roomId,
      userId: mockActiveAuthUser.id,
      lastReadSeq: upToSeq ?? 45,
      unreadCount: 0,
      readAt: '2026-12-16T10:01:00Z',
    })),
    getRoomMembers: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    listIncomingInvitations: jest.fn(async () => []),
    listRoomInvitations: jest.fn(async () => []),
    searchInvitableUsers: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    getNotifications: jest.fn(async () => ({ items: [], unreadCount: 0 })),
    getPreferences: jest.fn(async () => ({
      notificationsEnabled: true,
      roomMembershipAlerts: true,
      locationSharingAlerts: true,
      offlineSyncAlerts: true,
      extendedOfflineAlerts: true,
    })),
    registerDeviceToken: jest.fn(async () => undefined),
    unregisterDeviceToken: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/websocket/locationWebSocketClient', () => {
  const actual = jest.requireActual('../services/websocket/locationWebSocketClient');
  return {
    ...actual,
    locationWebSocketClient: {
      connect: jest.fn(async () => undefined),
      ensureConnected: jest.fn(async () => undefined),
      retryConnection: jest.fn(async () => undefined),
      disconnect: jest.fn(async () => undefined),
      reconnectKeepingSubscriptions: jest.fn(async () => undefined),
      subscribeRoomLocations: jest.fn(() => jest.fn()),
      subscribeRoomChat: jest.fn((roomId: string, cb: (evt: RoomChatEvent) => void) => {
        if (!mockChatListeners.has(roomId)) {
          mockChatListeners.set(roomId, new Set());
        }
        mockChatListeners.get(roomId)!.add(cb);
        return () => {
          mockChatListeners.get(roomId)?.delete(cb);
        };
      }),
      publishChatMessage: jest.fn(() => true),
      publishChatRead: jest.fn(() => true),
      publishChatDelivered: jest.fn(() => true),
      publishLocationUpdate: jest.fn(() => true),
      publishStartSharing: jest.fn(() => true),
      publishStopSharing: jest.fn(() => true),
      subscribeErrors: jest.fn(() => jest.fn()),
      subscribeSessionReplaced: jest.fn(() => jest.fn()),
      subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
        cb('CONNECTED');
        return () => undefined;
      }),
      isConnected: jest.fn(() => true),
      getState: jest.fn(() => 'CONNECTED'),
      getConnectionState: jest.fn(() => 'CONNECTED'),
      getRetryAttempt: jest.fn(() => 0),
      getMaxRetryAttempts: jest.fn(() => 6),
      hasLocationListeners: jest.fn(() => false),
      setNetworkOnline: jest.fn(),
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

function buildThreadMessages(
  roomId: string,
  count: number,
  options: { withOffscreenAndVisibleImages?: boolean } = {}
): RoomChatMessage[] {
  const baseMs = Date.parse('2026-12-16T08:00:00Z');
  const msgs: RoomChatMessage[] = [];
  for (let i = 1; i <= count; i++) {
    const isOffscreenImg = Boolean(options.withOffscreenAndVisibleImages && i === 2);
    const isVisibleImg = Boolean(options.withOffscreenAndVisibleImages && i === count - 1);
    const isImg = isOffscreenImg || isVisibleImg;
    msgs.push({
      id: `msg-${roomId}-${i}`,
      roomId,
      senderId: i % 2 === 0 ? 'usr-a' : 'usr-b',
      senderName: i % 2 === 0 ? 'Alex Mercer' : 'Maya Lin',
      senderUsername: i % 2 === 0 ? 'alex' : 'maya',
      senderAvatarColor: i % 2 === 0 ? '#789579' : '#4F8460',
      senderAvatarInitials: i % 2 === 0 ? 'AM' : 'ML',
      messageType: isImg ? 'IMAGE' : 'TEXT',
      content: isImg ? `Photo #${i}` : `Thread item #${i}`,
      mediaUrl: isImg ? `/api/media/${roomId}-img-${i}` : null,
      messageSeq: i,
      deliveryStatus: 'READ',
      createdAt: new Date(baseMs + i * 30_000).toISOString(),
    });
  }
  return msgs;
}

describe('Critical Regression Suite — Per-Member Routing (Bug 1) & WhatsApp Chat Persistence (Bug 2)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await chatStateStorage.clearUserChatState('usr-a');
    await chatStateStorage.clearUserChatState('usr-b');
    await chatStateStorage.clearUserChatState('usr-c');
    mockActiveAuthUser = mockUserB;
    mockActiveRoomDestination = mockSharedDestNew;
    mockRouteParams = { roomId: 'room-crit-1' };
    mockChatListeners.clear();
    mockWatchCallback = null;
    mockMessagesByRoom = {};
    globalThis.fetch = originalFetch;

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.watchPositionAsync as jest.Mock).mockImplementation(
      async (_opts: unknown, cb: (loc: any) => void) => {
        mockWatchCallback = cb;
        return { remove: jest.fn() };
      }
    );
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // =========================================================================
  // BUG 1 — PER-MEMBER INDIVIDUAL DESTINATION ROUTING
  // =========================================================================

  it('Bug 1 (Scenarios 1-3, 6): tapping chat destination computes separate road routes from User B vs User C own GPS even when sharing toggle is OFF', async () => {
    const destOldMsg: RoomChatMessage = {
      id: 'msg-dest-old',
      roomId: 'room-crit-1',
      senderId: 'usr-a',
      senderName: 'Alex Mercer',
      senderUsername: 'alex',
      senderAvatarColor: '#789579',
      senderAvatarInitials: 'AM',
      messageType: 'DESTINATION',
      content: 'Banjara Hills, Hyderabad',
      placeLabel: 'KBR Park Gate',
      latitude: 17.4239,
      longitude: 78.4138,
      messageSeq: 10,
      deliveryStatus: 'READ',
      createdAt: '2026-12-16T09:00:00Z',
    };
    const destNewMsg: RoomChatMessage = {
      id: 'msg-dest-new',
      roomId: 'room-crit-1',
      senderId: 'usr-a',
      senderName: 'Alex Mercer',
      senderUsername: 'alex',
      senderAvatarColor: '#789579',
      senderAvatarInitials: 'AM',
      messageType: 'DESTINATION',
      content: 'Madhapur, Hyderabad',
      placeLabel: 'HITEC City Hub',
      latitude: 17.4435,
      longitude: 78.3772,
      messageSeq: 11,
      deliveryStatus: 'READ',
      createdAt: '2026-12-16T10:00:00Z',
    };
    mockMessagesByRoom['room-crit-1'] = [destOldMsg, destNewMsg];

    const chatNav = {
      navigate: mockNavigate,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    } as any;

    const chatView = await render(
      <Providers>
        <RoomChatScreen
          navigation={chatNav}
          route={{
            key: 'RoomChat-crit',
            name: 'RoomChat',
            params: { roomId: 'room-crit-1' },
          }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(chatView.getByTestId('chat-dest-open-msg-dest-old')).toBeTruthy();
      expect(chatView.getByTestId('chat-dest-open-msg-dest-new')).toBeTruthy();
    });

    await fireEvent.press(chatView.getByTestId('chat-dest-open-msg-dest-old'));
    expect(mockNavigate).toHaveBeenCalledWith('MainTabs', {
      screen: 'MapTab',
      params: expect.objectContaining({
        roomId: 'room-crit-1',
        targetMessageId: 'msg-dest-old',
        targetMessageType: 'DESTINATION',
        targetLatitude: 17.4239,
        targetLongitude: 78.4138,
        targetLabel: 'KBR Park Gate',
        targetAddress: 'Banjara Hills, Hyderabad',
        targetSharedByName: 'Alex Mercer',
      }),
    });

    // User B (located at 17.4326, 78.4071) opens the SAME destination -> route starts at 17.4326
    const capturedDirectionCalls: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/directions')) {
        capturedDirectionCalls.push(url);
        const isUserB = url.includes('17.4326');
        const dist = isUserB ? 7400 : 9800;
        const dur = isUserB ? 840 : 1140;
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              source: 'google',
              mode: 'driving',
              routes: [
                {
                  routeId: isUserB ? 'g-user-b' : 'g-user-c',
                  routeIndex: 0,
                  selected: true,
                  color: '#2979FF',
                  summary: isUserB ? 'Jubilee Rd' : 'Kukatpally Hwy',
                  distanceMeters: dist,
                  durationSeconds: dur,
                  coordinates: [
                    {
                      latitude: isUserB ? 17.4326 : 17.4875,
                      longitude: isUserB ? 78.4071 : 78.3953,
                    },
                    { latitude: 17.438, longitude: 78.391 },
                    { latitude: 17.4435, longitude: 78.3772 },
                  ],
                },
              ],
            }),
        };
      }
      return { ok: true, status: 200, text: async () => '{}' };
    }) as unknown as typeof fetch;

    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 17.4326,
        longitude: 78.4071,
        accuracy: 7,
        altitude: 510,
        speed: 0,
        heading: 0,
      },
      timestamp: Date.now(),
    });
    mockRouteParams = {
      roomId: 'room-crit-1',
      targetMessageId: 'msg-dest-new',
      targetMessageType: 'DESTINATION',
      targetLatitude: 17.4435,
      targetLongitude: 78.3772,
      targetLabel: 'HITEC City Hub',
      targetAddress: 'Madhapur, Hyderabad',
    };

    const userBMap = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(capturedDirectionCalls.some((u) => u.includes('originLat=17.4326'))).toBe(true);
      expect(userBMap.getAllByText(/Your Route · 7\.4 km · 14 min/).length).toBeGreaterThanOrEqual(1);
    });
    // Must NEVER request User A's peer origin (17.4401) on User B's map
    expect(capturedDirectionCalls.some((u) => u.includes('17.4401'))).toBe(false);

    // Now switch active device to User C (different GPS: 17.4875, 78.3953) opening SAME destination
    mockActiveAuthUser = mockUserC;
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 17.4875,
        longitude: 78.3953,
        accuracy: 8,
        altitude: 520,
        speed: 0,
        heading: 0,
      },
      timestamp: Date.now(),
    });

    const userCMap = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(capturedDirectionCalls.some((u) => u.includes('originLat=17.4875'))).toBe(true);
      expect(userCMap.getAllByText(/Your Route · 9\.8 km · 19 min/).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('Bug 1 (Scenarios 4, 5): routes older tapped destination instead of latest, dismisses back to room destination, and recalculates as GPS moves', async () => {
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 17.41,
        longitude: 78.42,
        accuracy: 5,
        altitude: 500,
        speed: 4,
        heading: 120,
      },
      timestamp: Date.now(),
    });

    const requestedUrls: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/directions')) {
        requestedUrls.push(url);
        const isOldTarget = url.includes('destLat=17.4239');
        const isMovedOrigin = url.includes('originLat=17.418');
        const dist = isOldTarget ? (isMovedOrigin ? 1900 : 2600) : 5100;
        const dur = isOldTarget ? (isMovedOrigin ? 240 : 360) : 600;
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              source: 'osrm',
              mode: 'driving',
              routes: [
                {
                  routeId: isOldTarget ? 'old-dest-route' : 'latest-dest-route',
                  routeIndex: 0,
                  selected: true,
                  color: '#2979FF',
                  summary: isOldTarget ? 'Old Pin Route' : 'Latest Hub Route',
                  distanceMeters: dist,
                  durationSeconds: dur,
                  coordinates: [
                    { latitude: isMovedOrigin ? 17.418 : 17.41, longitude: 78.42 },
                    { latitude: 17.416, longitude: 78.416 },
                    { latitude: isOldTarget ? 17.4239 : 17.4435, longitude: isOldTarget ? 78.4138 : 78.3772 },
                  ],
                },
              ],
            }),
        };
      }
      return { ok: true, status: 200, text: async () => '{}' };
    }) as unknown as typeof fetch;

    // Open an OLDER destination from chat even though room activeDestination points to HITEC City Hub
    mockRouteParams = {
      roomId: 'room-crit-1',
      targetMessageId: 'msg-dest-old',
      targetMessageType: 'DESTINATION',
      targetLatitude: 17.4239,
      targetLongitude: 78.4138,
      targetLabel: 'KBR Park Gate',
      targetAddress: 'Banjara Hills, Hyderabad',
    };

    const view = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(view.getAllByText('KBR Park Gate').length).toBeGreaterThanOrEqual(1);
      expect(requestedUrls.some((u) => u.includes('destLat=17.4239'))).toBe(true);
      expect(view.getAllByText(/Your Route · 2\.6 km · 6 min/).length).toBeGreaterThanOrEqual(1);
    });

    // Simulate User B physically moving >25m -> live GPS watch fires -> route must recalculate with new origin
    expect(mockWatchCallback).not.toBeNull();
    await act(async () => {
      mockWatchCallback?.({
        coords: {
          latitude: 17.418,
          longitude: 78.42,
          accuracy: 5,
          altitude: 500,
          speed: 5,
          heading: 10,
        },
        timestamp: Date.now() + 12000,
        mocked: false,
      });
    });

    await waitFor(() => {
      expect(requestedUrls.some((u) => u.includes('originLat=17.418'))).toBe(true);
      expect(view.getAllByText(/Your Route · 1\.9 km · 4 min/).length).toBeGreaterThanOrEqual(1);
    });

    // Dismissing tapped older destination returns cleanly to room's latest active destination & recalculates
    await fireEvent.press(view.getByTestId('map-chat-target-dismiss-btn'));
    await waitFor(() => {
      expect(view.getAllByText('HITEC City Hub').length).toBeGreaterThanOrEqual(1);
      expect(requestedUrls.some((u) => u.includes('destLat=17.4435'))).toBe(true);
      expect(view.getAllByText(/Your Route · 5\.1 km · 10 min/).length).toBeGreaterThanOrEqual(1);
    });
  });

  it('Bug 1 (Scenario 7): handles GPS denied gracefully without falling back to peer member coordinates', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
      granted: false,
      canAskAgain: true,
    });
    const deniedCalls: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      deniedCalls.push(String(input));
      return { ok: true, status: 200, text: async () => '{}' };
    }) as unknown as typeof fetch;

    const deniedView = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );
    await waitFor(() => {
      expect(deniedView.getByTestId('map-route-enable-gps-btn')).toBeTruthy();
      expect(deniedView.getAllByText(/Grant location permission/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(deniedCalls.filter((u) => u.includes('/directions'))).toHaveLength(0);
  });

  it('Bug 1 (Scenarios 8-9): handles routing outage + retry recovery, walking mode switch, and AbortController cancellation', async () => {
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValue({
      coords: {
        latitude: 17.4326,
        longitude: 78.4071,
        accuracy: 6,
        altitude: 510,
        speed: 0,
        heading: 0,
      },
      timestamp: Date.now(),
    });

    let shouldFailRouting = true;
    let recoveredCallCount = 0;
    globalThis.fetch = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      const isRouteUrl =
        url.includes('/directions') ||
        url.includes('project-osrm.org') ||
        url.includes('openstreetmap.de');
      if (isRouteUrl) {
        if (shouldFailRouting) {
          return Promise.resolve({
            ok: false,
            status: 503,
            text: async () =>
              JSON.stringify({
                code: 'ROUTING_UNAVAILABLE',
                message: 'Routing temporarily offline',
              }),
          });
        }
        recoveredCallCount += 1;
        if (url.includes('mode=walking')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                source: 'osrm',
                mode: 'walking',
                routes: [
                  {
                    routeId: 'walk-ok',
                    routeIndex: 0,
                    selected: true,
                    color: '#2979FF',
                    summary: 'Footpath',
                    distanceMeters: 6200,
                    durationSeconds: 4500,
                    coordinates: [
                      { latitude: 17.4326, longitude: 78.4071 },
                      { latitude: 17.4435, longitude: 78.3772 },
                    ],
                  },
                ],
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              source: 'osrm',
              mode: 'driving',
              routes: [
                {
                  routeId: 'drive-ok',
                  routeIndex: 0,
                  selected: true,
                  color: '#2979FF',
                  summary: 'Recovered Road',
                  distanceMeters: 7400,
                  durationSeconds: 840,
                  coordinates: [
                    { latitude: 17.4326, longitude: 78.4071 },
                    { latitude: 17.438, longitude: 78.39 },
                    { latitude: 17.4435, longitude: 78.3772 },
                  ],
                },
              ],
            }),
        });
      }
      return Promise.resolve({ ok: true, status: 200, text: async () => '{}' });
    }) as unknown as typeof fetch;

    const retryView = await render(
      <Providers>
        <LiveMapScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(retryView.getByTestId('map-route-retry-btn')).toBeTruthy();
    });

    shouldFailRouting = false;
    await fireEvent.press(retryView.getByTestId('map-route-retry-btn'));
    await waitFor(() => {
      expect(recoveredCallCount).toBeGreaterThanOrEqual(1);
      expect(retryView.getAllByText(/Your Route · 7\.4 km · 14 min/).length).toBeGreaterThanOrEqual(1);
    });

    await fireEvent.press(retryView.getByTestId('map-travel-mode-walking'));
    await waitFor(() => {
      expect(retryView.getAllByText(/Your Route · 6\.2 km · 1h 15m/).length).toBeGreaterThanOrEqual(1);
    });

    // Verify AbortController cancels stale routing calls cleanly without returning stale route
    const { fetchRoadRoutesToDestination } = require('../services');
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await expect(
      fetchRoadRoutesToDestination(
        { latitude: 17.4326, longitude: 78.4071 },
        { latitude: 17.4435, longitude: 78.3772 },
        'driving',
        abortCtrl.signal
      )
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  // =========================================================================
  // BUG 2 — WHATSAPP-STYLE CHAT PERSISTENCE, RESTORATION & PROGRESSIVE IMAGES
  // =========================================================================

  it('Bug 2 (Scenarios A, B, C, E): opens latest messages at bottom, persists reading position per room across back/reopen & restart, preserves scrolled-up spot on new WS message, and isolates rooms', async () => {
    mockMessagesByRoom['room-crit-1'] = buildThreadMessages('room-crit-1', 45);
    mockMessagesByRoom['room-crit-2'] = buildThreadMessages('room-crit-2', 8);

    const navProp = {
      navigate: mockNavigate,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    } as any;

    const screen1 = await render(
      <Providers>
        <RoomChatScreen
          navigation={navProp}
          route={{ key: 'RC-1', name: 'RoomChat', params: { roomId: 'room-crit-1' } }}
        />
      </Providers>
    );

    // Scenario A: newest messages loaded & rendered immediately (never starting at #1 without #45)
    await waitFor(() => {
      expect(screen1.getByText('Thread item #45')).toBeTruthy();
      expect(screen1.getByText('Thread item #11')).toBeTruthy();
      expect(screen1.queryByText('Thread item #10')).toBeNull();
    });

    // Scenario B: User scrolls up into history and triggers older page load -> saves scrolled-up reading offset
    await act(async () => {
      fireEvent.press(screen1.getByTestId('chat-load-older-btn'));
    });
    await waitFor(() => {
      expect(screen1.getByText('Thread item #1')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.scroll(screen1.getByTestId('chat-messages-list'), {
        nativeEvent: {
          contentOffset: { x: 0, y: 420 },
          contentSize: { width: 390, height: 2400 },
          layoutMeasurement: { width: 390, height: 640 },
        },
      });
    });

    // Scenario C: Incoming WS message arrives while user is scrolled up -> appends msg #46 & shows scroll-to-bottom pill
    await act(async () => {
      mockChatListeners.get('room-crit-1')?.forEach((fn) =>
        fn({
          eventType: 'MESSAGE_CREATED',
          roomId: 'room-crit-1',
          eventTimestamp: '2026-12-16T10:05:00Z',
          message: {
            id: 'msg-room-crit-1-46',
            roomId: 'room-crit-1',
            senderId: 'usr-a',
            senderName: 'Alex Mercer',
            senderUsername: 'alex',
            senderAvatarColor: '#789579',
            senderAvatarInitials: 'AM',
            messageType: 'TEXT',
            content: 'Live WS message while scrolled up #46',
            messageSeq: 46,
            deliveryStatus: 'DELIVERED',
            createdAt: '2026-12-16T10:05:00Z',
          },
        })
      );
    });

    await waitFor(() => {
      expect(screen1.getByTestId('chat-scroll-bottom-btn')).toBeTruthy();
      const rows = screen1.getByTestId('chat-messages-list').props.data as Array<{
        kind: string;
        message?: RoomChatMessage;
      }>;
      const msgIds = rows.filter((r) => r.kind === 'message').map((r) => r.message?.id);
      expect(msgIds).toHaveLength(46);
      expect(msgIds[0]).toBe('msg-room-crit-1-1');
      expect(msgIds[45]).toBe('msg-room-crit-1-46');
    });

    // Press Back / unmount first session (forces flush of reading position + thread cache)
    await act(async () => {
      screen1.unmount();
      await new Promise((r) => setTimeout(r, 240));
    });

    // Verify reading state persisted to storage cleanly for room-crit-1 (atBottom: false, scrollOffset: 420)
    const persisted = await chatStateStorage.loadUserChatState('usr-b');
    expect(persisted.readingPositions['room-crit-1']).toBeDefined();
    expect(persisted.readingPositions['room-crit-1'].atBottom).toBe(false);
    expect(persisted.readingPositions['room-crit-1'].scrollOffset).toBe(420);
    expect(persisted.cachedThreads['room-crit-1'].messages.some((m) => m.id === 'msg-room-crit-1-46')).toBe(true);
    expect(persisted.readingPositions['room-crit-2']).toBeUndefined();

    // Scenario E: Full ChatProvider remount (app restart simulation) -> reopen Room 1 restores scrolled-up spot
    // without flashing loading skeleton & keeping older loaded messages (#1) + new msg (#46)
    const reopenedRoom1 = await render(
      <Providers>
        <RoomChatScreen
          navigation={navProp}
          route={{ key: 'RC-1-reopen', name: 'RoomChat', params: { roomId: 'room-crit-1' } }}
        />
      </Providers>
    );

    const afterOpenStorage = await chatStateStorage.loadUserChatState('usr-b');
    expect(afterOpenStorage.readingPositions['room-crit-1']?.atBottom).toBe(false);

    await waitFor(() => {
      expect(reopenedRoom1.getByText('Thread item #1')).toBeTruthy();
      expect(reopenedRoom1.getByTestId('chat-scroll-bottom-btn')).toBeTruthy();
      expect(reopenedRoom1.queryByTestId('chat-room-loading')).toBeNull();
    });

    // Pressing Scroll to Bottom returns to bottom state & updates saved atBottom: true
    await fireEvent.press(reopenedRoom1.getByTestId('chat-scroll-bottom-btn'));
    await waitFor(() => {
      expect(reopenedRoom1.queryByTestId('chat-scroll-bottom-btn')).toBeNull();
    });
    const afterBottomPos = await chatStateStorage.loadUserChatState('usr-b');
    expect(afterBottomPos.readingPositions['room-crit-1']?.atBottom).toBe(true);
    await act(async () => {
      reopenedRoom1.unmount();
    });

    // Opening Room 2 stays completely isolated from Room 1
    const room2View = await render(
      <Providers>
        <RoomChatScreen
          navigation={navProp}
          route={{ key: 'RC-2', name: 'RoomChat', params: { roomId: 'room-crit-2' } }}
        />
      </Providers>
    );
    await waitFor(() => {
      expect(room2View.getByText('Thread item #8')).toBeTruthy();
      expect(room2View.queryByTestId('chat-scroll-bottom-btn')).toBeNull();
    });
  });

  it('Bug 2 (Scenario D): renders text before media gate opens, prioritizes visible images over offscreen placeholders, and shows retry on failed image', async () => {
    const getSizeSpy = jest
      .spyOn(Image, 'getSize')
      .mockImplementation((_uri, onSuccess) => {
        onSuccess(800, 1200);
      });

    mockMessagesByRoom['room-crit-1'] = buildThreadMessages('room-crit-1', 28, {
      withOffscreenAndVisibleImages: true,
    });

    const navProp = {
      navigate: mockNavigate,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    } as any;

    const chatView = await render(
      <Providers>
        <RoomChatScreen
          navigation={navProp}
          route={{ key: 'RC-img', name: 'RoomChat', params: { roomId: 'room-crit-1' } }}
        />
      </Providers>
    );

    // Frame 1 / Text settles + visible bottom-window image (#27) loads while offscreen image (#2) holds placeholder
    await waitFor(() => {
      expect(chatView.getByText('Thread item #28')).toBeTruthy();
      expect(chatView.getByTestId('chat-msg-image-msg-room-crit-1-27')).toBeTruthy();
      expect(chatView.getByTestId('chat-msg-image-msg-room-crit-1-2-placeholder')).toBeTruthy();
    });
    // Image.getSize should only have been invoked for the visible image (#27), NOT offscreen #2
    expect(getSizeSpy).toHaveBeenCalledTimes(1);
    expect(getSizeSpy.mock.calls[0][0]).toContain('room-crit-1-img-27');

    // Simulate failed image recovery in ChatAttachmentImage without crashing thread
    const errOnPress = jest.fn();
    const standalone = await render(
      <SafeAreaProvider initialMetrics={safeAreaMetrics}>
        <ThemeProvider>
          <ChatAttachmentImage
            uri="http://localhost:8080/api/media/broken-img"
            onPress={errOnPress}
            testID="broken-img"
            touchTestID="broken-img-touch"
          />
        </ThemeProvider>
      </SafeAreaProvider>
    );

    await act(async () => {
      fireEvent(standalone.getByTestId('broken-img'), 'error');
    });
    await waitFor(() => {
      expect(standalone.getByText(/Image unavailable · Tap to retry/i)).toBeTruthy();
    });

    await fireEvent.press(standalone.getByTestId('broken-img-touch'));
    await waitFor(() => {
      expect(standalone.getByTestId('broken-img')).toBeTruthy();
    });
  });
});
