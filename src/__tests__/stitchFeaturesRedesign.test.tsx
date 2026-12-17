import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
} from '../context';
import { MapMemberSheet } from '../components';
import { ForgotPasswordScreen } from '../screens/Auth/ForgotPasswordScreen';
import { NotificationsScreen } from '../screens/Notifications/NotificationsScreen';
import { CreateJoinRoomScreen } from '../screens/Rooms/CreateJoinRoomScreen';
import { HomeScreen } from '../screens/Home/HomeScreen';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { SettingsScreen } from '../screens/Settings/SettingsScreen';
import { restAuthApiService } from '../services/api/restAuthClient';
import { roomApiService } from '../services/api/roomApi';
import { invitationApiService } from '../services/api/invitationApi';
import { chatApiService } from '../services/api/chatApi';
import { mediaApiService } from '../services/api/mediaApi';
import { notificationApiService } from '../services/api/notificationApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import { Location, NotificationItem, Room, RoomActivityEvent, RoomMember } from '../types';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const ReactActual = require('react');
  return {
    ...actual,
    useFocusEffect: (effect: () => void | (() => void)) => {
      ReactActual.useEffect(effect, [effect]);
    },
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: mockReplace,
      goBack: mockGoBack,
      canGoBack: () => true,
      getParent: () => ({ reset: jest.fn() }),
    }),
    useRoute: () => ({ params: {} }),
  };
});

jest.mock('../services/websocket/locationWebSocketClient', () => ({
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
    connect: jest.fn(async () => undefined),
    ensureConnected: jest.fn(async () => undefined),
    retryConnection: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    reconnectKeepingSubscriptions: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    subscribeRoomChat: jest.fn(() => jest.fn()),
    publishLocationUpdate: jest.fn(() => true),
    publishStartSharing: jest.fn(() => true),
    publishStopSharing: jest.fn(() => true),
    publishChatMessage: jest.fn(() => false),
    publishChatRead: jest.fn(() => true),
  },
}));

const mockUser = {
  id: 'usr-1',
  fullName: 'Maya Chen',
  username: 'maya.chen',
  email: 'maya@findmycrew.app',
  avatarColor: '#2B2D2F',
  avatarInitials: 'MC',
  sharingPrecision: 'PRECISE' as const,
  createdAt: '2026-12-10T08:00:00Z',
};

const mockRoom: Room = {
  id: 'room-tahoe',
  name: 'Tahoe Weekend',
  description: 'North shore cabin crew',
  inviteCode: 'TAHO-7711',
  iconName: 'compass',
  accentColor: '#E05A2B',
  createdByUserId: 'usr-1',
  createdByName: 'Maya Chen',
  currentUserRole: 'ADMIN',
  requireApproval: true,
  isActive: true,
  memberCount: 3,
  activeMemberCount: 2,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-14T08:00:00Z',
};

let mockNotificationsList: NotificationItem[] = [];
let mockActivitiesList: RoomActivityEvent[] = [];

jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual('../services/api/mockApiClient');
  return {
    restAuthApiService: {
      ...mockAuthApiService,
      getCurrentUser: jest.fn(async () => mockUser),
      checkHealth: jest.fn(async () => ({ reachable: true, demoEnabled: true })),
      requestPasswordReset: jest.fn(async () => ({
        message: 'If an account matches this email, a reset token was issued.',
        devResetToken: 'reset-tok-999',
        expiresInMinutes: 15,
      })),
      resetPassword: jest.fn(async () => ({
        message: 'Password updated successfully.',
      })),
      updateProfile: jest.fn(async (payload: any) => ({
        ...mockUser,
        ...payload,
      })),
    },
  };
});

jest.mock('../services/api/roomApi', () => {
  const actual = jest.requireActual('../services/api/roomApi');
  return {
    ...actual,
    roomApiService: {
      getRooms: jest.fn(async () => [mockRoom]),
      getRecentActivity: jest.fn(async () => mockActivitiesList),
      getRoomDetails: jest.fn(async () => ({
        room: mockRoom,
        members: [],
        invitations: [],
      })),
      createRoom: jest.fn(async (payload: any) => ({
        ...mockRoom,
        id: 'room-new-1',
        name: payload.name,
        requireApproval: Boolean(payload.requireApproval),
        inviteCode: 'CREW-5511',
      })),
      updateRoomPrivacy: jest.fn(async (_roomId: string, requireApproval: boolean) => ({
        ...mockRoom,
        requireApproval,
      })),
      leaveRoom: jest.fn(async () => undefined),
      deleteRoom: jest.fn(async () => undefined),
      regenerateInviteCode: jest.fn(async () => mockRoom),
      updateRoomLocationSharing: jest.fn(),
    },
  };
});

