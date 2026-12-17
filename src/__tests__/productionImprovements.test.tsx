import React from 'react';
import { Linking, Platform } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { MainTabsNavigator } from '../navigation/MainTabsNavigator';
import {
  WebAppInstallBanner,
  WEB_INSTALL_DISMISSED_KEY,
  resetWebInstallBannerSession,
} from '../components/common/WebAppInstallBanner';
import { BackgroundOfflineStatusRows } from '../components/settings/BackgroundOfflineStatusRows';
import { resolveBackgroundWarningState } from '../services';
import { MapControls } from '../components/map/MapControls';
import {
  evaluateNavigationProgress,
  resolveManeuverIcon,
  shouldTriggerOffRouteRecalculation,
} from '../utils';
import {
  EMPTY_USER_PROFILE,
  MemberDestinationRoute,
  User,
} from '../types';

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, bottom: 34, left: 0, right: 0 },
};

const sampleUser: User = {
  ...EMPTY_USER_PROFILE,
  id: 'usr-real-1',
  fullName: 'Nikhil Sai',
  username: 'nikhilsai',
  email: 'nikhil@findmycrew.app',
  avatarInitials: 'NS',
  avatarColor: '#5B8A72',
  profileImageUrl: '/api/media/avatar-nikhil.jpg',
};

