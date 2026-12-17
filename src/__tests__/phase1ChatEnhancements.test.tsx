import React from 'react';
import { TextInput } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
} from '../context';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { chatApiService, mediaApiService } from '../services';
import { Room, RoomChatMessage, User } from '../types';

const mockNavigate = jest.fn();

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
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-phase1-chat'),
    getRefreshToken: jest.fn(async () => null),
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
  createdAt: '2026-12-10T08:10:00Z',
};

const mockRoom: Room = {
  id: 'room-1',
  name: 'Coastline Crew',
  description: 'Chat room',
  inviteCode: 'COAST-11',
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
};

jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual('../services/api/mockApiClient');
  return {
    restAuthApiService: {
      ...mockAuthApiService,
      getCurrentUser: jest.fn(async () => mockUserA),
      checkHealth: jest.fn(async () => ({ reachable: true, demoEnabled: false })),
    },
  };
});

jest.mock('../services/api/roomApi', () => {
  const actual = jest.requireActual('../services/api/roomApi');
  return {
    ...actual,
    roomApiService: {
      getRooms: jest.fn(async () => [mockRoom]),
      getRoomDetails: jest.fn(async () => ({
        room: mockRoom,
        members: [
          {
            id: 'mem-a',
            roomId: 'room-1',
            userId: 'usr-a',
            user: mockUserA,
            role: 'ADMIN',
            membershipStatus: 'ACTIVE',
            joinedAt: '2026-12-10T08:00:00Z',
            presenceStatus: 'ONLINE',
            isSharingLocation: false,
            online: true,
            markerColor: '#789579',
            lastSeenAt: '2026-12-15T08:00:00Z',
          },
          {
            id: 'mem-b',
            roomId: 'room-1',
            userId: 'usr-b',
            user: mockUserB,
            role: 'MEMBER',
            membershipStatus: 'ACTIVE',
            joinedAt: '2026-12-10T08:00:00Z',
            presenceStatus: 'OFFLINE',
            isSharingLocation: false,
            online: false,
            markerColor: '#4F8460',
            lastSeenAt: '2026-12-15T07:00:00Z',
          },
        ],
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
      serverTime: '2026-12-15T08:00:00Z',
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

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    connect: jest.fn(async () => undefined),
    ensureConnected: jest.fn(async () => undefined),
    retryConnection: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    subscribeRoomChat: jest.fn(() => jest.fn()),
    publishChatMessage: jest.fn(() => false),
    publishChatRead: jest.fn(() => false),
    publishChatDelivered: jest.fn(() => false),
    subscribeErrors: jest.fn(() => jest.fn()),
    subscribeConnectionState: jest.fn((cb: (state: string) => void) => {
      cb('CONNECTED');
      return () => undefined;
    }),
    isConnected: jest.fn(() => false),
    hasLocationListeners: jest.fn(() => false),
  },
}));

let mockMessages: RoomChatMessage[] = [];

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => [
      {
        roomId: 'room-1',
        roomName: 'Coastline Crew',
        description: 'Chat room',
        iconName: 'compass',
        accentColor: '#789579',
        currentUserRole: 'ADMIN',
        memberCount: 2,
        activeMemberCount: 0,
        onlineMemberCount: 1,
        lastMessage: mockMessages[mockMessages.length - 1] ?? null,
        unreadCount: 0,
        lastReadSeq: 2,
        latestActivityAt: '2026-12-15T08:01:00Z',
      },
    ]),
    getRoomMessages: jest.fn(async (roomId: string) => ({
      roomId,
      messages: mockMessages,
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 2,
    })),
    sendMessage: jest.fn(async (roomId: string, payload: any) => {
      const created: RoomChatMessage = {
        id: `msg-${mockMessages.length + 1}`,
        roomId,
        senderId: 'usr-a',
        senderName: 'Alex Mercer',
        senderUsername: 'alex.mercer',
        senderAvatarColor: '#789579',
        senderAvatarInitials: 'AM',
        messageType: payload.messageType ?? 'TEXT',
        content: payload.content,
        mediaUrl: payload.mediaUrl ?? null,
        clientMessageId: payload.clientMessageId,
        messageSeq: mockMessages.length + 1,
        deliveryStatus: 'SENT',
        createdAt: '2026-12-15T08:05:00Z',
        replyTo: payload.replyToMessageId
          ? {
              messageId: payload.replyToMessageId,
              senderId: 'usr-b',
              senderName: 'Maya Lin',
              messageType: 'TEXT',
              preview: 'Meet at the pier',
            }
          : null,
      };
      mockMessages = [...mockMessages, created];
      return created;
    }),
    markRoomAsRead: jest.fn(async (roomId: string) => ({
      roomId,
      userId: 'usr-a',
      lastReadSeq: 2,
      unreadCount: 0,
      readAt: '2026-12-15T08:02:00Z',
    })),
    markRoomAsDelivered: jest.fn(async (roomId: string) => ({
      roomId,
      userId: 'usr-a',
      deliveredUpToSeq: 2,
      deliveredMessageIds: [],
      deliveredAt: '2026-12-15T08:02:00Z',
    })),
    deleteMessage: jest.fn(async (roomId: string, messageId: string, scope: string) => ({
      roomId,
      messageId,
      deletedByUserId: 'usr-a',
      scope,
      deletedAt: '2026-12-15T08:03:00Z',
      updatedMessage: null,
    })),
    clearRoomChat: jest.fn(async (roomId: string) => {
      mockMessages = [];
      return {
        roomId,
        clearedByUserId: 'usr-a',
        clearedUpToSeq: 10,
        clearedAt: '2026-12-15T08:10:00Z',
      };
    }),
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

const mockNavProp = {
  navigate: mockNavigate,
  goBack: jest.fn(),
  canGoBack: () => true,
} as any;

jest.setTimeout(15000);

beforeEach(() => {
  jest.clearAllMocks();
  mockMessages = [
    {
      id: 'msg-b-1',
      roomId: 'room-1',
      senderId: 'usr-b',
      senderName: 'Maya Lin',
      senderUsername: 'maya.lin',
      senderAvatarColor: '#4F8460',
      senderAvatarInitials: 'ML',
      messageType: 'TEXT',
      content: 'Meet at the pier',
      messageSeq: 1,
      deliveryStatus: 'READ',
      createdAt: '2026-12-15T08:00:00Z',
    },
  ];
});

describe('Phase 1 Chat Enhancements', () => {
  it('supports Take Photo / Gallery selection, preview, upload failure retry, and backend photo upload', async () => {
    const uploadSpy = jest
      .spyOn(mediaApiService, 'uploadImage')
      .mockRejectedValueOnce(new Error('Upload timed out'))
      .mockImplementationOnce(async (_asset, _cat, onProgress) => {
        onProgress?.(60);
        onProgress?.(100);
        return {
          id: 'img-99',
          url: '/api/media/img-99',
          contentType: 'image/jpeg',
          sizeBytes: 2048,
          fileName: 'cam.jpg',
        };
      });

    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'denied',
      granted: false,
      canAskAgain: true,
    });

    const view = await render(
      <Providers>
        <NavigationContainer>
          <RoomChatScreen
            navigation={mockNavProp}
            route={{ key: 'RC-photo', name: 'RoomChat', params: { roomId: 'room-1' } }}
          />
        </NavigationContainer>
      </Providers>
    );

    await waitFor(() => {
      expect(view.getByText('Meet at the pier')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('chat-attach-photo-btn'));
    await waitFor(() => {
      expect(view.getByTestId('chat-photo-camera-btn')).toBeTruthy();
      expect(view.getByTestId('chat-photo-gallery-btn')).toBeTruthy();
    });

    // Camera denied shows permission notice
    await fireEvent.press(view.getByTestId('chat-photo-camera-btn'));
    await waitFor(() => {
      expect(
        view.getByText('Camera permission is required to take a photo for group chat.')
      ).toBeTruthy();
    });

    // Camera granted captures photo & opens preview
    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///tmp/cam.jpg', fileName: 'cam.jpg', mimeType: 'image/jpeg' }],
    });

    await fireEvent.press(view.getByTestId('chat-photo-camera-btn'));
    await waitFor(() => {
      expect(view.getByTestId('chat-photo-preview-img')).toBeTruthy();
    });

    // First upload attempt fails cleanly -> Retry Send button appears
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));
    await waitFor(() => {
      expect(view.getByText('Upload timed out')).toBeTruthy();
      expect(view.getByText('Retry Send')).toBeTruthy();
    });

    // Second attempt succeeds cleanly
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));
    await waitFor(() => {
      expect(chatApiService.sendMessage).toHaveBeenCalledWith(
        'room-1',
        expect.objectContaining({
          messageType: 'IMAGE',
          mediaUrl: '/api/media/img-99',
        })
      );
    });
    uploadSpy.mockRestore();
  });

  it('supports Reply, Copy, Delete outside three-dot menu, Clear Chat, and preserves keyboard focus on send', async () => {
    const focusSpy = jest.spyOn(TextInput.prototype, 'focus').mockImplementation(() => undefined);

    const view = await render(
      <Providers>
        <NavigationContainer>
          <RoomChatScreen
            navigation={mockNavProp}
            route={{ key: 'RC-reply', name: 'RoomChat', params: { roomId: 'room-1' } }}
          />
        </NavigationContainer>
      </Providers>
    );

    await waitFor(() => {
      expect(view.getByText('Meet at the pier')).toBeTruthy();
    });

    const input = view.getByTestId('chat-message-input');
    expect(input.props.blurOnSubmit).toBe(false);

    // Long-press Maya's message -> Reply, Copy, Delete shown directly outside three-dot menu
    await act(async () => {
      fireEvent(view.getByTestId('chat-msg-touch-msg-b-1'), 'longPress');
    });

    await waitFor(() => {
      expect(view.getByTestId('chat-selection-reply-btn')).toBeTruthy();
      expect(view.getByTestId('chat-selection-copy-btn')).toBeTruthy();
      expect(view.getByTestId('chat-selection-delete-btn')).toBeTruthy();
    });

    // Copy sets clipboard
    await fireEvent.press(view.getByTestId('chat-selection-copy-btn'));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith('Meet at the pier');

    // Long-press again -> Reply -> preview bar appears above composer
    await act(async () => {
      fireEvent(view.getByTestId('chat-msg-touch-msg-b-1'), 'longPress');
    });
    await fireEvent.press(view.getByTestId('chat-selection-reply-btn'));

    await waitFor(() => {
      expect(view.getByTestId('chat-reply-preview-bar')).toBeTruthy();
      expect(view.getByText('Replying to Maya Lin')).toBeTruthy();
    });

    // Send reply -> sends replyToMessageId & preserves keyboard focus (does NOT blur or disable Send button)
    await fireEvent.changeText(input, 'On my way now!');
    await fireEvent.press(view.getByTestId('chat-send-btn'));

    await waitFor(() => {
      expect(chatApiService.sendMessage).toHaveBeenCalledWith(
        'room-1',
        expect.objectContaining({
          content: 'On my way now!',
          replyToMessageId: 'msg-b-1',
        })
      );
      expect(view.queryByTestId('chat-reply-preview-bar')).toBeNull();
      expect(view.getByTestId('chat-reply-quote-msg-2')).toBeTruthy();
    });

    expect(focusSpy).toHaveBeenCalled();

    // Tapping visible Delete Chat button outside three-dot menu asks confirmation and clears chat for user
    await fireEvent.press(view.getByTestId('chat-clear-chat-btn'));
    await waitFor(() => {
      expect(view.getByText('Delete chat history?')).toBeTruthy();
    });

    await fireEvent.press(view.getByText('Delete for me'));
    await waitFor(() => {
      expect(chatApiService.clearRoomChat).toHaveBeenCalledWith('room-1');
      expect(view.queryByText('Meet at the pier')).toBeNull();
    });

    focusSpy.mockRestore();
  });
});
