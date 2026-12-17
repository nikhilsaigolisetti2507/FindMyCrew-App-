import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import {
  AuthProvider,
  ChatProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
  useLiveSync,
} from '../context';
import {
  Avatar,
  InviteQrCodeCard,
  SquareAvatarCropModal,
  computeSquareCropRegion,
} from '../components';
import { CreateJoinRoomScreen } from '../screens/Rooms/CreateJoinRoomScreen';
import {
  extractInviteCodeFromQrPayload,
  normalizeInviteCode,
} from '../utils';
import {
  locationApiService,
  locationPermissionService,
  mediaApiService,
  invitationApiService,
} from '../services';
import { Room, RoomChatEvent, User } from '../types';

const mockReplace = jest.fn();
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: mockReplace,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-phase2-token'),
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

const mockRoom: Room = {
  id: 'room-1',
  name: 'Coastline Crew',
  description: 'Phase 2 crew',
  inviteCode: 'QR26-ABCD',
  iconName: 'compass',
  accentColor: '#789579',
  createdByUserId: 'usr-a',
  createdByName: 'Alex Mercer',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 2,
  activeMemberCount: 0,
  createdAt: '2026-12-10T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
};

jest.mock('../services/api/restAuthClient', () => {
  const { mockAuthApiService } = jest.requireActual('../services/api/mockApiClient');
  return {
    ...jest.requireActual('../services/api/restAuthClient'),
    restAuthApiService: {
      ...mockAuthApiService,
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
          lastSeenAt: '2026-12-10T08:00:00Z',
        },
        {
          id: 'mem-b',
          roomId: 'room-1',
          userId: 'usr-b',
          user: {
            id: 'usr-b',
            fullName: 'Maya Lin',
            username: 'maya.lin',
            email: 'maya@findmycrew.app',
            avatarColor: '#4F8460',
            avatarInitials: 'ML',
            createdAt: '2026-12-10T08:00:00Z',
          },
          role: 'MEMBER',
          membershipStatus: 'ACTIVE',
          joinedAt: '2026-12-10T08:00:00Z',
          presenceStatus: 'SHARING_DISABLED',
          isSharingLocation: false,
          online: false,
          markerColor: '#4F8460',
          lastSeenAt: '2026-12-10T08:00:00Z',
        },
      ],
      invitations: [],
    })),
    createRoom: jest.fn(async () => mockRoom),
    leaveRoom: jest.fn(async () => undefined),
    deleteRoom: jest.fn(async () => undefined),
    getRecentActivity: jest.fn(async () => []),
    getPendingJoinRequests: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    joinRoomByCode: jest.fn(async () => ({
      room: { ...mockRoom, id: 'room-qr-joined', name: 'QR Crew Room' },
      members: [],
      invitations: [],
      membershipOutcome: 'JOINED',
    })),
    joinRoomByQr: jest.fn(async () => ({
      room: { ...mockRoom, id: 'room-qr-joined', name: 'QR Crew Room' },
      members: [],
      invitations: [],
      membershipOutcome: 'JOINED',
    })),
    listIncomingInvitations: jest.fn(async () => []),
    listRoomInvitations: jest.fn(async () => []),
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

const mockCapturedChatListeners = new Map<string, (evt: RoomChatEvent) => void>();

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    reconnectKeepingSubscriptions: jest.fn(async () => undefined),
    subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
      cb('CONNECTED');
      return jest.fn();
    }),
    subscribeErrors: jest.fn(() => jest.fn()),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    subscribeRoomChat: jest.fn(
      (roomId: string, handler: (evt: RoomChatEvent) => void) => {
        mockCapturedChatListeners.set(roomId, handler);
        return () => {
          if (mockCapturedChatListeners.get(roomId) === handler) {
            mockCapturedChatListeners.delete(roomId);
          }
        };
      }
    ),
    publishStopSharing: jest.fn(() => true),
    publishLocationUpdate: jest.fn(() => true),
    isConnected: jest.fn(() => true),
  },
}));

