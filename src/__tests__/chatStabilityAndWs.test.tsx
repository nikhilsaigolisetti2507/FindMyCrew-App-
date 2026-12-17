import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Client } from '@stomp/stompjs';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
  formatChatError,
} from '../context';
import { ChatHomeScreen } from '../screens/Chat/ChatHomeScreen';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { ApiRequestError } from '../services/api/httpClient';
import { chatApiService } from '../services/api/chatApi';
import { roomApiService } from '../services/api/roomApi';
import { LocationWebSocketClient } from '../services/websocket/locationWebSocketClient';
import { tokenStorage } from '../services/storage/tokenStorage';
import { ChatRoomSummary, RoomChatEvent, RoomChatMessage } from '../types';

type StompClientConfig = NonNullable<ConstructorParameters<typeof Client>[0]>;

const mockConnListeners = new Set<(state: string) => void>();
const mockChatListenerSets = new Map<string, Set<(event: RoomChatEvent) => void>>();
const mockChatCallbacks = {
  get: (roomId: string) => (event: RoomChatEvent) => {
    mockChatListenerSets.get(roomId)?.forEach((fn) => fn(event));
  },
  has: (roomId: string) => (mockChatListenerSets.get(roomId)?.size ?? 0) > 0,
  clear: () => mockChatListenerSets.clear(),
};
let mockWsConnected = false;
let mockWsState = 'DISCONNECTED';
const mockRetryConnection = jest.fn(async () => undefined);
const mockEnsureConnected = jest.fn(async () => undefined);
const mockConnect = jest.fn(async () => undefined);
const mockDisconnect = jest.fn(async (_clearSubs?: boolean) => undefined);
const mockSetNetworkOnline = jest.fn((_online: boolean) => undefined);

jest.mock('../services/websocket/locationWebSocketClient', () => {
  const actual = jest.requireActual(
    '../services/websocket/locationWebSocketClient'
  );
  return {
    ...actual,
    locationWebSocketClient: {
      getState: jest.fn(() => mockWsState),
      getRetryAttempt: jest.fn(() => (mockWsState === 'RECONNECTING' ? 2 : 0)),
      getMaxRetryAttempts: jest.fn(() => 6),
      isConnected: jest.fn(() => mockWsConnected),
      hasLocationListeners: jest.fn(() => false),
      setNetworkOnline: (online: boolean) => mockSetNetworkOnline(online),
      subscribeConnectionState: jest.fn((cb: (state: string) => void) => {
        mockConnListeners.add(cb);
        cb(mockWsState);
        return () => {
          mockConnListeners.delete(cb);
        };
      }),
      subscribeErrors: jest.fn(() => jest.fn()),
      connect: () => mockConnect(),
      ensureConnected: () => mockEnsureConnected(),
      retryConnection: () => mockRetryConnection(),
      disconnect: (clearSubs?: boolean) => mockDisconnect(clearSubs),
      reconnectKeepingSubscriptions: jest.fn(async () => undefined),
      subscribeRoomLocations: jest.fn(() => jest.fn()),
      subscribeRoomChat: jest.fn(
        (roomId: string, cb: (event: RoomChatEvent) => void) => {
          let listeners = mockChatListenerSets.get(roomId);
          if (!listeners) {
            listeners = new Set();
            mockChatListenerSets.set(roomId, listeners);
          }
          listeners.add(cb);
          return () => {
            listeners?.delete(cb);
          };
        }
      ),
      publishLocationUpdate: jest.fn(() => true),
      publishStartSharing: jest.fn(() => true),
      publishStopSharing: jest.fn(() => true),
      publishChatMessage: jest.fn(() => false),
      publishChatRead: jest.fn(() => false),
    },
  };
});

const mockUserA = {
  id: 'usr-a',
  fullName: 'Alex Mercer',
  username: 'alex.mercer',
  email: 'alex@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'AM',
  createdAt: '2026-12-10T08:00:00Z',
};

