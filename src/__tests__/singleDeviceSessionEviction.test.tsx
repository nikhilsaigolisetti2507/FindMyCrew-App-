import React from 'react';
import { act, render, waitFor } from '@testing-library/react-native';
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
import { RootNavigator } from '../navigation';
import { User } from '../types';

jest.mock('../services/storage/tokenStorage', () => ({
  tokenStorage: {
    getToken: jest.fn(async () => 'jwt-device-a'),
    getRefreshToken: jest.fn(async () => 'rt-device-a'),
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

jest.mock('../services/api/restAuthClient', () => {
  const actual = jest.requireActual('../services/api/restAuthClient');
  const actualMock = jest.requireActual('../services/api/mockApiClient');
  return {
    ...actual,
    restAuthApiService: {
      ...actualMock.mockAuthApiService,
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
    getRooms: jest.fn(async () => []),
    getRecentActivity: jest.fn(async () => []),
    getPendingJoinRequests: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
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

jest.mock('../services/api/chatApi', () => ({
  chatApiService: {
    getChatRooms: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/locationApi', () => {
  const actual = jest.requireActual('../services/api/locationApi');
  return {
    ...actual,
    locationApiService: {
      getSharingStatus: jest.fn(async () => ({
        sharingEnabled: false,
        activeRoomCount: 0,
        activeRoomIds: [],
        status: 'SHARING_DISABLED',
        lastUpdated: '2026-12-16T08:00:00Z',
        latestLocation: null,
      })),
    },
  };
});

let mockWsSessionReplacedListener: ((evt: { message: string }) => void) | null = null;
const mockDisconnect = jest.fn(async (_clear?: boolean) => undefined);

jest.mock('../services/websocket/locationWebSocketClient', () => {
  const actual = jest.requireActual('../services/websocket/locationWebSocketClient');
  return {
    ...actual,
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
      subscribeSessionReplaced: jest.fn((cb: (evt: { message: string }) => void) => {
        mockWsSessionReplacedListener = cb;
        return () => {
          mockWsSessionReplacedListener = null;
        };
      }),
      connect: jest.fn(async () => undefined),
      ensureConnected: jest.fn(async () => undefined),
      retryConnection: jest.fn(async () => undefined),
      disconnect: (clear?: boolean) => mockDisconnect(clear),
      reconnectKeepingSubscriptions: jest.fn(async () => undefined),
      subscribeRoomLocations: jest.fn(() => jest.fn()),
      subscribeRoomChat: jest.fn(() => jest.fn()),
    },
  };
});

const { tokenStorage } = require('../services/storage/tokenStorage');

const safeAreaMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

describe('Single-Device Login Forced Navigation Reset to Login', () => {
  it('redirects an active Device A user to LoginScreen and shows exact logout message when Device B signs in', async () => {
    const view = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={safeAreaMetrics}>
          <ToastProvider>
            <AuthProvider>
              <CrewProvider>
                <LocationProvider>
                  <LiveSyncProvider>
                    <ChatProvider>
                      <RootNavigator />
                    </ChatProvider>
                  </LiveSyncProvider>
                </LocationProvider>
              </CrewProvider>
            </AuthProvider>
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );

    // Wait for Splash -> MainTabs transition once session restores
    await waitFor(
      () => {
        expect(mockWsSessionReplacedListener).not.toBeNull();
        expect(view.getByText(/Good (morning|afternoon|evening), Alex/)).toBeTruthy();
      },
      { timeout: 6000 }
    );

    // Simulate Device B login pushing SESSION_REPLACED over STOMP
    await act(async () => {
      mockWsSessionReplacedListener?.({
        message: 'Your account was logged in on another device. You have been logged out.',
      });
    });

    await waitFor(() => {
      expect(mockDisconnect).toHaveBeenCalledWith(true);
      expect(tokenStorage.clearToken).toHaveBeenCalled();
      expect(view.getByText('Welcome back')).toBeTruthy();
      expect(view.getByText('Signed Out')).toBeTruthy();
      expect(
        view.getByText('Your account was logged in on another device. You have been logged out.')
      ).toBeTruthy();
    });
  }, 15000);
});