jest.mock('../services/api/invitationApi', () => {
  const actual = jest.requireActual('../services/api/invitationApi');
  return {
    ...actual,
    invitationApiService: {
      getPendingInvitations: jest.fn(async () => []),
      listIncomingInvitations: jest.fn(async () => []),
      joinRoomByCode: jest.fn(async () => ({
        room: mockRoom,
        members: [],
        invitations: [],
        membershipOutcome: 'PENDING_APPROVAL' as const,
      })),
      acceptIncomingInvitation: jest.fn(async () => ({
        room: mockRoom,
        members: [],
        invitations: [],
      })),
      declineIncomingInvitation: jest.fn(async () => undefined),
      listPendingJoinRequests: jest.fn(async () => []),
      approveJoinRequest: jest.fn(async (_roomId: string, userId: string) => ({
        id: 'mem-approved',
        roomId: 'room-tahoe',
        userId,
        user: mockUser,
        role: 'MEMBER' as const,
        membershipStatus: 'ACTIVE' as const,
        joinedAt: new Date().toISOString(),
        presenceStatus: 'ONLINE' as const,
        isSharingLocation: true,
        markerColor: '#E05A2B',
        lastSeenAt: new Date().toISOString(),
      })),
      declineJoinRequest: jest.fn(async () => undefined),
    },
  };
});

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => [
      {
        roomId: 'room-tahoe',
        roomName: 'Tahoe Weekend',
        description: 'North shore cabin crew',
        iconName: 'compass',
        accentColor: '#E05A2B',
        currentUserRole: 'ADMIN',
        memberCount: 3,
        activeMemberCount: 2,
        onlineMemberCount: 2,
        lastMessage: null,
        unreadCount: 0,
        lastReadSeq: 1,
        latestActivityAt: new Date().toISOString(),
      },
    ]),
    getRoomMessages: jest.fn(async () => ({
      roomId: 'room-tahoe',
      messages: [
        {
          id: 'msg-pin-1',
          roomId: 'room-tahoe',
          senderId: 'usr-2',
          senderName: 'Sam Rivera',
          senderUsername: 'sam.rivera',
          senderAvatarColor: '#E05A2B',
          senderAvatarInitials: 'SR',
          messageType: 'LOCATION_PIN',
          content: 'Meet by the lookout bench',
          latitude: 39.0968,
          longitude: -120.0324,
          locationAccuracy: 8,
          placeLabel: 'Summit Lookout',
          messageSeq: 1,
          deliveryStatus: 'DELIVERED',
          createdAt: new Date().toISOString(),
        },
      ],
      hasMoreOlder: false,
      oldestSeq: 1,
      newestSeq: 1,
    })),
    sendMessage: jest.fn(async (_roomId: string, payload: any) => ({
      id: `msg-${Date.now()}`,
      roomId: 'room-tahoe',
      senderId: 'usr-1',
      senderName: 'Maya Chen',
      senderUsername: 'maya.chen',
      senderAvatarColor: '#2B2D2F',
      senderAvatarInitials: 'MC',
      messageType: payload.messageType ?? 'TEXT',
      content: payload.content,
      mediaUrl: payload.mediaUrl ?? null,
      latitude: payload.latitude ?? null,
      longitude: payload.longitude ?? null,
      locationAccuracy: payload.locationAccuracy ?? null,
      placeLabel: payload.placeLabel ?? null,
      clientMessageId: payload.clientMessageId,
      messageSeq: 2,
      deliveryStatus: 'SENT',
      createdAt: new Date().toISOString(),
    })),
    markRoomAsRead: jest.fn(async () => ({
      roomId: 'room-tahoe',
      lastReadSeq: 1,
      unreadCount: 0,
    })),
    getRoomMembers: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    listNotifications: jest.fn(async () => ({
      items: mockNotificationsList,
      unreadCount: mockNotificationsList.filter((n) => !n.isRead).length,
      page: 0,
      size: 20,
      totalElements: mockNotificationsList.length,
      totalPages: 1,
      hasMore: false,
    })),
    markRead: jest.fn(async () => undefined),
    markAllRead: jest.fn(async () => undefined),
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