let mockAuthExpired = false;
jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual(
    '../services/api/mockApiClient'
  );
  return {
    restAuthApiService: {
      ...mockAuthApiService,
      getCurrentUser: jest.fn(async () => {
        if (mockAuthExpired) {
          const { ApiRequestError: ReqErr } = jest.requireActual(
            '../services/api/httpClient'
          );
          throw new ReqErr(
            'Your session has expired. Please sign in again.',
            401,
            false,
            undefined,
            'TOKEN_EXPIRED'
          );
        }
        return mockUserA;
      }),
      checkHealth: jest.fn(async () => ({ reachable: true, demoEnabled: true })),
      logout: jest.fn(async () => undefined),
    },
  };
});

const mockBaseRoom = {
  id: 'room-1',
  name: 'Coastline Crew',
  description: 'Coastal drive chat',
  inviteCode: 'COAST99',
  iconName: 'compass' as const,
  accentColor: '#789579',
  createdByUserId: 'usr-a',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN' as const,
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  createdAt: '2026-12-10T09:00:00Z',
  updatedAt: '2026-12-13T10:00:00Z',
};

let mockChatRoomsData: ChatRoomSummary[] = [];
let mockFailChatRoomsOnce = false;
let mockFailMessagesOnce = false;
let mockFailSendOnce = false;
let mockMessagesStore: Record<string, RoomChatMessage[]> = {};

jest.mock('../services/api/roomApi', () => {
  const actual = jest.requireActual('../services/api/roomApi');
  return {
    ...actual,
    roomApiService: {
      getRooms: jest.fn(async () => [mockBaseRoom]),
      getRoomDetails: jest.fn(async (roomId: string) => ({
        room: { ...mockBaseRoom, id: roomId },
        members: [
          {
            id: 'mem-a',
            roomId,
            userId: 'usr-a',
            user: mockUserA,
            role: 'ADMIN',
            membershipStatus: 'ACTIVE',
            joinedAt: '2026-12-10T09:00:00Z',
            presenceStatus: 'ONLINE',
            isSharingLocation: false,
            online: true,
            lastActiveAt: '2026-12-13T10:00:00Z',
            markerColor: '#789579',
            lastSeenAt: '2026-12-13T10:00:00Z',
          },
          {
            id: 'mem-b',
            roomId,
            userId: 'usr-b',
            user: {
              id: 'usr-b',
              fullName: 'Maya Lin',
              username: 'maya.lin',
              email: 'maya@findmycrew.app',
              avatarColor: '#4F8460',
              avatarInitials: 'ML',
              createdAt: '2026-12-10T08:30:00Z',
            },
            role: 'MEMBER',
            membershipStatus: 'ACTIVE',
            joinedAt: '2026-12-10T09:10:00Z',
            presenceStatus: 'ONLINE',
            isSharingLocation: false,
            online: true,
            lastActiveAt: '2026-12-13T10:05:00Z',
            markerColor: '#4F8460',
            lastSeenAt: '2026-12-13T10:05:00Z',
          },
        ],
        invitations: [],
      })),
    },
  };
});

jest.mock('../services/api/invitationApi', () => {
  const actual = jest.requireActual('../services/api/invitationApi');
  return {
    ...actual,
    invitationApiService: {
      ...actual.invitationApiService,
      listIncomingInvitations: jest.fn(async () => []),
      getPendingInvitations: jest.fn(async () => []),
    },
  };
});