describe('FindMyCrew Production Improvements Verification', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.EXPO_PUBLIC_ANDROID_APK_URL;
    delete process.env.EXPO_PUBLIC_PLAY_STORE_URL;
  });

  it('Req 1 & 2: displays authenticated user avatar on Profile tab and 3-person Rooms vector icon with zero emojis', async () => {
    jest.spyOn(require('../context/AuthContext'), 'useAuth').mockReturnValue({
      user: sampleUser,
      isAuthenticated: true,
      isRestoringSession: false,
      isLoading: false,
      hasCompletedOnboarding: true,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      register: jest.fn(),
      logout: jest.fn(),
      updateProfile: jest.fn(),
    });
    jest.spyOn(require('../context/ChatContext'), 'useChat').mockReturnValue({
      totalUnreadCount: 3,
      chatRooms: [],
    });
    jest.spyOn(require('../context/CrewContext'), 'useCrew').mockReturnValue({
      rooms: [],
      isLoadingRooms: false,
      recentActivity: [],
      isLoadingActivity: false,
      getRoomMembers: () => [],
      fetchRoomDetails: jest.fn(async () => null),
      refreshRooms: jest.fn(async () => []),
      refreshActivity: jest.fn(async () => []),
      invitations: [],
      unreadNotificationCount: 0,
    });
    jest.spyOn(require('../hooks/useCurrentLocation'), 'useCurrentLocation').mockReturnValue({
      permissionDetails: {
        state: 'FOREGROUND_GRANTED',
        granted: true,
        canAskAgain: true,
        servicesEnabled: true,
        backgroundGranted: false,
        supported: true,
        precisionLevel: 'PRECISE',
        gpsHardwareAvailable: true,
      },
      currentLocation: null,
      staleLocation: null,
      hasResolvedInitialPermission: true,
      isLoadingLocation: false,
      locationError: null,
      isPreciseLocationEnabled: true,
      isNetworkConnected: true,
      isFocused: true,
      openConsentPrompt: jest.fn(),
      refreshLocation: jest.fn(async () => null),
      openDeviceSettings: jest.fn(async () => ({ opened: true })),
    });
    jest.spyOn(require('../context/LiveSyncContext'), 'useLiveSync').mockReturnValue({
      isSharingEnabled: false,
      isTogglingSharing: false,
      wsConnectionState: 'DISCONNECTED',
      pendingOfflineCount: 0,
      isFlushingOfflineQueue: false,
      backgroundTrackingEnabled: false,
      backgroundTrackingStatus: null,
      getRoomMemberLocations: () => ({}),
      getRoomMapLocations: () => ({}),
      getRoomMemberPresence: () => ({}),
      getRoomDestination: () => null,
      setRoomDestination: jest.fn(),
      clearRoomDestination: jest.fn(async () => undefined),
      startLocationSharing: jest.fn(async () => true),
      stopLocationSharing: jest.fn(async () => true),
      refreshRoomLocations: jest.fn(async () => null),
    });

    const tree = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ToastProvider>
            <NavigationContainer>
              <MainTabsNavigator />
            </NavigationContainer>
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(tree.getAllByTestId('profile-tab-avatar').length).toBeGreaterThanOrEqual(1);
      expect(tree.getAllByText('NS').length).toBeGreaterThanOrEqual(1);
      expect(tree.getAllByText('account-group-outline').length).toBeGreaterThanOrEqual(1);
      expect(tree.getAllByTestId('bottom-nav-chat-badge').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('Req 9 UI: BackgroundOfflineStatusRows exposes explicit user toggle (DISABLED/ENABLED) and calls setBackgroundTrackingEnabled', async () => {
    const setBgMock = jest.fn(async () => true);
    jest.spyOn(require('../hooks/useCurrentLocation'), 'useCurrentLocation').mockReturnValue({
      permissionDetails: {
        state: 'FOREGROUND_GRANTED',
        granted: true,
        canAskAgain: true,
        servicesEnabled: true,
        backgroundGranted: false,
        supported: true,
        precisionLevel: 'PRECISE',
        gpsHardwareAvailable: true,
      },
      isNetworkConnected: true,
      checkPermissionStatus: jest.fn(async () => undefined),
    });
    jest.spyOn(require('../context/LiveSyncContext'), 'useLiveSync').mockReturnValue({
      isSharingEnabled: true,
      pendingOfflineCount: 0,
      isFlushingOfflineQueue: false,
      backgroundTrackingEnabled: false,
      setBackgroundTrackingEnabled: setBgMock,
      backgroundTrackingStatus: null,
      flushOfflineQueueNow: jest.fn(async () => ({ syncedCount: 0, remainingCount: 0 })),
      refreshBackgroundSyncStatus: jest.fn(async () => undefined),
    });

    const originalOs = Platform.OS;
    Platform.OS = 'android';
    const bgTree = await render(
      <SafeAreaProvider initialMetrics={SafeMetrics}>
        <ThemeProvider>
          <ToastProvider>
            <BackgroundOfflineStatusRows />
          </ToastProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    );

    expect(bgTree.getByText('DISABLED')).toBeTruthy();
    expect(bgTree.queryByText(/Allow Background/i)).toBeNull();
    await act(async () => {
      fireEvent(bgTree.getByTestId('background-tracking-toggle-switch'), 'valueChange', true);
    });
    expect(setBgMock).toHaveBeenCalledWith(true);
    Platform.OS = originalOs;

    // Verify all Android battery & permission states cleanly (never falsely warns when Allow background usage = ON / Optimized)
    const stateAOptimized = resolveBackgroundWarningState({
      platform: 'android',
      backgroundTrackingEnabled: true,
      isSharingEnabled: true,
      foregroundGranted: true,
      preciseLocationEnabled: true,
      backgroundGranted: true,
      networkConnected: true,
      status: {
        supported: true,
        platform: 'android',
        mode: 'NATIVE_FOREGROUND_SERVICE',
        sharingEnabled: true,
        serviceRunning: true,
        taskManagerActive: false,
        online: true,
        pendingQueueCount: 0,
        lastFixAt: Date.now(),
        lastSyncAt: Date.now(),
        batteryOptimizationIgnored: false,
        backgroundRestricted: false,
        powerSaveMode: false,
        appStandbyBucket: 20,
        batteryMode: 'OPTIMIZED_ALLOWED',
        browserLimitationNotice: null,
      },
    });
    expect(stateAOptimized.kind).toBe('NONE');

    const stateCDisabledAllowBg = resolveBackgroundWarningState({
      platform: 'android',
      backgroundTrackingEnabled: true,
      isSharingEnabled: true,
      foregroundGranted: true,
      preciseLocationEnabled: true,
      backgroundGranted: true,
      networkConnected: true,
      status: {
        supported: true,
        platform: 'android',
        mode: 'NATIVE_FOREGROUND_SERVICE',
        sharingEnabled: true,
        serviceRunning: false,
        taskManagerActive: false,
        online: true,
        pendingQueueCount: 0,
        lastFixAt: null,
        lastSyncAt: null,
        batteryOptimizationIgnored: false,
        backgroundRestricted: true,
        powerSaveMode: false,
        appStandbyBucket: 45,
        batteryMode: 'RESTRICTED',
        browserLimitationNotice: null,
      },
    });
    expect(stateCDisabledAllowBg.kind).toBe('BATTERY_RESTRICTED');
    expect(stateCDisabledAllowBg.title).toBe('Background Usage Restricted');

    const stateCBatterySaverAdvisory = resolveBackgroundWarningState({
      platform: 'android',
      backgroundTrackingEnabled: true,
      isSharingEnabled: true,
      foregroundGranted: true,
      preciseLocationEnabled: true,
      backgroundGranted: true,
      networkConnected: true,
      status: {
        supported: true,
        platform: 'android',
        mode: 'NATIVE_FOREGROUND_SERVICE',
        sharingEnabled: true,
        serviceRunning: true,
        taskManagerActive: false,
        online: true,
        pendingQueueCount: 0,
        lastFixAt: Date.now(),
        lastSyncAt: Date.now(),
        batteryOptimizationIgnored: false,
        backgroundRestricted: false,
        powerSaveMode: true,
        appStandbyBucket: 20,
        batteryMode: 'POWER_SAVE',
        browserLimitationNotice: null,
      },
    });
    expect(stateCBatterySaverAdvisory.kind).toBe('BATTERY_ADVISORY');
    expect(stateCBatterySaverAdvisory.isBlockingWarning).toBe(false);

    const stateDServicePaused = resolveBackgroundWarningState({
      platform: 'android',
      backgroundTrackingEnabled: true,
      isSharingEnabled: true,
      foregroundGranted: true,
      preciseLocationEnabled: true,
      backgroundGranted: true,
      networkConnected: true,
      status: {
        supported: true,
        platform: 'android',
        mode: 'NATIVE_FOREGROUND_SERVICE',
        sharingEnabled: true,
        serviceRunning: false,
        taskManagerActive: false,
        online: true,
        pendingQueueCount: 0,
        lastFixAt: null,
        lastSyncAt: null,
        batteryOptimizationIgnored: false,
        backgroundRestricted: false,
        powerSaveMode: false,
        appStandbyBucket: 20,
        batteryMode: 'OPTIMIZED_ALLOWED',
        browserLimitationNotice: null,
      },
    });
    expect(stateDServicePaused.kind).toBe('SERVICE_PAUSED');
    expect(stateDServicePaused.actionType).toBe('RETRY_SERVICE');
  });

  it('Req 6, 8 & 9: toggles expandable Quick Actions before Set Target and launches/exits full-screen Turn-by-Turn Navigation', async () => {
    jest.spyOn(require('../context/AuthContext'), 'useAuth').mockReturnValue({
      user: sampleUser,
      isAuthenticated: true,
      isRestoringSession: false,
      isLoading: false,
      hasCompletedOnboarding: true,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
    });
    jest.spyOn(require('../context/CrewContext'), 'useCrew').mockReturnValue({
      rooms: [
        {
          id: 'room-nav-1',
          name: 'Weekend Crew',
          inviteCode: 'WEEK-2026',
          accentColor: '#6FC289',
          iconName: 'compass',
          createdByUserId: sampleUser.id,
          currentUserRole: 'ADMIN',
          memberCount: 2,
          isActive: true,
          createdAt: '2026-12-17T08:00:00Z',
        },
      ],
      isLoadingRooms: false,
      getRoomMembers: () => [],
      fetchRoomDetails: jest.fn(async () => null),
    });
    jest.spyOn(require('../hooks/useCurrentLocation'), 'useCurrentLocation').mockReturnValue({
      permissionDetails: {
        state: 'FOREGROUND_GRANTED',
        granted: true,
        canAskAgain: true,
        servicesEnabled: true,
        backgroundGranted: false,
        supported: true,
        precisionLevel: 'PRECISE',
        gpsHardwareAvailable: true,
      },
      currentLocation: {
        latitude: 17.385,
        longitude: 78.486,
        accuracy: 10,
        altitude: null,
        speed: 4,
        heading: 90,
        timestamp: Date.now(),
      },
      staleLocation: null,
      hasResolvedInitialPermission: true,
      isLoadingLocation: false,
      locationError: null,
      isPreciseLocationEnabled: true,
      isNetworkConnected: true,
      isFocused: true,
      openConsentPrompt: jest.fn(),
      refreshLocation: jest.fn(async () => null),
      openDeviceSettings: jest.fn(async () => ({ opened: true })),
    });
    jest.spyOn(require('../context/LiveSyncContext'), 'useLiveSync').mockReturnValue({
      isSharingEnabled: true,
      isTogglingSharing: false,
      wsConnectionState: 'CONNECTED',
      pendingOfflineCount: 0,
      isFlushingOfflineQueue: false,
      backgroundTrackingEnabled: false,
      backgroundTrackingStatus: null,
      getRoomMemberLocations: () => ({}),
      getRoomMapLocations: () => ({}),
      getRoomMemberPresence: () => ({}),
      getRoomDestination: () => ({
        roomId: 'room-nav-1',
        sharedByUserId: sampleUser.id,
        sharedByName: sampleUser.fullName,
        placeId: 'dest-p1',
        name: 'Golconda Fort',
        address: 'Hyderabad',
        latitude: 17.3833,
        longitude: 78.4011,
        updatedAt: '2026-12-17T08:10:00Z',
      }),
      setRoomDestination: jest.fn(),
      clearRoomDestination: jest.fn(async () => undefined),
      getCachedRoadRoutes: () => ({
        originLat: 17.385,
        originLng: 78.486,
        destLat: 17.3833,
        destLng: 78.4011,
        mode: 'driving',
        fetchedAt: Date.now(),
        routes: [
          {
            routeId: 'osrm-0',
            routeIndex: 0,
            userId: sampleUser.id,
            memberName: sampleUser.fullName,
            color: '#2979FF',
            isSelected: true,
            distanceMeters: 8500,
            durationSeconds: 900,
            source: 'osrm',
            coordinates: [
              { latitude: 17.385, longitude: 78.486 },
              { latitude: 17.384, longitude: 78.44 },
              { latitude: 17.3833, longitude: 78.4011 },
            ],
            steps: [
              {
                instruction: 'Turn left onto Outer Ring Spur',
                maneuverType: 'turn',
                maneuverModifier: 'left',
                streetName: 'Outer Ring Spur',
                distanceMeters: 4200,
                durationSeconds: 450,
                startLat: 17.385,
                startLng: 78.486,
                endLat: 17.384,
                endLng: 78.44,
              },
            ],
          },
        ],
      }),
      setCachedRoadRoutes: jest.fn(),
      clearCachedRoadRoutes: jest.fn(),
      startLocationSharing: jest.fn(async () => true),
      stopLocationSharing: jest.fn(async () => true),
      refreshRoomLocations: jest.fn(async () => null),
    });

    const { LiveMapScreen } = require('../screens/Map/LiveMapScreen');
    const MapTestStack = createNativeStackNavigator();
    const mapTree = await render(
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={SafeMetrics}>
          <ToastProvider>
            <NavigationContainer>
              <MapTestStack.Navigator screenOptions={{ headerShown: false }}>
                <MapTestStack.Screen
                  name="MapTab"
                  component={LiveMapScreen}
                  initialParams={{ roomId: 'room-nav-1' }}
                />
              </MapTestStack.Navigator>
            </NavigationContainer>
          </ToastProvider>
        </SafeAreaProvider>
      </ThemeProvider>
    );

    await waitFor(() => {
      expect(mapTree.getByTestId('map-quick-actions-toggle')).toBeTruthy();
      expect(mapTree.getByTestId('map-set-destination-btn')).toBeTruthy();
      expect(mapTree.getByText('Sharing Live • Stop')).toBeTruthy();
    });

    // Quick actions toggle smoothly collapses secondary actions without duplicating Set Target
    await act(async () => {
      fireEvent.press(mapTree.getByTestId('map-quick-actions-toggle'));
    });
    expect(mapTree.queryByText('Sharing Live • Stop')).toBeNull();
    expect(mapTree.getAllByTestId('map-set-destination-btn')).toHaveLength(1);

    // Re-expand works cleanly
    await act(async () => {
      fireEvent.press(mapTree.getByTestId('map-quick-actions-toggle'));
    });
    expect(mapTree.getByText('Sharing Live • Stop')).toBeTruthy();

    // Launch full-screen Turn-by-Turn Navigation from destination banner Start CTA
    await waitFor(() => {
      expect(mapTree.getByTestId('map-start-navigation-btn')).toBeTruthy();
    });
    await act(async () => {
      fireEvent.press(mapTree.getByTestId('map-start-navigation-btn'));
    });
    await waitFor(() => {
      expect(mapTree.getByTestId('turn-by-turn-nav-overlay')).toBeTruthy();
      expect(mapTree.getByText(/turn left onto Outer Ring Spur/i)).toBeTruthy();
    });

    // Exit returns cleanly to normal map view
    await act(async () => {
      fireEvent.press(mapTree.getByTestId('nav-exit-btn'));
    });
    expect(mapTree.queryByTestId('turn-by-turn-nav-overlay')).toBeNull();
    expect(mapTree.getByTestId('map-set-destination-btn')).toBeTruthy();
  });

  it('Req 3: renders responsive Android app install banner ONLY on Web, hides per-session without localStorage persistence, and reappears on reload', async () => {
    const originalOs = Platform.OS;
    const originalFetch = globalThis.fetch;
    const fakeStore: Record<string, string> = {
      [WEB_INSTALL_DISMISSED_KEY]: 'true',
    };
    const setItemSpy = jest.fn((k: string, v: string) => {
      fakeStore[k] = v;
    });
    const removeItemSpy = jest.fn((k: string) => {
      delete fakeStore[k];
    });
    const openSpy = jest.fn();
    const linkingSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    resetWebInstallBannerSession();

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => fakeStore[k] ?? null,
          setItem: setItemSpy,
          removeItem: removeItemSpy,
        },
        open: openSpy,
      },
    });

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ available: false, message: 'Android APK unavailable in test' }),
    }) as unknown as typeof fetch;

    Platform.OS = 'android';
    const nativeTree = await render(
      <ThemeProvider>
        <WebAppInstallBanner />
      </ThemeProvider>
    );
    expect(nativeTree.queryByTestId('web-android-install-banner')).toBeNull();

    Platform.OS = 'web';
    const webNoUrl = await render(
      <ThemeProvider>
        <WebAppInstallBanner />
      </ThemeProvider>
    );
    expect(webNoUrl.getByTestId('web-android-install-banner')).toBeTruthy();
    expect(removeItemSpy).toHaveBeenCalledWith(WEB_INSTALL_DISMISSED_KEY);
    await act(async () => {
      fireEvent.press(webNoUrl.getByTestId('web-install-cta-btn'));
    });
    expect(webNoUrl.getByTestId('web-install-unavailable-note')).toBeTruthy();
    expect(linkingSpy).not.toHaveBeenCalled();

    // Maybe Later hides for current page session without persisting dismissal
    await act(async () => {
      fireEvent.press(webNoUrl.getByTestId('web-install-later-btn'));
    });
    expect(webNoUrl.queryByTestId('web-android-install-banner')).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();

    // Simulate full web page reload & configure verified external release APK URL
    resetWebInstallBannerSession();
    process.env.EXPO_PUBLIC_ANDROID_APK_URL = 'https://downloads.findmycrew.app/findmycrew.apk';
    const webWithUrl = await render(
      <ThemeProvider>
        <WebAppInstallBanner />
      </ThemeProvider>
    );
    await act(async () => {
      fireEvent.press(webWithUrl.getByTestId('web-install-cta-btn'));
    });
    expect(linkingSpy).toHaveBeenCalledWith(
      'https://downloads.findmycrew.app/findmycrew.apk'
    );

    // X hides only for current session and NEVER persists across reload
    await act(async () => {
      fireEvent.press(webWithUrl.getByTestId('web-install-close-btn'));
    });
    expect(webWithUrl.queryByTestId('web-android-install-banner')).toBeNull();
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(fakeStore[WEB_INSTALL_DISMISSED_KEY]).toBeUndefined();

    // Normal React re-render must NOT reopen dismissed banner
    await webWithUrl.rerender(
      <ThemeProvider>
        <WebAppInstallBanner />
      </ThemeProvider>
    );
    expect(webWithUrl.queryByTestId('web-android-install-banner')).toBeNull();

    // Next full page reload shows it again
    resetWebInstallBannerSession();
    const reloaded = await render(
      <ThemeProvider>
        <WebAppInstallBanner />
      </ThemeProvider>
    );
    expect(reloaded.getByTestId('web-android-install-banner')).toBeTruthy();

    globalThis.fetch = originalFetch;
    Platform.OS = originalOs;
  });

  it('Req 7 & 8: computes live maneuver instructions, throttled off-route detection, arrival state & renders MapControls compass', async () => {
    const sampleRoute: MemberDestinationRoute = {
      routeId: 'osrm-0',
      routeIndex: 0,
      userId: 'usr-real-1',
      memberName: 'Nikhil Sai',
      color: '#2979FF',
      isSelected: true,
      distanceMeters: 620,
      durationSeconds: 95,
      source: 'osrm',
      coordinates: [
        { latitude: 17.385, longitude: 78.486 },
        { latitude: 17.386, longitude: 78.486 },
        { latitude: 17.386, longitude: 78.489 },
      ],
      steps: [
        {
          instruction: 'Turn right onto MG Road',
          maneuverType: 'turn',
          maneuverModifier: 'right',
          streetName: 'MG Road',
          distanceMeters: 420,
          durationSeconds: 60,
          startLat: 17.385,
          startLng: 78.486,
          endLat: 17.386,
          endLng: 78.486,
        },
        {
          instruction: 'Arrive at Charminar Meetup',
          maneuverType: 'arrive',
          maneuverModifier: null,
          streetName: null,
          distanceMeters: 200,
          durationSeconds: 35,
          startLat: 17.386,
          startLng: 78.486,
          endLat: 17.386,
          endLng: 78.489,
        },
      ],
    };

    const progress = evaluateNavigationProgress({
      userLat: 17.3851,
      userLng: 78.486,
      userHeading: 12,
      routeCoordinates: sampleRoute.coordinates,
      totalDistanceMeters: sampleRoute.distanceMeters,
      totalDurationSeconds: sampleRoute.durationSeconds,
      steps: sampleRoute.steps,
      previousStepIndex: 0,
    });
    expect(progress.headlineInstruction).toMatch(/turn right onto MG Road/i);
    expect(progress.iconKind).toBe('turn-right');
    expect(progress.arrived).toBe(false);
    expect(resolveManeuverIcon('roundabout', 'right')).toBe('roundabout');

    // Off-route threshold rejects single jitter & poor GPS accuracy (>45m)
    const poorAccuracy = shouldTriggerOffRouteRecalculation({
      distanceFromRouteMeters: 85,
      accuracyMeters: 90,
      consecutiveOffRouteCount: 1,
      lastRecalculatedAt: 0,
      nowMs: 50_000,
    });
    expect(poorAccuracy.shouldRecalculate).toBe(false);

    const firstDeviation = shouldTriggerOffRouteRecalculation({
      distanceFromRouteMeters: 78,
      accuracyMeters: 12,
      consecutiveOffRouteCount: 0,
      lastRecalculatedAt: 0,
      nowMs: 50_000,
    });
    expect(firstDeviation.shouldRecalculate).toBe(false);
    expect(firstDeviation.nextConsecutiveCount).toBe(1);

    const secondDeviation = shouldTriggerOffRouteRecalculation({
      distanceFromRouteMeters: 78,
      accuracyMeters: 12,
      consecutiveOffRouteCount: firstDeviation.nextConsecutiveCount,
      lastRecalculatedAt: 0,
      nowMs: 50_000,
    });
    expect(secondDeviation.shouldRecalculate).toBe(true);

    // Arrival detection within 30m of endpoint
    const arrivedState = evaluateNavigationProgress({
      userLat: 17.386,
      userLng: 78.48895,
      routeCoordinates: sampleRoute.coordinates,
      totalDistanceMeters: sampleRoute.distanceMeters,
      totalDurationSeconds: sampleRoute.durationSeconds,
      steps: sampleRoute.steps,
      previousStepIndex: 1,
    });
    expect(arrivedState.arrived).toBe(true);
    expect(arrivedState.headlineInstruction).toContain('arrived');

    // Compass appears only when rotated/tilted and triggers resetNorth
    const resetNorth = jest.fn();
    const controlsNorth = await render(
      <ThemeProvider>
        <MapControls
          onZoomIn={jest.fn()}
          onZoomOut={jest.fn()}
          onRecenter={jest.fn()}
          onFitAll={jest.fn()}
          bearingDegrees={0}
          pitchDegrees={0}
          onResetNorth={resetNorth}
        />
      </ThemeProvider>
    );
    expect(controlsNorth.queryByTestId('map-compass-btn')).toBeNull();

    const controlsRotated = await render(
      <ThemeProvider>
        <MapControls
          onZoomIn={jest.fn()}
          onZoomOut={jest.fn()}
          onRecenter={jest.fn()}
          onFitAll={jest.fn()}
          bearingDegrees={42}
          pitchDegrees={25}
          onResetNorth={resetNorth}
        />
      </ThemeProvider>
    );
    await act(async () => {
      fireEvent.press(controlsRotated.getByTestId('map-compass-btn'));
    });
    expect(resetNorth).toHaveBeenCalledTimes(1);
  });
});
