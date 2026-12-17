import fs from 'fs';
import path from 'path';
import React from 'react';
import { Keyboard, Platform, StyleSheet, View } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationUiProvider, useNavigationUi } from '../context/NavigationUiContext';
import { ThemeProvider } from '../context/ThemeContext';
import { ToastProvider } from '../context/ToastContext';
import { MainTabsNavigator } from '../navigation/MainTabsNavigator';
import { BrandLogo } from '../components/common/BrandLogo';
import { TurnByTurnNavigationOverlay } from '../components/map/TurnByTurnNavigationOverlay';
import { LoginScreen } from '../screens/Auth/LoginScreen';
import { OnboardingScreen } from '../screens/Onboarding/OnboardingScreen';
import { ForgotPasswordScreen } from '../screens/Auth/ForgotPasswordScreen';
import { ResetPasswordScreen } from '../screens/Auth/ResetPasswordScreen';
import { RoomChatScreen } from '../screens/Chat/RoomChatScreen';
import { LiveMapScreen } from '../screens/Map/LiveMapScreen';
import * as placesAndDirectionsService from '../services/map/placesAndDirectionsService';
import {
  computeLookAheadRouteBearing,
  evaluateNavigationProgress,
  normalizeAngleDeltaDegrees,
  smoothHeadingDegrees,
} from '../utils';
import { EMPTY_USER_PROFILE, MemberDestinationRoute, User } from '../types';

const SafeMetrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 44, bottom: 34, left: 0, right: 0 },
};

const sampleUser: User = {
  ...EMPTY_USER_PROFILE,
  id: 'usr-nav-1',
  fullName: 'Aarav Mehta',
  username: 'aarav',
  email: 'aarav@findmycrew.app',
  avatarInitials: 'AM',
  avatarColor: '#5B8A72',
  profileImageUrl: '/api/media/avatar-aarav.jpg',
};