jest.mock('../services/api/locationApi', () => ({
  locationApiService: {
    getSharingStatus: jest.fn(async () => ({
      sharingEnabled: false,
      activeRoomCount: 1,
      activeRoomIds: ['room-1'],
      status: 'SHARING_DISABLED',
      lastUpdated: null,
      latestLocation: null,
    })),
    getRoomLocationsSnapshot: jest.fn(async (roomId: string) => ({
      roomId,
      members: [],
      serverTime: '2026-12-13T10:00:00Z',
    })),
    stopSharing: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    listNotifications: jest.fn(async () => ({
      items: [],
      unreadCount: 0,
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasMore: false,
    })),
    unregisterDevicePushToken: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => {
      if (mockFailChatRoomsOnce) {
        mockFailChatRoomsOnce = false;
        const { ApiRequestError: ReqErr } = jest.requireActual(
          '../services/api/httpClient'
        );
        throw new ReqErr(
          'An unexpected error occurred.',
          500,
          false,
          undefined,
          'INTERNAL_ERROR'
        );
      }
      return mockChatRoomsData;
    }),
    getRoomMessages: jest.fn(
      async (
        roomId: string,
        opts: { beforeSeq?: number | null; limit?: number } = {}
      ) => {
        if (mockFailMessagesOnce) {
          mockFailMessagesOnce = false;
          const { ApiRequestError: ReqErr } = jest.requireActual(
            '../services/api/httpClient'
          );
          throw new ReqErr(
            'An unexpected error occurred.',
            500,
            false,
            undefined,
            'INTERNAL_ERROR'
          );
        }
        const all = mockMessagesStore[roomId] ?? [];
        if (opts.beforeSeq != null) {
          const older = all.filter((m) => m.messageSeq < opts.beforeSeq!);
          return {
            roomId,
            messages: older,
            hasMore: false,
            nextCursorSeq: null,
            unreadCount: 0,
            lastReadSeq: 10,
          };
        }
        const recent = all.filter((m) => m.messageSeq >= 10);
        const hasOlder = all.some((m) => m.messageSeq < 10);
        return {
          roomId,
          messages: recent,
          hasMore: hasOlder,
          nextCursorSeq: hasOlder ? 10 : null,
          unreadCount: 1,
          lastReadSeq: 9,
        };
      }
    ),
    sendMessage: jest.fn(
      async (
        roomId: string,
        payload: { content: string; clientMessageId?: string }
      ) => {
        if (mockFailSendOnce) {
          mockFailSendOnce = false;
          const { ApiRequestError: ReqErr } = jest.requireActual(
            '../services/api/httpClient'
          );
          throw new ReqErr(
            'An unexpected error occurred.',
            500,
            false,
            undefined,
            'INTERNAL_ERROR'
          );
        }
        const msg: RoomChatMessage = {
          id: `srv-${payload.clientMessageId ?? Date.now()}`,
          roomId,
          senderId: 'usr-a',
          senderName: mockUserA.fullName,
          senderUsername: mockUserA.username,
          senderAvatarColor: mockUserA.avatarColor,
          senderAvatarInitials: mockUserA.avatarInitials,
          messageType: 'TEXT',
          content: payload.content,
          messageSeq: 12,
          clientMessageId: payload.clientMessageId,
          deliveryStatus: 'SENT',
          createdAt: '2026-12-13T10:30:00Z',
        };
        mockMessagesStore[roomId] = [...(mockMessagesStore[roomId] ?? []), msg];
        return msg;
      }
    ),
    markRoomAsRead: jest.fn(async (roomId: string, upToSeq?: number) => ({
      roomId,
      userId: 'usr-a',
      lastReadSeq: upToSeq ?? 10,
      unreadCount: 0,
      readAt: new Date().toISOString(),
    })),
    getRoomMembers: jest.fn(async () => []),
  },
}));

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeProvider>
    <SafeAreaProvider initialMetrics={SafeMetrics}>
      <ToastProvider>
        <AuthProvider>
          <CrewProvider>
            <LocationProvider>
              <LiveSyncProvider>
                <ChatProvider>{children}</ChatProvider>
              </LiveSyncProvider>
            </LocationProvider>
          </CrewProvider>
        </AuthProvider>
      </ToastProvider>
    </SafeAreaProvider>
  </ThemeProvider>
);

const flushMicrotasks = async () => {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
};

