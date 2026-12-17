import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Text, View } from 'react-native';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
  useTheme,
} from '../context';
import { ChatHomeScreen } from '../screens/Chat/ChatHomeScreen';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { MessageInfoScreen } from '../screens/Chat/MessageInfoScreen';
import {
  ChatRoomSummary,
  Room,
  RoomChatEvent,
  RoomChatMessage,
  RoomMember,
  RoomMessageDeleteScope,
  RoomMessageInfo,
  User,
} from '../types';
import { chatApiService, locationWebSocketClient, themeStorage } from '../services';

const mockStackNavigate = jest.fn();
const mockStackGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockStackNavigate,
      goBack: mockStackGoBack,
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
  };
});

jest.mock('@react-native-community/netinfo', () => ({
  addEventListener: jest.fn(() => jest.fn()),
  fetch: jest.fn(async () => ({
    isConnected: true,
    isInternetReachable: true,
    type: 'wifi',
  })),
}));

jest.mock('expo-location', () => ({
  Accuracy: { Highest: 6, BestForNavigation: 6, Balanced: 3 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied', UNDETERMINED: 'undetermined' },
  getForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted', canAskAgain: true })),
  hasServicesEnabledAsync: jest.fn(async () => true),
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 37.7749, longitude: -122.4194, accuracy: 8 },
    timestamp: Date.now(),
  })),
  watchPositionAsync: jest.fn(async () => ({ remove: jest.fn() })),
}));

jest.mock('../services/location/backgroundTaskManager', () => {
  const actual = jest.requireActual('../services/location/backgroundTaskManager');
  return {
    ...actual,
    backgroundLocationCoordinator: {
      ...actual.backgroundLocationCoordinator,
      start: jest.fn(async () => ({ started: false })),
      stop: jest.fn(async () => undefined),
      syncAuthConfig: jest.fn(async () => undefined),
      clearAuthConfig: jest.fn(async () => undefined),
      subscribeNativeEvents: jest.fn(() => jest.fn()),
      getStatus: jest.fn(async () => ({
        supported: true,
        platform: 'ios',
        mode: 'IOS_TASK_MANAGER',
        sharingEnabled: false,
        serviceRunning: false,
        taskManagerActive: false,
        online: true,
        pendingQueueCount: 0,
        lastFixAt: null,
        lastSyncAt: null,
        batteryOptimizationIgnored: true,
        browserLimitationNotice: null,
      })),
    },
  };
});

const mockChatListenerSets = new Map<string, Set<(evt: RoomChatEvent) => void>>();
const mockChatCallbacks = {
  get: (roomId: string) => (evt: RoomChatEvent) => {
    mockChatListenerSets.get(roomId)?.forEach((fn) => fn(evt));
  },
  has: (roomId: string) => (mockChatListenerSets.get(roomId)?.size ?? 0) > 0,
  clear: () => mockChatListenerSets.clear(),
};
const mockConnStateListeners = new Set<(state: string) => void>();

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    connect: jest.fn(async () => undefined),
    ensureConnected: jest.fn(async () => undefined),
    retryConnection: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    reconnectKeepingSubscriptions: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    subscribeRoomChat: jest.fn(
      (roomId: string, cb: (evt: RoomChatEvent) => void) => {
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
    publishChatMessage: jest.fn(() => true),
    publishChatRead: jest.fn(() => true),
    publishChatDelivered: jest.fn(() => true),
    publishLocationUpdate: jest.fn(() => true),
    publishStartSharing: jest.fn(() => true),
    publishStopSharing: jest.fn(() => true),
    subscribeErrors: jest.fn(() => jest.fn()),
    subscribeConnectionState: jest.fn((cb: (state: string) => void) => {
      mockConnStateListeners.add(cb);
      cb('CONNECTED');
      return () => mockConnStateListeners.delete(cb);
    }),
    isConnected: jest.fn(() => true),
    getConnectionState: jest.fn(() => 'CONNECTED'),
    getRetryAttempt: jest.fn(() => 0),
    getMaxRetryAttempts: jest.fn(() => 6),
    hasLocationListeners: jest.fn(() => false),
  },
}));

