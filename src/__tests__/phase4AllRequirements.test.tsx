import React from 'react';
import { Platform } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as ExpoLocation from 'expo-location';
import {
  AuthProvider,
  CrewProvider,
  LiveSyncProvider,
  LocationProvider,
  ThemeProvider,
  ToastProvider,
} from '../context';
import { OnboardingScreen } from '../screens/Onboarding/OnboardingScreen';
import { RegisterScreen } from '../screens/Auth/RegisterScreen';
import { ChangePasswordScreen } from '../screens/Auth/ChangePasswordScreen';
import { ProfileScreen } from '../screens/Profile/ProfileScreen';
import { SettingsScreen } from '../screens/Settings/SettingsScreen';
import { NotificationsScreen } from '../screens/Notifications/NotificationsScreen';
import {
  ChatListSkeleton,
  ChatMessagesSkeleton,
  HomeScreenSkeleton,
  LocationAccuracyIndicator,
  MemberDetailsSkeleton,
  NotificationsSkeleton,
  ProfileSkeleton,
  RoomDetailsSkeleton,
  RoomsListSkeleton,
} from '../components';
import { restAuthApiService } from '../services/api/restAuthClient';
import { notificationApiService } from '../services/api/notificationApi';
import { tokenStorage } from '../services/storage/tokenStorage';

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
    useRoute: () => ({
      params: {},
    }),
    useIsFocused: () => true,
  };
});

jest.mock('../services/api/restAuthClient', () => ({
  restAuthApiService: {
    login: jest.fn(),
    demoLogin: jest.fn(),
    register: jest.fn(),
    requestPasswordReset: jest.fn(),
    validateResetToken: jest.fn(),
    resetPassword: jest.fn(),
    changePassword: jest.fn(),
    requestEmailChange: jest.fn(),
    confirmEmailChange: jest.fn(),
    getCurrentUser: jest.fn(),
    updateProfile: jest.fn(),
    refreshSession: jest.fn(),
    logout: jest.fn(),
    checkHealth: jest.fn(),
  },
}));

jest.mock('../services/api/roomApi', () => ({
  roomApiService: {
    getRooms: jest.fn(async () => []),
    getRecentActivity: jest.fn(async () => []),
    getRoomDetails: jest.fn(async () => null),
    updateSettings: jest.fn(async () => ({})),
  },
}));

jest.mock('../services/api/invitationApi', () => ({
  invitationApiService: {
    listIncomingInvitations: jest.fn(async () => []),
  },
}));

jest.mock('../services/api/notificationApi', () => ({
  notificationApiService: {
    listNotifications: jest.fn(async () => ({ items: [], unreadCount: 0 })),
    markRead: jest.fn(async () => undefined),
    markAllRead: jest.fn(async () => undefined),
    getPreferences: jest.fn(async () => ({
      notificationsEnabled: true,
      roomMembershipAlerts: true,
      locationSharingAlerts: true,
      offlineSyncAlerts: true,
      extendedOfflineAlerts: true,
    })),
    updatePreferences: jest.fn(async () => ({
      notificationsEnabled: true,
      roomMembershipAlerts: true,
      locationSharingAlerts: true,
      offlineSyncAlerts: true,
      extendedOfflineAlerts: true,
    })),
  },
}));

jest.mock('../services/api/locationApi', () => ({
  locationApiService: {
    getSharingStatus: jest.fn(async () => ({
      sharingEnabled: false,
      activeRoomCount: 0,
      activeRoomIds: [],
      status: 'SHARING_DISABLED',
      lastUpdated: null,
      latestLocation: null,
    })),
    startSharing: jest.fn(),
    stopSharing: jest.fn(),
    updateLocation: jest.fn(),
    getRoomLocationsSnapshot: jest.fn(async () => ({
      roomId: 'room-1',
      roomName: 'Crew',
      totalMembers: 0,
      sharingMemberCount: 0,
      liveMemberCount: 0,
      serverTime: new Date().toISOString(),
      members: [],
    })),
  },
}));

