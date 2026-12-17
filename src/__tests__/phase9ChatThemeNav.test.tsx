import React from 'react';
import { Text } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
  mergeChatMessages,
  useTheme,
} from '../context';
import { MainTabsNavigator } from '../navigation/MainTabsNavigator';
import { ChatHomeScreen } from '../screens/Chat/ChatHomeScreen';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { RoomMembersScreen } from '../screens/Chat/RoomMembersScreen';
import { SettingsScreen } from '../screens/Settings/SettingsScreen';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import { LoginScreen } from '../screens/Auth/LoginScreen';
import { HomeScreen } from '../screens/Home/HomeScreen';
import { chatApiService } from '../services/api/chatApi';
import { chatStateStorage } from '../services/storage/chatStateStorage';
import { themeStorage } from '../services/storage/themeStorage';
import { tokenStorage } from '../services/storage/tokenStorage';
import { DARK_MAP_STYLE } from '../theme';
import {
  ChatRoomSummary,
  RoomChatEvent,
  RoomChatMessage,
  RoomMember,
} from '../types';

const mockStackNavigate = jest.fn();
const mockStackGoBack = jest.fn();

const mockChatListenerSets = new Map<string, Set<(event: RoomChatEvent) => void>>();
const mockChatCallbacks = {
  get: (roomId: string) => (event: RoomChatEvent) => {
    mockChatListenerSets.get(roomId)?.forEach((fn) => fn(event));
  },
  has: (roomId: string) => (mockChatListenerSets.get(roomId)?.size ?? 0) > 0,
  clear: () => mockChatListenerSets.clear(),
};
const mockConnStateListeners = new Set<(state: string) => void>();

let mockWsConnected = false;
const mockPublishChatMessage = jest.fn(
  (_roomId?: string, _payload?: unknown) => mockWsConnected
);
const mockPublishChatRead = jest.fn(
  (_roomId?: string, _upToSeq?: number) => mockWsConnected
);

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    getState: jest.fn(() => (mockWsConnected ? 'CONNECTED' : 'DISCONNECTED')),
    getRetryAttempt: jest.fn(() => 0),
    getMaxRetryAttempts: jest.fn(() => 6),
    isConnected: jest.fn(() => mockWsConnected),
    hasLocationListeners: jest.fn(() => false),
    setNetworkOnline: jest.fn(),
    subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
      mockConnStateListeners.add(cb);
      cb(mockWsConnected ? 'CONNECTED' : 'DISCONNECTED');
      return () => {
        mockConnStateListeners.delete(cb);
      };
    }),
    subscribeErrors: jest.fn(() => jest.fn()),
    connect: jest.fn(async () => undefined),
    ensureConnected: jest.fn(async () => undefined),
    retryConnection: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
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
    publishChatMessage: (...args: any[]) =>
      mockPublishChatMessage(args[0], args[1]),
    publishChatRead: (...args: any[]) => mockPublishChatRead(args[0], args[1]),
  },
}));

const mockCurrentUser = {
  id: 'usr-a',
  fullName: 'Alex Mercer',
  username: 'alex.mercer',
  email: 'alex@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'AM',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserB = {
  id: 'usr-b',
  fullName: 'Maya Lin',
  username: 'maya.lin',
  email: 'maya@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'ML',
  createdAt: '2026-12-10T08:30:00Z',
};

const mockSampleRooms = [
  {
    id: 'room-1',
    name: 'Trail Blazers',
    description: 'Saturday ridge hike group',
    inviteCode: 'TRAIL-101',
    iconName: 'compass' as const,
    accentColor: '#789579',
    createdByUserId: 'usr-a',
    createdByName: 'Alex Mercer',
    currentUserRole: 'ADMIN' as const,
    isActive: true,
    memberCount: 2,
    activeMemberCount: 1,
    createdAt: '2026-12-10T09:00:00Z',
    updatedAt: '2026-12-13T09:00:00Z',
  },
  {
    id: 'room-2',
    name: 'Roadtrip Van',
    description: 'Highway 1 convoy',
    inviteCode: 'ROAD-202',
    iconName: 'car-sport' as const,
    accentColor: '#E5A18A',
    createdByUserId: 'usr-b',
    createdByName: 'Maya Lin',
    currentUserRole: 'MEMBER' as const,
    isActive: true,
    memberCount: 3,
    activeMemberCount: 2,
    createdAt: '2026-12-11T09:00:00Z',
    updatedAt: '2026-12-13T10:00:00Z',
  },
];

jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual(
    '../services/api/mockApiClient'
  );
  return {
    restAuthApiService: {
      ...mockAuthApiService,
      getCurrentUser: jest.fn(async () => mockCurrentUser),
      checkHealth: jest.fn(async () => ({ reachable: true, demoEnabled: true })),
    },
  };
});

let mockRoomsList = [...mockSampleRooms];
jest.mock('../services/api/roomApi', () => {
  const actual = jest.requireActual('../services/api/roomApi');
  return {
    ...actual,
    roomApiService: {
      getRooms: jest.fn(async () => mockRoomsList),
      getRoomDetails: jest.fn(async (roomId: string) => {
        const room =
          mockRoomsList.find((r) => r.id === roomId) ?? mockSampleRooms[0];
        return {
          room,
          members: [
            {
              id: 'mem-a',
              roomId,
              userId: 'usr-a',
              user: mockCurrentUser,
              role: 'ADMIN',
              membershipStatus: 'ACTIVE',
              joinedAt: '2026-12-10T09:00:00Z',
              presenceStatus: 'ONLINE',
              isSharingLocation: false,
              online: true,
              lastActiveAt: '2026-12-13T10:15:00Z',
              markerColor: '#789579',
              lastSeenAt: '2026-12-13T10:15:00Z',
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
              isSharingLocation: true,
              online: true,
              lastActiveAt: '2026-12-13T10:14:00Z',
              markerColor: '#4F8460',
              lastSeenAt: '2026-12-13T10:14:00Z',
            },
          ],
          invitations: [],
        };
      }),
      createRoom: jest.fn(),
      leaveRoom: jest.fn(),
      deleteRoom: jest.fn(),
      regenerateInviteCode: jest.fn(),
      updateRoomLocationSharing: jest.fn(),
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
    getRoomLocationsSnapshot: jest.fn(async (roomId: string) => ({
      roomId,
      members: [],
      serverTime: '2026-12-13T10:00:00Z',
    })),
    updateLocation: jest.fn(async () => undefined),
    startSharing: jest.fn(async () => undefined),
    stopSharing: jest.fn(async () => undefined),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    getNotifications: jest.fn(async () => ({
      items: [],
      unreadCount: 0,
      page: 0,
      size: 20,
      totalElements: 0,
      totalPages: 0,
      hasMore: false,
    })),
    getPreferences: jest.fn(async () => ({
      notificationsEnabled: true,
      roomMembershipAlerts: true,
      locationSharingAlerts: true,
      offlineSyncAlerts: true,
      extendedOfflineAlerts: true,
    })),
    markAllRead: jest.fn(async () => undefined),
    registerDeviceToken: jest.fn(async () => undefined),
    unregisterDeviceToken: jest.fn(async () => undefined),
  },
}));