function encodeBase64Url(str: string): string {
  const b64 = globalThis.btoa(str);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const createJwtWithExpOffset = (offsetSeconds: number): string => {
  const header = encodeBase64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = encodeBase64Url(
    JSON.stringify({
      sub: 'usr-a',
      exp: Math.floor(Date.now() / 1000) + offsetSeconds,
    })
  );
  return `${header}.${payload}.sig`;
};

const emitMockWsState = (next: string) => {
  mockWsState = next;
  mockWsConnected = next === 'CONNECTED';
  mockConnListeners.forEach((cb) => cb(next));
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockAuthExpired = false;
  mockWsConnected = false;
  mockWsState = 'DISCONNECTED';
  mockConnListeners.clear();
  mockChatCallbacks.clear();
  mockFailChatRoomsOnce = false;
  mockFailMessagesOnce = false;
  mockFailSendOnce = false;
  mockChatRoomsData = [
    {
      roomId: 'room-1',
      roomName: 'Coastline Crew',
      description: 'Coastal drive chat',
      iconName: 'compass',
      accentColor: '#789579',
      currentUserRole: 'ADMIN',
      memberCount: 2,
      activeMemberCount: 2,
      onlineMemberCount: 2,
      lastMessage: {
        id: 'msg-10',
        roomId: 'room-1',
        senderId: 'usr-b',
        senderName: 'Maya Lin',
        senderUsername: 'maya.lin',
        senderAvatarColor: '#4F8460',
        senderAvatarInitials: 'ML',
        messageType: 'TEXT',
        content: 'Meet at pier 4',
        messageSeq: 10,
        deliveryStatus: 'DELIVERED',
        createdAt: '2026-12-13T10:15:00Z',
      },
      unreadCount: 1,
      lastReadSeq: 9,
      latestActivityAt: '2026-12-13T10:15:00Z',
    },
  ];
  mockMessagesStore = {
    'room-1': [
      {
        id: 'msg-9',
        roomId: 'room-1',
        senderId: 'usr-a',
        senderName: 'Alex Mercer',
        senderUsername: 'alex.mercer',
        senderAvatarColor: '#789579',
        senderAvatarInitials: 'AM',
        messageType: 'TEXT',
        content: 'Older checkpoint note',
        messageSeq: 9,
        deliveryStatus: 'READ',
        createdAt: '2026-12-12T09:00:00Z',
      },
      {
        id: 'msg-10',
        roomId: 'room-1',
        senderId: 'usr-b',
        senderName: 'Maya Lin',
        senderUsername: 'maya.lin',
        senderAvatarColor: '#4F8460',
        senderAvatarInitials: 'ML',
        messageType: 'TEXT',
        content: 'Meet at pier 4',
        messageSeq: 10,
        deliveryStatus: 'DELIVERED',
        createdAt: '2026-12-13T10:15:00Z',
      },
    ],
  };
  await tokenStorage.saveToken('valid-test-token');
});