describe('Map Gesture Fixes, Google-Style Navigation & Instagram Floating Bottom Pill', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('1. Android Native Tile Map HTML & WebView Stability Contracts', () => {
    const htmlPath = path.resolve(
      __dirname,
      '../../android/app/src/main/assets/map/index.html'
    );
    const kotlinManagerPath = path.resolve(
      __dirname,
      '../../android/app/src/main/java/com/findmycrew/app/map/FindMyCrewTileMapViewManager.kt'
    );

    it('separates #map-tilt perspective from #map-stage affine pinch/rotate and preserves tiles/overlays during gestures', () => {
      const html = fs.readFileSync(htmlPath, 'utf8');
      expect(html).toContain('id="map-tilt"');
      expect(html).toContain('id="map-stage"');
      expect(html).toContain('width: 175vmax');
      expect(html).toContain('keepBuffer: 6');
      expect(html).toContain('isPinchingGesture');
      expect(html).toContain('isGestureSettling');
      expect(html).toContain('this.isLoading()');
      expect(html).toContain("done(new Error('tile load failed'), tile)");
      expect(html).toContain('L.TileLayer.prototype._pruneTiles');
      expect(html).toContain('updateWhenZooming: false');
      expect(html).toContain('pinchVisualScale >= 1.72 || pinchVisualScale <= 0.74');
      expect(html).toContain('map.stop()');
      expect(html).not.toContain('tiltActive');
      expect(html).toContain('touch0Id');
      expect(html).toContain('m.dist >= 32');
      expect(html).toContain('screenMidToStageContainerPoint');
      expect(html).toContain('startZoom + Math.log2(ratio)');
      expect(html).toContain('syncOverlays');
      expect(html).toContain('memberMarkersById');
      expect(html).not.toContain('overlayGroup.clearLayers()');
      expect(html).toContain("postToNative({ type: 'userGestureStart' })");
    });

    it('uses dark canvas background and disables overscroll flash on Android WebView initialization', () => {
      const kt = fs.readFileSync(kotlinManagerPath, 'utf8');
      expect(kt).toContain('#161719');
      expect(kt).toContain('OVER_SCROLL_NEVER');
    });
  });

  describe('2. Multi-step OSRM Upcoming Maneuver Look-Ahead & Heading Stabilization', () => {
    const multiStepOsrmRoute: MemberDestinationRoute = {
      routeId: 'osrm-multi',
      routeIndex: 0,
      userId: 'usr-nav-1',
      memberName: 'Aarav Mehta',
      color: '#2979FF',
      isSelected: true,
      distanceMeters: 840,
      durationSeconds: 110,
      source: 'osrm',
      coordinates: [
        { latitude: 17.385, longitude: 78.486 },
        { latitude: 17.388, longitude: 78.486 }, // ~332m North
        { latitude: 17.388, longitude: 78.489 }, // ~318m East
        { latitude: 17.39, longitude: 78.489 }, // ~221m North
      ],
      steps: [
        {
          instruction: 'Head north on Station Road',
          maneuverType: 'depart',
          maneuverModifier: 'straight',
          streetName: 'Station Road',
          distanceMeters: 332,
          durationSeconds: 42,
          startLat: 17.385,
          startLng: 78.486,
          endLat: 17.388,
          endLng: 78.486,
        },
        {
          instruction: 'Turn right onto MG Road',
          maneuverType: 'turn',
          maneuverModifier: 'right',
          streetName: 'MG Road',
          distanceMeters: 318,
          durationSeconds: 40,
          startLat: 17.388,
          startLng: 78.486,
          endLat: 17.388,
          endLng: 78.489,
        },
        {
          instruction: 'Turn left onto Park Street',
          maneuverType: 'turn',
          maneuverModifier: 'left',
          streetName: 'Park Street',
          distanceMeters: 221,
          durationSeconds: 28,
          startLat: 17.388,
          startLng: 78.489,
          endLat: 17.39,
          endLng: 78.489,
        },
        {
          instruction: 'Arrive at Meetup Cafe',
          maneuverType: 'arrive',
          maneuverModifier: null,
          streetName: null,
          distanceMeters: 0,
          durationSeconds: 0,
          startLat: 17.39,
          startLng: 78.489,
          endLat: 17.39,
          endLng: 78.489,
        },
      ],
    };

    it('previews upcoming Turn right onto MG Road instead of depart on Station Road, then advances cleanly', () => {
      const firstLeg = evaluateNavigationProgress({
        userLat: 17.3852,
        userLng: 78.486,
        userHeading: 240, // noisy opposite compass
        userSpeedMps: 0.3, // stationary — must use route look-ahead instead of compass spin
        gpsAccuracyMeters: 10,
        routeCoordinates: multiStepOsrmRoute.coordinates,
        totalDistanceMeters: multiStepOsrmRoute.distanceMeters,
        totalDurationSeconds: multiStepOsrmRoute.durationSeconds,
        steps: multiStepOsrmRoute.steps,
        previousStepIndex: 0,
      });

      expect(firstLeg.headlineInstruction).toMatch(/In \d+ m, turn right onto MG Road/i);
      expect(firstLeg.iconKind).toBe('turn-right');
      expect(firstLeg.nextStep?.instruction).toContain('Turn left onto Park Street');
      // Stationary heading should fall back to northbound (~0°/360°), NOT 240°
      expect(
        firstLeg.estimatedHeadingDegrees! < 15 ||
          firstLeg.estimatedHeadingDegrees! > 345
      ).toBe(true);

      // Advance onto second segment heading East toward Park Street left turn
      const secondLeg = evaluateNavigationProgress({
        userLat: 17.388,
        userLng: 78.4866,
        userHeading: 90,
        userSpeedMps: 8.5,
        gpsAccuracyMeters: 8,
        previousHeadingDegrees: 88,
        routeCoordinates: multiStepOsrmRoute.coordinates,
        totalDistanceMeters: multiStepOsrmRoute.distanceMeters,
        totalDurationSeconds: multiStepOsrmRoute.durationSeconds,
        steps: multiStepOsrmRoute.steps,
        previousStepIndex: firstLeg.activeStepIndex,
      });

      expect(secondLeg.headlineInstruction).toMatch(/turn left onto Park Street/i);
      expect(secondLeg.iconKind).toBe('turn-left');
    });

    it('handles angular wraparound (355° -> 5°) cleanly and rejects <4° compass jitter', () => {
      expect(normalizeAngleDeltaDegrees(5, 355)).toBe(10);
      expect(normalizeAngleDeltaDegrees(355, 5)).toBe(-10);
      expect(smoothHeadingDegrees(90, 92.5, 0.4)).toBe(90);
      expect(smoothHeadingDegrees(355, 5, 0.4)).toBeCloseTo(359, 4);

      const eastBearing = computeLookAheadRouteBearing(
        [
          { latitude: 17.388, longitude: 78.486 },
          { latitude: 17.388, longitude: 78.489 },
        ],
        0,
        0,
        36
      );
      expect(eastBearing).toBeGreaterThan(85);
      expect(eastBearing).toBeLessThan(95);
    });
  });

  describe('3. Navigation Overlay Controls (Resume Follow, Compass Reset, Exit)', () => {
    it('shows Resume Follow when camera follow pauses on manual explore and displays in-nav compass reset', async () => {
      const onRecenter = jest.fn();
      const onResetNorth = jest.fn();
      const onExit = jest.fn();

      const tree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <TurnByTurnNavigationOverlay
              destinationName="Meetup Cafe"
              destinationAddress="Road No 12"
              travelMode="driving"
              navState={{
                activeStepIndex: 0,
                currentStep: null,
                nextStep: null,
                iconKind: 'turn-right',
                headlineInstruction: 'In 300 m, turn right onto MG Road',
                secondaryDetail: 'MG Road',
                distanceToManeuverMeters: 300,
                remainingDistanceMeters: 800,
                remainingDurationSeconds: 120,
                distanceFromRouteMeters: 2,
                arrived: false,
                isOffRouteCandidate: false,
                estimatedHeadingDegrees: 42,
              }}
              routeOptions={[]}
              isRecalculating={false}
              isFollowingCamera={false}
              bearingDegrees={42}
              onResetNorth={onResetNorth}
              onSelectRouteIndex={jest.fn()}
              onRecenter={onRecenter}
              onExit={onExit}
            />
          </SafeAreaProvider>
        </ThemeProvider>
      );

      expect(tree.getByText('Resume Follow')).toBeTruthy();
      expect(tree.getByTestId('nav-compass-reset-btn')).toBeTruthy();

      await act(async () => {
        fireEvent.press(tree.getByTestId('nav-recenter-btn'));
        fireEvent.press(tree.getByTestId('nav-compass-reset-btn'));
        fireEvent.press(tree.getByTestId('nav-exit-btn'));
      });
      expect(onRecenter).toHaveBeenCalledTimes(1);
      expect(onResetNorth).toHaveBeenCalledTimes(1);
      expect(onExit).toHaveBeenCalledTimes(1);
    });
  });

  describe('4. Instagram-Style Floating Pill Bottom Navigation & Navigation Visibility', () => {
    it('renders centered floating pill without text labels, hides during full-screen navigation & keyboard open, and restores cleanly', async () => {
      const originalOs = Platform.OS;
      Platform.OS = 'android';
      let keyboardDidShowCb: (() => void) | undefined;
      let keyboardDidHideCb: (() => void) | undefined;
      jest
        .spyOn(Keyboard, 'addListener')
        .mockImplementation((eventName: string, cb: any) => {
          if (eventName === 'keyboardDidShow') keyboardDidShowCb = cb;
          if (eventName === 'keyboardDidHide') keyboardDidHideCb = cb;
          return { remove: jest.fn() } as any;
        });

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
        totalUnreadCount: 5,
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
          backgroundGranted: true,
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

      let setNavFn: ((active: boolean) => void) | null = null;
      const NavBridge = () => {
        const { setFullScreenNavigation } = useNavigationUi();
        setNavFn = setFullScreenNavigation;
        return null;
      };

      const tree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <NavigationUiProvider>
                <NavBridge />
                <NavigationContainer>
                  <MainTabsNavigator />
                </NavigationContainer>
              </NavigationUiProvider>
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );

      await waitFor(() => {
        expect(tree.getByTestId('floating-tab-pill')).toBeTruthy();
        expect(tree.getByTestId('tab-active-dot-HomeTab')).toBeTruthy();
        expect(tree.getByTestId('profile-tab-avatar')).toBeTruthy();
        expect(tree.getByTestId('bottom-nav-chat-badge')).toBeTruthy();
      });

      // Instagram-style clean icons only (no redundant text labels)
      expect(tree.queryByText('Home')).toBeNull();
      expect(tree.queryByText('Rooms')).toBeNull();
      expect(tree.queryByText('Chat')).toBeNull();
      expect(tree.queryByText('Profile')).toBeNull();

      // Hide during full-screen navigation
      await act(async () => {
        setNavFn?.(true);
      });
      expect(tree.queryByTestId('floating-tab-pill')).toBeNull();

      // Restore on navigation exit
      await act(async () => {
        setNavFn?.(false);
      });
      await waitFor(() => {
        expect(tree.getByTestId('floating-tab-pill')).toBeTruthy();
      });

      // Hide when soft keyboard opens, restore when dismissed
      await act(async () => {
        keyboardDidShowCb?.();
      });
      expect(tree.queryByTestId('floating-tab-pill')).toBeNull();

      await act(async () => {
        keyboardDidHideCb?.();
      });
      await waitFor(() => {
        expect(tree.getByTestId('floating-tab-pill')).toBeTruthy();
      });

      Platform.OS = originalOs;
    });
  });

  describe('5. Long-Route Timeout & Non-Aborting GPS Refinement During Route Fetch', () => {
    it('configures 15s-16s routing timeouts and preserves in-flight route request across minor GPS refinement ticks', async () => {
      const directionsSource = fs.readFileSync(
        path.resolve(__dirname, '../services/map/placesAndDirectionsService.ts'),
        'utf8'
      );
      expect(directionsSource).toContain('timeoutMs: 16000');
      expect(directionsSource).toContain('15000');

      const sampleRoom = {
        id: 'room-route-1',
        name: 'Trail',
        description: 'Trail crew',
        inviteCode: 'TRL-1234',
        iconName: 'compass',
        accentColor: '#5B8A72',
        createdByUserId: sampleUser.id,
        createdByName: sampleUser.fullName,
        currentUserRole: 'ADMIN' as const,
        isActive: true,
        memberCount: 2,
        activeMemberCount: 2,
        createdAt: '2026-12-17T10:00:00Z',
        updatedAt: '2026-12-17T10:00:00Z',
      };
      const sharedDest = {
        roomId: 'room-route-1',
        sharedByUserId: sampleUser.id,
        sharedByName: sampleUser.fullName,
        placeId: 'bengaluru',
        name: 'Bengaluru',
        address: 'Bengaluru, Karnataka',
        latitude: 12.9716,
        longitude: 77.5946,
        messageId: 'msg-bglr',
        updatedAt: '2026-12-17T10:00:00Z',
      };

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
      jest.spyOn(require('../context/CrewContext'), 'useCrew').mockReturnValue({
        rooms: [sampleRoom],
        isLoadingRooms: false,
        recentActivity: [],
        isLoadingActivity: false,
        getRoomMembers: () => [],
        fetchRoomDetails: jest.fn(async () => sampleRoom),
        refreshRooms: jest.fn(async () => [sampleRoom]),
        refreshActivity: jest.fn(async () => []),
        invitations: [],
        unreadNotificationCount: 0,
      });
      jest
        .spyOn(require('../services/api/destinationApi').destinationApiService, 'getRoomDestination')
        .mockResolvedValue(sharedDest);
      jest.spyOn(require('../context/LiveSyncContext'), 'useLiveSync').mockReturnValue({
        isSharingEnabled: true,
        isTogglingSharing: false,
        wsConnectionState: 'CONNECTED',
        pendingOfflineCount: 0,
        isFlushingOfflineQueue: false,
        backgroundTrackingEnabled: true,
        backgroundTrackingStatus: null,
        getRoomMemberLocations: () => ({}),
        getRoomMapLocations: () => ({}),
        getRoomMemberPresence: () => ({}),
        getRoomDestination: () => sharedDest,
        setRoomDestination: jest.fn(),
        clearRoomDestination: jest.fn(async () => undefined),
        getCachedRoadRoutes: () => null,
        setCachedRoadRoutes: jest.fn(),
        clearCachedRoadRoutes: jest.fn(),
        startLocationSharing: jest.fn(async () => true),
        stopLocationSharing: jest.fn(async () => true),
        refreshRoomLocations: jest.fn(async () => null),
        refreshBackgroundSyncStatus: jest.fn(async () => null),
      });

      let locValue = {
        latitude: 17.11,
        longitude: 81.41,
        accuracy: 28,
        speed: 0,
        heading: 0,
        timestamp: 1000,
      };
      jest
        .spyOn(require('../hooks/useCurrentLocation'), 'useCurrentLocation')
        .mockImplementation(() => ({
          permissionDetails: {
            state: 'FOREGROUND_GRANTED',
            granted: true,
            canAskAgain: true,
            servicesEnabled: true,
            backgroundGranted: true,
            supported: true,
            precisionLevel: 'PRECISE',
            gpsHardwareAvailable: true,
          },
          currentLocation: locValue,
          staleLocation: null,
          hasResolvedInitialPermission: true,
          isLoadingLocation: false,
          locationError: null,
          isPreciseLocationEnabled: true,
          isNetworkConnected: true,
          isFocused: true,
          openConsentPrompt: jest.fn(),
          refreshLocation: jest.fn(async () => locValue),
          openDeviceSettings: jest.fn(async () => ({ opened: true })),
        }));

      let capturedSignal: AbortSignal | undefined;
      let resolveRoutes: ((val: any) => void) | undefined;
      const routeSpy = jest
        .spyOn(placesAndDirectionsService, 'fetchRoadRoutesToDestination')
        .mockImplementation(
          (_orig, _dest, _mode, signal) =>
            new Promise((resolve) => {
              capturedSignal = signal;
              resolveRoutes = resolve;
            })
        );

      const TestStack = createNativeStackNavigator();
      const MapHost = (_props: { tick: number }) => (
        <TestStack.Navigator screenOptions={{ headerShown: false }}>
          <TestStack.Screen name="MapTab" component={LiveMapScreen} />
        </TestStack.Navigator>
      );

      const renderTree = (tick: number) => (
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <NavigationUiProvider>
                <NavigationContainer>
                  <MapHost tick={tick} />
                </NavigationContainer>
              </NavigationUiProvider>
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );

      const tree = await render(renderTree(1));

      await waitFor(() => {
        expect(routeSpy).toHaveBeenCalledTimes(1);
      });
      expect(capturedSignal?.aborted).toBe(false);

      // Simulate GPS accuracy refinement ~5m away while request is still in-flight
      locValue = {
        latitude: 17.11004,
        longitude: 81.41002,
        accuracy: 10,
        speed: 0,
        heading: 0,
        timestamp: 2500,
      };
      await tree.rerender(renderTree(2));

      expect(capturedSignal?.aborted).toBe(false);
      expect(routeSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveRoutes?.({
          mode: 'driving',
          source: 'osrm',
          routes: [
            {
              routeId: 'osrm-0',
              routeIndex: 0,
              summary: 'NH16 Highway',
              mode: 'driving',
              distanceMeters: 742000,
              durationSeconds: 45000,
              color: '#2979FF',
              selected: true,
              source: 'osrm',
              coordinates: [
                { latitude: 17.11, longitude: 81.41 },
                { latitude: 12.9716, longitude: 77.5946 },
              ],
              steps: [],
            },
          ],
        });
      });

      await waitFor(() => {
        expect(tree.getByTestId('map-start-navigation-btn')).toBeTruthy();
        expect(tree.getByText(/Your Route · 742 km · 12h 30m/)).toBeTruthy();
      });

      await act(async () => {
        fireEvent.press(tree.getByTestId('map-start-navigation-btn'));
      });
      await waitFor(() => {
        expect(tree.getByTestId('turn-by-turn-nav-overlay')).toBeTruthy();
      });

      await act(async () => {
        fireEvent.press(tree.getByTestId('nav-exit-btn'));
      });
      await waitFor(() => {
        expect(tree.queryByTestId('turn-by-turn-nav-overlay')).toBeNull();
        expect(tree.getByTestId('map-start-navigation-btn')).toBeTruthy();
      });
    });
  });

  describe('6. Consistent Real FindMyCrew App Logo Across Auth & Onboarding Screens', () => {
    it('renders actual app icon asset on BrandLogo, LoginScreen, OnboardingScreen, ForgotPasswordScreen & ResetPasswordScreen without generic pins', async () => {
      const appIcon = require('../../assets/icon.png');
      const mockNav = {
        navigate: jest.fn(),
        replace: jest.fn(),
        goBack: jest.fn(),
        canGoBack: () => true,
      } as any;

      jest.spyOn(require('../context/AuthContext'), 'useAuth').mockReturnValue({
        user: null,
        isAuthenticated: false,
        isRestoringSession: false,
        isLoading: false,
        hasCompletedOnboarding: false,
        sessionNotice: null,
        clearSessionNotice: jest.fn(),
        completeOnboarding: jest.fn(),
        login: jest.fn(),
        register: jest.fn(),
        requestPasswordReset: jest.fn(),
        resetPassword: jest.fn(),
        validateResetToken: jest.fn(async () => undefined),
        logout: jest.fn(),
        updateProfile: jest.fn(),
      });

      const logoTree = await render(
        <ThemeProvider initialPreference="dark">
          <BrandLogo size="lg" showText showTagline />
        </ThemeProvider>
      );
      const brandImg = logoTree.getByTestId('brand-logo-image');
      expect(brandImg.props.source).toBe(appIcon);
      expect(logoTree.queryByText('location-sharp')).toBeNull();

      const loginTree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <LoginScreen navigation={mockNav} route={{ key: 'Login', name: 'Login' }} />
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );
      expect(loginTree.getByTestId('login-brand-logo-image').props.source).toBe(appIcon);
      expect(loginTree.queryByText('location-sharp')).toBeNull();

      const onboardTree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <OnboardingScreen navigation={mockNav} route={{ key: 'Onboarding', name: 'Onboarding' }} />
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );
      expect(onboardTree.getByTestId('onboarding-brand-logo-image').props.source).toBe(appIcon);
      expect(onboardTree.queryByText('location-sharp')).toBeNull();

      const forgotTree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <ForgotPasswordScreen navigation={mockNav} route={{ key: 'ForgotPassword', name: 'ForgotPassword' }} />
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );
      expect(forgotTree.getByTestId('forgot-brand-logo-image').props.source).toBe(appIcon);

      const resetTree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <ResetPasswordScreen navigation={mockNav} route={{ key: 'ResetPassword', name: 'ResetPassword' }} />
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );
      expect(resetTree.getByTestId('reset-brand-logo-image').props.source).toBe(appIcon);
    });
  });

  describe('7. Chat Composer Window-Coordinate Keyboard Overlap & Safe Draft Clearing', () => {
    it('measures live container bottom overlap accurately and only clears draft after successful send dispatch', async () => {
      const originalOs = Platform.OS;
      Platform.OS = 'android';
      const listeners: Record<string, Array<(e: any) => void>> = {};
      jest
        .spyOn(Keyboard, 'addListener')
        .mockImplementation((eventName: any, handler: any) => {
          if (!listeners[eventName]) listeners[eventName] = [];
          listeners[eventName].push(handler);
          return { remove: jest.fn() } as any;
        });

      // Simulate native adjustResize shrinking window bottom down to 532 when keyboard screenY = 532
      let simulatedContainerBottom = 844;
      jest
        .spyOn(View.prototype as any, 'measureInWindow')
        .mockImplementation((cb: any) => {
          cb(0, 44, 390, simulatedContainerBottom - 44);
        });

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
      jest.spyOn(require('../context/CrewContext'), 'useCrew').mockReturnValue({
        rooms: [],
        getRoomById: () => ({ id: 'room-chat-fix', name: 'Weekend Drive', memberCount: 3 }),
        getRoomMembers: () => [],
        fetchRoomDetails: jest.fn(async () => null),
      });
      jest.spyOn(require('../context/LiveSyncContext'), 'useLiveSync').mockReturnValue({
        getRoomMemberPresence: () => ({}),
        setRoomDestination: jest.fn(),
      });

      const sendMock = jest.fn(async () => ({ id: 'm-ok' }));
      let blockNextSend = true;
      jest.spyOn(require('../context/ChatContext'), 'useChat').mockImplementation(() => ({
        chatRooms: [],
        messagesByRoomId: { 'room-chat-fix': [] },
        paginationByRoomId: {},
        readingPositionByRoomId: {},
        isLoadingMessagesByRoomId: {},
        isLoadingMoreByRoomId: {},
        messagesErrorByRoomId: {},
        connectionNotice: null,
        wsState: 'CONNECTED',
        wsRetryAttempt: 0,
        wsMaxRetries: 6,
        isNetworkConnected: true,
        loadRoomMessages: jest.fn(async () => []),
        loadOlderMessages: jest.fn(async () => []),
        sendRoomMessage: (...args: any[]) => {
          if (blockNextSend) {
            throw new Error('Composer dispatch unavailable');
          }
          return (sendMock as any)(...args);
        },
        retryFailedMessage: jest.fn(),
        retryWebSocketConnection: jest.fn(),
        markRoomRead: jest.fn(async () => undefined),
        deleteRoomMessage: jest.fn(),
        clearRoomChat: jest.fn(),
        setActiveChatRoomId: jest.fn(),
        saveRoomReadingPosition: jest.fn(),
        enterChatScreen: jest.fn(),
        leaveChatScreen: jest.fn(),
      }));

      const nav = { canGoBack: () => true, goBack: jest.fn(), navigate: jest.fn() } as any;
      const tree = await render(
        <ThemeProvider initialPreference="dark">
          <SafeAreaProvider initialMetrics={SafeMetrics}>
            <ToastProvider>
              <NavigationContainer>
                <RoomChatScreen
                  navigation={nav}
                  route={{ key: 'RC-fix', name: 'RoomChat', params: { roomId: 'room-chat-fix' } }}
                />
              </NavigationContainer>
            </ToastProvider>
          </SafeAreaProvider>
        </ThemeProvider>
      );

      // 1) When Android edgeToEdge keeps containerBottom=844 & keyboard screenY=532, paddingBottom=312
      await act(async () => {
        (listeners['keyboardDidShow'] ?? []).forEach((fn) =>
          fn({ endCoordinates: { height: 312, screenY: 532, width: 390, screenX: 0 } })
        );
      });
      expect(
        StyleSheet.flatten(tree.getByTestId('chat-keyboard-avoiding-view').props.style).paddingBottom
      ).toBe(312);

      // 2) When OS adjustResize shrinks containerBottom=532 & keyboard screenY=532, overlap=0 (no double gap)
      simulatedContainerBottom = 532;
      await act(async () => {
        (listeners['keyboardDidShow'] ?? []).forEach((fn) =>
          fn({ endCoordinates: { height: 312, screenY: 532, width: 390, screenX: 0 } })
        );
      });
      expect(
        StyleSheet.flatten(tree.getByTestId('chat-keyboard-avoiding-view').props.style).paddingBottom
      ).toBe(0);

      // 3) Multiline draft is preserved when send dispatch throws, then cleared when dispatch succeeds
      const input = tree.getByTestId('chat-message-input');
      const sendBtn = tree.getByTestId('chat-send-btn');
      await act(async () => {
        fireEvent.changeText(input, 'Line one\nLine two meetup details');
      });
      await act(async () => {
        fireEvent.press(sendBtn);
      });
      expect(tree.getByTestId('chat-message-input').props.value).toBe(
        'Line one\nLine two meetup details'
      );

      blockNextSend = false;
      await act(async () => {
        fireEvent.press(sendBtn);
      });
      expect(sendMock).toHaveBeenCalledTimes(1);
      expect(tree.getByTestId('chat-message-input').props.value).toBe('');

      // 4) Close keyboard -> restores safe area bottom padding
      await act(async () => {
        (listeners['keyboardDidHide'] ?? []).forEach((fn) => fn({}));
      });
      expect(
        StyleSheet.flatten(tree.getByTestId('chat-keyboard-avoiding-view').props.style).paddingBottom
      ).toBe(34);

      Platform.OS = originalOs;
    });
  });
});