const INITIAL_CHAT_SUMMARIES: ChatRoomSummary[] = [
  {
    roomId: 'room-2',
    roomName: 'Roadtrip Van',
    description: 'Highway 1 convoy',
    iconName: 'car-sport',
    accentColor: '#E5A18A',
    currentUserRole: 'MEMBER',
    memberCount: 3,
    activeMemberCount: 2,
    onlineMemberCount: 2,
    lastMessage: {
      id: 'msg-20',
      roomId: 'room-2',
      senderId: 'usr-b',
      senderName: 'Maya Lin',
      senderUsername: 'maya.lin',
      senderAvatarColor: '#4F8460',
      senderAvatarInitials: 'ML',
      messageType: 'TEXT',
      content: 'Stopped for coffee near Big Sur!',
      messageSeq: 20,
      deliveryStatus: 'DELIVERED',
      createdAt: '2026-12-13T10:15:00Z',
    },
    unreadCount: 2,
    lastReadSeq: 18,
    latestActivityAt: '2026-12-13T10:15:00Z',
  },
  {
    roomId: 'room-1',
    roomName: 'Trail Blazers',
    description: 'Saturday ridge hike group',
    iconName: 'compass',
    accentColor: '#789579',
    currentUserRole: 'ADMIN',
    memberCount: 2,
    activeMemberCount: 1,
    onlineMemberCount: 1,
    lastMessage: {
      id: 'msg-10',
      roomId: 'room-1',
      senderId: 'usr-a',
      senderName: 'Alex Mercer',
      senderUsername: 'alex.mercer',
      senderAvatarColor: '#789579',
      senderAvatarInitials: 'AM',
      messageType: 'TEXT',
      content: 'Park at the north gate.',
      messageSeq: 10,
      deliveryStatus: 'READ',
      createdAt: '2026-12-13T09:05:00Z',
    },
    unreadCount: 0,
    lastReadSeq: 10,
    latestActivityAt: '2026-12-13T09:05:00Z',
  },
];

let mockChatSummaries: ChatRoomSummary[] = [];
let mockMessagesByRoom: Record<string, RoomChatMessage[]> = {};
let mockMembersByRoom: Record<string, RoomMember[]> = {};

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => mockChatSummaries),
    getRoomMessages: jest.fn(
      async (
        roomId: string,
        opts: { beforeSeq?: number | null; limit?: number } = {}
      ) => {
        const list = mockMessagesByRoom[roomId] ?? [];
        if (opts.beforeSeq != null) {
          const older = list.filter((m) => m.messageSeq < (opts.beforeSeq ?? 0));
          return {
            roomId,
            messages: older,
            hasMore: false,
            nextCursorSeq: null,
            unreadCount: 0,
            lastReadSeq: 10,
          };
        }
        const slice = list.filter((m) => m.messageSeq >= 10);
        const hasOlder = list.some((m) => m.messageSeq < 10);
        return {
          roomId,
          messages: slice.length > 0 ? slice : list,
          hasMore: hasOlder,
          nextCursorSeq: hasOlder ? 10 : null,
          unreadCount:
            mockChatSummaries.find((s) => s.roomId === roomId)?.unreadCount ?? 0,
          lastReadSeq:
            mockChatSummaries.find((s) => s.roomId === roomId)?.lastReadSeq ?? 0,
        };
      }
    ),
    sendMessage: jest.fn(
      async (
        roomId: string,
        payload: { content: string; clientMessageId?: string }
      ) => {
        const msg: RoomChatMessage = {
          id: `srv-${payload.clientMessageId ?? Date.now()}`,
          roomId,
          senderId: 'usr-a',
          senderName: mockCurrentUser.fullName,
          senderUsername: mockCurrentUser.username,
          senderAvatarColor: mockCurrentUser.avatarColor,
          senderAvatarInitials: mockCurrentUser.avatarInitials,
          messageType: 'TEXT',
          content: payload.content,
          messageSeq: 11,
          clientMessageId: payload.clientMessageId,
          deliveryStatus: 'SENT',
          createdAt: '2026-12-13T10:25:00Z',
        };
        mockMessagesByRoom[roomId] = [...(mockMessagesByRoom[roomId] ?? []), msg];
        return msg;
      }
    ),
    markRoomAsRead: jest.fn(async (roomId: string, upToSeq?: number) => ({
      roomId,
      userId: 'usr-a',
      lastReadSeq: upToSeq ?? 20,
      unreadCount: 0,
      readAt: '2026-12-13T10:26:00Z',
    })),
    getRoomMembers: jest.fn(async (roomId: string) => mockMembersByRoom[roomId] ?? []),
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

