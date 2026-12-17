import React from 'react';
import { Platform, StyleSheet, UIManager } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NavigationContainer } from '@react-navigation/native';
import Constants from 'expo-constants';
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
} from '../context';
import { ChatLocationCard } from '../components/chat/ChatLocationCard';
import { InteractiveMap } from '../components/map/InteractiveMap.native';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import {
  chatApiService,
  chatStateStorage,
  locationWebSocketClient,
  restAuthApiService,
} from '../services';
import { getSlippyMapTilePreview } from '../utils';
import { RoomChatMessage, User } from '../types';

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
    useRoute: () => ({
      key: 'RC-android-fix',
      name: 'RoomChat',
      params: { roomId: 'room-fix-1' },
    }),
  };
});

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-android-fix-token'),
    getRefreshToken: jest.fn(async () => null),
    saveTokens: jest.fn(async () => undefined),
    clearToken: jest.fn(async () => undefined),
    getRememberSession: jest.fn(async () => true),
  },
}));

const mockSender: User = {
  id: 'usr-sender',
  fullName: 'Nikhil Sai',
  username: 'nikhil',
  email: 'nikhil@findmycrew.app',
  avatarColor: '#2B2D2F',
  avatarInitials: 'NS',
  createdAt: '2026-12-10T08:00:00Z',
};

const mockReceiver: User = {
  id: 'usr-receiver',
  fullName: 'Maya Lin',
  username: 'maya',
  email: 'maya@findmycrew.app',
  avatarColor: '#2E7D4F',
  avatarInitials: 'ML',
  createdAt: '2026-12-10T08:00:00Z',
};

const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <ThemeProvider initialPreference="light">
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 44, left: 0, right: 0, bottom: 34 },
      }}
    >
      <ToastProvider>
        <NavigationContainer>
          <AuthProvider>
            <CrewProvider>
              <LocationProvider>
                <LiveSyncProvider>
                  <ChatProvider>{children}</ChatProvider>
                </LiveSyncProvider>
              </LocationProvider>
            </CrewProvider>
          </AuthProvider>
        </NavigationContainer>
      </ToastProvider>
    </SafeAreaProvider>
  </ThemeProvider>
);

