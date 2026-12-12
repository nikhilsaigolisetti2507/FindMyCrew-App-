import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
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
import { colors, radius, shadows, spacing } from '../../theme';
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
    memberMapLocationsByUserId,
    memberPresenceByUserId,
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

  const activeUser = user ?? MOCK_CURRENT_USER;

  // Satellite View is the mandatory default map mode whenever the map opens.
  const [mapType, setMapType] = useState<AppMapType>('satellite');
  const [selectedRoomId, setSelectedRoomId] = useState<string | undefined>(
    route.params?.roomId ?? rooms[0]?.id
  );
  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    route.params?.focusedMemberId ?? null
  );
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [forceFallback, setForceFallback] = useState(false);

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
    }
  }, [route.params?.roomId]);

  useEffect(() => {
    if (route.params?.focusedMemberId) {
      setSelectedUserId(route.params.focusedMemberId);
    }
  }, [route.params?.focusedMemberId]);

  useEffect(() => {
    if (selectedRoomId && !rooms.some((r) => r.id === selectedRoomId)) {
      setSelectedRoomId(rooms[0]?.id);
    } else if (!selectedRoomId && rooms[0]?.id) {
      setSelectedRoomId(rooms[0].id);
    }
  }, [rooms, selectedRoomId]);

  const activeRoom =
    rooms.find((r) => r.id === selectedRoomId) ?? rooms[0] ?? null;

  useEffect(() => {
    if (!activeRoom) return;
    refreshRoomLocations(activeRoom.id).catch(() => undefined);
    const existing = getRoomMembers(activeRoom.id);
    if (existing.length === 0 && !fetchedRoomIdsRef.current[activeRoom.id]) {
      fetchedRoomIdsRef.current[activeRoom.id] = true;
      fetchRoomDetails(activeRoom.id).catch(() => {
        delete fetchedRoomIdsRef.current[activeRoom.id];
      });
    }
  }, [activeRoom, fetchRoomDetails, getRoomMembers, refreshRoomLocations]);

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

  // Convert real valid DeviceLocation strictly (never mixes stale or sample coords as current).
  const currentUserMapLocation = useMemo(
    () =>
      currentLocation ? toMapLocation(activeUser.id, currentLocation) : undefined,
    [activeUser.id, currentLocation]
  );

  const liveMembers: RoomMember[] = useMemo(
    () =>
      members.map((m) => {
        if (m.userId === activeUser.id) {
          return {
            ...m,
            isSharingLocation: isSharingEnabled,
            presenceStatus: isSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED',
            locationStatus: isSharingEnabled
              ? currentUserMapLocation
                ? 'LIVE'
                : 'LOCATION_UNAVAILABLE'
              : 'SHARING_DISABLED',
            lastSeenAt: currentUserMapLocation?.updatedAt ?? m.lastSeenAt,
          };
        }
        const synced = memberPresenceByUserId[m.userId];
        if (!synced) return m;
        return {
          ...m,
          presenceStatus: synced.presenceStatus,
          locationStatus: synced.locationStatus,
          isSharingLocation: synced.isSharingLocation,
          lastSeenAt: synced.lastSeenAt,
        };
      }),
    [
      activeUser.id,
      currentUserMapLocation,
      isSharingEnabled,
      memberPresenceByUserId,
      members,
    ]
  );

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
        markerColor: colors.accentSecondary,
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
      const remoteLoc = memberMapLocationsByUserId[member.userId];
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
    memberMapLocationsByUserId,
  ]);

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

  const handleSelectMember = (targetUserId: string) => {
    setSelectedUserId(targetUserId);
    const marker = markers.find((m) => m.member.userId === targetUserId);
    if (marker) {
      mapRef.current?.focusOnLocation(
        marker.location.latitude,
        marker.location.longitude
      );
    } else {
      const targetMember = liveMembers.find((m) => m.userId === targetUserId);
      showToast(
        'Location Not Available',
        targetMember?.locationStatus === 'LOCATION_UNAVAILABLE'
          ? 'This member enabled sharing and is waiting for a GPS fix.'
          : 'This crew member currently has location sharing turned off.',
        'info'
      );
    }
  };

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
    ? wsConnectionState === 'CONNECTED'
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
        title: 'Network Disconnected',
        message:
          'Device GPS works offline, while Google Maps satellite imagery requires an internet connection.',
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
      <StatusBar style={mapType === 'satellite' ? 'light' : 'dark'} />

      {/* Google Maps Layer (Defaults to Satellite View) */}
      <InteractiveMap
        ref={mapRef}
        markers={markers}
        currentUserLocation={currentUserMapLocation}
        selectedUserId={selectedUserId}
        mapType={mapType}
        onSelectMember={handleSelectMember}
        isFallbackForced={forceFallback}
      />

      {/* Top Overlay: GPS Pill + Map Type Toggle (Satellite | Normal) + Room Selector */}
      <SafeAreaView
        edges={['top']}
        pointerEvents="box-none"
        style={styles.topOverlay}
      >
        <View style={styles.topRow}>
          <View style={[styles.sampleBadge, shadows.card]}>
            {isLoadingLocation ? (
              <ActivityIndicator size="small" color={colors.accentSecondary} />
            ) : (
              <Ionicons
                name={mapType === 'satellite' ? 'earth' : 'map-outline'}
                size={14}
                color={colors.accentSecondary}
              />
            )}
            <Text style={styles.sampleBadgeText} numberOfLines={1}>
              {statusPillLabel}
            </Text>
          </View>

          {/* Segmented Map Type Toggle: Satellite (default) vs Normal */}
          <View
            style={[styles.mapTypeToggleGroup, shadows.floating]}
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
                    ? colors.onPrimary
                    : colors.textSecondary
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
                    ? colors.onPrimary
                    : colors.textSecondary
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

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.roomChipsRow}
        >
          <TouchableOpacity
            onPress={handleToggleMapSharing}
            disabled={isTogglingSharing}
            accessibilityRole="button"
            accessibilityLabel={
              isSharingEnabled ? 'Stop location sharing' : 'Start location sharing'
            }
            style={[
              styles.roomChip,
              shadows.card,
              isSharingEnabled && {
                backgroundColor: colors.success,
                borderColor: colors.success,
              },
            ]}
          >
            {isTogglingSharing ? (
              <ActivityIndicator
                size="small"
                color={isSharingEnabled ? colors.onPrimary : colors.accentSecondary}
              />
            ) : (
              <Ionicons
                name={isSharingEnabled ? 'radio' : 'radio-outline'}
                size={15}
                color={isSharingEnabled ? colors.onPrimary : colors.accentSecondary}
              />
            )}
            <Text
              style={[
                styles.roomChipText,
                isSharingEnabled && { color: colors.onPrimary },
              ]}
            >
              {isSharingEnabled ? 'Sharing Live • Stop' : 'Start Sharing'}
            </Text>
          </TouchableOpacity>

          {rooms.length > 0 && activeRoom ? (
            rooms.map((room) => {
              const active = room.id === activeRoom.id;
              return (
                <TouchableOpacity
                  key={room.id}
                  onPress={() => {
                    setSelectedRoomId(room.id);
                    setSelectedUserId(null);
                    setTimeout(() => mapRef.current?.fitAllMembers(), 100);
                  }}
                  style={[
                    styles.roomChip,
                    shadows.card,
                    active && {
                      backgroundColor: colors.accentPrimary,
                      borderColor: colors.accentPrimary,
                    },
                  ]}
                >
                  <Ionicons
                    name={room.iconName}
                    size={15}
                    color={active ? colors.onPrimary : room.accentColor}
                  />
                  <Text
                    style={[
                      styles.roomChipText,
                      active && { color: colors.onPrimary },
                    ]}
                  >
                    {room.name}
                  </Text>
                </TouchableOpacity>
              );
            })
          ) : (
            <>
              <TouchableOpacity
                onPress={() => navigation.navigate('CreateRoom')}
                style={[styles.roomChip, shadows.card]}
              >
                <Ionicons
                  name="add-circle-outline"
                  size={15}
                  color={colors.accentSecondary}
                />
                <Text style={styles.roomChipText}>Create Crew Room</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('JoinRoom')}
                style={[styles.roomChip, shadows.card]}
              >
                <Ionicons
                  name="key-outline"
                  size={15}
                  color={colors.accentSecondary}
                />
                <Text style={styles.roomChipText}>Join by Code</Text>
              </TouchableOpacity>
            </>
          )}

          {Platform.OS === 'web' && currentUserMapLocation ? (
            <TouchableOpacity
              onPress={() =>
                Linking.openURL(
                  `https://www.google.com/maps/@?api=1&map_action=map&center=${currentUserMapLocation.latitude},${currentUserMapLocation.longitude}&zoom=17&basemap=${
                    mapType === 'satellite' ? 'satellite' : 'roadmap'
                  }`
                )
              }
              style={[styles.roomChip, shadows.card]}
            >
              <Ionicons
                name="open-outline"
                size={14}
                color={colors.accentSecondary}
              />
              <Text style={styles.roomChipText}>Open Google Maps</Text>
            </TouchableOpacity>
          ) : Platform.OS !== 'web' ? (
            <TouchableOpacity
              onPress={() => setForceFallback((prev) => !prev)}
              style={[styles.roomChip, shadows.card]}
            >
              <Ionicons
                name={forceFallback ? 'map-outline' : 'grid-outline'}
                size={14}
                color={colors.textPrimary}
              />
              <Text style={styles.roomChipText}>
                {forceFallback ? 'Google Map' : 'Canvas'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>

        {statusCardInfo ? (
          <View style={[styles.gpsStatusCard, shadows.floating]}>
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
          { bottom: sheetExpanded ? 316 : 234 },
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

      {/* Bottom Sheet: Real Device Telemetry & Room Members */}
      <View style={styles.sheetOverlay}>
        <MapMemberSheet
          roomName={activeRoom?.name ?? 'Current Device GPS'}
          members={liveMembers}
          locationsByUserId={memberMapLocationsByUserId}
          currentUserDeviceLocation={currentUserMapLocation}
          isSelfSharing={isSharingEnabled}
          isLoadingLocation={isLoadingLocation}
          selectedUserId={selectedUserId}
          currentUserId={activeUser.id}
          isExpanded={sheetExpanded}
          onToggleExpand={() => setSheetExpanded((prev) => !prev)}
          onSelectMember={(member) => handleSelectMember(member.userId)}
          onInspectMember={handleInspectMember}
        />
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.backgroundPrimary,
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
  sampleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.backgroundGlass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.full,
    paddingHorizontal: 11,
    paddingVertical: 7,
    flexShrink: 1,
  },
  sampleBadgeText: {
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  mapTypeToggleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.backgroundGlass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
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
    backgroundColor: colors.accentPrimary,
  },
  mapTypeText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  mapTypeTextActive: {
    color: colors.onPrimary,
  },
  roomChipsRow: {
    gap: spacing.sm,
    paddingVertical: 2,
  },
  roomChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.backgroundGlass,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.full,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  roomChipText: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  accuracyChip: {
    alignSelf: 'flex-start',
  },
  gpsStatusCard: {
    backgroundColor: colors.backgroundGlass,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radius.md,
    padding: spacing.sm + 4,
    gap: spacing.sm,
  },
  gpsStatusTextWrap: {
    gap: 2,
  },
  gpsStatusTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  gpsStatusMessage: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  gpsStatusActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  gpsPrimaryAction: {
    backgroundColor: colors.accentPrimary,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  gpsPrimaryActionText: {
    color: colors.onPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  gpsSecondaryAction: {
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  gpsSecondaryActionText: {
    color: colors.textPrimary,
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