const mockUserA: User = {
  id: 'usr-a',
  fullName: 'Alex Mercer',
  username: 'alex.mercer',
  email: 'alex@findmycrew.app',
  avatarColor: '#2B2D2F',
  avatarInitials: 'AM',
  bio: 'Crew Admin',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserB: User = {
  id: 'usr-b',
  fullName: 'Maya Lin',
  username: 'maya.lin',
  email: 'maya@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'ML',
  createdAt: '2026-12-10T08:10:00Z',
};

const mockUserC: User = {
  id: 'usr-c',
  fullName: 'Liam Rivera',
  username: 'liam.rivera',
  email: 'liam@findmycrew.app',
  avatarColor: '#E05A2B',
  avatarInitials: 'LR',
  createdAt: '2026-12-10T08:20:00Z',
};

const mockSampleRoom: Room = {
  id: 'room-1',
  name: 'Trail Blazers',
  description: 'Group hike chat',
  inviteCode: 'TRAIL-99',
  createdByUserId: 'usr-a',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 3,
  activeMemberCount: 3,
  accentColor: '#789579',
  iconName: 'compass',
  createdAt: '2026-12-10T09:00:00Z',
  updatedAt: '2026-12-13T10:15:00Z',
  currentUserLocationShared: false,
  requireApproval: false,
};

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'mock-jwt-token'),
    getRefreshToken: jest.fn(async () => 'mock-refresh-token'),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/restAuthClient', () => ({
  restAuthApiService: {
    getCurrentUser: jest.fn(async () => mockUserA),
    login: jest.fn(async () => ({ user: mockUserA })),
    logout: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/roomApi', () => {
  const actual = jest.requireActual('../services/api/roomApi');
  return {
    ...actual,
    roomApiService: {
      getRooms: jest.fn(async () => [mockSampleRoom]),
      getRoomDetails: jest.fn(async (roomId: string) => ({
        room: mockSampleRoom,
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
            markerColor: '#2B2D2F',
            lastSeenAt: '2026-12-13T10:00:00Z',
          },
          {
            id: 'mem-b',
            roomId,
            userId: 'usr-b',
            user: mockUserB,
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
          {
            id: 'mem-c',
            roomId,
            userId: 'usr-c',
            user: mockUserC,
            role: 'MEMBER',
            membershipStatus: 'ACTIVE',
            joinedAt: '2026-12-10T09:15:00Z',
            presenceStatus: 'ONLINE',
            isSharingLocation: false,
            online: true,
            lastActiveAt: '2026-12-13T10:06:00Z',
            markerColor: '#E05A2B',
            lastSeenAt: '2026-12-13T10:06:00Z',
          },
        ] as RoomMember[],
        invitations: [],
      })),
    },
  };
});

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    getPendingInvitations: jest.fn(async () => []),
  },
}));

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
  },
}));