describe('Android Physical Device Release Fixes (Map, Location Card, Chat Keyboard)', () => {
  const prevPlatformOs = Platform.OS;

  beforeEach(async () => {
    jest.clearAllMocks();
    await AsyncStorage.clear();
    await chatStateStorage.clearUserChatState('usr-receiver');
  });

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', {
      configurable: true,
      value: prevPlatformOs,
    });
  });

  it('computes accurate slippy tile coordinates and rejects invalid coordinates', () => {
    const preview = getSlippyMapTilePreview(17.4239, 78.4738, 15);
    expect(preview).not.toBeNull();
    expect(preview?.tileUrl).toContain('https://mt1.google.com/vt/lyrs=m&x=');
    expect(preview?.tileUrl).toContain('&z=15');
    expect(preview?.fallbackTileUrl).toContain('https://tile.openstreetmap.org/15/');
    expect(preview!.markerLeftPct).toBeGreaterThanOrEqual(10);
    expect(preview!.markerLeftPct).toBeLessThanOrEqual(90);

    expect(getSlippyMapTilePreview(Number.NaN, 78.4)).toBeNull();
    expect(getSlippyMapTilePreview(120, 78.4)).toBeNull();
  });

  it('renders readable location cards for both labeled and older unlabeled messages with View Location & Get Directions actions', async () => {
    const onPressCard = jest.fn();
    const onViewLocation = jest.fn();
    const onGetDirections = jest.fn();
    const onLongPress = jest.fn();

    const destMsg: RoomChatMessage = {
      id: 'msg-dest-rich',
      roomId: 'room-fix-1',
      senderId: mockSender.id,
      senderName: 'Nikhil Sai',
      senderUsername: 'nikhil',
      senderAvatarColor: '#2B2D2F',
      senderAvatarInitials: 'NS',
      messageType: 'DESTINATION',
      content: 'Tank Bund Rd, Hyderabad',
      messageSeq: 12,
      deliveryStatus: 'DELIVERED',
      latitude: 17.4239,
      longitude: 78.4738,
      placeLabel: 'Hussain Sagar Meetup',
      createdAt: '2026-12-17T06:00:00Z',
    };

    const view = await render(
      <ThemeProvider initialPreference="dark">
        <ChatLocationCard
          message={destMsg}
          isOwn={false}
          cardWidth={268}
          shouldLoadPreview
          onPressCard={onPressCard}
          onViewLocation={onViewLocation}
          onGetDirections={onGetDirections}
          onLongPress={onLongPress}
        />
      </ThemeProvider>
    );

    expect(view.getByText('Hussain Sagar Meetup')).toBeTruthy();
    expect(view.getByText('Tank Bund Rd, Hyderabad')).toBeTruthy();
    expect(view.getByText('Shared by Nikhil Sai')).toBeTruthy();
    expect(view.getByText('17.4239° N, 78.4738° E')).toBeTruthy();

    await fireEvent.press(view.getByTestId('chat-loc-view-msg-dest-rich'));
    expect(onViewLocation).toHaveBeenCalledTimes(1);

    await fireEvent.press(view.getByTestId('chat-loc-directions-msg-dest-rich'));
    expect(onGetDirections).toHaveBeenCalledTimes(1);

    // Older unlabeled DB message without placeLabel/address falls back gracefully to formatted coordinates
    const olderPin: RoomChatMessage = {
      ...destMsg,
      id: 'msg-old-pin',
      messageType: 'LOCATION_PIN',
      placeLabel: null,
      content: '',
      latitude: 17.3616,
      longitude: 78.4747,
      locationAccuracy: 8,
    };

    const oldView = await render(
      <ThemeProvider initialPreference="light">
        <ChatLocationCard
          message={olderPin}
          isOwn={false}
          cardWidth={240}
          shouldLoadPreview={false}
          onPressCard={onPressCard}
          onViewLocation={onViewLocation}
          onGetDirections={onGetDirections}
          onLongPress={onLongPress}
        />
      </ThemeProvider>
    );

    expect(oldView.getAllByText('17.3616° N, 78.4747° E').length).toBeGreaterThanOrEqual(1);
    expect(oldView.getByText('±8m')).toBeTruthy();
    expect(oldView.getByText('Shared by Nikhil Sai')).toBeTruthy();
  });

  it('uses native Android tile map when Google Maps Android API key is missing and Google MapView when configured', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });

    const prevExtra = Constants.expoConfig?.extra;
    const onSelectMember = jest.fn();
    const onModeNote = jest.fn();
    const viewConfigSpy = jest.spyOn(UIManager, 'getViewManagerConfig');

    try {
      // 1) Keyless release APK on Android -> should render native tile map ViewManager (not blank Google MapView)
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: Record<string, unknown> }).extra = {
          googleMaps: { hasAndroidApiKey: false },
        };
      }
      viewConfigSpy.mockImplementation((name: string) =>
        name === 'FindMyCrewTileMapView' ? ({ Commands: {} } as never) : (null as never)
      );

      const keylessView = await render(
        <ThemeProvider initialPreference="light">
          <InteractiveMap
            roomId="room-fix-1"
            markers={[]}
            mapType="satellite"
            onSelectMember={onSelectMember}
            onMapModeNote={onModeNote}
          />
        </ThemeProvider>
      );

      expect(keylessView.getByTestId('android-tile-map-container')).toBeTruthy();
      expect(keylessView.queryByTestId('mock-map-view')).toBeNull();

      // 2) Configured Google Maps Android API key -> should render native Google MapView
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: Record<string, unknown> }).extra = {
          googleMaps: { hasAndroidApiKey: true },
        };
      }

      const keyedView = await render(
        <ThemeProvider initialPreference="light">
          <InteractiveMap
            roomId="room-fix-1"
            markers={[]}
            mapType="standard"
            onSelectMember={onSelectMember}
            onMapModeNote={onModeNote}
          />
        </ThemeProvider>
      );

      expect(keyedView.getByTestId('mock-map-view')).toBeTruthy();
      expect(keyedView.queryByTestId('android-tile-map-container')).toBeNull();
    } finally {
      viewConfigSpy.mockRestore();
      if (Constants.expoConfig) {
        (Constants.expoConfig as { extra?: unknown }).extra = prevExtra;
      }
    }
  });

  it('keeps chat composer keyboard avoidance, multiline send button, and location View/Directions wired on Android', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });

    jest.spyOn(restAuthApiService, 'getCurrentUser').mockResolvedValue(mockReceiver);
    jest.spyOn(locationWebSocketClient, 'subscribeRoomChat').mockReturnValue(jest.fn());
    jest.spyOn(locationWebSocketClient, 'ensureConnected').mockResolvedValue(undefined);
    jest.spyOn(locationWebSocketClient, 'connect').mockResolvedValue(undefined);
    jest.spyOn(chatApiService, 'getChatRooms').mockResolvedValue([
      {
        roomId: 'room-fix-1',
        roomName: 'Crew Test',
        description: 'Crew chat',
        iconName: 'compass',
        accentColor: '#2B2D2F',
        currentUserRole: 'MEMBER',
        memberCount: 2,
        activeMemberCount: 2,
        onlineMemberCount: 2,
        lastMessage: null,
        unreadCount: 0,
        lastReadSeq: 1,
        latestActivityAt: '2026-12-17T06:00:00Z',
      },
    ]);
    jest.spyOn(chatApiService, 'getRoomMessages').mockResolvedValue({
      roomId: 'room-fix-1',
      messages: [
        {
          id: 'msg-pin-1',
          roomId: 'room-fix-1',
          senderId: mockSender.id,
          senderName: 'Nikhil Sai',
          senderUsername: 'nikhil',
          senderAvatarColor: '#2B2D2F',
          senderAvatarInitials: 'NS',
          messageType: 'DESTINATION',
          content: 'Charminar Circle, Hyderabad',
          messageSeq: 1,
          deliveryStatus: 'DELIVERED',
          latitude: 17.3616,
          longitude: 78.4747,
          placeLabel: 'Charminar Gate',
          createdAt: '2026-12-17T06:00:00Z',
        },
      ],
      hasMore: false,
      nextCursorSeq: null,
      unreadCount: 0,
      lastReadSeq: 1,
    });
    const sendSpy = jest.spyOn(chatApiService, 'sendMessage').mockResolvedValue({
      id: 'msg-sent-android',
      roomId: 'room-fix-1',
      senderId: mockReceiver.id,
      senderName: mockReceiver.fullName,
      senderUsername: mockReceiver.username,
      senderAvatarColor: mockReceiver.avatarColor,
      senderAvatarInitials: mockReceiver.avatarInitials,
      messageType: 'TEXT',
      content: 'Long multiline Android chat message verified',
      messageSeq: 2,
      deliveryStatus: 'SENT',
      createdAt: '2026-12-17T06:05:00Z',
    });

    const navProp = {
      navigate: mockNavigate,
      goBack: jest.fn(),
      canGoBack: () => true,
      addListener: jest.fn(() => jest.fn()),
    } as never;

    const screen = await render(
      <Providers>
        <RoomChatScreen
          navigation={navProp}
          route={{ key: 'RC-android-fix', name: 'RoomChat', params: { roomId: 'room-fix-1' } }}
        />
      </Providers>
    );

    await waitFor(() => {
      expect(screen.getByText('Charminar Gate')).toBeTruthy();
      expect(screen.getByTestId('chat-loc-view-msg-pin-1')).toBeTruthy();
      expect(screen.getByTestId('chat-loc-directions-msg-pin-1')).toBeTruthy();
    });

    // Verify KeyboardAvoidingView applies paddingBottom handling even on Android (Android 15/16 edge-to-edge)
    const kavView = screen.getByTestId('chat-keyboard-avoiding-view');
    const kavFlatStyle = StyleSheet.flatten(kavView.props.style);
    expect(typeof kavFlatStyle?.paddingBottom).toBe('number');

    // Verify multiline composer keeps Send button accessible & supports IME send
    const input = screen.getByTestId('chat-message-input');
    expect(input.props.multiline).toBe(true);
    expect(input.props.scrollEnabled).toBe(true);
    expect(input.props.returnKeyType).toBe('send');
    expect(input.props.submitBehavior).toBe('submit');

    await act(async () => {
      fireEvent.changeText(input, 'Long multiline Android chat message verified');
    });

    const sendBtn = screen.getByTestId('chat-send-btn');
    expect(sendBtn.props.accessibilityState?.disabled).toBe(false);
    await act(async () => {
      fireEvent.press(sendBtn);
    });
    expect(sendSpy).toHaveBeenCalledWith(
      'room-fix-1',
      expect.objectContaining({ content: 'Long multiline Android chat message verified' })
    );

    // Tapping View Location passes targetAction: 'view'; Get Directions passes targetAction: 'directions'
    await fireEvent.press(screen.getByTestId('chat-loc-view-msg-pin-1'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'MainTabs',
      expect.objectContaining({
        screen: 'MapTab',
        params: expect.objectContaining({
          roomId: 'room-fix-1',
          targetLatitude: 17.3616,
          targetLongitude: 78.4747,
          targetAction: 'view',
        }),
      })
    );

    await fireEvent.press(screen.getByTestId('chat-loc-directions-msg-pin-1'));
    expect(mockNavigate).toHaveBeenCalledWith(
      'MainTabs',
      expect.objectContaining({
        screen: 'MapTab',
        params: expect.objectContaining({
          roomId: 'room-fix-1',
          targetLatitude: 17.3616,
          targetLongitude: 78.4747,
          targetAction: 'directions',
        }),
      })
    );
  });
});