describe('LocationWebSocketClient bounded reconnection, deduplication & auth refresh', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('prevents duplicate connections and enforces exponential backoff up to FAILED without infinite retries', async () => {
    const capturedConfigs: StompClientConfig[] = [];
    const createdClients: Client[] = [];

    const ws = new LocationWebSocketClient({
      getBrokerUrl: () => 'ws://localhost:8080/ws',
      getAuthToken: async () => createJwtWithExpOffset(3600),
      reconnectDelaysMs: [1000, 2000, 4000],
      connectTimeoutMs: 5000,
      createClient: (cfg) => {
        if (cfg) {
          capturedConfigs.push(cfg);
        }
        const inst = {
          connected: false,
          active: false,
          brokerURL: cfg?.brokerURL ?? '',
          connectHeaders: {},
          activate: jest.fn(function (this: any) {
            this.active = true;
          }),
          deactivate: jest.fn(async function (this: any) {
            this.active = false;
            this.connected = false;
          }),
          subscribe: jest.fn(() => ({ id: 'sub', unsubscribe: jest.fn() })),
          publish: jest.fn(),
        } as unknown as Client;
        createdClients.push(inst);
        return inst;
      },
    });

    const states: string[] = [];
    ws.subscribeConnectionState((s) => states.push(s));

    // Concurrent connect / ensureConnected must create ONLY 1 client
    const p1 = ws.connect().catch(() => undefined);
    const p2 = ws.ensureConnected().catch(() => undefined);
    await flushMicrotasks();
    expect(createdClients).toHaveLength(1);

    // Attempt 0 close -> schedules 1000ms retry (attempt 1)
    capturedConfigs[0]?.onWebSocketClose?.({} as any);
    await Promise.all([p1, p2]);
    expect(ws.getState()).toBe('RECONNECTING');
    expect(ws.getRetryAttempt()).toBe(1);

    await act(async () => {
      jest.advanceTimersByTime(999);
    });
    expect(createdClients).toHaveLength(1);

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    await flushMicrotasks();
    expect(createdClients).toHaveLength(2);

    // Attempt 1 close -> schedules 2000ms retry (attempt 2)
    capturedConfigs[1]?.onWebSocketClose?.({} as any);
    await flushMicrotasks();
    expect(ws.getRetryAttempt()).toBe(2);

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    await flushMicrotasks();
    expect(createdClients).toHaveLength(3);

    // Attempt 2 close -> schedules 4000ms retry (attempt 3)
    capturedConfigs[2]?.onWebSocketClose?.({} as any);
    await flushMicrotasks();
    expect(ws.getRetryAttempt()).toBe(3);

    await act(async () => {
      jest.advanceTimersByTime(4000);
    });
    await flushMicrotasks();
    expect(createdClients).toHaveLength(4);

    // Exhaust max retries -> transitions to FAILED and stops looping
    capturedConfigs[3]?.onWebSocketClose?.({} as any);
    await flushMicrotasks();
    expect(ws.getState()).toBe('FAILED');

    await act(async () => {
      jest.advanceTimersByTime(60000);
    });
    // Still 4 clients — zero further retries!
    expect(createdClients).toHaveLength(4);

    // Manual retry succeeds -> resets retryAttempt back to 0 and enters CONNECTED
    const retryP = ws.retryConnection();
    await flushMicrotasks();
    expect(createdClients).toHaveLength(5);
    (createdClients[4] as any).connected = true;
    capturedConfigs[4]?.onConnect?.({} as any);
    await retryP;

    expect(ws.isConnected()).toBe(true);
    expect(ws.getRetryAttempt()).toBe(0);
    expect(states).toContain('CONNECTED');

    await ws.disconnect(true);
    expect(ws.getState()).toBe('DISCONNECTED');
  });

  it('stops retries on logout, pauses during offline, and refreshes expired JWT automatically', async () => {
    const capturedConfigs: StompClientConfig[] = [];
    const createdClients: Client[] = [];
    const refreshMock = jest.fn(async () => createJwtWithExpOffset(3600));
    const expiredJwt = createJwtWithExpOffset(-120);

    const ws = new LocationWebSocketClient({
      getBrokerUrl: () => 'ws://localhost:8080/ws',
      getAuthToken: async () => expiredJwt,
      refreshAuthToken: refreshMock,
      reconnectDelaysMs: [1000, 2000],
      createClient: (cfg) => {
        if (cfg) {
          capturedConfigs.push(cfg);
        }
        const inst = {
          connected: false,
          active: false,
          brokerURL: cfg?.brokerURL ?? '',
          connectHeaders: {},
          activate: jest.fn(function (this: any) {
            this.active = true;
          }),
          deactivate: jest.fn(async function (this: any) {
            this.active = false;
            this.connected = false;
          }),
          subscribe: jest.fn(() => ({ id: 'sub', unsubscribe: jest.fn() })),
          publish: jest.fn(),
        } as unknown as Client;
        createdClients.push(inst);
        return inst;
      },
    });

    const connectP = ws.connect();
    await flushMicrotasks();
    expect(refreshMock).toHaveBeenCalledTimes(1);

    (createdClients[0] as any).connected = true;
    capturedConfigs[0]?.onConnect?.({} as any);
    await connectP;

    // Going offline transitions to OFFLINE without burning retries
    ws.setNetworkOnline(false);
    expect(ws.getState()).toBe('OFFLINE');
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });
    expect(createdClients).toHaveLength(1);

    // Coming back online automatically initiates fresh connection
    ws.setNetworkOnline(true);
    await flushMicrotasks();
    expect(createdClients).toHaveLength(2);

    // Trigger close -> RECONNECTING, then simulate logout -> stops timer completely
    capturedConfigs[1]?.onWebSocketClose?.({} as any);
    expect(ws.getState()).toBe('RECONNECTING');

    await ws.disconnect(true);
    expect(ws.getState()).toBe('DISCONNECTED');
    await act(async () => {
      jest.advanceTimersByTime(10000);
    });
    expect(createdClients).toHaveLength(2);
  });
});