jest.mock('../services/api/locationApi', () => {
  const actual = jest.requireActual('../services/api/locationApi');
  return {
    ...actual,
    locationApiService: {
      getSharingStatus: jest.fn(async () => ({
      sharingEnabled: false,
      activeRoomCount: 1,
      activeRoomIds: ['room-1'],
      status: 'SHARING_DISABLED',
      lastUpdated: null,
      latestLocation: null,
    })),
    startSharing: jest.fn(async () => ({
      sharingEnabled: true,
      activeRoomCount: 1,
      activeRoomIds: ['room-1'],
      status: 'LIVE',
      lastUpdated: '2026-12-15T10:00:00Z',
      latestLocation: null,
    })),
    stopSharing: jest.fn(async () => ({
      sharingEnabled: false,
      activeRoomCount: 1,
      activeRoomIds: ['room-1'],
      status: 'SHARING_DISABLED',
      lastUpdated: '2026-12-15T10:00:01Z',
      latestLocation: null,
    })),
    getRoomLocationsSnapshot: jest.fn(async () => ({
      roomId: 'room-1',
      roomName: 'Coastline Crew',
      totalMemberCount: 2,
      sharingMemberCount: 0,
      liveMemberCount: 0,
      serverTime: '2026-12-15T10:00:00Z',
      members: [
        {
          userId: 'usr-a',
          fullName: 'Alex Mercer',
          username: 'alex.mercer',
          avatarColor: '#789579',
          avatarInitials: 'AM',
          profileImageUrl: null,
          markerColor: '#789579',
          sharingEnabled: false,
          status: 'SHARING_DISABLED',
          online: true,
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
          batteryLevel: null,
          placeLabel: null,
        },
        {
          userId: 'usr-b',
          fullName: 'Maya Lin',
          username: 'maya.lin',
          avatarColor: '#4F8460',
          avatarInitials: 'ML',
          profileImageUrl: null,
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
          batteryLevel: null,
          placeLabel: null,
        },
      ],
    })),
  },
  };
});

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => []),
    getRoomMessages: jest.fn(async () => ({
      roomId: 'room-1',
      messages: [],
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 0,
    })),
  },
}));

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={safeAreaMetrics}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <CrewProvider>
              <LocationProvider>
                <LiveSyncProvider>
                  <ChatProvider>{ui}</ChatProvider>
                </LiveSyncProvider>
              </LocationProvider>
            </CrewProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