const mockNavigationProp = {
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
  mockWsConnected = false;
  mockChatCallbacks.clear();
  mockConnStateListeners.clear();
  mockRoomsList = [...mockSampleRooms];
  mockChatSummaries = JSON.parse(JSON.stringify(INITIAL_CHAT_SUMMARIES));
  mockMessagesByRoom = {
    'room-1': [
      {
        id: 'msg-9',
        roomId: 'room-1',
        senderId: 'usr-b',
        senderName: 'Maya Lin',
        senderUsername: 'maya.lin',
        senderAvatarColor: '#4F8460',
        senderAvatarInitials: 'ML',
        messageType: 'TEXT',
        content: 'Earlier trailhead note from yesterday.',
        messageSeq: 9,
        deliveryStatus: 'READ',
        createdAt: '2026-12-12T18:00:00Z',
      },
      {
        id: 'msg-10',
        roomId: 'room-1',
        senderId: 'usr-a',
        senderName: 'Alex Mercer',
        senderUsername: 'alex.mercer',
        senderAvatarColor: '#789579',
        senderAvatarInitials: 'AM',
        messageType: 'TEXT',
        content: 'Park at the north gate.',
        messageSeq: 10,
        deliveryStatus: 'READ',
        createdAt: new Date().toISOString(),
      },
    ],
  };
  mockMembersByRoom = {
    'room-1': [
      {
        id: 'mem-a',
        roomId: 'room-1',
        userId: 'usr-a',
        user: mockCurrentUser,
        role: 'ADMIN',
        membershipStatus: 'ACTIVE',
        joinedAt: '2026-12-10T09:00:00Z',
        presenceStatus: 'ONLINE',
        isSharingLocation: false,
        online: true,
        lastActiveAt: new Date().toISOString(),
        markerColor: '#789579',
        lastSeenAt: new Date().toISOString(),
      },
      {
        id: 'mem-b',
        roomId: 'room-1',
        userId: 'usr-b',
        user: mockUserB,
        role: 'MEMBER',
        membershipStatus: 'ACTIVE',
        joinedAt: '2026-12-10T09:10:00Z',
        presenceStatus: 'ONLINE',
        isSharingLocation: false,
        online: false,
        lastActiveAt: null, // hidden by privacy settings
        markerColor: '#4F8460',
        lastSeenAt: '2026-12-10T09:10:00Z',
      },
    ],
  };

  await tokenStorage.saveToken('phase9-jwt-token');
  await themeStorage.clearThemePreferenceForTest();
  await chatStateStorage.clearUserChatState('usr-a');
});