describe('Chat error normalization, Retry recovery, Pull-to-Refresh & Connection banner', () => {
  it('formats offline, server unavailable, expired session, and 500 errors cleanly', () => {
    expect(formatChatError(new Error('any'), false).message).toBe(
      "You're offline. Check your internet connection."
    );
    expect(
      formatChatError(
        new ApiRequestError('Connection timed out', 0, true, undefined, 'TIMEOUT'),
        true
      ).message
    ).toBe('Unable to connect to the server.');
    expect(
      formatChatError(
        new ApiRequestError('Expired', 401, false, undefined, 'TOKEN_EXPIRED'),
        true
      ).message
    ).toBe('Your session has expired. Please sign in again.');
    expect(
      formatChatError(
        new ApiRequestError(
          'An unexpected error occurred.',
          500,
          false,
          undefined,
          'INTERNAL_ERROR'
        ),
        true
      ).message
    ).toContain('Tap Retry to try again');
  });

  it('recovers from HTTP 500 on ChatHomeScreen via Retry, supports Pull-to-Refresh without duplicates, and hides Connected banner', async () => {
    mockFailChatRoomsOnce = true;

    const { getByText, getByTestId, queryByTestId } = await render(
      <Providers>
        <NavigationContainer>
          <ChatHomeScreen />
        </NavigationContainer>
      </Providers>
    );

    // HTTP 500 shows friendly error & Retry button
    await waitFor(() => {
      expect(getByTestId('chat-rooms-error-box')).toBeTruthy();
      expect(getByText('Temporary Server Error')).toBeTruthy();
    });

    // Tapping Retry resolves cleanly and renders room card
    await act(async () => {
      fireEvent.press(getByText('Retry'));
    });

    await waitFor(() => {
      expect(queryByTestId('chat-rooms-error-box')).toBeNull();
      expect(getByText('Coastline Crew')).toBeTruthy();
    });

    // Connection banner transitions: RECONNECTING -> FAILED (+Retry) -> CONNECTED -> auto-disappears
    await act(async () => {
      emitMockWsState('RECONNECTING');
    });
    expect(getByTestId('chat-conn-banner-reconnecting')).toBeTruthy();

    await act(async () => {
      emitMockWsState('FAILED');
    });
    expect(getByTestId('chat-conn-banner-failed')).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByTestId('chat-ws-retry-btn'));
    });
    expect(mockRetryConnection).toHaveBeenCalled();

    await act(async () => {
      emitMockWsState('CONNECTED');
    });
    expect(getByTestId('chat-conn-banner-connected')).toBeTruthy();

    // "Connected" banner auto-disappears cleanly without staying permanently
    await waitFor(
      () => {
        expect(queryByTestId('chat-conn-banner-connected')).toBeNull();
      },
      { timeout: 4000 }
    );

    // Pull-to-refresh fetches rooms and avoids WS reconnect when already CONNECTED
    (chatApiService.getChatRooms as jest.Mock).mockClear();
    (roomApiService.getRooms as jest.Mock).mockClear();
    mockRetryConnection.mockClear();

    const chatRoomsList = getByTestId('chat-rooms-list');
    expect(chatRoomsList.props.refreshControl.props.refreshing).toBe(false);
    // Concurrent pull-to-refresh calls are deduplicated into a single refresh cycle
    await act(async () => {
      const p = chatRoomsList.props.refreshControl.props.onRefresh();
      fireEvent.press(getByTestId('chat-list-refresh-btn'));
      await p;
    });

    await waitFor(() => {
      expect(chatApiService.getChatRooms).toHaveBeenCalledTimes(1);
      expect(roomApiService.getRooms).toHaveBeenCalledTimes(1);
      // Already CONNECTED -> pull-to-refresh must NOT re-establish WS
      expect(mockRetryConnection).not.toHaveBeenCalled();
    });

    // When WS is disconnected, pull-to-refresh re-establishes WS cleanly
    await act(async () => {
      emitMockWsState('FAILED');
    });
    mockRetryConnection.mockClear();
    await act(async () => {
      getByTestId('chat-rooms-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => {
      expect(mockRetryConnection).toHaveBeenCalledTimes(1);
    });

    // Expired session error displays meaningful sign-in guidance
    (chatApiService.getChatRooms as jest.Mock).mockRejectedValueOnce(
      new ApiRequestError('Expired JWT', 401, false, undefined, 'TOKEN_EXPIRED')
    );
    await act(async () => {
      getByTestId('chat-rooms-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => {
      expect(getByText('Session Expired')).toBeTruthy();
      expect(
        getByText('Your session has expired. Please sign in again.')
      ).toBeTruthy();
    });

    // When empty, shows "No crew chats available yet."
    mockChatRoomsData = [];
    (roomApiService.getRooms as jest.Mock).mockResolvedValueOnce([]);
    await act(async () => {
      getByTestId('chat-rooms-list').props.refreshControl.props.onRefresh();
    });
    await waitFor(() => {
      expect(getByText(/No crew chats available yet\./)).toBeTruthy();
    });
  }, 12000);

  it('recovers from HTTP 500 on RoomChatScreen via Retry, loads older messages on pull-to-refresh, and retries failed outgoing sends', async () => {
    mockFailMessagesOnce = true;
    mockFailSendOnce = true;

    const nav = {
      navigate: jest.fn(),
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
      isFocused: () => true,
    } as any;

    const { getByText, getByTestId, queryByText } = await render(
      <Providers>
        <NavigationContainer>
          <RoomChatScreen
            navigation={nav}
            route={{
              key: 'RoomChat-1',
              name: 'RoomChat',
              params: { roomId: 'room-1' },
            }}
          />
        </NavigationContainer>
      </Providers>
    );

    // Initial HTTP 500 error shows Retry button instead of stuck spinner or bogus empty state
    await waitFor(() => {
      expect(getByTestId('chat-room-error-empty')).toBeTruthy();
      expect(getByTestId('chat-room-retry-btn')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('chat-room-retry-btn'));
    });

    await waitFor(() => {
      expect(getByText('Meet at pier 4')).toBeTruthy();
    });

    // Pull-to-refresh inside conversation loads older message (seq 9)
    expect(queryByText('Older checkpoint note')).toBeNull();
    await act(async () => {
      getByTestId('chat-messages-list').props.refreshControl.props.onRefresh();
    });

    await waitFor(() => {
      expect(getByText('Older checkpoint note')).toBeTruthy();
    });

    // Send fails -> shows Tap to retry -> tapping bubble resends successfully
    await act(async () => {
      fireEvent.changeText(getByTestId('chat-message-input'), 'Heading out now');
    });
    await act(async () => {
      fireEvent.press(getByTestId('chat-send-btn'));
    });

    await waitFor(() => {
      expect(getByText(/Failed to send/)).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByText(/Failed to send/));
    });

    await waitFor(() => {
      expect(queryByText(/Failed to send/)).toBeNull();
      expect(getByText('Heading out now')).toBeTruthy();
    });
  });
});