jest.mock('../services/websocket/locationWebSocketClient', () => ({
  locationWebSocketClient: {
    getState: jest.fn(() => 'DISCONNECTED'),
    isConnected: jest.fn(() => false),
    subscribeConnectionState: jest.fn((cb: (s: string) => void) => {
      cb('DISCONNECTED');
      return jest.fn();
    }),
    subscribeErrors: jest.fn(() => jest.fn()),
    connect: jest.fn(async () => undefined),
    disconnect: jest.fn(async () => undefined),
    subscribeRoomLocations: jest.fn(() => jest.fn()),
    publishLocationUpdate: jest.fn(() => false),
    publishStartSharing: jest.fn(() => false),
    publishStopSharing: jest.fn(() => false),
  },
}));

const INITIAL_METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, left: 0, right: 0, bottom: 34 },
};

const renderWithProviders = (ui: React.ReactElement) =>
  render(
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={INITIAL_METRICS}>
        <ToastProvider>
          <AuthProvider>
            <CrewProvider>
              <LocationProvider>
                <LiveSyncProvider>{ui}</LiveSyncProvider>
              </LocationProvider>
            </CrewProvider>
          </AuthProvider>
        </ToastProvider>
      </SafeAreaProvider>
    </ThemeProvider>
  );

const navMock = {
  navigate: mockNavigate,
  replace: mockReplace,
  goBack: mockGoBack,
  canGoBack: () => true,
  getParent: () => ({ reset: jest.fn() }),
} as any;

const SAMPLE_USER = {
  id: 'usr-101',
  fullName: 'Nikhil Sai',
  username: 'nikhil.sai',
  email: 'nikhil@findmycrew.app',
  avatarColor: '#789579',
  avatarInitials: 'NS',
  profileImageUrl: 'https://cdn.example.com/uploads/avatar-usr-101.png',
  createdAt: '2026-12-10T08:00:00Z',
};

jest.setTimeout(15000);

