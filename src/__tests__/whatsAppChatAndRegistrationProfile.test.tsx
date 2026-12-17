import React from 'react';
import { Image, NativeModules, PermissionsAndroid, Platform, Share } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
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
} from '../context';
import { ChatAttachmentImage, SquareAvatarCropModal } from '../components';
import { RegisterScreen } from '../screens/Auth/RegisterScreen';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { MemberDetailsScreen } from '../screens/Map/MemberDetailsScreen';
import {
  computeChatImageDisplaySize,
  downloadChatImageToGallery,
  mediaApiService,
  requestGallerySavePermission,
  themeStorage,
  tokenStorage,
} from '../services';
import { restAuthApiService } from '../services/api/restAuthClient';
import { chatApiService } from '../services/api/chatApi';
import { roomApiService } from '../services/api/roomApi';
import { locationApiService } from '../services/api/locationApi';
import { invitationApiService } from '../services/api/invitationApi';
import { notificationApiService } from '../services/api/notificationApi';
import { Room, RoomChatMessage, RoomMember, User } from '../types';

const mockNavigate = jest.fn();
const mockReplace = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      replace: mockReplace,
      goBack: mockGoBack,
      canGoBack: () => true,
      getParent: () => ({ reset: jest.fn() }),
      addListener: jest.fn(() => jest.fn()),
    }),
  };
});

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    connect: jest.fn(async () => undefined),
    ensureConnected: jest.fn(async () => undefined),
    retryConnection: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    reconnectKeepingSubscriptions: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    subscribeRoomChat: jest.fn(() => jest.fn()),
    publishChatMessage: jest.fn(() => true),
    publishChatRead: jest.fn(() => true),
    publishChatDelivered: jest.fn(() => true),
    publishLocationUpdate: jest.fn(() => true),
    publishStartSharing: jest.fn(() => true),
    publishStopSharing: jest.fn(() => true),
    subscribeErrors: jest.fn(() => jest.fn()),
    subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
      cb('CONNECTED');
      return () => undefined;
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
  profileImageUrl: '/api/media/alex-avatar',
  bio: 'Mountain trail navigator',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockUserB: User = {
  id: 'usr-b',
  fullName: 'Maya Lin',
  username: 'maya.lin',
  email: 'maya@findmycrew.app',
  avatarColor: '#4F8460',
  avatarInitials: 'ML',
  profileImageUrl: '/api/media/maya-avatar',
  bio: 'Scenic overlook photographer',
  createdAt: '2026-12-10T08:10:00Z',
};

const mockRoom: Room = {
  id: 'room-wa-1',
  name: 'Summit Crew',
  description: 'Sierra weekend crew',
  inviteCode: 'SUMM-4201',
  createdByUserId: 'usr-a',
  currentUserRole: 'ADMIN',
  isActive: true,
  memberCount: 2,
  activeMemberCount: 2,
  accentColor: '#789579',
  iconName: 'compass',
  createdAt: '2026-12-10T09:00:00Z',
  updatedAt: '2026-12-15T10:15:00Z',
  currentUserLocationShared: true,
  requireApproval: false,
};

const mockMemberB: RoomMember = {
  id: 'mem-b',
  roomId: 'room-wa-1',
  userId: 'usr-b',
  user: mockUserB,
  role: 'MEMBER',
  membershipStatus: 'ACTIVE',
  joinedAt: '2026-12-10T09:05:00Z',
  presenceStatus: 'ONLINE',
  isSharingLocation: true,
  online: true,
  markerColor: '#4F8460',
  lastSeenAt: '2026-12-15T10:15:00Z',
};

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <SafeAreaProvider initialMetrics={SafeMetrics}>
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