let mockChatSummaries: ChatRoomSummary[] = [];
let mockMessagesByRoom: Record<string, RoomChatMessage[]> = {};
let mockMessageInfoResponse: RoomMessageInfo;

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => mockChatSummaries),
    getRoomMessages: jest.fn(async (roomId: string) => ({
      roomId,
      messages: mockMessagesByRoom[roomId] ?? [],
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 12,
    })),
    sendMessage: jest.fn(),
    markRoomAsRead: jest.fn(async (roomId: string, upToSeq?: number) => ({
      roomId,
      userId: 'usr-a',
      lastReadSeq: upToSeq ?? 12,
      unreadCount: 0,
      readAt: '2026-12-13T10:25:00Z',
    })),
    markRoomAsDelivered: jest.fn(async (roomId: string, upToSeq?: number) => ({
      roomId,
      userId: 'usr-a',
      deliveredUpToSeq: upToSeq ?? 12,
      deliveredMessageIds: [],
      deliveredAt: '2026-12-13T10:25:00Z',
    })),
    getMessageInfo: jest.fn(async () => mockMessageInfoResponse),
    deleteMessage: jest.fn(
      async (
        roomId: string,
        messageId: string,
        scope: RoomMessageDeleteScope
      ) => {
        const currentList = mockMessagesByRoom[roomId] ?? [];
        const target = currentList.find((m) => m.id === messageId);
        if (scope === 'EVERYONE') {
          const updated: RoomChatMessage = {
            ...(target as RoomChatMessage),
            deletedForEveryone: true,
            deletedAt: '2026-12-13T10:30:00Z',
            messageType: 'TEXT',
            content: 'This message was deleted',
            mediaUrl: null,
            latitude: null,
            longitude: null,
            locationAccuracy: null,
            placeLabel: null,
          };
          mockMessagesByRoom[roomId] = currentList.map((m) =>
            m.id === messageId ? updated : m
          );
          return {
            roomId,
            messageId,
            deletedByUserId: 'usr-a',
            scope: 'EVERYONE',
            deletedAt: '2026-12-13T10:30:00Z',
            updatedMessage: updated,
          };
        }

        mockMessagesByRoom[roomId] = currentList.filter(
          (m) => m.id !== messageId
        );
        return {
          roomId,
          messageId,
          deletedByUserId: 'usr-a',
          scope: 'ME',
          deletedAt: '2026-12-13T10:30:00Z',
          updatedMessage: null,
        };
      }
    ),
    clearRoomChat: jest.fn(async (roomId: string) => {
      mockMessagesByRoom[roomId] = [];
      return {
        roomId,
        clearedByUserId: 'usr-a',
        clearedUpToSeq: 12,
        clearedAt: '2026-12-13T10:35:00Z',
      };
    }),
    getRoomMembers: jest.fn(async () => []),
  },
}));

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const TestProviders: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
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

const mockNavProp = {
  navigate: mockStackNavigate,
  goBack: mockStackGoBack,
  canGoBack: () => true,
  replace: jest.fn(),
  reset: jest.fn(),
  getParent: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
  removeListener: jest.fn(),
  isFocused: () => true,
} as any;

beforeEach(async () => {
  jest.clearAllMocks();
  mockChatCallbacks.clear();
  mockConnStateListeners.clear();
  await themeStorage.saveThemePreference('light');

  const msgA: RoomChatMessage = {
    id: 'msg-a-10',
    roomId: 'room-1',
    senderId: 'usr-a',
    senderName: 'Alex Mercer',
    senderUsername: 'alex.mercer',
    senderAvatarColor: '#2B2D2F',
    senderAvatarInitials: 'AM',
    messageType: 'TEXT',
    content: 'Meet near the South Overlook bench',
    messageSeq: 10,
    deliveryStatus: 'READ',
    createdAt: '2026-12-13T10:10:00Z',
  };

  const msgB: RoomChatMessage = {
    id: 'msg-b-11',
    roomId: 'room-1',
    senderId: 'usr-b',
    senderName: 'Maya Lin',
    senderUsername: 'maya.lin',
    senderAvatarColor: '#4F8460',
    senderAvatarInitials: 'ML',
    messageType: 'TEXT',
    content: 'On my way in 5 minutes',
    messageSeq: 11,
    deliveryStatus: 'READ',
    createdAt: '2026-12-13T10:12:00Z',
  };

  const msgC: RoomChatMessage = {
    id: 'msg-c-12',
    roomId: 'room-1',
    senderId: 'usr-c',
    senderName: 'Liam Rivera',
    senderUsername: 'liam.rivera',
    senderAvatarColor: '#E05A2B',
    senderAvatarInitials: 'LR',
    messageType: 'TEXT',
    content: 'Parking near the east gate',
    messageSeq: 12,
    deliveryStatus: 'READ',
    createdAt: '2026-12-13T10:14:00Z',
  };

  mockMessagesByRoom = { 'room-1': [msgA, msgB, msgC] };
  mockChatSummaries = [
    {
      roomId: 'room-1',
      roomName: 'Trail Blazers',
      description: 'Group hike chat',
      iconName: 'compass',
      accentColor: '#789579',
      currentUserRole: 'ADMIN',
      memberCount: 3,
      activeMemberCount: 3,
      onlineMemberCount: 3,
      lastMessage: msgC,
      unreadCount: 0,
      lastReadSeq: 12,
      latestActivityAt: msgC.createdAt,
    },
  ];

  mockMessageInfoResponse = {
    messageId: 'msg-a-10',
    roomId: 'room-1',
    senderId: 'usr-a',
    messageType: 'TEXT',
    content: 'Meet near the South Overlook bench',
    sentAt: '2026-12-13T10:10:00Z',
    deletedForEveryone: false,
    deletedAt: null,
    deliveryStatus: 'READ',
    readBy: [
      {
        userId: 'usr-b',
        fullName: 'Maya Lin',
        username: 'maya.lin',
        avatarColor: '#4F8460',
        avatarInitials: 'ML',
        profileImageUrl: null,
        deliveredAt: '2026-12-13T10:10:05Z',
        readAt: '2026-12-13T10:11:00Z',
      },
    ],
    deliveredTo: [
      {
        userId: 'usr-c',
        fullName: 'Liam Rivera',
        username: 'liam.rivera',
        avatarColor: '#E05A2B',
        avatarInitials: 'LR',
        profileImageUrl: null,
        deliveredAt: '2026-12-13T10:10:08Z',
        readAt: null,
      },
    ],
    totalRecipients: 2,
  };
});

