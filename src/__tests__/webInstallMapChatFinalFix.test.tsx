import fs from 'fs';
import path from 'path';
import React from 'react';
import { Keyboard, Linking, Platform, StyleSheet, UIManager } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../context/ThemeContext';
import {
  WebAppInstallBanner,
  resetWebInstallBannerSession,
} from '../components/common/WebAppInstallBanner';
import {
  resolveAndroidInstallUrl,
  triggerAndroidApkDownload,
} from '../services/app/androidDownload';
import { AboutScreen } from '../screens/Settings/AboutScreen';
import { AndroidTileMapView } from '../components/map/AndroidTileMapView';
import { chatStateStorage } from '../services/storage/chatStateStorage';
import { mergeChatMessages } from '../context/ChatContext';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { RoomChatMessage } from '../types';

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'usr-1',
      fullName: 'Nikhil Sai',
      email: 'nikhil@findmycrew.app',
      avatarInitials: 'NS',
      profileImageUrl: null,
    },
    isAuthenticated: true,
  }),
}));

jest.mock('../context/CrewContext', () => ({
  useCrew: () => ({
    getRoomById: () => ({
      id: 'room-1',
      name: 'Weekend Crew',
      members: [],
    }),
    getRoomMembers: () => [],
    fetchRoomDetails: jest.fn(async () => undefined),
  }),
}));

jest.mock('../context/LiveSyncContext', () => ({
  useLiveSync: () => ({
    getRoomMemberPresence: () => [],
    setRoomDestination: jest.fn(),
  }),
}));

jest.mock('../context/LocationContext', () => ({
  useOptionalLocationContext: () => null,
}));

jest.mock('../context/ToastContext', () => ({
  useToast: () => ({
    showToast: jest.fn(),
  }),
}));

const mockSendRoomMessage = jest.fn(async () => null);
const mockLoadOlderMessages = jest.fn(async () => false);
const mockMarkRoomRead = jest.fn(async () => undefined);
const mockSaveReadingPosition = jest.fn();

jest.mock('../context/ChatContext', () => {
  const actual = jest.requireActual('../context/ChatContext');
  return {
    ...actual,
    useChat: () => ({
      chatRooms: [
        {
          roomId: 'room-1',
          roomName: 'Weekend Crew',
          unreadCount: 0,
          lastMessage: null,
        },
      ],
      messagesByRoomId: {
        'room-1': [
          {
            id: 'msg-1',
            roomId: 'room-1',
            senderId: 'usr-2',
            senderName: 'Alex',
            senderAvatarInitials: 'AM',
            senderProfileImageUrl: null,
            messageSeq: 1,
            messageType: 'TEXT',
            content: 'Hey crew!',
            createdAt: '2026-12-17T10:00:00Z',
            deliveryStatus: 'READ',
          },
        ],
      },
      paginationByRoomId: {
        'room-1': { hasMore: true, nextCursorSeq: 1 },
      },
      readingPositionByRoomId: {},
      isLoadingMessagesByRoomId: { 'room-1': false },
      isLoadingMoreByRoomId: { 'room-1': false },
      messagesErrorByRoomId: { 'room-1': null },
      connectionNotice: null,
      wsState: 'CONNECTED',
      wsRetryAttempt: 0,
      wsMaxRetries: 5,
      isNetworkConnected: true,
      loadRoomMessages: jest.fn(async () => undefined),
      loadOlderMessages: mockLoadOlderMessages,
      sendRoomMessage: mockSendRoomMessage,
      retryFailedMessage: jest.fn(async () => undefined),
      retryWebSocketConnection: jest.fn(async () => undefined),
      markRoomRead: mockMarkRoomRead,
      deleteRoomMessage: jest.fn(async () => true),
      clearRoomChat: jest.fn(async () => undefined),
      setActiveChatRoomId: jest.fn(),
      saveRoomReadingPosition: mockSaveReadingPosition,
      enterChatScreen: jest.fn(),
      leaveChatScreen: jest.fn(),
    }),
  };
});