describe('WhatsApp Chat Display/Viewer/UI & Registration Profile Setup', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await themeStorage.saveThemePreference('light');
    await tokenStorage.saveTokens('jwt-wa-access', 'jwt-wa-refresh', true);
    jest.spyOn(restAuthApiService, 'getCurrentUser').mockResolvedValue(mockUserA);
    jest.spyOn(roomApiService, 'getRooms').mockResolvedValue([]);
    jest.spyOn(locationApiService, 'getRoomLocationsSnapshot').mockResolvedValue({
      roomId: 'room-wa-1',
      roomName: 'Summit Crew',
      totalMembers: 2,
      sharingMemberCount: 1,
      liveMemberCount: 1,
      serverTime: '2026-12-15T10:15:00Z',
      members: [],
    });
    jest.spyOn(roomApiService, 'getRecentActivity').mockResolvedValue([]);
    jest.spyOn(locationApiService, 'getSharingStatus').mockResolvedValue({
      sharingEnabled: false,
      lastLocationAt: null,
      lastKnownLatitude: null,
      lastKnownLongitude: null,
      lastAccuracyMeters: null,
      lastSpeedMps: null,
      sharingPrecision: 'PRECISE',
    } as any);
    jest
      .spyOn(invitationApiService, 'listIncomingInvitations')
      .mockResolvedValue([]);
    jest
      .spyOn(notificationApiService, 'listNotifications')
      .mockResolvedValue({ notifications: [], unreadCount: 0 } as any);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('preserves exact original aspect ratios for landscape, portrait, and square images', () => {
    const landscape = computeChatImageDisplaySize(1600, 900);
    expect(landscape.width).toBe(244);
    expect(landscape.height).toBe(137);
    expect(Math.abs(landscape.width / landscape.height - 16 / 9)).toBeLessThan(0.05);

    const portrait = computeChatImageDisplaySize(900, 1600);
    expect(portrait.height).toBe(310);
    expect(portrait.width).toBe(174);
    expect(Math.abs(portrait.width / portrait.height - 9 / 16)).toBeLessThan(0.05);

    const square = computeChatImageDisplaySize(1024, 1024);
    expect(square.width).toBe(244);
    expect(square.height).toBe(244);
  });

  it('renders ChatAttachmentImage using measured aspect ratio without square cropping', async () => {
    const getSizeSpy = jest
      .spyOn(Image, 'getSize')
      .mockImplementation((_uri, onSuccess) => {
        onSuccess(900, 1600);
      });

    const onPress = jest.fn();
    const view = await render(
      <SafeAreaProvider initialMetrics={SafeMetrics}>
        <ThemeProvider>
          <ChatAttachmentImage
            uri="http://localhost:8080/api/media/portrait-test-1"
            onPress={onPress}
            testID="chat-msg-image-portrait"
            touchTestID="chat-msg-image-touch-portrait"
          />
        </ThemeProvider>
      </SafeAreaProvider>
    );

    await waitFor(() => {
      expect(getSizeSpy).toHaveBeenCalled();
      const img = view.getByTestId('chat-msg-image-portrait');
      expect(img.props.resizeMode).toBe('contain');
      expect(img.props.style).toEqual({ width: 174, height: 310 });
    });

    await fireEvent.press(view.getByTestId('chat-msg-image-touch-portrait'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('opens full-screen viewer from RoomChatScreen, zooms cleanly, requests Android media permission, and downloads to Pictures/FindMyCrew', async () => {
    const sampleMessages: RoomChatMessage[] = [
      {
        id: 'm-in-1',
        roomId: 'room-wa-1',
        senderId: 'usr-b',
        senderName: 'Maya Lin',
        senderUsername: 'maya.lin',
        senderAvatarColor: '#4F8460',
        senderAvatarInitials: 'ML',
        senderProfileImageUrl: '/api/media/maya-avatar',
        messageType: 'TEXT',
        content: 'Trailhead view is crystal clear right now!',
        messageSeq: 1,
        deliveryStatus: 'READ',
        createdAt: '2026-12-15T10:00:00Z',
      },
      {
        id: 'm-photo-2',
        roomId: 'room-wa-1',
        senderId: 'usr-b',
        senderName: 'Maya Lin',
        senderUsername: 'maya.lin',
        senderAvatarColor: '#4F8460',
        senderAvatarInitials: 'ML',
        senderProfileImageUrl: '/api/media/maya-avatar',
        messageType: 'IMAGE',
        mediaUrl: '/api/media/photo-landscape-2',
        content: 'Golden hour at ridge camp',
        replyTo: {
          messageId: 'm-in-1',
          senderId: 'usr-b',
          senderName: 'Maya Lin',
          messageType: 'TEXT',
          preview: 'Trailhead view is crystal clear right now!',
        },
        messageSeq: 2,
        deliveryStatus: 'READ',
        createdAt: '2026-12-15T10:02:00Z',
      },
      {
        id: 'm-own-3',
        roomId: 'room-wa-1',
        senderId: 'usr-a',
        senderName: 'Alex Mercer',
        senderUsername: 'alex.mercer',
        senderAvatarColor: '#2B2D2F',
        senderAvatarInitials: 'AM',
        messageType: 'TEXT',
        content: 'Heading up with everyone now — check out that long ridge path!',
        replyTo: {
          messageId: 'm-photo-2',
          senderId: 'usr-b',
          senderName: 'Maya Lin',
          messageType: 'IMAGE',
          preview: 'Golden hour at ridge camp',
        },
        messageSeq: 3,
        deliveryStatus: 'READ',
        createdAt: '2026-12-15T10:05:00Z',
      },
    ];

    jest.spyOn(restAuthApiService, 'getCurrentUser').mockResolvedValue(mockUserA);
    jest.spyOn(roomApiService, 'getRooms').mockResolvedValue([mockRoom]);
    jest.spyOn(roomApiService, 'getRoomDetails').mockResolvedValue({
      room: mockRoom,
      members: [mockMemberB],
      invitations: [],
    });
    jest.spyOn(chatApiService, 'getChatRooms').mockResolvedValue([]);
    jest.spyOn(chatApiService, 'getRoomMessages').mockResolvedValue({
      roomId: 'room-wa-1',
      messages: sampleMessages,
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 3,
    });
    jest.spyOn(chatApiService, 'markRoomAsRead').mockResolvedValue({
      roomId: 'room-wa-1',
      userId: 'usr-a',
      lastReadSeq: 3,
      unreadCount: 0,
      readAt: '2026-12-15T10:05:00Z',
    });
    jest.spyOn(chatApiService, 'markRoomAsDelivered').mockResolvedValue({
      roomId: 'room-wa-1',
      userId: 'usr-a',
      deliveredUpToSeq: 3,
      deliveredMessageIds: ['m-in-1', 'm-photo-2'],
      deliveredAt: '2026-12-15T10:05:00Z',
    });
    jest.spyOn(Image, 'getSize').mockImplementation((_uri, ok) => ok(1600, 900));

    const prevOs = Platform.OS;
    const prevVersion = Platform.Version;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    Object.defineProperty(Platform, 'Version', { configurable: true, value: 34 });

    const checkSpy = jest
      .spyOn(PermissionsAndroid, 'check')
      .mockResolvedValue(false);
    const reqSpy = jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
    const mockSaveToPictures = jest.fn(async () => ({
      uri: 'content://media/external/images/media/901',
      fileName: 'FindMyCrew_ridge.jpg',
      album: 'Pictures/FindMyCrew',
      sizeBytes: 340210,
    }));
    const prevNativeMod = NativeModules.FindMyCrewMediaModule;
    NativeModules.FindMyCrewMediaModule = {
      saveImageToPictures: mockSaveToPictures,
      addListener: jest.fn(),
      removeListeners: jest.fn(),
    };

    try {
      await themeStorage.saveThemePreference('dark');

      const view = await render(
        <Providers>
          <NavigationContainer>
            <RoomChatScreen
              navigation={{
                navigate: mockNavigate,
                goBack: mockGoBack,
                canGoBack: () => true,
              } as any}
              route={{
                key: 'RC-wa',
                name: 'RoomChat',
                params: { roomId: 'room-wa-1' },
              }}
            />
          </NavigationContainer>
        </Providers>
      );

      await waitFor(() => {
        expect(view.getByTestId('chat-msg-image-touch-m-photo-2')).toBeTruthy();
        expect(view.getByTestId('chat-reply-quote-m-own-3')).toBeTruthy();
      });

      // Open full-screen image viewer by tapping image in chat bubble
      await fireEvent.press(view.getByTestId('chat-msg-image-touch-m-photo-2'));

      await waitFor(() => {
        expect(view.getByTestId('chat-image-viewer-modal')).toBeTruthy();
        expect(view.getByTestId('chat-viewer-zoom-label')).toBeTruthy();
      });

      // Zoom in -> 1.5x -> Reset -> 1.0x
      await fireEvent.press(view.getByTestId('chat-viewer-zoom-in'));
      expect(view.getByText('1.5x')).toBeTruthy();
      await fireEvent.press(view.getByTestId('chat-viewer-zoom-reset'));
      expect(view.getByText('1.0x')).toBeTruthy();

      // Download image to gallery -> requests Android permission -> calls Pictures/FindMyCrew module
      await fireEvent.press(view.getByTestId('chat-viewer-download-btn'));

      await waitFor(() => {
        expect(checkSpy).toHaveBeenCalledWith(
          PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES
        );
        expect(reqSpy).toHaveBeenCalledWith(
          PermissionsAndroid.PERMISSIONS.READ_MEDIA_IMAGES,
          expect.anything()
        );
        expect(mockSaveToPictures).toHaveBeenCalled();
        expect(view.getByTestId('chat-viewer-download-status')).toBeTruthy();
      });

      await fireEvent.press(view.getByTestId('chat-viewer-close-btn'));
      view.unmount();
    } finally {
      NativeModules.FindMyCrewMediaModule = prevNativeMod;
      Object.defineProperty(Platform, 'OS', { configurable: true, value: prevOs });
      Object.defineProperty(Platform, 'Version', { configurable: true, value: prevVersion });
    }
  });

  it('handles denied Android storage permission cleanly during image download', async () => {
    const prevOs = Platform.OS;
    const prevVersion = Platform.Version;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    Object.defineProperty(Platform, 'Version', { configurable: true, value: 28 });

    jest.spyOn(PermissionsAndroid, 'check').mockResolvedValueOnce(false);
    jest
      .spyOn(PermissionsAndroid, 'request')
      .mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);

    try {
      const perm = await requestGallerySavePermission();
      expect(perm.granted).toBe(false);
      expect(perm.message).toContain('Pictures/FindMyCrew');

      await expect(
        downloadChatImageToGallery('http://localhost:8080/api/media/photo-1')
      ).rejects.toThrow(/permission/i);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: prevOs });
      Object.defineProperty(Platform, 'Version', { configurable: true, value: prevVersion });
    }
  });

  it('supports camera capture, square crop preview, and optional bio during Registration (and Skip)', async () => {
    await tokenStorage.clearToken();
    const registerSpy = jest
      .spyOn(restAuthApiService, 'register')
      .mockImplementation(async (payload) => ({
        user: {
          ...mockUserA,
          fullName: payload.fullName,
          username: payload.username,
          email: payload.email,
          bio: payload.bio,
          profileImageUrl: null,
        },
        accessToken: 'jwt-new-reg',
        refreshToken: 'ref-new-reg',
        expiresAt: '2026-12-30T00:00:00Z',
      }));
    const uploadSpy = jest
      .spyOn(mediaApiService, 'uploadImage')
      .mockResolvedValueOnce({
        id: 'media-av-reg',
        url: '/api/media/media-av-reg',
        contentType: 'image/jpeg',
        sizeBytes: 3100,
        fileName: 'profile.jpg',
      });
    const updateSpy = jest
      .spyOn(restAuthApiService, 'updateProfile')
      .mockImplementation(async (payload) => ({
        ...mockUserA,
        fullName: payload.fullName,
        username: payload.username,
        bio: payload.bio,
        profileImageUrl: payload.profileImageUrl ?? null,
      }));

    (ImagePicker.requestCameraPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      granted: true,
      canAskAgain: true,
    });
    (ImagePicker.launchCameraAsync as jest.Mock).mockResolvedValueOnce({
      canceled: false,
      assets: [
        {
          uri: 'file:///camera-portrait.jpg',
          width: 1200,
          height: 1600,
          fileName: 'selfie.jpg',
        },
      ],
    });
    (ImageManipulator.manipulateAsync as jest.Mock).mockResolvedValueOnce({
      uri: 'file:///cropped-avatar-reg.jpg',
      width: 512,
      height: 512,
    });

    const view = await render(
      <Providers>
        <NavigationContainer>
          <RegisterScreen
            navigation={{
              navigate: mockNavigate,
              replace: mockReplace,
              goBack: mockGoBack,
              canGoBack: () => true,
            } as any}
            route={{ key: 'Register-1', name: 'Register' }}
          />
        </NavigationContainer>
      </Providers>
    );

    await fireEvent.changeText(
      view.getByPlaceholderText('Enter your full name'),
      'Maya Lin'
    );
    await fireEvent.changeText(
      view.getByPlaceholderText('Enter a username'),
      'maya.lin'
    );
    await fireEvent.changeText(
      view.getByPlaceholderText('Enter your email address'),
      'maya@findmycrew.app'
    );
    await fireEvent.changeText(
      view.getByPlaceholderText('At least 6 characters'),
      'CrewPass123!'
    );
    await fireEvent.changeText(
      view.getByPlaceholderText('Re-enter password'),
      'CrewPass123!'
    );
    await fireEvent.press(view.getByTestId('register-terms-checkbox'));
    await fireEvent.press(view.getByTestId('register-submit-btn'));

    // Advances cleanly to Step 2
    await waitFor(() => {
      expect(view.getByTestId('register-profile-step')).toBeTruthy();
      expect(view.getByTestId('register-bio-input')).toBeTruthy();
    });

    await fireEvent.changeText(
      view.getByTestId('register-bio-input'),
      'Summit photographer & route scout'
    );

    // Pick avatar from camera via SquareAvatarCropModal in deferred local mode
    await fireEvent.press(view.getByTestId('register-photo-pick-btn'));
    await waitFor(() => {
      expect(view.getByTestId('avatar-crop-camera-btn')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('avatar-crop-camera-btn'));
    await waitFor(() => {
      expect(view.getByTestId('avatar-crop-frame')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('avatar-crop-preview-btn'));
    await waitFor(() => {
      expect(view.getByTestId('avatar-crop-save-btn')).toBeTruthy();
    });

    await fireEvent.press(view.getByTestId('avatar-crop-save-btn'));
    await waitFor(() => {
      expect(view.getByTestId('register-avatar-preview')).toBeTruthy();
    });

    // Complete registration -> saves bio + uploads cropped photo + attaches profileImageUrl
    await fireEvent.press(view.getByTestId('register-complete-btn'));

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'maya@findmycrew.app',
          bio: 'Summit photographer & route scout',
        })
      );
      expect(uploadSpy).toHaveBeenCalledWith(
        expect.objectContaining({ uri: 'file:///cropped-avatar-reg.jpg' }),
        'AVATAR'
      );
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          profileImageUrl: '/api/media/media-av-reg',
          bio: 'Summit photographer & route scout',
        })
      );
      expect(mockReplace).toHaveBeenCalledWith('MainTabs');
    });

    // Wait for registration navigation then unmount cleanly before testing skip scenario
    view.unmount();

    // Second scenario: Skipping optional profile photo & bio still registers cleanly
    await tokenStorage.clearToken();
    jest.clearAllMocks();
    const skipView = await render(
      <Providers>
        <NavigationContainer>
          <RegisterScreen
            navigation={{
              navigate: mockNavigate,
              replace: mockReplace,
              goBack: mockGoBack,
              canGoBack: () => true,
            } as any}
            route={{ key: 'Register-2', name: 'Register' }}
          />
        </NavigationContainer>
      </Providers>
    );

    await fireEvent.changeText(
      skipView.getByPlaceholderText('Enter your full name'),
      'Sam Rivera'
    );
    await fireEvent.changeText(
      skipView.getByPlaceholderText('Enter your email address'),
      'sam@findmycrew.app'
    );
    await fireEvent.changeText(
      skipView.getByPlaceholderText('At least 6 characters'),
      'CrewPass123!'
    );
    await fireEvent.press(skipView.getByTestId('register-terms-checkbox'));
    await fireEvent.press(skipView.getByTestId('register-submit-btn'));

    await waitFor(() => {
      expect(skipView.getByTestId('register-skip-btn')).toBeTruthy();
    });

    await fireEvent.press(skipView.getByTestId('register-skip-btn'));
    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'sam@findmycrew.app',
          bio: undefined,
        })
      );
      expect(uploadSpy).not.toHaveBeenCalled();
      expect(mockReplace).toHaveBeenCalledWith('MainTabs');
    });
    skipView.unmount();
  });

  it('displays saved bio and avatar on MemberDetailsScreen', async () => {
    jest.spyOn(restAuthApiService, 'getCurrentUser').mockResolvedValue(mockUserA);
    jest.spyOn(roomApiService, 'getRooms').mockResolvedValue([mockRoom]);
    jest.spyOn(roomApiService, 'getRoomDetails').mockResolvedValue({
      room: mockRoom,
      members: [mockMemberB],
      invitations: [],
    });

    const view = await render(
      <Providers>
        <NavigationContainer>
          <MemberDetailsScreen
            navigation={{
              navigate: mockNavigate,
              goBack: mockGoBack,
              canGoBack: () => true,
            } as any}
            route={{
              key: 'MD-1',
              name: 'MemberDetails',
              params: { roomId: 'room-wa-1', memberId: 'mem-b' },
            }}
          />
        </NavigationContainer>
      </Providers>
    );

    await waitFor(
      () => {
        expect(view.getByText('Maya Lin')).toBeTruthy();
        expect(view.getByText('Scenic overlook photographer')).toBeTruthy();
      },
      { timeout: 4000 }
    );
    view.unmount();
  });
});