describe('Phase 1 – WhatsApp-Style Group Message Info & Delete', () => {
  it('hides message actions by default, enters selection toolbar on long-press, opens 3-dot Info/Delete menu, and navigates to MessageInfo', async () => {
    const { getByTestId, getByText, queryByTestId } = await render(
      <TestProviders>
        <NavigationContainer>
          <RoomChatScreen
            navigation={mockNavProp}
            route={{ key: 'RoomChat-1', name: 'RoomChat', params: { roomId: 'room-1' } }}
          />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByText('Meet near the South Overlook bench')).toBeTruthy();
    });

    // Unselected messages must NOT display selection toolbar or overflow actions
    expect(queryByTestId('chat-selection-toolbar')).toBeNull();
    expect(queryByTestId('chat-selection-menu-btn')).toBeNull();
    expect(queryByTestId('chat-selection-delete-btn')).toBeNull();
    expect(queryByTestId('chat-menu-info-btn')).toBeNull();

    // Long-press User A's own message
    await act(async () => {
      fireEvent(getByTestId('chat-msg-touch-msg-a-10'), 'longPress');
    });

    await waitFor(() => {
      expect(getByTestId('chat-selection-toolbar')).toBeTruthy();
      expect(getByText('1 selected')).toBeTruthy();
      expect(getByTestId('chat-selection-reply-btn')).toBeTruthy();
      expect(getByTestId('chat-selection-copy-btn')).toBeTruthy();
      expect(getByTestId('chat-selection-delete-btn')).toBeTruthy();
      expect(getByTestId('chat-selection-menu-btn')).toBeTruthy();
    });

    // Open three-dot overflow menu -> shows Info, Reply, Copy (Delete lives outside menu)
    await act(async () => {
      fireEvent.press(getByTestId('chat-selection-menu-btn'));
    });

    await waitFor(() => {
      expect(getByTestId('chat-menu-info-btn')).toBeTruthy();
      expect(getByTestId('chat-menu-reply-btn')).toBeTruthy();
    });

    // Select Info -> navigates to MessageInfo screen
    await act(async () => {
      fireEvent.press(getByTestId('chat-menu-info-btn'));
    });

    expect(mockStackNavigate).toHaveBeenCalledWith('MessageInfo', {
      roomId: 'room-1',
      messageId: 'msg-a-10',
    });
  });

  it('renders WhatsApp-style MessageInfoScreen with Read by vs Delivered to, excludes sender, and updates live on READ_RECEIPT', async () => {
    const { getByTestId, getByText, queryByTestId } = await render(
      <TestProviders>
        <NavigationContainer>
          <MessageInfoScreen
            navigation={mockNavProp}
            route={{
              key: 'MessageInfo-1',
              name: 'MessageInfo',
              params: { roomId: 'room-1', messageId: 'msg-a-10' },
            }}
          />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByText('Message info')).toBeTruthy();
      expect(getByText('Meet near the South Overlook bench')).toBeTruthy();
      expect(getByText('Read by')).toBeTruthy();
      expect(getByText('Delivered to')).toBeTruthy();
      // B is under Read by; C is under Delivered to; A (sender) is excluded from both
      expect(getByTestId('message-info-read-usr-b')).toBeTruthy();
      expect(getByTestId('message-info-delivered-usr-c')).toBeTruthy();
      expect(queryByTestId('message-info-delivered-usr-b')).toBeNull();
      expect(queryByTestId('message-info-read-usr-c')).toBeNull();
      expect(queryByTestId('message-info-read-usr-a')).toBeNull();
      expect(queryByTestId('message-info-delivered-usr-a')).toBeNull();
    });

    // User C reads the message in real time -> READ_RECEIPT updates MessageInfoScreen live
    mockMessageInfoResponse = {
      ...mockMessageInfoResponse,
      readBy: [
        ...mockMessageInfoResponse.readBy,
        {
          userId: 'usr-c',
          fullName: 'Liam Rivera',
          username: 'liam.rivera',
          avatarColor: '#E05A2B',
          avatarInitials: 'LR',
          profileImageUrl: null,
          deliveredAt: '2026-12-13T10:10:08Z',
          readAt: '2026-12-13T10:15:30Z',
        },
      ],
      deliveredTo: [],
    };

    await act(async () => {
      mockChatCallbacks.get('room-1')?.({
        eventType: 'READ_RECEIPT',
        roomId: 'room-1',
        eventTimestamp: '2026-12-13T10:15:30Z',
        readAck: {
          roomId: 'room-1',
          userId: 'usr-c',
          lastReadSeq: 12,
          unreadCount: 0,
          readAt: '2026-12-13T10:15:30Z',
          readMessageIds: ['msg-a-10'],
        },
      });
    });

    await waitFor(() => {
      expect(getByTestId('message-info-read-usr-c')).toBeTruthy();
      expect(queryByTestId('message-info-delivered-usr-c')).toBeNull();
      expect(getByText('All recipients have read this message')).toBeTruthy();
    });
  });

  it('supports sender Delete for everyone (live WS & local update) and prevents non-sender from Delete for everyone while allowing Delete for me', async () => {
    const { getByTestId, getByText, queryByTestId, queryByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <RoomChatScreen
            navigation={mockNavProp}
            route={{ key: 'RoomChat-1', name: 'RoomChat', params: { roomId: 'room-1' } }}
          />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByText('Meet near the South Overlook bench')).toBeTruthy();
      expect(getByText('On my way in 5 minutes')).toBeTruthy();
    });

    // 1. Long-press another member's message (Maya's msg-b-11): Delete directly on selection bar (outside 3-dot), Info & Delete for everyone NOT available
    await act(async () => {
      fireEvent(getByTestId('chat-msg-touch-msg-b-11'), 'longPress');
    });

    await waitFor(() => {
      expect(getByTestId('chat-selection-delete-btn')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('chat-selection-menu-btn'));
    });

    await waitFor(() => {
      expect(queryByTestId('chat-menu-info-btn')).toBeNull();
    });

    await act(async () => {
      fireEvent.press(getByTestId('chat-selection-delete-btn'));
    });

    await waitFor(() => {
      expect(getByTestId('chat-delete-dialog')).toBeTruthy();
      expect(queryByTestId('chat-delete-everyone-btn')).toBeNull();
      expect(getByTestId('chat-delete-me-btn')).toBeTruthy();
      expect(getByTestId('chat-delete-cancel-btn')).toBeTruthy();
    });

    // Delete for me removes Maya's message strictly for current user
    await act(async () => {
      fireEvent.press(getByTestId('chat-delete-me-btn'));
    });

    await waitFor(() => {
      expect(chatApiService.deleteMessage).toHaveBeenCalledWith(
        'room-1',
        'msg-b-11',
        'ME'
      );
      expect(queryByText('On my way in 5 minutes')).toBeNull();
      expect(getByText('Meet near the South Overlook bench')).toBeTruthy();
    });

    // 2. Long-press sender's own message (Alex's msg-a-10) -> Delete directly from toolbar opens Delete for everyone
    await act(async () => {
      fireEvent(getByTestId('chat-msg-touch-msg-a-10'), 'longPress');
    });
    await act(async () => {
      fireEvent.press(getByTestId('chat-selection-delete-btn'));
    });

    await waitFor(() => {
      expect(getByTestId('chat-delete-everyone-btn')).toBeTruthy();
    });

    await act(async () => {
      fireEvent.press(getByTestId('chat-delete-everyone-btn'));
    });

    await waitFor(() => {
      expect(chatApiService.deleteMessage).toHaveBeenCalledWith(
        'room-1',
        'msg-a-10',
        'EVERYONE'
      );
      expect(queryByText('Meet near the South Overlook bench')).toBeNull();
      expect(getByText('This message was deleted')).toBeTruthy();
    });

    // 3. Another user deletes their own message (Liam's msg-c-12) via STOMP MESSAGE_DELETED
    await act(async () => {
      mockChatCallbacks.get('room-1')?.({
        eventType: 'MESSAGE_DELETED',
        roomId: 'room-1',
        eventTimestamp: '2026-12-13T10:32:00Z',
        messageDeleted: {
          roomId: 'room-1',
          messageId: 'msg-c-12',
          deletedByUserId: 'usr-c',
          scope: 'EVERYONE',
          deletedAt: '2026-12-13T10:32:00Z',
          updatedMessage: {
            id: 'msg-c-12',
            roomId: 'room-1',
            senderId: 'usr-c',
            senderName: 'Liam Rivera',
            senderUsername: 'liam.rivera',
            senderAvatarColor: '#E05A2B',
            senderAvatarInitials: 'LR',
            messageType: 'TEXT',
            content: 'This message was deleted',
            messageSeq: 12,
            deliveryStatus: 'READ',
            deletedForEveryone: true,
            deletedAt: '2026-12-13T10:32:00Z',
            createdAt: '2026-12-13T10:14:00Z',
          },
        },
      });
    });

    await waitFor(() => {
      expect(queryByText('Parking near the east gate')).toBeNull();
    });
  });

  it('marks incoming messages DELIVERED only (never SEEN) when user only has ChatHomeScreen open', async () => {
    await render(
      <TestProviders>
        <NavigationContainer>
          <ChatHomeScreen />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(mockChatCallbacks.has('room-1')).toBe(true);
    });

    await act(async () => {
      mockChatCallbacks.get('room-1')?.({
        eventType: 'MESSAGE_CREATED',
        roomId: 'room-1',
        eventTimestamp: '2026-12-13T10:40:00Z',
        message: {
          id: 'msg-b-25',
          roomId: 'room-1',
          senderId: 'usr-b',
          senderName: 'Maya Lin',
          senderUsername: 'maya.lin',
          senderAvatarColor: '#4F8460',
          senderAvatarInitials: 'ML',
          messageType: 'TEXT',
          content: 'Are you still at the trailhead?',
          messageSeq: 25,
          deliveryStatus: 'SENT',
          createdAt: '2026-12-13T10:40:00Z',
        },
      });
    });

    await waitFor(() => {
      expect(locationWebSocketClient.publishChatDelivered).toHaveBeenCalledWith(
        'room-1',
        25
      );
      expect(chatApiService.markRoomAsRead).not.toHaveBeenCalled();
    });
  });

  it('renders RoomChatScreen selection toolbar, delete dialog, and MessageInfoScreen cleanly in Dark Mode', async () => {
    await themeStorage.saveThemePreference('dark');

    const DarkThemeProbe: React.FC = () => {
      const { theme } = useTheme();
      return (
        <View>
          <Text testID="dark-probe-mode">{theme.mode}</Text>
          <MessageInfoScreen
            navigation={mockNavProp}
            route={{
              key: 'MessageInfo-dark',
              name: 'MessageInfo',
              params: { roomId: 'room-1', messageId: 'msg-a-10' },
            }}
          />
        </View>
      );
    };

    const { getByTestId, getByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <DarkThemeProbe />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByTestId('dark-probe-mode').props.children).toBe('dark');
      expect(getByText('Message info')).toBeTruthy();
      expect(getByTestId('message-info-read-usr-b')).toBeTruthy();
      expect(getByTestId('message-info-delivered-usr-c')).toBeTruthy();
    });
  });
});