jest.mock('../services/api/locationApi', () => ({
  locationApiService: {
    getRoomLocationsSnapshot: jest.fn(async (roomId: string) => ({
      roomId,
      members: [],
      serverTime: '2026-12-14T08:00:00Z',
    })),
    updateLocation: jest.fn(async () => undefined),
    startSharing: jest.fn(async () => undefined),
    stopSharing: jest.fn(async () => undefined),
  },
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
    <ThemeProvider>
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
    </ThemeProvider>
  </SafeAreaProvider>
);

const mockNavProp = {
  navigate: mockNavigate,
  replace: mockReplace,
  goBack: mockGoBack,
  canGoBack: () => true,
} as unknown as any;

beforeEach(async () => {
  jest.clearAllMocks();
  mockNotificationsList = [
    {
      id: 'notif-inv-1',
      title: 'Room invitation',
      message: 'Sam Rivera invited you to Tahoe Weekend',
      timestamp: new Date().toISOString(),
      isRead: false,
      type: 'INVITE',
      eventType: 'ROOM_INVITATION',
      relatedRoomId: 'room-tahoe',
      relatedInvitationId: 'inv-42',
      actionStatus: 'PENDING',
    },
    {
      id: 'notif-join-1',
      title: 'Join request',
      message: 'Jordan Lee wants to join Tahoe Weekend',
      timestamp: new Date().toISOString(),
      isRead: false,
      type: 'ROOM',
      eventType: 'JOIN_REQUEST',
      relatedRoomId: 'room-tahoe',
      relatedUserId: 'usr-jordan',
      actionStatus: 'PENDING',
    },
    {
      id: 'notif-bat-1',
      title: 'Low battery alert',
      message: "Sam's phone is at 14% near Emerald Bay",
      timestamp: new Date().toISOString(),
      isRead: true,
      type: 'PRIVACY',
      eventType: 'LOW_SIGNAL_ALERT',
      relatedRoomId: 'room-tahoe',
    },
  ];
  mockActivitiesList = [
    {
      id: 'act-1',
      roomId: 'room-tahoe',
      roomName: 'Tahoe Weekend',
      actorUserId: 'usr-2',
      actorName: 'Sam Rivera',
      actorAvatarColor: '#E05A2B',
      actorAvatarInitials: 'SR',
      eventType: 'MEETUP_PIN',
      title: 'Sam dropped a meetup pin at Summit Lookout',
      accuracyMeters: 8,
      createdAt: new Date().toISOString(),
    },
  ];
  await tokenStorage.saveToken('stitch-test-jwt', true);
});

describe('Stitch UI/UX Redesign & Extended Backend Features', () => {
  it('supports ForgotPassword two-step flow from request to password reset', async () => {
    const view = await render(
      <Providers>
        <ForgotPasswordScreen
          navigation={mockNavProp}
          route={{
            key: 'ForgotPassword',
            name: 'ForgotPassword',
            params: { initialEmail: 'maya@findmycrew.app' },
          }}
        />
      </Providers>
    );

    await fireEvent.press(view.getByTestId('forgot-send-link-btn'));

    await waitFor(() => {
      expect(restAuthApiService.requestPasswordReset).toHaveBeenCalledWith(
        'maya@findmycrew.app'
      );
      expect(view.getByText('Reset link sent')).toBeTruthy();
      expect(view.getByTestId('forgot-complete-reset-btn')).toBeTruthy();
    });

    await fireEvent.changeText(
      view.getByPlaceholderText('At least 6 characters'),
      'NewSecret123!'
    );
    await fireEvent.changeText(
      view.getByTestId('forgot-confirm-password-input'),
      'NewSecret123!'
    );
    await fireEvent.press(view.getByTestId('forgot-complete-reset-btn'));

    await waitFor(() => {
      expect(restAuthApiService.resetPassword).toHaveBeenCalledWith({
        token: 'reset-tok-999',
        newPassword: 'NewSecret123!',
      });
      expect(mockNavigate).toHaveBeenCalledWith('Login');
    });
  });

  it('handles NotificationsScreen inline invitation accept and join-request approval', async () => {
    const view = await render(
      <Providers>
        <NotificationsScreen
          navigation={mockNavProp}
          route={{ key: 'Notifications', name: 'Notifications' }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(view.getByText('Sam Rivera invited you to Tahoe Weekend')).toBeTruthy();
      expect(view.getByText('Jordan Lee wants to join Tahoe Weekend')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('notif-accept-notif-inv-1'));
    await waitFor(() => {
      expect(invitationApiService.acceptIncomingInvitation).toHaveBeenCalledWith(
        'inv-42'
      );
    });

    await fireEvent.press(view.getByTestId('notif-approve-notif-join-1'));
    await waitFor(() => {
      expect(invitationApiService.approveJoinRequest).toHaveBeenCalledWith(
        'room-tahoe',
        'usr-jordan'
      );
    });
  });

  it('creates an approval-protected room and renders pending approval notice on join', async () => {
    const createView = await render(
      <Providers>
        <CreateJoinRoomScreen initialTabOverride="create" />
      </Providers>
    );

    await fireEvent.changeText(
      createView.getByPlaceholderText('e.g., Tahoe Weekend Crew'),
      'Sierra Basecamp'
    );
    await fireEvent.press(createView.getByTestId('privacy-host-approval'));
    await fireEvent.press(createView.getByTestId('create-room-submit-btn'));

    await waitFor(() => {
      expect(roomApiService.createRoom).toHaveBeenCalledWith(
        expect.objectContaining({
          roomName: 'Sierra Basecamp',
          requireApproval: true,
        })
      );
      expect(createView.getByText('CREW-5511')).toBeTruthy();
    });

    await fireEvent.press(createView.getByTestId('tab-join-room'));
    await fireEvent.changeText(
      createView.getByPlaceholderText('ABCD-1234'),
      'TAHO-7711'
    );
    await fireEvent.press(createView.getByTestId('join-room-submit-btn'));

    await waitFor(() => {
      expect(invitationApiService.joinRoomByCode).toHaveBeenCalledWith({
        invitationCode: 'TAHO-7711',
      });
      expect(createView.getByTestId('join-pending-banner')).toBeTruthy();
      expect(createView.getByText('Waiting for host approval')).toBeTruthy();
    });
  });

  it('shows Recent activity feed and unread notification badge on HomeScreen', async () => {
    const view = await render(
      <Providers>
        <HomeScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(
        view.getByText('Sam dropped a meetup pin at Summit Lookout')
      ).toBeTruthy();
      expect(view.getByTestId('home-notifications-dot')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('home-notifications-btn'));
    expect(mockNavigate).toHaveBeenCalledWith('Notifications');
  });

  it('sends IMAGE & LOCATION_PIN messages in RoomChatScreen and opens MapTab on pin tap', async () => {
    const view = await render(
      <Providers>
        <RoomChatScreen
          navigation={mockNavProp}
          route={{
            key: 'RoomChat-1',
            name: 'RoomChat',
            params: { roomId: 'room-tahoe' },
          }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(view.getByText('Summit Lookout')).toBeTruthy();
    });

    // Tapping a rendered LOCATION_PIN navigates directly to MapTab with coordinates
    await fireEvent.press(view.getByLabelText('View pin Summit Lookout on map'));
    expect(mockNavigate).toHaveBeenCalledWith('MainTabs', {
      screen: 'MapTab',
      params: expect.objectContaining({
        roomId: 'room-tahoe',
        targetMessageType: 'LOCATION_PIN',
        targetLatitude: 39.0968,
        targetLongitude: -120.0324,
        targetLabel: 'Summit Lookout',
      }),
    });

    // Send IMAGE message via Take Photo / Choose from Gallery modal & backend upload
    const uploadSpy = jest
      .spyOn(mediaApiService, 'uploadImage')
      .mockResolvedValueOnce({
        id: 'media-1',
        url: '/api/media/media-1',
        contentType: 'image/jpeg',
        sizeBytes: 1024,
        fileName: 'lake.jpg',
      });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [{ uri: 'file:///tmp/lake.jpg', fileName: 'lake.jpg', mimeType: 'image/jpeg' }],
    });

    await fireEvent.press(view.getByTestId('chat-attach-photo-btn'));
    await waitFor(() => {
      expect(view.getByTestId('chat-photo-camera-btn')).toBeTruthy();
      expect(view.getByTestId('chat-photo-gallery-btn')).toBeTruthy();
    });
    await fireEvent.press(view.getByTestId('chat-photo-gallery-btn'));
    await waitFor(() => {
      expect(view.getByTestId('chat-photo-preview-img')).toBeTruthy();
    });
    await fireEvent.changeText(
      view.getByTestId('chat-photo-caption-input'),
      'Emerald lake'
    );
    await fireEvent.press(view.getByTestId('chat-confirm-photo-btn'));

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalled();
      expect(chatApiService.sendMessage).toHaveBeenCalledWith(
        'room-tahoe',
        expect.objectContaining({
          messageType: 'IMAGE',
          mediaUrl: '/api/media/media-1',
          content: 'Emerald lake',
        })
      );
    });
    uploadSpy.mockRestore();

    // Send LOCATION_PIN message via Location / Destination Picker modal (GPS Pin tab)
    await fireEvent.press(view.getByTestId('chat-share-pin-btn'));
    await waitFor(() => {
      expect(view.getByTestId('destination-tab-gps')).toBeTruthy();
    });
    await fireEvent.press(view.getByTestId('destination-tab-gps'));
    await fireEvent.changeText(
      view.getByPlaceholderText('e.g., Emerald Bay Trailhead'),
      'Emerald Bay Overlook'
    );
    await fireEvent.press(view.getByTestId('chat-confirm-pin-btn'));

    await waitFor(() => {
      expect(chatApiService.sendMessage).toHaveBeenCalledWith(
        'room-tahoe',
        expect.objectContaining({
          messageType: 'LOCATION_PIN',
          placeLabel: 'Emerald Bay Overlook',
        })
      );
    });
  });

  it('displays member battery percentage and distance away inside MapMemberSheet', async () => {
    const selfLoc: Location = {
      id: 'loc-1',
      userId: 'usr-1',
      latitude: 39.0968,
      longitude: -120.0324,
      accuracyMeters: 6,
      speedMps: 0,
      placeLabel: 'North Shore',
      updatedAt: new Date().toISOString(),
      batteryLevel: 92,
      isSample: false,
    };
    const friendLoc: Location = {
      id: 'loc-2',
      userId: 'usr-2',
      latitude: 39.1008,
      longitude: -120.0324,
      accuracyMeters: 9,
      speedMps: 1.2,
      placeLabel: 'Summit Trail',
      updatedAt: new Date().toISOString(),
      batteryLevel: 78,
      isSample: false,
    };
    const member: RoomMember = {
      id: 'mem-2',
      roomId: 'room-tahoe',
      userId: 'usr-2',
      user: {
        id: 'usr-2',
        fullName: 'Sam Rivera',
        username: 'sam.rivera',
        email: 'sam@findmycrew.app',
        avatarColor: '#E05A2B',
        avatarInitials: 'SR',
        createdAt: '2026-12-10T08:00:00Z',
      },
      role: 'MEMBER',
      joinedAt: '2026-12-10T08:00:00Z',
      presenceStatus: 'ONLINE',
      locationStatus: 'LIVE',
      isSharingLocation: true,
      markerColor: '#E05A2B',
      lastSeenAt: new Date().toISOString(),
    };

    const sheet = await render(
      <ThemeProvider>
        <MapMemberSheet
          roomName="Tahoe Weekend"
          members={[member]}
          locationsByUserId={{ 'usr-2': friendLoc }}
          currentUserDeviceLocation={selfLoc}
          isSelfSharing
          selectedUserId="usr-2"
          currentUserId="usr-1"
          isExpanded
          onToggleExpand={jest.fn()}
          onSelectMember={jest.fn()}
          onInspectMember={jest.fn()}
        />
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(sheet.getByText('78% battery')).toBeTruthy();
      expect(sheet.getByText('78%')).toBeTruthy();
      expect(sheet.getAllByText(/445 m away/).length).toBeGreaterThanOrEqual(2);
    });
  });

  it('removes approximate/precise radio controls and navigates to in-app ChangePassword from SettingsScreen', async () => {
    const view = await render(
      <Providers>
        <SettingsScreen />
      </Providers>
    );

    await waitFor(() => {
      expect(view.getByText('Device GPS & Permissions')).toBeTruthy();
    });

    expect(view.queryByTestId('precision-option-approximate')).toBeNull();
    expect(view.queryByTestId('precision-option-precise')).toBeNull();

    await fireEvent.press(view.getByText('Notification & Request Center'));
    expect(mockNavigate).toHaveBeenCalledWith('Notifications');

    await fireEvent.press(view.getByTestId('settings-change-password-btn'));
    expect(mockNavigate).toHaveBeenCalledWith('ChangePassword');
  });
});
