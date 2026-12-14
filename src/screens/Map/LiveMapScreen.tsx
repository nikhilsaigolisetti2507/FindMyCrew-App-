import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  CompositeNavigationProp,
  RouteProp,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  AppMapType,
  InteractiveMap,
  InteractiveMapHandle,
  LocationAccuracyIndicator,
  MapControls,
  MapMarkerItem,
  MapMemberSheet,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { MainTabParamList, RoomMember, RootStackParamList } from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
  useToast,
} from '../../hooks';
import { MOCK_CURRENT_USER } from '../../mock';
import { toMapLocation } from '../../services/location';
import {
  formatAccuracyMeters,
  formatLatitude,
  formatLongitude,
  formatRelativeTime,
} from '../../utils';

type MapNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'MapTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type MapRouteProp = RouteProp<MainTabParamList, 'MapTab'>;

export const LiveMapScreen: React.FC = () => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation = useNavigation<MapNavProp>();
  const route = useRoute<MapRouteProp>();
  const { user } = useAuth();
  const {
    rooms,
    getRoomMembers,
    fetchRoomDetails,
  } = useCrew();
  const {
    isSharingEnabled,
    isTogglingSharing,
    wsConnectionState,
    pendingOfflineCount,
    isFlushingOfflineQueue,
    getRoomMemberLocations,
    getRoomMapLocations,
    getRoomMemberPresence,
    startLocationSharing,
    stopLocationSharing,
    refreshRoomLocations,
  } = useLiveSync();
  const { showToast } = useToast();

  const {
    permissionDetails,
    currentLocation,
    staleLocation,
    hasResolvedInitialPermission,
    isLoadingLocation,
    locationError,
    isPreciseLocationEnabled,
    isNetworkConnected,
    isFocused,
    openConsentPrompt,
    refreshLocation,
    openDeviceSettings,
  } = useCurrentLocation({
    watchWhenFocused: true,
    highAccuracy: true,
  });

  const mapRef = useRef<InteractiveMapHandle>(null);
  const promptedOnEntryRef = useRef(false);
  const wasFocusedRef = useRef(isFocused);
  const fetchedRoomIdsRef = useRef<Record<string, boolean>>({});
  const focusedRouteMemberAppliedRef = useRef<string | null>(null);

  const activeUser = user ?? MOCK_CURRENT_USER;

  // Satellite View is the mandatory default map mode whenever the map opens.
  const [mapType, setMapType] = useState<AppMapType>('satellite');
  const [selectedRoomId, setSelectedRoomId] = useState<string | undefined>(
    route.params?.roomId ?? rooms[0]?.id
  );
  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    route.params?.focusedMemberId ?? null
  );
  const { height: windowHeight } = useWindowDimensions();
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [sheetHeight, setSheetHeight] = useState(84);
  const [forceFallback, setForceFallback] = useState(false);
  const [roomDropdownOpen, setRoomDropdownOpen] = useState(false);
  const [pinnedTarget, setPinnedTarget] = useState<{
    latitude: number;
    longitude: number;
    label: string;
  } | null>(null);

  // Return to Satellite View whenever user navigates away and later reopens the map.
  useEffect(() => {
    if (wasFocusedRef.current && !isFocused) {
      setMapType('satellite');
    }
    wasFocusedRef.current = isFocused;
  }, [isFocused]);

  useEffect(() => {
    if (route.params?.roomId) {
      setSelectedRoomId(route.params.roomId);
      if (!route.params?.focusedMemberId) {
        setSelectedUserId(null);
      }
    }
  }, [route.params?.focusedMemberId, route.params?.roomId]);

  useEffect(() => {
    if (route.params?.focusedMemberId) {
      setSelectedUserId(route.params.focusedMemberId);
    }
  }, [route.params?.focusedMemberId]);

  useEffect(() => {
    const tLat = route.params?.targetLatitude;
    const tLng = route.params?.targetLongitude;
    if (typeof tLat === 'number' && typeof tLng === 'number') {
      const label = route.params?.targetLabel?.trim() || 'Shared Meetup Pin';
      setPinnedTarget({ latitude: tLat, longitude: tLng, label });
      const timer = setTimeout(() => {
        mapRef.current?.focusOnLocation(tLat, tLng);
      }, 180);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [
    route.params?.targetLabel,
    route.params?.targetLatitude,
    route.params?.targetLongitude,
  ]);

  useEffect(() => {
    if (selectedRoomId && !rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(rooms[0]?.id);
    } else if (!selectedRoomId && rooms[0]?.id) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

  const activeRoom =
    rooms.find((r) => r.id === selectedRoomId) ?? rooms[0] ?? null;
  const activeRoomId = activeRoom?.id;
  const getRoomMembersRef = useRef(getRoomMembers);
  getRoomMembersRef.current = getRoomMembers;

  useEffect(() => {
    if (!activeRoomId) return;
    refreshRoomLocations(activeRoomId).catch(() => undefined);
    const existing = getRoomMembersRef.current(activeRoomId);
    if (existing.length === 0 && !fetchedRoomIdsRef.current[activeRoomId]) {
      fetchedRoomIdsRef.current[activeRoomId] = true;
      fetchRoomDetails(activeRoomId).catch(() => {
        delete fetchedRoomIdsRef.current[activeRoomId];
      });
    }
  }, [activeRoomId, fetchRoomDetails, refreshRoomLocations]);

  // First-time foreground permission explanation prompt on entry.
  useEffect(() => {
    if (
      isFocused &&
      hasResolvedInitialPermission &&
      permissionDetails.supported &&
      permissionDetails.state === 'UNDETERMINED' &&
      !promptedOnEntryRef.current
    ) {
      promptedOnEntryRef.current = true;
      openConsentPrompt();
    }
  }, [
    hasResolvedInitialPermission,
    isFocused,
    openConsentPrompt,
    permissionDetails.state,
    permissionDetails.supported,
  ]);

  // Acquire an initial fresh high-accuracy GPS fix when permitted and GPS enabled.
  useEffect(() => {
    if (
      isFocused &&
      permissionDetails.granted &&
      permissionDetails.servicesEnabled &&
      !currentLocation &&
      !isLoadingLocation &&
      !locationError
    ) {
      refreshLocation({
        highAccuracy: true,
        refinePoorAccuracy: true,
      });
    }
  }, [
    currentLocation,
    isFocused,
    isLoadingLocation,
    locationError,
    permissionDetails.granted,
    permissionDetails.servicesEnabled,
    refreshLocation,
  ]);

  const members = useMemo(
    () => (activeRoom ? getRoomMembers(activeRoom.id) : []),
    [activeRoom, getRoomMembers]
  );

  const roomDtosByUserId = useMemo(
    () => (activeRoom ? getRoomMemberLocations(activeRoom.id) : {}),
    [activeRoom, getRoomMemberLocations]
  );

  const roomMapLocationsByUserId = useMemo(
    () => (activeRoom ? getRoomMapLocations(activeRoom.id) : {}),
    [activeRoom, getRoomMapLocations]
  );

  const roomPresenceByUserId = useMemo(
    () => (activeRoom ? getRoomMemberPresence(activeRoom.id) : {}),
    [activeRoom, getRoomMemberPresence]
  );

  // Convert real valid DeviceLocation strictly (never mixes stale or sample coords as current).
  const currentUserMapLocation = useMemo(
    () =>
      currentLocation ? toMapLocation(activeUser.id, currentLocation) : undefined,
    [activeUser.id, currentLocation]
  );

  const liveMembers: RoomMember[] = useMemo(() => {
    const mergedByUserId = new Map<string, RoomMember>();

    members.forEach((m) => {
      const dto = roomDtosByUserId[m.userId];
      if (m.userId === activeUser.id) {
        mergedByUserId.set(m.userId, {
          ...m,
          user: {
            ...m.user,
            profileImageUrl: m.user.profileImageUrl ?? dto?.profileImageUrl,
          },
          isSharingLocation: isSharingEnabled,
          presenceStatus: isSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED',
          locationStatus: isSharingEnabled
            ? currentUserMapLocation
              ? !isNetworkConnected || pendingOfflineCount > 0
                ? 'BUFFERED'
                : 'LIVE'
              : 'LOCATION_UNAVAILABLE'
            : 'SHARING_DISABLED',
          lastSeenAt: currentUserMapLocation?.updatedAt ?? m.lastSeenAt,
        });
        return;
      }

      const synced = roomPresenceByUserId[m.userId];
      mergedByUserId.set(m.userId, {
        ...m,
        user: {
          ...m.user,
          profileImageUrl: dto?.profileImageUrl ?? m.user.profileImageUrl,
        },
        markerColor: dto?.markerColor || m.markerColor,
        presenceStatus: synced?.presenceStatus ?? m.presenceStatus,
        locationStatus: synced?.locationStatus ?? m.locationStatus,
        isSharingLocation: synced?.isSharingLocation ?? m.isSharingLocation,
        lastSeenAt: synced?.lastSeenAt ?? m.lastSeenAt,
      });
    });

    // Include newly joined members from real-time room snapshots before CrewContext roster refetch completes
    if (activeRoom) {
      Object.values(roomDtosByUserId).forEach((dto) => {
        if (mergedByUserId.has(dto.userId)) return;
        const synced = roomPresenceByUserId[dto.userId];
        const isSelf = dto.userId === activeUser.id;
        mergedByUserId.set(dto.userId, {
          id: `${activeRoom.id}:${dto.userId}`,
          roomId: activeRoom.id,
          userId: dto.userId,
          user: {
            id: dto.userId,
            fullName: dto.fullName,
            username: dto.username,
            email: '',
            avatarColor: dto.avatarColor,
            avatarInitials: dto.avatarInitials,
            profileImageUrl: dto.profileImageUrl ?? undefined,
            createdAt: dto.serverReceivedAt ?? new Date().toISOString(),
          },
          role: 'MEMBER',
          joinedAt: dto.serverReceivedAt ?? new Date().toISOString(),
          presenceStatus: isSelf
            ? isSharingEnabled
              ? 'ONLINE'
              : 'SHARING_DISABLED'
            : synced?.presenceStatus ?? 'SHARING_DISABLED',
          locationStatus: isSelf
            ? isSharingEnabled
              ? currentUserMapLocation
                ? !isNetworkConnected || pendingOfflineCount > 0
                  ? 'BUFFERED'
                  : 'LIVE'
                : 'LOCATION_UNAVAILABLE'
              : 'SHARING_DISABLED'
            : synced?.locationStatus ?? dto.status,
          isSharingLocation: isSelf
            ? isSharingEnabled
            : synced?.isSharingLocation ?? dto.sharingEnabled,
          markerColor: dto.markerColor || theme.colors.accentPrimary,
          lastSeenAt: synced?.lastSeenAt ?? dto.serverReceivedAt ?? new Date().toISOString(),
        });
      });
    }

    return Array.from(mergedByUserId.values());
  }, [
    activeRoom,
    activeUser.id,
    currentUserMapLocation,
    isSharingEnabled,
    members,
    roomDtosByUserId,
    roomPresenceByUserId,
  ]);

  const markers: MapMarkerItem[] = useMemo(() => {
    const items: MapMarkerItem[] = [];

    if (currentUserMapLocation) {
      const existingSelfMember = liveMembers.find((m) => m.userId === activeUser.id);
      const selfMember: RoomMember = existingSelfMember ?? {
        id: `self-${activeUser.id}`,
        roomId: activeRoom?.id ?? 'device-gps',
        userId: activeUser.id,
        user: activeUser,
        role: activeRoom?.currentUserRole ?? 'MEMBER',
        joinedAt: activeUser.createdAt,
        presenceStatus: isSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED',
        locationStatus: isSharingEnabled ? 'LIVE' : 'SHARING_DISABLED',
        isSharingLocation: isSharingEnabled,
        markerColor: theme.colors.accentSecondary,
        lastSeenAt: currentUserMapLocation.updatedAt,
      };

      items.push({
        member: selfMember,
        location: currentUserMapLocation,
        isCurrentUser: true,
      });
    }

    liveMembers.forEach((member) => {
      if (member.userId === activeUser.id || !member.isSharingLocation) {
        return;
      }
      const remoteLoc = roomMapLocationsByUserId[member.userId];
      if (!remoteLoc) {
        return;
      }
      items.push({
        member,
        location: remoteLoc,
        isCurrentUser: false,
      });
    });

    return items;
  }, [
    activeRoom?.currentUserRole,
    activeRoom?.id,
    activeUser,
    currentUserMapLocation,
    isSharingEnabled,
    liveMembers,
    roomMapLocationsByUserId,
  ]);

  // If navigated with a focusedMemberId, center smoothly once while keeping ALL room markers visible.
  useEffect(() => {
    const targetId = route.params?.focusedMemberId;
    if (!targetId) {
      focusedRouteMemberAppliedRef.current = null;
      return;
    }
    const focusKey = `${activeRoom?.id ?? 'none'}:${targetId}`;
    if (focusedRouteMemberAppliedRef.current === focusKey) return;
    const marker = markers.find((m) => m.member.userId === targetId);
    if (marker) {
      focusedRouteMemberAppliedRef.current = focusKey;
      mapRef.current?.focusOnLocation(
        marker.location.latitude,
        marker.location.longitude
      );
    }
  }, [activeRoom?.id, markers, route.params?.focusedMemberId]);

  const handleClearSelection = useCallback(() => {
    setSelectedUserId(null);
    mapRef.current?.fitAllMembers();
  }, []);

  const handleManualRefresh = useCallback(async () => {
    if (permissionDetails.state === 'UNDETERMINED') {
      openConsentPrompt();
      return;
    }
    const fresh = await refreshLocation({
      highAccuracy: true,
      refinePoorAccuracy: true,
      mayPromptAndroidAccuracyDialog: true,
    });
    if (fresh) {
      const mapped = toMapLocation(activeUser.id, fresh);
      mapRef.current?.recenterToUser(mapped);
      showToast(
        'High-Accuracy GPS Updated',
        `${formatLatitude(fresh.latitude, 5)}, ${formatLongitude(
          fresh.longitude,
          5
        )} (${formatAccuracyMeters(fresh.accuracy)})`,
        'success'
      );
    }
  }, [
    activeUser.id,
    openConsentPrompt,
    permissionDetails.state,
    refreshLocation,
    showToast,
  ]);

  const handleOpenSettings = useCallback(
    async (forGpsServices: boolean) => {
      const result = await openDeviceSettings(forGpsServices);
      if (!result.opened && result.instruction) {
        showToast('Device / Browser Settings', result.instruction, 'info');
      }
    },
    [openDeviceSettings, showToast]
  );

  const markersRef = useRef(markers);
  markersRef.current = markers;
  const liveMembersRef = useRef(liveMembers);
  liveMembersRef.current = liveMembers;

  const handleSelectMember = useCallback(
    (targetUserId: string) => {
      setSelectedUserId(targetUserId);
      const marker = markersRef.current.find(
        (m) => m.member.userId === targetUserId
      );
      if (marker) {
        mapRef.current?.focusOnLocation(
          marker.location.latitude,
          marker.location.longitude
        );
      } else {
        const targetMember = liveMembersRef.current.find(
          (m) => m.userId === targetUserId
        );
        showToast(
          'Location Not Available',
          targetMember?.locationStatus === 'LOCATION_UNAVAILABLE'
            ? 'This member enabled sharing and is waiting for a GPS fix.'
            : 'This crew member currently has location sharing turned off.',
          'info'
        );
      }
    },
    [showToast]
  );

  const handleToggleMapSharing = useCallback(async () => {
    if (isTogglingSharing) return;
    if (isSharingEnabled) {
      await stopLocationSharing();
      showToast(
        'Location Sharing Stopped',
        'Live coordinates are paused and hidden from crew rooms.',
        'info'
      );
      return;
    }
    if (!permissionDetails.granted) {
      openConsentPrompt();
      return;
    }
    const started = await startLocationSharing();
    if (started) {
      showToast(
        'Sharing Live with Crew',
        'Real-time GPS updates are now active while using the app.',
        'success'
      );
    }
  }, [
    isSharingEnabled,
    isTogglingSharing,
    openConsentPrompt,
    permissionDetails.granted,
    showToast,
    startLocationSharing,
    stopLocationSharing,
  ]);

  const handleInspectMember = (member: RoomMember) => {
    if (!activeRoom) return;
    navigation.navigate('MemberDetails', {
      roomId: activeRoom.id,
      memberId: member.id,
    });
  };

  const handleRecenter = async () => {
    if (currentUserMapLocation) {
      mapRef.current?.recenterToUser(currentUserMapLocation);
      showToast(
        'Centered on Your Location',
        `${formatLatitude(currentUserMapLocation.latitude, 5)}, ${formatLongitude(
          currentUserMapLocation.longitude,
          5
        )}`,
        'info'
      );
      return;
    }
    await handleManualRefresh();
  };

  const modeLabel = mapType === 'satellite' ? 'Satellite' : 'Normal';
  const sharingSuffix = isSharingEnabled
    ? !isNetworkConnected
      ? pendingOfflineCount > 0
        ? ` • Offline GPS (${pendingOfflineCount} Queued)`
        : ' • Offline GPS (Buffering)'
      : isFlushingOfflineQueue
      ? ' • Syncing Offline GPS...'
      : pendingOfflineCount > 0
      ? ` • ${pendingOfflineCount} Buffered`
      : wsConnectionState === 'CONNECTED'
      ? ' • Live Sync'
      : wsConnectionState === 'RECONNECTING'
      ? ' • Reconnecting'
      : ' • Sharing ON'
    : '';
  const statusPillLabel = isLoadingLocation
    ? `${modeLabel} • Refining GPS...`
    : currentLocation
    ? `${modeLabel} • ${formatAccuracyMeters(currentLocation.accuracy)}${sharingSuffix}`
    : permissionDetails.state === 'SERVICES_DISABLED'
    ? `${modeLabel} • GPS Disabled`
    : !permissionDetails.granted
    ? `${modeLabel} • Permission Needed`
    : `${modeLabel} • Searching GPS`;

  const statusCardInfo = useMemo(() => {
    if (!permissionDetails.supported) {
      return {
        title: 'Location Unsupported',
        message:
          'Location services are unavailable on this device or insecure browser context.',
        primaryLabel: null,
        secondaryLabel: null,
      };
    }
    if (
      permissionDetails.state === 'SERVICES_DISABLED' ||
      locationError?.code === 'SERVICES_DISABLED'
    ) {
      return {
        title: 'Device GPS Disabled',
        message:
          'Location services are disabled. Please enable GPS in your device settings.',
        primaryLabel: 'Open GPS Settings',
        onPrimary: () => handleOpenSettings(true),
        secondaryLabel: 'Retry',
        onSecondary: handleManualRefresh,
      };
    }
    if (
      permissionDetails.state === 'PERMANENTLY_DENIED' ||
      locationError?.code === 'PERMISSION_PERMANENTLY_DENIED'
    ) {
      return {
        title: 'Location Access Blocked',
        message:
          locationError?.message ??
          'Location access was denied. Enable foreground location in settings to see your GPS marker.',
        primaryLabel: 'Open Settings',
        onPrimary: () => handleOpenSettings(false),
        secondaryLabel: 'Refresh Check',
        onSecondary: handleManualRefresh,
      };
    }
    if (
      permissionDetails.state === 'DENIED' ||
      locationError?.code === 'PERMISSION_DENIED'
    ) {
      return {
        title: 'Location Permission Required',
        message:
          'Allow foreground location access to view your real position on Google Maps.',
        primaryLabel: 'Allow Location',
        onPrimary: openConsentPrompt,
        secondaryLabel: null,
      };
    }
    if (hasResolvedInitialPermission && permissionDetails.state === 'UNDETERMINED') {
      return {
        title: 'Enable Device Location',
        message:
          'Grant foreground location permission to display your live GPS coordinates on Google Maps.',
        primaryLabel: 'Allow Location',
        onPrimary: openConsentPrompt,
        secondaryLabel: null,
      };
    }
    if (locationError) {
      const staleDetail =
        staleLocation && !currentLocation
          ? ` Last cached position (${formatLatitude(
              staleLocation.latitude,
              4
            )}, ${formatLongitude(
              staleLocation.longitude,
              4
            )} from ${formatRelativeTime(
              new Date(staleLocation.timestamp).toISOString()
            )}) is stale and not shown as live.`
          : '';
      return {
        title:
          locationError.code === 'TIMEOUT'
            ? 'GPS Fix Timed Out'
            : locationError.code === 'STALE_LOCATION'
            ? 'Stale Cached Location Ignored'
            : 'Location Unavailable',
        message: `${locationError.message}${staleDetail}`,
        primaryLabel: 'Retry High-Accuracy GPS',
        onPrimary: handleManualRefresh,
        secondaryLabel: null,
      };
    }
    if (permissionDetails.granted && !isPreciseLocationEnabled) {
      return {
        title: 'Precise Location Disabled',
        message:
          'Only approximate location permission is granted. Enable Precise Location in device settings for accurate GPS.',
        primaryLabel: 'Open Settings',
        onPrimary: () => handleOpenSettings(false),
        secondaryLabel: 'Refresh',
        onSecondary: handleManualRefresh,
      };
    }
    if (!isNetworkConnected) {
      return {
        title: isSharingEnabled
          ? 'Offline Mode — Buffering GPS'
          : 'Network Disconnected',
        message: isSharingEnabled
          ? `Mobile data & Wi-Fi are offline. GPS fixes continue saving locally (${pendingOfflineCount} queued) and auto-sync when connected. Google Maps satellite tiles need internet.`
          : 'Device GPS works offline, while Google Maps satellite imagery requires an internet connection.',
        primaryLabel: 'Switch to Normal View',
        onPrimary: () => setMapType('standard'),
        secondaryLabel: null,
      };
    }
    return null;
  }, [
    currentLocation,
    handleManualRefresh,
    handleOpenSettings,
    hasResolvedInitialPermission,
    isNetworkConnected,
    isPreciseLocationEnabled,
    locationError,
    openConsentPrompt,
    permissionDetails.granted,
    permissionDetails.state,
    permissionDetails.supported,
    staleLocation,
  ]);

  return (
    <View style={styles.root}>
      <StatusBar style={mapType === 'satellite' || theme.isDark ? 'light' : 'dark'} />

      {/* Google Maps Layer (Defaults to Satellite View) */}
      <InteractiveMap
        ref={mapRef}
        roomId={activeRoom?.id ?? null}
        markers={markers}
        currentUserLocation={currentUserMapLocation}
        selectedUserId={selectedUserId}
        mapType={mapType}
        bottomPadding={sheetHeight}
        onSelectMember={handleSelectMember}
        isFallbackForced={forceFallback}
      />

      {/* Top Overlay: Stitch Room Switcher Pill + Satellite/Normal Toggle + Floating Action Strip */}
      <SafeAreaView
        edges={['top']}
        pointerEvents="box-none"
        style={styles.topOverlay}
      >
        <View style={styles.topRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => setRoomDropdownOpen((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel="Switch crew room"
            testID="map-room-switcher-pill"
            style={[styles.roomSwitcherPill, theme.shadows.floating]}
          >
            <View
              style={[
                styles.liveRoomDot,
                {
                  backgroundColor: isSharingEnabled
                    ? theme.colors.success
                    : theme.colors.textMuted,
                },
              ]}
            />
            <Text style={styles.roomSwitcherTitle} numberOfLines={1}>
              {activeRoom ? activeRoom.name : 'Device GPS'}
            </Text>
            <Ionicons
              name={roomDropdownOpen ? 'chevron-up' : 'chevron-down'}
              size={15}
              color={theme.colors.textSecondary}
            />
          </TouchableOpacity>

          {/* Segmented Map Type Toggle: Satellite (default) vs Normal */}
          <View
            style={[styles.mapTypeToggleGroup, theme.shadows.floating]}
            accessibilityLabel="Google Maps layer toggle"
          >
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setMapType('satellite')}
              accessibilityRole="button"
              accessibilityLabel="Switch to Satellite map view"
              accessibilityState={{ selected: mapType === 'satellite' }}
              style={[
                styles.mapTypeOption,
                mapType === 'satellite' && styles.mapTypeOptionActive,
              ]}
            >
              <Ionicons
                name="earth-outline"
                size={13}
                color={
                  mapType === 'satellite'
                    ? theme.colors.onPrimary
                    : theme.colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.mapTypeText,
                  mapType === 'satellite' && styles.mapTypeTextActive,
                ]}
              >
                Satellite
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => setMapType('standard')}
              accessibilityRole="button"
              accessibilityLabel="Switch to Normal map view"
              accessibilityState={{ selected: mapType === 'standard' }}
              style={[
                styles.mapTypeOption,
                mapType === 'standard' && styles.mapTypeOptionActive,
              ]}
            >
              <Ionicons
                name="map-outline"
                size={13}
                color={
                  mapType === 'standard'
                    ? theme.colors.onPrimary
                    : theme.colors.textSecondary
                }
              />
              <Text
                style={[
                  styles.mapTypeText,
                  mapType === 'standard' && styles.mapTypeTextActive,
                ]}
              >
                Normal
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {roomDropdownOpen ? (
          <View style={[styles.roomDropdownMenu, theme.shadows.floating]}>
            <Text style={styles.roomDropdownHeading}>SELECT CREW ROOM</Text>
            {rooms.length > 0 ? (
              rooms.map((room) => {
                const selected = room.id === activeRoom?.id;
                return (
                  <TouchableOpacity
                    key={room.id}
                    activeOpacity={0.8}
                    onPress={() => {
                      setSelectedRoomId(room.id);
                      setSelectedUserId(null);
                      setRoomDropdownOpen(false);
                      setTimeout(() => mapRef.current?.fitAllMembers(), 100);
                    }}
                    style={[
                      styles.roomDropdownItem,
                      selected && styles.roomDropdownItemActive,
                    ]}
                  >
                    <View
                      style={[
                        styles.roomDropdownIcon,
                        { backgroundColor: `${room.accentColor}22` },
                      ]}
                    >
                      <Ionicons name={room.iconName} size={15} color={room.accentColor} />
                    </View>
                    <View style={styles.roomDropdownTextWrap}>
                      <Text style={styles.roomDropdownItemTitle} numberOfLines={1}>
                        {room.name}
                      </Text>
                      <Text style={styles.roomDropdownItemMeta}>
                        {room.memberCount ?? 1} members
                      </Text>
                    </View>
                    {selected ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={18}
                        color={theme.colors.accentSecondary}
                      />
                    ) : null}
                  </TouchableOpacity>
                );
              })
            ) : (
              <Text style={styles.roomDropdownEmpty}>No crew rooms joined yet.</Text>
            )}
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setRoomDropdownOpen(false);
                navigation.navigate('CreateJoinRoom', { initialTab: 'create' });
              }}
              style={styles.roomDropdownFooterBtn}
            >
              <Ionicons
                name="add-circle-outline"
                size={16}
                color={theme.colors.accentSecondary}
              />
              <Text style={styles.roomDropdownFooterText}>Create or Join Crew Room</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.roomChipsRow}
        >
          {(isLoadingLocation || (isSharingEnabled && (!isNetworkConnected || pendingOfflineCount > 0))) ? (
            <View style={[styles.sampleBadge, theme.shadows.card]}>
              {isLoadingLocation ? (
                <ActivityIndicator size="small" color={theme.colors.accentSecondary} />
              ) : (
                <Ionicons
                  name={mapType === 'satellite' ? 'earth' : 'map-outline'}
                  size={13}
                  color={theme.colors.accentSecondary}
                />
              )}
              <Text style={styles.sampleBadgeText} numberOfLines={1}>
                {statusPillLabel}
              </Text>
            </View>
          ) : null}

          <TouchableOpacity
            onPress={handleToggleMapSharing}
            disabled={isTogglingSharing}
            accessibilityRole="button"
            accessibilityLabel={
              isSharingEnabled ? 'Stop location sharing' : 'Start location sharing'
            }
            style={[
              styles.roomChip,
              theme.shadows.card,
              isSharingEnabled && {
                backgroundColor: theme.colors.success,
                borderColor: theme.colors.success,
              },
            ]}
          >
            {isTogglingSharing ? (
              <ActivityIndicator
                size="small"
                color={
                  isSharingEnabled
                    ? theme.colors.onPrimary
                    : theme.colors.accentSecondary
                }
              />
            ) : (
              <Ionicons
                name={isSharingEnabled ? 'radio' : 'radio-outline'}
                size={15}
                color={
                  isSharingEnabled
                    ? theme.colors.onPrimary
                    : theme.colors.accentSecondary
                }
              />
            )}
            <Text
              style={[
                styles.roomChipText,
                isSharingEnabled && { color: theme.colors.onPrimary },
              ]}
            >
              {isSharingEnabled ? 'Sharing Live • Stop' : 'Start Sharing'}
            </Text>
          </TouchableOpacity>

          {activeRoom ? (
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('RoomChat', { roomId: activeRoom.id })
              }
              style={[styles.roomChip, theme.shadows.card]}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={14}
                color={theme.colors.accentSecondary}
              />
              <Text style={styles.roomChipText}>Crew Chat</Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('CreateJoinRoom', { initialTab: 'create' })
                }
                style={[styles.roomChip, theme.shadows.card]}
              >
                <Ionicons
                  name="add-circle-outline"
                  size={15}
                  color={theme.colors.accentSecondary}
                />
                <Text style={styles.roomChipText}>Create Room</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  navigation.navigate('CreateJoinRoom', { initialTab: 'join' })
                }
                style={[styles.roomChip, theme.shadows.card]}
              >
                <Ionicons
                  name="key-outline"
                  size={15}
                  color={theme.colors.accentSecondary}
                />
                <Text style={styles.roomChipText}>Join Room</Text>
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity
            onPress={() => setForceFallback((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={forceFallback ? 'Show Google Map' : 'Show Crew Canvas'}
            style={[styles.iconChip, theme.shadows.card]}
          >
            <Ionicons
              name={forceFallback ? 'map-outline' : 'grid-outline'}
              size={15}
              color={theme.colors.textPrimary}
            />
          </TouchableOpacity>
        </ScrollView>

        {pinnedTarget ? (
          <View style={[styles.pinnedBanner, theme.shadows.card]}>
            <View style={styles.pinnedLeft}>
              <Ionicons
                name="pin"
                size={15}
                color={theme.colors.accentSecondary}
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.pinnedTitle} numberOfLines={1}>
                  {pinnedTarget.label}
                </Text>
                <Text style={styles.pinnedCoords}>
                  {formatLatitude(pinnedTarget.latitude, 5)},{' '}
                  {formatLongitude(pinnedTarget.longitude, 5)}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={() =>
                mapRef.current?.focusOnLocation(
                  pinnedTarget.latitude,
                  pinnedTarget.longitude
                )
              }
              style={styles.pinnedFocusBtn}
            >
              <Text style={styles.pinnedFocusText}>Focus</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setPinnedTarget(null)}>
              <Ionicons
                name="close"
                size={16}
                color={theme.colors.textSecondary}
              />
            </TouchableOpacity>
          </View>
        ) : null}

        {statusCardInfo ? (
          <View style={[styles.gpsStatusCard, theme.shadows.floating]}>
            <View style={styles.gpsStatusTextWrap}>
              <Text style={styles.gpsStatusTitle}>{statusCardInfo.title}</Text>
              <Text style={styles.gpsStatusMessage}>
                {statusCardInfo.message}
              </Text>
            </View>
            <View style={styles.gpsStatusActions}>
              {statusCardInfo.primaryLabel && statusCardInfo.onPrimary ? (
                <TouchableOpacity
                  onPress={statusCardInfo.onPrimary}
                  style={styles.gpsPrimaryAction}
                >
                  <Text style={styles.gpsPrimaryActionText}>
                    {statusCardInfo.primaryLabel}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {statusCardInfo.secondaryLabel && statusCardInfo.onSecondary ? (
                <TouchableOpacity
                  onPress={statusCardInfo.onSecondary}
                  style={styles.gpsSecondaryAction}
                >
                  <Text style={styles.gpsSecondaryActionText}>
                    {statusCardInfo.secondaryLabel}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        ) : currentLocation ? (
          <LocationAccuracyIndicator
            accuracyMeters={currentLocation.accuracy}
            isLoading={isLoadingLocation}
            isStale={Boolean(currentLocation.isStale)}
            isPrecisePermission={isPreciseLocationEnabled}
            compact={
              currentLocation.accuracy !== null && currentLocation.accuracy <= 65
            }
            style={styles.accuracyChip}
          />
        ) : null}
      </SafeAreaView>

      {/* Right Map Zoom, Recenter & Refresh Controls */}
      <View
        style={[
          styles.controlsOverlay,
          {
            bottom: Math.min(
              Math.max(sheetHeight + 12, 92),
              Math.max(112, windowHeight - 390)
            ),
          },
        ]}
        pointerEvents="box-none"
      >
        <MapControls
          onZoomIn={() => mapRef.current?.zoomIn()}
          onZoomOut={() => mapRef.current?.zoomOut()}
          onRecenter={handleRecenter}
          onRefreshLocation={handleManualRefresh}
          isRefreshingLocation={isLoadingLocation}
          onFitAll={() => mapRef.current?.fitAllMembers()}
        />
      </View>

      {/* Bottom Sheet: Collapsible Default Summary & Swipeable Member List */}
      <View style={styles.sheetOverlay} pointerEvents="box-none">
        <MapMemberSheet
          roomName={activeRoom?.name ?? 'Current Device GPS'}
          members={liveMembers}
          locationsByUserId={roomMapLocationsByUserId}
          currentUserDeviceLocation={currentUserMapLocation}
          isSelfSharing={isSharingEnabled}
          isLoadingLocation={isLoadingLocation}
          selectedUserId={selectedUserId}
          currentUserId={activeUser.id}
          isExpanded={sheetExpanded}
          onToggleExpand={() => setSheetExpanded((prev) => !prev)}
          onSetExpanded={setSheetExpanded}
          onSelectMember={(member) => handleSelectMember(member.userId)}
          onClearSelection={handleClearSelection}
          onInspectMember={handleInspectMember}
          onHeightChange={setSheetHeight}
        />
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: theme.colors.backgroundPrimary,
    },
    topOverlay: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 60,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xs,
      gap: spacing.sm,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    roomSwitcherPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: 14,
      paddingVertical: 9,
      flexShrink: 1,
    },
    liveRoomDot: {
      width: 8,
      height: 8,
      borderRadius: radius.full,
    },
    roomSwitcherTitle: {
      color: theme.colors.textPrimary,
      fontSize: 13,
      fontWeight: '700',
      flexShrink: 1,
    },
    roomDropdownMenu: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.sm,
      gap: 4,
    },
    roomDropdownHeading: {
      color: theme.colors.textMuted,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.9,
      paddingHorizontal: spacing.sm,
      paddingTop: 4,
      paddingBottom: 2,
    },
    roomDropdownItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs + 4,
      borderRadius: radius.md,
    },
    roomDropdownItemActive: {
      backgroundColor: theme.colors.accentSoft,
    },
    roomDropdownIcon: {
      width: 30,
      height: 30,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roomDropdownTextWrap: {
      flex: 1,
    },
    roomDropdownItemTitle: {
      color: theme.colors.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    roomDropdownItemMeta: {
      color: theme.colors.textSecondary,
      fontSize: 11,
    },
    roomDropdownEmpty: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      padding: spacing.sm,
    },
    roomDropdownFooterBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs + 4,
      borderTopWidth: 1,
      borderTopColor: theme.colors.divider,
      marginTop: 2,
    },
    roomDropdownFooterText: {
      color: theme.colors.accentSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    sampleBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: 12,
      paddingVertical: 8,
      flexShrink: 1,
    },
    sampleBadgeText: {
      color: theme.colors.textPrimary,
      fontSize: 11,
      fontWeight: '700',
    },
    pinnedBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.accentSecondary,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.xs + 4,
    },
    pinnedLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
    },
    pinnedTitle: {
      color: theme.colors.textPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    pinnedCoords: {
      color: theme.colors.textSecondary,
      fontSize: 11,
    },
    pinnedFocusBtn: {
      backgroundColor: theme.colors.accentSoft,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    pinnedFocusText: {
      color: theme.colors.accentSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
    mapTypeToggleGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.colors.backgroundGlass,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: radius.full,
      padding: 3,
      gap: 2,
      flexShrink: 0,
    },
    mapTypeOption: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.full,
    },
    mapTypeOptionActive: {
      backgroundColor: theme.colors.accentPrimary,
    },
    mapTypeText: {
      color: theme.colors.textSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
    mapTypeTextActive: {
      color: theme.colors.onPrimary,
    },
    roomChipsRow: {
      gap: spacing.sm,
      paddingVertical: 2,
    },
    roomChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: theme.colors.backgroundGlass,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: 13,
      paddingVertical: 8,
    },
    roomChipText: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    iconChip: {
      width: 34,
      height: 34,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundGlass,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    accuracyChip: {
      alignSelf: 'flex-start',
    },
    gpsStatusCard: {
      backgroundColor: theme.colors.backgroundGlass,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.md,
      padding: spacing.sm + 4,
      gap: spacing.sm,
    },
    gpsStatusTextWrap: {
      gap: 2,
    },
    gpsStatusTitle: {
      color: theme.colors.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    gpsStatusMessage: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      lineHeight: 17,
    },
    gpsStatusActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    gpsPrimaryAction: {
      backgroundColor: theme.colors.accentPrimary,
      borderRadius: radius.sm,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    gpsPrimaryActionText: {
      color: theme.colors.onPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    gpsSecondaryAction: {
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      borderRadius: radius.sm,
      paddingHorizontal: 12,
      paddingVertical: 7,
    },
    gpsSecondaryActionText: {
      color: theme.colors.textPrimary,
      fontSize: 12,
      fontWeight: '700',
    },
    controlsOverlay: {
      position: 'absolute',
      right: spacing.md,
      zIndex: 58,
    },
    sheetOverlay: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      zIndex: 55,
    },
  });