describe('Phase 4 Core Requirements Verification', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await tokenStorage.saveTokens('jwt-access-123', 'jwt-refresh-123', true);
    (restAuthApiService.getCurrentUser as jest.Mock).mockResolvedValue(SAMPLE_USER);
  });

  it('removes Skip to sign in on OnboardingScreen and removes Maya Chen example placeholders on RegisterScreen', async () => {
    const onboarding = await renderWithProviders(
      <OnboardingScreen
        navigation={navMock}
        route={{ key: 'Onboarding', name: 'Onboarding' }}
      />
    );

    expect(onboarding.queryByText('Skip to sign in')).toBeNull();
    expect(onboarding.queryByLabelText('Skip onboarding')).toBeNull();
    expect(onboarding.getByTestId('onboarding-create-account-btn')).toBeTruthy();
    expect(onboarding.getByText('Sign in to existing account')).toBeTruthy();

    const register = await renderWithProviders(
      <RegisterScreen
        navigation={navMock}
        route={{ key: 'Register', name: 'Register' }}
      />
    );

    expect(register.queryByPlaceholderText(/Maya Chen/i)).toBeNull();
    expect(register.queryByPlaceholderText(/maya\.chen/i)).toBeNull();
    expect(register.getByPlaceholderText('Enter your full name')).toBeTruthy();
    expect(register.getByPlaceholderText('Enter a username')).toBeTruthy();
    expect(register.getByPlaceholderText('Enter your email address')).toBeTruthy();
  });

  it('handles authenticated in-app ChangePasswordScreen validation and submits without sending reset email', async () => {
    (restAuthApiService.changePassword as jest.Mock).mockResolvedValueOnce({
      message: 'Password changed successfully.',
    });

    const view = await renderWithProviders(
      <ChangePasswordScreen
        navigation={navMock}
        route={{ key: 'ChangePassword', name: 'ChangePassword' }}
      />
    );

    // Same as current password rejected locally
    await fireEvent.changeText(view.getByTestId('change-pw-current-input'), 'OldCrewPass1!');
    await fireEvent.changeText(view.getByTestId('change-pw-new-input'), 'OldCrewPass1!');
    await fireEvent.changeText(view.getByTestId('change-pw-confirm-input'), 'OldCrewPass1!');
    await fireEvent.press(view.getByTestId('change-pw-submit-btn'));
    expect(
      view.getByText('New password must be different from your current password.')
    ).toBeTruthy();
    expect(restAuthApiService.changePassword).not.toHaveBeenCalled();

    // Valid different strong password succeeds without email/OTP call
    await fireEvent.changeText(view.getByTestId('change-pw-new-input'), 'NewCrewPass2026!');
    await fireEvent.changeText(view.getByTestId('change-pw-confirm-input'), 'NewCrewPass2026!');
    await fireEvent.press(view.getByTestId('change-pw-submit-btn'));

    await waitFor(() => {
      expect(restAuthApiService.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldCrewPass1!',
        newPassword: 'NewCrewPass2026!',
      });
      expect(restAuthApiService.requestPasswordReset).not.toHaveBeenCalled();
      expect(view.getByTestId('change-password-success-card')).toBeTruthy();
    });
  });

  it('enforces single-expand Profile accordion, hides Profile Picture URL & Precise/Approximate UI, and supports Change Email flow', async () => {
    (restAuthApiService.requestEmailChange as jest.Mock).mockResolvedValueOnce({
      message: 'Verification code sent to updated@findmycrew.app.',
    });
    (restAuthApiService.confirmEmailChange as jest.Mock).mockResolvedValueOnce({
      accessToken: 'jwt-updated-email',
      refreshToken: 'refresh-updated-email',
      tokenType: 'Bearer',
      expiresIn: 86400,
      user: {
        ...SAMPLE_USER,
        email: 'updated@findmycrew.app',
      },
    });

    const view = await renderWithProviders(<ProfileScreen />);

    await waitFor(() => {
      expect(view.getByText('Nikhil Sai')).toBeTruthy();
    });

    // No raw Precise / Approximate selector UI exposed on ProfileScreen
    expect(view.queryByText('Approximate (~1 km)')).toBeNull();
    expect(view.queryByText('Profile Picture URL')).toBeNull();

    // All 6 accordion sections start collapsed
    expect(view.queryByTestId('profile-accordion-body-locationPermission')).toBeNull();
    expect(view.queryByTestId('profile-accordion-body-accountSettings')).toBeNull();

    // Open Location permissions
    await fireEvent.press(view.getByTestId('profile-accordion-locationPermission'));
    expect(view.getByTestId('profile-accordion-body-locationPermission')).toBeTruthy();

    // Opening Account settings auto-collapses Location permissions (single-expand accordion)
    await fireEvent.press(view.getByTestId('profile-accordion-accountSettings'));
    expect(view.queryByTestId('profile-accordion-body-locationPermission')).toBeNull();
    expect(view.getByTestId('profile-accordion-body-accountSettings')).toBeTruthy();

    // Tapping Change Password inside Account Settings navigates to ChangePassword
    await fireEvent.press(view.getByTestId('profile-account-change-pw-btn'));
    expect(mockNavigate).toHaveBeenCalledWith('ChangePassword');

    // Opening Edit Profile hides raw URL field and shows Upload Photo + Change Email flow
    await fireEvent.press(view.getByTestId('profile-account-edit-btn'));
    expect(view.queryByText('Profile Picture URL')).toBeNull();
    expect(view.queryByDisplayValue(SAMPLE_USER.profileImageUrl)).toBeNull();
    expect(view.getByTestId('profile-upload-photo-btn')).toBeTruthy();

    // Change Email Address request + confirm flow
    await fireEvent.press(view.getByTestId('profile-open-change-email-btn'));
    await fireEvent.changeText(view.getByTestId('profile-email-current-password'), 'CrewPass123!');
    await fireEvent.changeText(view.getByTestId('profile-email-new-input'), 'updated@findmycrew.app');
    await fireEvent.press(view.getByTestId('profile-email-send-code-btn'));

    await waitFor(() => {
      expect(restAuthApiService.requestEmailChange).toHaveBeenCalledWith({
        currentPassword: 'CrewPass123!',
        newEmail: 'updated@findmycrew.app',
      });
      expect(view.getByTestId('profile-email-code-input')).toBeTruthy();
    });

    await fireEvent.changeText(view.getByTestId('profile-email-code-input'), 'ab12cd34');
    await fireEvent.press(view.getByTestId('profile-email-confirm-btn'));

    await waitFor(() => {
      expect(restAuthApiService.confirmEmailChange).toHaveBeenCalledWith({
        code: 'AB12CD34',
      });
      expect(view.getAllByText('updated@findmycrew.app').length).toBeGreaterThanOrEqual(1);
    });

    // Tapping open Account settings accordion again collapses it cleanly
    await fireEvent.press(view.getByTestId('profile-accordion-accountSettings'));
    expect(view.queryByTestId('profile-accordion-body-accountSettings')).toBeNull();
  });

  it('honestly reports Approximate-only OS permission on SettingsScreen and LocationAccuracyIndicator', async () => {
    const originalOs = Platform.OS;
    (Platform as { OS: string }).OS = 'android';
    try {
      (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
        status: 'granted',
        granted: true,
        canAskAgain: true,
        android: { accuracy: 'coarse', scoped: 'fine' },
      });
      (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);

      const settingsView = await renderWithProviders(<SettingsScreen />);
      await waitFor(() => {
        expect(settingsView.getByText('Approximate Only')).toBeTruthy();
        expect(settingsView.getByText('Open App Settings')).toBeTruthy();
      });
      expect(settingsView.queryByText('Approximate (~1 km)')).toBeNull();

      const indicatorView = await render(
        <ThemeProvider>
          <LocationAccuracyIndicator
            accuracyMeters={12}
            isPrecisePermission={false}
            compact
          />
        </ThemeProvider>
      );
      expect(indicatorView.getByText('Approximate location only')).toBeTruthy();
      expect(indicatorView.queryByText(/High accuracy/i)).toBeNull();
    } finally {
      (Platform as { OS: string }).OS = originalOs;
    }
  });

  it('renders YouTube-style skeletons cleanly and provides retry recovery on Notification failures', async () => {
    const skels = await render(
      <ThemeProvider>
        <>
          <HomeScreenSkeleton />
          <RoomsListSkeleton />
          <ChatListSkeleton />
          <ChatMessagesSkeleton />
          <RoomDetailsSkeleton />
          <MemberDetailsSkeleton />
          <ProfileSkeleton />
          <NotificationsSkeleton />
        </>
      </ThemeProvider>
    );
    expect(skels.getByTestId('home-skeleton')).toBeTruthy();
    expect(skels.getByTestId('rooms-list-skeleton')).toBeTruthy();
    expect(skels.getByTestId('chat-list-skeleton')).toBeTruthy();
    expect(skels.getByTestId('chat-messages-skeleton')).toBeTruthy();
    expect(skels.getByTestId('room-details-skeleton')).toBeTruthy();
    expect(skels.getByTestId('member-details-skeleton')).toBeTruthy();
    expect(skels.getByTestId('profile-skeleton')).toBeTruthy();
    expect(skels.getByTestId('notifications-skeleton')).toBeTruthy();

    // Deferred notifications fetch shows skeleton then retries after error
    let rejectFirst!: (err: Error) => void;
    (notificationApiService.listNotifications as jest.Mock)
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          })
      )
      .mockResolvedValueOnce({
        items: [
          {
            id: 'n-live-1',
            title: 'Crew Check-In',
            body: 'Maya started sharing live location.',
            timestamp: new Date().toISOString(),
            isRead: false,
            type: 'PRIVACY',
          },
        ],
        unreadCount: 1,
      });

    const notifView = await renderWithProviders(
      <NotificationsScreen
        navigation={navMock}
        route={{ key: 'Notifications', name: 'Notifications' }}
      />
    );

    await waitFor(() => {
      expect(notifView.getByTestId('notifications-skeleton')).toBeTruthy();
    });

    await act(async () => {
      rejectFirst(new Error('Network offline while fetching notifications.'));
    });

    await waitFor(() => {
      expect(notifView.getByTestId('notifications-retry-btn')).toBeTruthy();
    });

    await fireEvent.press(notifView.getByTestId('notifications-retry-btn'));

    await waitFor(() => {
      expect(notifView.getByText('Crew Check-In')).toBeTruthy();
    });
  });
});