describe('Phase 9 – Bottom Navigation, Group Chat, Room Members & Dark Theme', () => {
  it('places Chat exactly in the center of the 5 floating bottom navigation tabs and switches screens smoothly', async () => {
    const { getAllByRole, getByTestId, getByText, queryByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <MainTabsNavigator />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByTestId('floating-tab-pill')).toBeTruthy();
      expect(getByTestId('tab-btn-chat')).toBeTruthy();
    });

    const tabButtons = getAllByRole('button').filter((node) => {
      const label = node.props?.accessibilityLabel ?? '';
      return /tab,\s*\d+\s*of\s*5/.test(String(label));
    });

    // Verify icon-only Instagram-style floating pill with exact tab order & accessible labels:
    // Home (0), Rooms (1), Chat (center index 2), Map (3), Profile (4)
    expect(queryByText('Home')).toBeNull();
    expect(queryByText('Rooms')).toBeNull();
    expect(queryByText('Chat')).toBeNull();
    expect(queryByText('Profile')).toBeNull();
    expect(tabButtons.length).toBe(5);
    const labels = tabButtons.map((n) => String(n.props.accessibilityLabel));
    expect(labels[0]).toContain('Home');
    expect(labels[1]).toContain('Rooms');
    expect(labels[2]).toContain('Chat');
    expect(labels[3]).toContain('Map');
    expect(labels[4]).toContain('Profile');

    // Tap center Chat tab to open Crew Chats home screen
    await act(async () => {
      fireEvent.press(getByTestId('tab-btn-chat'));
    });
    await waitFor(() => {
      expect(getByText('Crew Chats')).toBeTruthy();
      expect(getByText('Roadtrip Van')).toBeTruthy();
    });
  });

  it('displays sorted rooms with unread badge, real-time WS update, and opens RoomChat on tap', async () => {
    const TestStack = createNativeStackNavigator();
    const { getByText, getByTestId, queryByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <TestStack.Navigator screenOptions={{ headerShown: false }}>
            <TestStack.Screen name="ChatHome" component={ChatHomeScreen} />
            <TestStack.Screen name="RoomChat" component={RoomChatScreen as any} />
            <TestStack.Screen
              name="RoomMembers"
              component={RoomMembersScreen as any}
            />
          </TestStack.Navigator>
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByText('Roadtrip Van')).toBeTruthy();
      expect(getByText('Trail Blazers')).toBeTruthy();
    });

    // Verifies unread badge and last message sender prefix
    expect(getByTestId('chat-unread-room-2')).toBeTruthy();
    expect(getByText('2')).toBeTruthy();
    expect(getByText(/Maya: Stopped for coffee near Big Sur!/)).toBeTruthy();
    expect(getByText(/You: Park at the north gate./)).toBeTruthy();

    // Real-time incoming message for room-1 increments unread and moves preview
    await waitFor(() => {
      expect(mockChatCallbacks.has('room-1')).toBe(true);
    });

    await act(async () => {
      mockChatCallbacks.get('room-1')?.({
        eventType: 'MESSAGE_CREATED',
        roomId: 'room-1',
        eventTimestamp: '2026-12-13T10:30:00Z',
        message: {
          id: 'msg-live-11',
          roomId: 'room-1',
          senderId: 'usr-b',
          senderName: 'Maya Lin',
          senderUsername: 'maya.lin',
          senderAvatarColor: '#4F8460',
          senderAvatarInitials: 'ML',
          messageType: 'TEXT',
          content: 'Just reached the trailhead!',
          messageSeq: 11,
          deliveryStatus: 'DELIVERED',
          createdAt: '2026-12-13T10:30:00Z',
        },
      });
    });

    await waitFor(() => {
      expect(getByText(/Maya: Just reached the trailhead!/)).toBeTruthy();
      expect(getByTestId('chat-unread-room-1')).toBeTruthy();
      expect(getByText('1')).toBeTruthy();
    });

    expect(queryByText('No Crew Chats Yet')).toBeNull();

    // Tapping a room navigates to real RoomChat screen
    await act(async () => {
      fireEvent.press(getByTestId('chat-room-item-room-2'));
    });

    await waitFor(() => {
      expect(getByTestId('chat-message-input')).toBeTruthy();
      expect(getByTestId('chat-toolbar-room-info')).toBeTruthy();
    });
  });

  it('shows attractive empty state in ChatHomeScreen when user belongs to zero rooms', async () => {
    mockRoomsList = [];
    mockChatSummaries = [];

    const { getByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <ChatHomeScreen />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByText('No Crew Chats Yet')).toBeTruthy();
      expect(getByText('Create a Room')).toBeTruthy();
      expect(getByText('Join by Code')).toBeTruthy();
    });
  });

  it('supports messaging, real-time receive, deduplication, pagination, and member navigation in RoomChatScreen', async () => {
    const { getByText, getAllByText, getByTestId, queryByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <RoomChatScreen
            navigation={mockNavigationProp}
            route={{ key: 'RoomChat-1', name: 'RoomChat', params: { roomId: 'room-1' } }}
          />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(() => {
      expect(getByText('Trail Blazers')).toBeTruthy();
      expect(getByText('Park at the north gate.')).toBeTruthy();
      expect(getByText('Today')).toBeTruthy();
    });

    // Send a new message
    await act(async () => {
      fireEvent.changeText(getByTestId('chat-message-input'), 'Grabbed extra water!');
    });
    await act(async () => {
      fireEvent.press(getByTestId('chat-send-btn'));
    });

    await waitFor(() => {
      expect(chatApiService.sendMessage).toHaveBeenCalledWith(
        'room-1',
        expect.objectContaining({ content: 'Grabbed extra water!' })
      );
      expect(getByText('Grabbed extra water!')).toBeTruthy();
    });

    // Incoming duplicate WS echo with same id should NOT render twice
    const sendCallArg = (chatApiService.sendMessage as jest.Mock).mock.calls[0][1];
    await act(async () => {
      mockChatCallbacks.get('room-1')?.({
        eventType: 'MESSAGE_CREATED',
        roomId: 'room-1',
        eventTimestamp: '2026-12-13T10:25:00Z',
        message: {
          id: `srv-${sendCallArg.clientMessageId}`,
          roomId: 'room-1',
          senderId: 'usr-a',
          senderName: mockCurrentUser.fullName,
          senderUsername: mockCurrentUser.username,
          senderAvatarColor: mockCurrentUser.avatarColor,
          senderAvatarInitials: mockCurrentUser.avatarInitials,
          messageType: 'TEXT',
          content: 'Grabbed extra water!',
          messageSeq: 11,
          clientMessageId: sendCallArg.clientMessageId,
          deliveryStatus: 'DELIVERED',
          createdAt: '2026-12-13T10:25:00Z',
        },
      });
    });

    expect(getAllByText('Grabbed extra water!')).toHaveLength(1);

    // Incoming message from Maya (User B) renders without duplicate and marks room read
    await act(async () => {
      mockChatCallbacks.get('room-1')?.({
        eventType: 'MESSAGE_CREATED',
        roomId: 'room-1',
        eventTimestamp: '2026-12-13T10:26:00Z',
        message: {
          id: 'msg-b-12',
          roomId: 'room-1',
          senderId: 'usr-b',
          senderName: 'Maya Lin',
          senderUsername: 'maya.lin',
          senderAvatarColor: '#4F8460',
          senderAvatarInitials: 'ML',
          messageType: 'TEXT',
          content: 'Awesome, see you in 5 mins!',
          messageSeq: 12,
          deliveryStatus: 'DELIVERED',
          createdAt: new Date().toISOString(),
        },
      });
    });

    await waitFor(() => {
      expect(getByText('Awesome, see you in 5 mins!')).toBeTruthy();
      expect(getByText('Maya Lin')).toBeTruthy();
      expect(chatApiService.markRoomAsRead).toHaveBeenCalledWith('room-1', 12);
    });

    // Pagination loads older message (seq 9) cleanly
    expect(queryByText('Earlier trailhead note from yesterday.')).toBeNull();
    await act(async () => {
      fireEvent.press(getByTestId('chat-load-older-btn'));
    });

    await waitFor(() => {
      expect(getByText('Earlier trailhead note from yesterday.')).toBeTruthy();
    });

    // Tapping toolbar room info opens RoomMembers
    fireEvent.press(getByTestId('chat-toolbar-room-info'));
    expect(mockStackNavigate).toHaveBeenCalledWith('RoomMembers', {
      roomId: 'room-1',
    });
  });

  it('prevents duplicate messages when merging overlapping pages via mergeChatMessages', () => {
    const existing: RoomChatMessage[] = [
      {
        id: 'm-2',
        roomId: 'room-1',
        senderId: 'usr-a',
        senderName: 'Alex Mercer',
        senderUsername: 'alex',
        senderAvatarColor: '#789579',
        senderAvatarInitials: 'AM',
        messageType: 'TEXT',
        content: 'Second',
        messageSeq: 2,
        deliveryStatus: 'SENT',
        createdAt: '2026-12-13T10:02:00Z',
      },
    ];
    const incoming: RoomChatMessage[] = [
      {
        id: 'm-1',
        roomId: 'room-1',
        senderId: 'usr-b',
        senderName: 'Maya Lin',
        senderUsername: 'maya',
        senderAvatarColor: '#4F8460',
        senderAvatarInitials: 'ML',
        messageType: 'TEXT',
        content: 'First',
        messageSeq: 1,
        deliveryStatus: 'READ',
        createdAt: '2026-12-13T10:01:00Z',
      },
      {
        id: 'm-2',
        roomId: 'room-1',
        senderId: 'usr-a',
        senderName: 'Alex Mercer',
        senderUsername: 'alex',
        senderAvatarColor: '#789579',
        senderAvatarInitials: 'AM',
        messageType: 'TEXT',
        content: 'Second',
        messageSeq: 2,
        deliveryStatus: 'READ',
        createdAt: '2026-12-13T10:02:00Z',
      },
    ];

    const merged = mergeChatMessages(existing, incoming);
    expect(merged).toHaveLength(2);
    expect(merged.map((m) => m.messageSeq)).toEqual([1, 2]);
    expect(merged[1].deliveryStatus).toBe('READ');
  });

  it('renders RoomMembersScreen with (You), Admin badge, and privacy-respecting status', async () => {
    const { getByText } = await render(
      <TestProviders>
        <NavigationContainer>
          <RoomMembersScreen
            navigation={mockNavigationProp}
            route={{
              key: 'RoomMembers-1',
              name: 'RoomMembers',
              params: { roomId: 'room-1' },
            }}
          />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(
      () => {
        expect(getByText('Alex Mercer')).toBeTruthy();
        expect(getByText('Maya Lin')).toBeTruthy();
        expect(getByText('You')).toBeTruthy();
        expect(getByText('Admin')).toBeTruthy();
        expect(getByText('Online now')).toBeTruthy();
        expect(getByText('Offline • Last active hidden by privacy')).toBeTruthy();
      },
      { timeout: 4000 }
    );
  });

  it('switches themes immediately, persists selection across restarts, and keeps Satellite map untouched in Dark Mode', async () => {
    const { getAllByText, getByTestId, getByText, unmount } = await render(
      <TestProviders>
        <NavigationContainer>
          <SettingsScreen />
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(
      () => {
        expect(getByTestId('theme-option-light')).toBeTruthy();
        expect(getByTestId('theme-option-dark')).toBeTruthy();
        expect(getByTestId('theme-option-system')).toBeTruthy();
      },
      { timeout: 4000 }
    );

    // Switch to Dark Mode
    await act(async () => {
      fireEvent.press(getByTestId('theme-option-dark'));
    });

    await waitFor(
      async () => {
        const saved = await themeStorage.getThemePreference();
        expect(saved).toBe('dark');
        expect(getAllByText('Dark Mode').length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 4000 }
    );

    await act(async () => {
      unmount();
    });

    // Re-mount fresh app tree (simulating restart) and verify Dark Mode is restored across screens
    const RemountStack = createNativeStackNavigator();
    const RemountProbe: React.FC = () => {
      const { theme } = useTheme();
      return (
        <>
          <Text testID="restored-theme-mode">{theme.mode}</Text>
          <Text testID="restored-bg-color">{theme.colors.backgroundPrimary}</Text>
          <HomeScreen />
          <LoginScreen
            navigation={mockNavigationProp}
            route={{ key: 'Login-1', name: 'Login' } as any}
          />
          <LiveMapScreen />
        </>
      );
    };

    const remounted = await render(
      <TestProviders>
        <NavigationContainer>
          <RemountStack.Navigator screenOptions={{ headerShown: false }}>
            <RemountStack.Screen name="MapTab" component={RemountProbe} />
          </RemountStack.Navigator>
        </NavigationContainer>
      </TestProviders>
    );

    await waitFor(
      () => {
        expect(remounted.getByTestId('restored-theme-mode').props.children).toBe(
          'dark'
        );
        expect(remounted.getByTestId('restored-bg-color').props.children).toBe(
          '#161719'
        );
        const mapView = remounted.getByTestId('mock-map-view');
        // Satellite view retains imagery without custom dark map styling
        expect(mapView.props.mapType).toBe('satellite');
        expect(mapView.props.customMapStyle).toBeUndefined();
      },
      { timeout: 4000 }
    );

    // Switch map view to Normal -> applies DARK_MAP_STYLE while Dark Mode is active
    await act(async () => {
      fireEvent.press(remounted.getByLabelText('Switch to Normal map view'));
    });
    await waitFor(
      () => {
        const mapView = remounted.getByTestId('mock-map-view');
        expect(mapView.props.mapType).toBe('standard');
        expect(mapView.props.customMapStyle).toEqual(DARK_MAP_STYLE);
      },
      { timeout: 4000 }
    );
  });
});