describe('Phase 2 – Profile 1:1 crop upload, QR invites/scanner, green active dot & optimistic toggle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCapturedChatListeners.clear();
  });

  it('shows green online dot ONLY on genuinely active members and omits dots for offline/paused members', async () => {
    const onlineView = await render(
      <ThemeProvider>
        <Avatar
          initials="ML"
          color="#4F8460"
          presenceStatus="ONLINE"
          isOnline
        />
      </ThemeProvider>
    );
    expect(onlineView.getByTestId('avatar-online-dot')).toBeTruthy();

    const offlineView = await render(
      <ThemeProvider>
        <Avatar
          initials="ML"
          color="#4F8460"
          presenceStatus="OFFLINE"
          isOnline={false}
        />
      </ThemeProvider>
    );
    expect(offlineView.queryByTestId('avatar-online-dot')).toBeNull();

    const pausedView = await render(
      <ThemeProvider>
        <Avatar
          initials="ML"
          color="#4F8460"
          presenceStatus="SHARING_DISABLED"
        />
      </ThemeProvider>
    );
    expect(pausedView.queryByTestId('avatar-online-dot')).toBeNull();
  });

  it('computes accurate 1:1 square crop regions and uploads cropped avatar via SquareAvatarCropModal', async () => {
    const square = computeSquareCropRegion({
      sourceWidth: 1200,
      sourceHeight: 800,
      zoom: 2,
      offsetX: 0,
      offsetY: 0,
      viewportSize: 256,
    });
    expect(square.width).toBe(square.height);
    expect(square.width).toBe(400);
    expect(square.originX).toBe(400);
    expect(square.originY).toBe(200);

    (ImagePicker.requestMediaLibraryPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: true,
      canAskAgain: true,
    });
    (ImagePicker.launchImageLibraryAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///gallery-portrait.jpg',
          width: 1000,
          height: 800,
          fileName: 'portrait.jpg',
        },
      ],
    });
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValueOnce({
      uri: 'file:///cropped-512.jpg',
      width: 512,
      height: 512,
    });
    const uploadSpy = jest
      .spyOn(mediaApiService, 'uploadImage')
      .mockResolvedValueOnce({
        id: 'media-av-1',
        url: '/api/media/media-av-1',
        contentType: 'image/jpeg',
        sizeBytes: 2450,
        fileName: 'profile.jpg',
      });
    const onConfirmUploaded = jest.fn(async () => undefined);

    const view = await render(
      <ThemeProvider>
        <SquareAvatarCropModal
          visible
          userInitials="AM"
          userAvatarColor="#789579"
          onClose={jest.fn()}
          onConfirmUploaded={onConfirmUploaded}
        />
      </ThemeProvider>
    );

    await fireEvent.press(view.getByTestId('avatar-crop-pick-btn'));
    await waitFor(() => {
      expect(view.getByTestId('avatar-crop-frame')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('avatar-crop-zoom-in'));
    await fireEvent.press(view.getByTestId('avatar-crop-preview-btn'));

    await waitFor(() => {
      expect(ImageManipulator.manipulateAsync).toHaveBeenCalled();
      expect(view.getByTestId('avatar-crop-save-btn')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('avatar-crop-save-btn'));

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledWith(
        expect.objectContaining({ uri: 'file:///cropped-512.jpg' }),
        'AVATAR',
        expect.any(Function)
      );
      expect(onConfirmUploaded).toHaveBeenCalledWith('/api/media/media-av-1');
    });
  });

  it('extracts invite codes from QR payloads, renders scannable QR cards, and joins room via QR scanner', async () => {
    expect(extractInviteCodeFromQrPayload('findmycrew://join/QR26-ABCD')).toBe('QR26-ABCD');
    expect(extractInviteCodeFromQrPayload('https://findmycrew.app/join/hike2026')).toBe('HIKE-2026');
    expect(extractInviteCodeFromQrPayload('{"invitationCode":"crew7492"}')).toBe('CREW-7492');
    expect(normalizeInviteCode('abcd1234')).toBe('ABCD-1234');

    const qrCardView = await render(
      <ThemeProvider>
        <InviteQrCodeCard
          roomName="Coastline Crew"
          inviteCode="QR26-ABCD"
        />
      </ThemeProvider>
    );
    expect(qrCardView.getByTestId('invite-qr-matrix-QR26-ABCD')).toBeTruthy();

    const screenView = await renderWithProviders(
      <CreateJoinRoomScreen initialTabOverride="join" />
    );

    await waitFor(() => {
      expect(screenView.getByTestId('join-room-scan-qr-btn')).toBeTruthy();
    });

    await fireEvent.press(screenView.getByTestId('join-room-scan-qr-btn'));
    await waitFor(() => {
      expect(screenView.getByTestId('qr-manual-payload-input')).toBeTruthy();
    });

    await fireEvent.changeText(
      screenView.getByTestId('qr-manual-payload-input'),
      'findmycrew://join/QR26-ABCD'
    );
    await fireEvent.press(screenView.getByTestId('qr-manual-submit-btn'));

    await waitFor(() => {
      expect(invitationApiService.joinRoomByCode).toHaveBeenCalledWith({
        invitationCode: 'QR26-ABCD',
      });
      expect(mockReplace).toHaveBeenCalledWith('MainTabs', {
        screen: 'MapTab',
        params: { roomId: 'room-qr-joined' },
      });
    });
  });

  it('updates live sharing switch optimistically without GPS delay, deduplicates rapid calls, rolls back on backend error, and applies live WS online presence', async () => {
    let resolveBackendStart!: (value: unknown) => void;
    (locationApiService.startSharing as jest.Mock).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveBackendStart = resolve;
        })
    );

    jest.spyOn(locationPermissionService, 'getPermissionDetails').mockResolvedValue({
      granted: true,
      backgroundGranted: true,
      canAskAgain: true,
      state: 'BACKGROUND_GRANTED',
      servicesEnabled: true,
      supported: true,
      precisionLevel: 'PRECISE',
      gpsHardwareAvailable: true,
    });

    let exposedSync: ReturnType<typeof useLiveSync> | null = null;
    const Harness = () => {
      exposedSync = useLiveSync();
      return null;
    };

    await renderWithProviders(<Harness />);

    await waitFor(() => {
      expect(exposedSync).not.toBeNull();
      expect(mockCapturedChatListeners.has('room-1')).toBe(true);
    });

    // Live WebSocket presence switches Maya offline -> online -> offline without refresh
    expect(exposedSync!.getRoomMemberPresence('room-1')['usr-b']?.isOnline).toBe(false);
    await act(async () => {
      mockCapturedChatListeners.get('room-1')?.({
        eventType: 'MEMBER_PRESENCE',
        roomId: 'room-1',
        userId: 'usr-b',
        actorOnline: true,
        eventTimestamp: '2026-12-15T10:01:00Z',
      });
    });
    expect(exposedSync!.getRoomMemberPresence('room-1')['usr-b']?.isOnline).toBe(true);

    // Optimistic UI flips isSharingEnabled=true IMMEDIATELY before startSharing resolves,
    // and duplicate call does not trigger a second API call
    let startPromiseA: Promise<boolean>;
    let startPromiseB: Promise<boolean>;
    await act(async () => {
      startPromiseA = exposedSync!.startLocationSharing();
      startPromiseB = exposedSync!.startLocationSharing();
    });
    expect(exposedSync!.isSharingEnabled).toBe(true);
    expect(locationApiService.startSharing).toHaveBeenCalledTimes(1);

    // Simulate backend failure -> must roll back switch immediately to false (never display ON)
    await act(async () => {
      resolveBackendStart({ sharingEnabled: false });
      const resA = await startPromiseA!;
      const resB = await startPromiseB!;
      expect(resA).toBe(false);
      expect(resB).toBe(false);
    });
    expect(exposedSync!.isSharingEnabled).toBe(false);

    // Next attempt succeeds immediately -> switch stays true
    await act(async () => {
      const ok = await exposedSync!.startLocationSharing();
      expect(ok).toBe(true);
    });
    expect(exposedSync!.isSharingEnabled).toBe(true);

    // Stop sharing failure rolls back cleanly to true
    (locationApiService.stopSharing as jest.Mock).mockRejectedValueOnce(
      new Error('Server timeout')
    );
    await act(async () => {
      const stopped = await exposedSync!.stopLocationSharing();
      expect(stopped).toBe(false);
    });
    expect(exposedSync!.isSharingEnabled).toBe(true);
  });
});