function wrapSafeArea(ui: React.ReactElement) {
  return (
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 24, right: 0, bottom: 28, left: 0 },
      }}
    >
      <ThemeProvider>
        <NavigationContainer>{ui}</NavigationContainer>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

describe('FindMyCrew Web Install, Map Smoothness & Chat Final Fixes', () => {
  const savedApkUrl = process.env.EXPO_PUBLIC_ANDROID_APK_URL;
  const savedOs = Platform.OS;

  beforeEach(() => {
    resetWebInstallBannerSession();
    delete process.env.EXPO_PUBLIC_ANDROID_APK_URL;
    jest.clearAllMocks();
  });

  afterAll(() => {
    if (savedApkUrl !== undefined) {
      process.env.EXPO_PUBLIC_ANDROID_APK_URL = savedApkUrl;
    } else {
      delete process.env.EXPO_PUBLIC_ANDROID_APK_URL;
    }
    Platform.OS = savedOs;
  });

  describe('Issue 1: Web install popup, APK download & About page', () => {
    it('displays exact popup copy on Web reload and ignores Play Store / debug APK URLs', async () => {
      Platform.OS = 'web';
      process.env.EXPO_PUBLIC_ANDROID_APK_URL =
        'https://play.google.com/store/apps/details?id=com.findmycrew.app';
      const resolved = resolveAndroidInstallUrl();
      expect(resolved).not.toContain('play.google.com');

      process.env.EXPO_PUBLIC_ANDROID_APK_URL =
        'https://example.com/android/app/build/outputs/apk/debug/app-debug.apk';
      const resolvedDebug = resolveAndroidInstallUrl();
      expect(resolvedDebug).not.toContain('-debug.apk');

      const tree = await render(
        <ThemeProvider>
          <WebAppInstallBanner />
        </ThemeProvider>
      );
      expect(tree.getByText('Install FindMyCrew')).toBeTruthy();
      expect(
        tree.getByText(
          'Get a better experience with live crew tracking, location sharing and group chat.'
        )
      ).toBeTruthy();
      expect(tree.getByText('Download Android App')).toBeTruthy();
      expect(tree.getByText('Maybe Later')).toBeTruthy();
      expect(tree.getByTestId('web-install-close-btn')).toBeTruthy();
    });

    it('renders AboutScreen with version, install instructions, and verified APK download trigger', async () => {
      Platform.OS = 'web';
      const originalFetch = globalThis.fetch;
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          available: true,
          version: '2.4.0',
          filename: 'FindMyCrew.apk',
          downloadPath: '/api/app/download/android',
          sizeBytes: 24 * 1024 * 1024,
          minAndroidSdk: 24,
          message: 'Verified release APK ready',
        }),
      }) as unknown as typeof fetch;

      const openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue();
      jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);

      const navigation = {
        canGoBack: () => false,
        goBack: jest.fn(),
        navigate: jest.fn(),
      } as any;

      const tree = await render(
        wrapSafeArea(<AboutScreen navigation={navigation} route={{ key: 'About', name: 'About' }} />)
      );
      expect(tree.getByTestId('about-app-version')).toBeTruthy();
      expect(tree.getByText('Android Installation Instructions')).toBeTruthy();

      await act(async () => {
        fireEvent.press(tree.getByTestId('about-download-android-btn'));
      });
      expect(openSpy).toHaveBeenCalled();

      // Unavailable backend falls back cleanly without starting a bogus download
      globalThis.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          available: false,
          filename: 'FindMyCrew.apk',
          message: 'Android APK is currently unavailable.',
        }),
      }) as unknown as typeof fetch;

      const blocked = await triggerAndroidApkDownload();
      expect(blocked.started).toBe(false);
      expect(blocked.available).toBe(false);
      expect(blocked.reason).toContain('unavailable');

      globalThis.fetch = originalFetch;
    });
  });

  describe('Issue 2: Android TileMap pinch stability, rotation clarity & camera lock prevention', () => {
    it('does not rebuild mapStateJson overlays when bottomPadding changes on MapMemberSheet toggle', async () => {
      Platform.OS = 'android';
      const viewConfigSpy = jest
        .spyOn(UIManager, 'getViewManagerConfig')
        .mockImplementation((name: string) =>
          name === 'FindMyCrewTileMapView' ? ({ Commands: {} } as never) : (null as never)
        );
      try {
        const commonProps = {
          markers: [],
          currentUserLocation: {
            id: 'loc-1',
            userId: 'usr-1',
            latitude: 17.385,
            longitude: 78.4867,
            accuracyMeters: 10,
            speedMps: 0,
            placeLabel: 'Hyderabad',
            updatedAt: '2026-12-17T10:00:00Z',
            isSample: false,
          },
          selectedUserId: null,
          onSelectMember: jest.fn(),
          mapType: 'satellite' as const,
          autoFitSig: 'room-1:none',
        };

        const tree = await render(
          <ThemeProvider>
            <AndroidTileMapView {...commonProps} bottomPadding={96} />
          </ThemeProvider>
        );
        const beforeNative = tree.getByTestId('android-tile-map-container').children[0] as any;
        const beforeJson = beforeNative.props.mapStateJson;
        expect(typeof beforeJson).toBe('string');

        await tree.rerender(
          <ThemeProvider>
            <AndroidTileMapView {...commonProps} bottomPadding={340} />
          </ThemeProvider>
        );
        const afterNative = tree.getByTestId('android-tile-map-container').children[0] as any;
        expect(afterNative.props.mapStateJson).toBe(beforeJson);
      } finally {
        viewConfigSpy.mockRestore();
      }
    });

    it('contains zoomSnap: 0, baseline pinch anchor math, deferred zoomend overlays & flat transform: none in index.html', () => {
      const htmlPath = path.join(
        __dirname,
        '../../android/app/src/main/assets/map/index.html'
      );
      const html = fs.readFileSync(htmlPath, 'utf8');
      expect(html).toContain('zoomSnap: 0');
      expect(html).toContain('maxNativeZoom: 20');
      expect(html).toContain('screenMidToStageContainerPoint');
      expect(html).toContain('startZoom + Math.log2(ratio)');
      expect(html).toContain("stageEl.style.transform = 'none'");
      expect(html).toContain('cancelLeafletDrag');
      expect(html).toContain('image-rendering: auto');
      expect(html).not.toContain('image-rendering: -webkit-optimize-contrast');
    });
  });

  describe('Issue 3: Chat keyboard avoidance, pagination cursor rebase & WebSocket deduplication', () => {
    it('rebases hasMore & nextCursorSeq to oldest retained message when thread cache truncates older messages', async () => {
      const seventyMsgs: RoomChatMessage[] = Array.from({ length: 70 }, (_, i) => ({
        id: `m-${i + 1}`,
        roomId: 'room-page-test',
        senderId: 'usr-1',
        senderName: 'Nikhil',
        senderUsername: 'nikhil',
        senderAvatarColor: '#2E7D4F',
        senderAvatarInitials: 'NS',
        senderProfileImageUrl: null,
        messageSeq: i + 1,
        messageType: 'TEXT',
        content: `Message ${i + 1}`,
        createdAt: '2026-12-17T10:00:00Z',
        deliveryStatus: 'READ',
      }));

      await chatStateStorage.saveRoomThreadCache('usr-cache-test', 'room-page-test', {
        messages: seventyMsgs,
        hasMore: false,
        nextCursorSeq: null,
        updatedAt: '2026-12-17T10:00:00Z',
      });

      const cached = await chatStateStorage.loadUserChatState('usr-cache-test');
      const thread = cached.cachedThreads['room-page-test'];
      expect(thread.messages.length).toBe(60);
      expect(thread.messages[0].messageSeq).toBe(11);
      // Must re-enable pagination before seq 11 (< 11 fetches seqs 1..10 without gap)
      expect(thread.hasMore).toBe(true);
      expect(thread.nextCursorSeq).toBe(11);
    });

    it('deduplicates messages sharing positive messageSeq across optimistic/WS/REST merges', () => {
      const optimistic: RoomChatMessage = {
        id: 'temp-cmsg-1',
        clientMessageId: 'cmsg-abc',
        roomId: 'room-1',
        senderId: 'usr-1',
        senderName: 'Nikhil',
        senderUsername: 'nikhil',
        senderAvatarColor: '#2E7D4F',
        senderAvatarInitials: 'NS',
        senderProfileImageUrl: null,
        messageSeq: 42,
        messageType: 'TEXT',
        content: 'Hello crew',
        createdAt: '2026-12-17T10:00:00Z',
        deliveryStatus: 'SENT',
      };
      const wsCopy: RoomChatMessage = {
        ...optimistic,
        id: 'server-uuid-42',
        clientMessageId: 'cmsg-different-or-null',
        deliveryStatus: 'READ',
      };

      const merged = mergeChatMessages([optimistic], [wsCopy]);
      expect(merged.length).toBe(1);
      expect(merged[0].id).toBe('server-uuid-42');
      expect(merged[0].deliveryStatus).toBe('READ');
    });

    it('keeps Android chat composer padded above edge-to-edge system bar and open keyboard, keeping controls visible after send', async () => {
      Platform.OS = 'android';
      const keyboardListeners: Record<string, Array<(e: any) => void>> = {};
      const addListenerSpy = jest
        .spyOn(Keyboard, 'addListener')
        .mockImplementation((eventName: any, handler: any) => {
          if (!keyboardListeners[eventName]) keyboardListeners[eventName] = [];
          keyboardListeners[eventName].push(handler);
          return { remove: jest.fn() } as any;
        });

      const navigation = {
        canGoBack: () => true,
        goBack: jest.fn(),
        navigate: jest.fn(),
      } as any;

      const tree = await render(
        wrapSafeArea(
          <RoomChatScreen
            navigation={navigation}
            route={{ key: 'RoomChat', name: 'RoomChat', params: { roomId: 'room-1' } }}
          />
        )
      );

      const kav = tree.getByTestId('chat-keyboard-avoiding-view');
      const initialStyle = StyleSheet.flatten(kav.props.style);
      expect(typeof initialStyle.paddingBottom).toBe('number');
      // Bottom safe area inset preserved when keyboard closed (28px in mock)
      expect(initialStyle.paddingBottom).toBe(28);

      // Simulate Android edgeToEdge keyboard opening without shrinking window height
      await act(async () => {
        (keyboardListeners['keyboardDidShow'] ?? []).forEach((fn) =>
          fn({
            endCoordinates: { height: 312, screenY: 532, width: 390, screenX: 0 },
          })
        );
      });
      const openStyle = StyleSheet.flatten(
        tree.getByTestId('chat-keyboard-avoiding-view').props.style
      );
      expect(openStyle.paddingBottom).toBe(312);

      // Camera, Location, Input & Send remain mounted and usable
      expect(tree.getByTestId('chat-attach-photo-btn')).toBeTruthy();
      expect(tree.getByTestId('chat-share-pin-btn')).toBeTruthy();
      const input = tree.getByTestId('chat-message-input');
      const sendBtn = tree.getByTestId('chat-send-btn');

      await act(async () => {
        fireEvent.changeText(input, 'First line\nSecond line\nThird line');
      });
      await act(async () => {
        fireEvent.press(sendBtn);
      });
      expect(mockSendRoomMessage).toHaveBeenCalledWith(
        'room-1',
        'First line\nSecond line\nThird line',
        undefined
      );

      await act(async () => {
        (keyboardListeners['keyboardDidHide'] ?? []).forEach((fn) => fn({}));
      });
      const closedStyle = StyleSheet.flatten(
        tree.getByTestId('chat-keyboard-avoiding-view').props.style
      );
      expect(closedStyle.paddingBottom).toBe(28);
      addListenerSpy.mockRestore();
    });
  });
});
