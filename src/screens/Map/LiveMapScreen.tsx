import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  LayoutAnimation,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  UIManager,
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
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import {
  AppMapType,
  Avatar,
  DestinationPickerModal,
  InteractiveMap,
  InteractiveMapHandle,
  LocationAccuracyIndicator,
  MapControls,
  MapMarkerItem,
  MapMemberSheet,
  TurnByTurnNavigationOverlay,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import {
  EMPTY_USER_PROFILE,
  MainTabParamList,
  MemberDestinationRoute,
  RoomMember,
  RootStackParamList,
  TravelMode,
} from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
  useNavigationUi,
  useToast,
} from '../../hooks';
import {
  backgroundLocationCoordinator,
  destinationApiService,
  fetchRoadRoutesToDestination,
  formatRouteDistance,
  formatRouteEta,
  haversineDistanceMeters,
  ResolvedDestinationPlace,
  resolveBackgroundWarningState,
} from '../../services';
import { toMapLocation } from '../../services/location';
import {
  ActiveNavigationState,
  evaluateNavigationProgress,
  formatAccuracyMeters,
  formatLatitude,
  formatLongitude,
  formatRelativeTime,
  shouldTriggerOffRouteRecalculation,
} from '../../utils';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type MapNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'MapTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

type MapRouteProp = RouteProp<MainTabParamList, 'MapTab'>;

export const LiveMapScreen: React.FC = () => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<MapNavProp>();
  const route = useRoute<MapRouteProp>();
  const { setFullScreenNavigation } = useNavigationUi();
  const { user } = useAuth();
  const {
    rooms,
    isLoadingRooms,
    getRoomMembers,
    fetchRoomDetails,
  } = useCrew();
  const {
    isSharingEnabled,
    isTogglingSharing,
    wsConnectionState,
    pendingOfflineCount,
    isFlushingOfflineQueue,
    backgroundTrackingEnabled = false,
    retryBackgroundService,
    refreshBackgroundSyncStatus,
    backgroundTrackingStatus,
    getRoomMemberLocations,
    getRoomMapLocations,
    getRoomMemberPresence,
    getRoomDestination,
    setRoomDestination,
    clearRoomDestination,
    getCachedRoadRoutes,
    setCachedRoadRoutes,
    clearCachedRoadRoutes,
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

  const activeUser = user ?? EMPTY_USER_PROFILE;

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
  const [dismissedBatteryAdvisory, setDismissedBatteryAdvisory] = useState(false);
  const [quickActionsExpanded, setQuickActionsExpanded] = useState(true);
  const [compassState, setCompassState] = useState<{ bearing: number; pitch: number }>({
    bearing: 0,
    pitch: 0,
  });
  const [navigationActive, setNavigationActive] = useState(false);
  const [navStepIndex, setNavStepIndex] = useState(0);
  const [isNavFollowing, setIsNavFollowing] = useState(true);
  const navFollowCameraRef = useRef(true);
  const navLastHeadingRef = useRef<number | null>(null);
  const navOffRouteCountRef = useRef(0);
  const navLastRecalcAtRef = useRef(0);
  const floatingNavClearance = Math.max(insets.bottom, 10) + 74;
  const [roomDropdownOpen, setRoomDropdownOpen] = useState(false);
  const [travelMode, setTravelMode] = useState<TravelMode>('driving');
  const [selectedAltRouteIndex, setSelectedAltRouteIndex] = useState<number>(0);
  const [isCalculatingRoutes, setIsCalculatingRoutes] = useState(false);
  const [destPickerOpen, setDestPickerOpen] = useState(false);
  const [clusterMemberIds, setClusterMemberIds] = useState<string[] | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeErrorsByUserId, setRouteErrorsByUserId] = useState<
    Record<string, string>
  >({});
  const [routeRetryNonce, setRouteRetryNonce] = useState(0);
  const [routesByMemberKey, setRoutesByMemberKey] = useState<
    Record<string, MemberDestinationRoute[]>
  >({});
  const routesByMemberKeyRef = useRef<Record<string, MemberDestinationRoute[]>>({});
  routesByMemberKeyRef.current = routesByMemberKey;
  const consumedRetryNonceRef = useRef<number>(0);
  const routeReqSeqRef = useRef<number>(0);
  const inFlightSeqByKeyRef = useRef<Record<string, number>>({});
  const inFlightRouteKeysRef = useRef<Set<string>>(new Set());
  const inFlightOriginSigRef = useRef<Record<string, string>>({});
  const activeRouteContextSigRef = useRef<string>('');
  const activeRouteAbortRef = useRef<{
    controller: AbortController;
    key: string;
    originLat: number;
    originLng: number;
    contextSig: string;
    reqSeq: number;
  } | null>(null);
  const routeCacheRef = useRef<
    Record<
      string,
      {
        originLat: number;
        originLng: number;
        destLat: number;
        destLng: number;
        mode: TravelMode;
        fetchedAt: number;
      }
    >
  >({});
  const [chatTargetDestination, setChatTargetDestination] = useState<{
    roomId: string;
    messageId?: string;
    messageType?: 'LOCATION_PIN' | 'DESTINATION';
    name: string;
    address?: string | null;
    latitude: number;
    longitude: number;
    sharedByName?: string | null;
    updatedAt: string;
    selectionKey: string;
    action?: 'view' | 'directions';
  } | null>(null);
  const promptedForTargetKeyRef = useRef<string | null>(null);
  const retriedGpsForTargetKeyRef = useRef<string | null>(null);

  // Return to Satellite View whenever user navigates away and later reopens the map,
  // and refresh native battery/service telemetry when map gains focus.
  useEffect(() => {
    if (isFocused) {
      refreshBackgroundSyncStatus?.().catch(() => undefined);
    }
    if (wasFocusedRef.current && !isFocused) {
      setMapType('satellite');
    }
    wasFocusedRef.current = isFocused;
  }, [isFocused, refreshBackgroundSyncStatus]);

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

  const consumedRouteTargetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const tLat = route.params?.targetLatitude;
    const tLng = route.params?.targetLongitude;
    if (
      typeof tLat === 'number' &&
      Number.isFinite(tLat) &&
      typeof tLng === 'number' &&
      Number.isFinite(tLng)
    ) {
      const targetRoomId = route.params?.roomId ?? selectedRoomId ?? 'direct';
      const label = route.params?.targetLabel?.trim() || 'Shared Meetup Pin';
      const selectionKey = `${targetRoomId}:${route.params?.targetMessageId ?? ''}:${tLat.toFixed(6)},${tLng.toFixed(6)}:${route.params?.targetSelectionNonce ?? ''}`;
      if (consumedRouteTargetKeyRef.current === selectionKey) {
        return;
      }
      consumedRouteTargetKeyRef.current = selectionKey;
      const nextAction = route.params?.targetAction ?? 'directions';
      setChatTargetDestination({
        roomId: targetRoomId,
        messageId: route.params?.targetMessageId,
        messageType: route.params?.targetMessageType,
        name: label,
        address: route.params?.targetAddress ?? null,
        latitude: tLat,
        longitude: tLng,
        sharedByName: route.params?.targetSharedByName ?? null,
        updatedAt: route.params?.targetCreatedAt ?? new Date().toISOString(),
        selectionKey,
        action: nextAction,
      });
      setSelectedAltRouteIndex(0);
      setRouteError(null);
      setRouteErrorsByUserId({});
      promptedForTargetKeyRef.current = null;
      retriedGpsForTargetKeyRef.current = null;
      setTimeout(() => mapRef.current?.focusOnLocation(tLat, tLng), 120);
    }
  }, [
    route.params?.roomId,
    route.params?.targetAction,
    route.params?.targetAddress,
    route.params?.targetCreatedAt,
    route.params?.targetLabel,
    route.params?.targetLatitude,
    route.params?.targetLongitude,
    route.params?.targetMessageId,
    route.params?.targetMessageType,
    route.params?.targetSelectionNonce,
    route.params?.targetSharedByName,
  ]);

  useEffect(() => {
    if (rooms.length === 0) return;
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
    destinationApiService
      .getRoomDestination(activeRoomId)
      .then((dest) => {
        setRoomDestination(activeRoomId, dest);
      })
      .catch(() => undefined);
    const existing = getRoomMembersRef.current(activeRoomId);
    if (existing.length === 0 && !fetchedRoomIdsRef.current[activeRoomId]) {
      fetchedRoomIdsRef.current[activeRoomId] = true;
      fetchRoomDetails(activeRoomId).catch(() => {
        delete fetchedRoomIdsRef.current[activeRoomId];
      });
    }
  }, [activeRoomId, fetchRoomDetails, refreshRoomLocations, setRoomDestination]);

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
        refinePoorAccuracy: !chatTargetDestination && !route.params?.targetLatitude,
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
            fullName: activeUser.fullName || m.user.fullName,
            avatarInitials: activeUser.avatarInitials || m.user.avatarInitials,
            profileImageUrl:
              activeUser.profileImageUrl ??
              m.user.profileImageUrl ??
              dto?.profileImageUrl,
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
    activeUser.avatarInitials,
    activeUser.fullName,
    activeUser.id,
    activeUser.profileImageUrl,
    currentUserMapLocation,
    isSharingEnabled,
    members,
    roomDtosByUserId,
    roomPresenceByUserId,
  ]);

  const markers: MapMarkerItem[] = useMemo(() => {
    const items: MapMarkerItem[] = [];
    const seenUserIds = new Set<string>();

    if (currentUserMapLocation) {
      seenUserIds.add(activeUser.id);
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
      if (
        member.userId === activeUser.id ||
        seenUserIds.has(member.userId) ||
        !member.isSharingLocation
      ) {
        return;
      }
      const remoteLoc = roomMapLocationsByUserId[member.userId];
      if (!remoteLoc) {
        return;
      }
      seenUserIds.add(member.userId);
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

  const roomActiveDestination = activeRoomId
    ? getRoomDestination(activeRoomId)
    : null;

  const activeDestination = useMemo(() => {
    if (
      chatTargetDestination &&
      (!activeRoomId || chatTargetDestination.roomId === activeRoomId)
    ) {
      const matchesRoomDest =
        roomActiveDestination &&
        Math.abs(roomActiveDestination.latitude - chatTargetDestination.latitude) < 0.0002 &&
        Math.abs(roomActiveDestination.longitude - chatTargetDestination.longitude) < 0.0002;
      return {
        roomId: activeRoomId ?? chatTargetDestination.roomId,
        sharedByUserId: matchesRoomDest ? roomActiveDestination.sharedByUserId : null,
        sharedByName:
          chatTargetDestination.sharedByName ??
          (matchesRoomDest ? roomActiveDestination.sharedByName : null) ??
          null,
        placeId: matchesRoomDest ? roomActiveDestination.placeId : null,
        name: chatTargetDestination.name,
        address:
          chatTargetDestination.address ??
          (matchesRoomDest ? roomActiveDestination.address : null) ??
          null,
        latitude: chatTargetDestination.latitude,
        longitude: chatTargetDestination.longitude,
        messageId:
          chatTargetDestination.messageId ??
          (matchesRoomDest ? roomActiveDestination.messageId : null) ??
          null,
        updatedAt: chatTargetDestination.updatedAt,
      };
    }
    return roomActiveDestination;
  }, [activeRoomId, chatTargetDestination, roomActiveDestination]);

  const isViewingDistinctChatTarget = Boolean(
    chatTargetDestination &&
      activeDestination &&
      (!roomActiveDestination ||
        Math.abs(roomActiveDestination.latitude - activeDestination.latitude) > 0.0002 ||
        Math.abs(roomActiveDestination.longitude - activeDestination.longitude) > 0.0002 ||
        chatTargetDestination.messageType === 'LOCATION_PIN')
  );

  const isViewOnlyTarget = Boolean(
    chatTargetDestination &&
      activeDestination &&
      chatTargetDestination.action === 'view'
  );

  // Ensure the current user's OWN GPS is resolved when navigating to a destination (even if sharing is OFF).
  useEffect(() => {
    if (!isFocused || !activeDestination || currentLocation || isLoadingLocation) {
      return;
    }
    const targetAttemptKey =
      chatTargetDestination?.selectionKey ??
      `${activeDestination.roomId}:${activeDestination.latitude.toFixed(5)},${activeDestination.longitude.toFixed(5)}`;

    if (
      hasResolvedInitialPermission &&
      permissionDetails.supported &&
      permissionDetails.state === 'UNDETERMINED' &&
      promptedForTargetKeyRef.current !== targetAttemptKey
    ) {
      promptedForTargetKeyRef.current = targetAttemptKey;
      openConsentPrompt();
      return;
    }

    if (
      permissionDetails.granted &&
      permissionDetails.servicesEnabled &&
      retriedGpsForTargetKeyRef.current !== targetAttemptKey
    ) {
      retriedGpsForTargetKeyRef.current = targetAttemptKey;
      refreshLocation({
        highAccuracy: true,
        refinePoorAccuracy: false,
      });
    }
  }, [
    activeDestination,
    chatTargetDestination?.selectionKey,
    currentLocation,
    hasResolvedInitialPermission,
    isFocused,
    isLoadingLocation,
    openConsentPrompt,
    permissionDetails.granted,
    permissionDetails.servicesEnabled,
    permissionDetails.state,
    permissionDetails.supported,
    refreshLocation,
  ]);

  const currentUserMember = useMemo(
    () => liveMembers.find((m) => m.userId === activeUser.id) ?? null,
    [activeUser.id, liveMembers]
  );

  useEffect(() => {
    return () => {
      activeRouteAbortRef.current?.controller.abort();
      activeRouteAbortRef.current = null;
    };
  }, []);

  // Compute and maintain ONLY the current authenticated user's OWN road navigation route
  // from their own live device GPS to the selected destination.
  useEffect(() => {
    if (!activeDestination || isViewOnlyTarget) {
      activeRouteAbortRef.current?.controller.abort();
      activeRouteAbortRef.current = null;
      activeRouteContextSigRef.current = '';
      inFlightRouteKeysRef.current.clear();
      inFlightOriginSigRef.current = {};
      inFlightSeqByKeyRef.current = {};
      routeCacheRef.current = {};
      routesByMemberKeyRef.current = {};
      setRoutesByMemberKey({});
      setRouteErrorsByUserId({});
      setIsCalculatingRoutes(false);
      setRouteError(null);
      setSelectedAltRouteIndex(0);
      return;
    }

    const destLat = activeDestination.latitude;
    const destLng = activeDestination.longitude;
    const contextSig = `${activeDestination.roomId ?? activeRoomId ?? 'none'}:${destLat.toFixed(5)},${destLng.toFixed(5)}:${travelMode}`;
    if (activeRouteContextSigRef.current !== contextSig) {
      activeRouteAbortRef.current?.controller.abort();
      activeRouteAbortRef.current = null;
      activeRouteContextSigRef.current = contextSig;
      inFlightRouteKeysRef.current.clear();
      inFlightOriginSigRef.current = {};
      inFlightSeqByKeyRef.current = {};
      routesByMemberKeyRef.current = {};
      setRoutesByMemberKey({});
      setRouteErrorsByUserId({});
      setRouteError(null);
    }

    if (!currentUserMapLocation) {
      activeRouteAbortRef.current?.controller.abort();
      activeRouteAbortRef.current = null;
      inFlightRouteKeysRef.current.clear();
      setIsCalculatingRoutes(false);
      return;
    }

    const uid = activeUser.id;
    const originLat = currentUserMapLocation.latitude;
    const originLng = currentUserMapLocation.longitude;
    if (
      !Number.isFinite(originLat) ||
      !Number.isFinite(originLng) ||
      !Number.isFinite(destLat) ||
      !Number.isFinite(destLng)
    ) {
      setIsCalculatingRoutes(false);
      setRouteError('Invalid origin or destination coordinates for route calculation.');
      return;
    }

    const nowMs = Date.now();
    const forceRetry = routeRetryNonce > consumedRetryNonceRef.current;
    if (forceRetry) {
      consumedRetryNonceRef.current = routeRetryNonce;
      routeCacheRef.current = {};
      clearCachedRoadRoutes?.();
    }

    const key = `${uid}:${destLat.toFixed(4)},${destLng.toFixed(4)}:${travelMode}`;
    const originSig = `${originLat.toFixed(4)},${originLng.toFixed(4)}`;

    // Do NOT abort an in-flight route request during minor GPS drift or refinement ticks.
    const running = activeRouteAbortRef.current;
    if (
      !forceRetry &&
      running &&
      !running.controller.signal.aborted &&
      running.key === key &&
      running.contextSig === contextSig
    ) {
      const inFlightShiftMeters = haversineDistanceMeters(
        { latitude: running.originLat, longitude: running.originLng },
        { latitude: originLat, longitude: originLng }
      );
      if (inFlightShiftMeters <= 35) {
        return;
      }
      running.controller.abort();
      activeRouteAbortRef.current = null;
    } else if (running && running.key !== key) {
      running.controller.abort();
      activeRouteAbortRef.current = null;
    }

    const sessionCached = getCachedRoadRoutes?.(key) ?? null;
    const cached = routeCacheRef.current[key] ?? sessionCached ?? undefined;
    const movedMeters = cached
      ? haversineDistanceMeters(
          { latitude: cached.originLat, longitude: cached.originLng },
          { latitude: originLat, longitude: originLng }
        )
      : Infinity;

    const destChanged =
      !cached ||
      Math.abs(cached.destLat - destLat) > 0.0001 ||
      Math.abs(cached.destLng - destLng) > 0.0001 ||
      cached.mode !== travelMode;

    if (
      !forceRetry &&
      !destChanged &&
      !routesByMemberKeyRef.current[key]?.length &&
      sessionCached?.routes?.length &&
      movedMeters <= 25
    ) {
      routeCacheRef.current[key] = {
        originLat: sessionCached.originLat,
        originLng: sessionCached.originLng,
        destLat: sessionCached.destLat,
        destLng: sessionCached.destLng,
        mode: sessionCached.mode,
        fetchedAt: sessionCached.fetchedAt,
      };
      routesByMemberKeyRef.current = { [key]: sessionCached.routes };
      setRoutesByMemberKey({ [key]: sessionCached.routes });
      setRouteError(null);
      setRouteErrorsByUserId({});
      setIsCalculatingRoutes(false);
      return;
    }

    const hasStateRoutes = Boolean(routesByMemberKeyRef.current[key]?.length);
    const elapsedMs = cached ? nowMs - cached.fetchedAt : Infinity;
    const needsFetch =
      destChanged ||
      forceRetry ||
      !hasStateRoutes ||
      movedMeters > 25 ||
      (movedMeters > 8 && elapsedMs >= 10000);
    if (!needsFetch) {
      return;
    }

    const abortController = new AbortController();
    const reqSeq = ++routeReqSeqRef.current;
    activeRouteAbortRef.current = {
      controller: abortController,
      key,
      originLat,
      originLng,
      contextSig,
      reqSeq,
    };
    inFlightRouteKeysRef.current.add(key);
    inFlightOriginSigRef.current[key] = originSig;
    inFlightSeqByKeyRef.current[key] = reqSeq;
    setRouteError(null);
    setRouteErrorsByUserId({});
    setIsCalculatingRoutes(true);

    fetchRoadRoutesToDestination(
      { latitude: originLat, longitude: originLng },
      { latitude: destLat, longitude: destLng },
      travelMode,
      abortController.signal,
      forceRetry
    )
      .then((dirRes) => {
        if (
          abortController.signal.aborted ||
          activeRouteContextSigRef.current !== contextSig ||
          inFlightSeqByKeyRef.current[key] !== reqSeq
        ) {
          return;
        }
        const fetchedAt = Date.now();
        routeCacheRef.current[key] = {
          originLat,
          originLng,
          destLat,
          destLng,
          mode: travelMode,
          fetchedAt,
        };
        setRouteErrorsByUserId({});
        setRouteError(null);
        const mapped: MemberDestinationRoute[] = dirRes.routes.map((r, idx) => ({
          routeId: r.routeId,
          routeIndex: r.routeIndex ?? idx,
          summary: r.summary,
          userId: uid,
          memberName: activeUser.fullName || 'You',
          color: r.color,
          isSelected: idx === 0,
          isAlternative: idx > 0,
          travelMode,
          coordinates: r.coordinates,
          steps: r.steps ?? [],
          distanceMeters: r.distanceMeters,
          durationSeconds: r.durationSeconds,
          source: r.source,
        }));
        setCachedRoadRoutes?.(key, {
          originLat,
          originLng,
          destLat,
          destLng,
          mode: travelMode,
          fetchedAt,
          routes: mapped,
        });
        routesByMemberKeyRef.current = { [key]: mapped };
        setRoutesByMemberKey({ [key]: mapped });
      })
      .catch((err) => {
        if (
          abortController.signal.aborted ||
          (err as { name?: string })?.name === 'AbortError' ||
          activeRouteContextSigRef.current !== contextSig ||
          inFlightSeqByKeyRef.current[key] !== reqSeq
        ) {
          return;
        }
        delete routeCacheRef.current[key];
        routesByMemberKeyRef.current = {};
        setRoutesByMemberKey({});
        const errMessage =
          err instanceof Error
            ? err.message
            : 'Unable to find a road route to this destination.';
        setRouteErrorsByUserId({ [uid]: errMessage });
        setRouteError(errMessage);
      })
      .finally(() => {
        if (activeRouteAbortRef.current?.reqSeq === reqSeq) {
          activeRouteAbortRef.current = null;
        }
        if (inFlightSeqByKeyRef.current[key] === reqSeq) {
          inFlightRouteKeysRef.current.delete(key);
          setIsCalculatingRoutes(inFlightRouteKeysRef.current.size > 0);
        }
      });
  }, [
    activeDestination,
    activeRoomId,
    activeUser.fullName,
    activeUser.id,
    currentUserMapLocation,
    isViewOnlyTarget,
    routeRetryNonce,
    travelMode,
  ]);

  const selfGpsStatusHint = useMemo(() => {
    if (currentUserMapLocation) return null;
    if (
      permissionDetails.state === 'PERMANENTLY_DENIED' ||
      permissionDetails.state === 'DENIED'
    ) {
      return 'Grant location permission to calculate your road route here.';
    }
    if (
      permissionDetails.state === 'SERVICES_DISABLED' ||
      locationError?.code === 'SERVICES_DISABLED'
    ) {
      return 'Turn on device GPS to calculate your road route here.';
    }
    if (isLoadingLocation) {
      return 'Acquiring your current GPS coordinates...';
    }
    if (locationError?.message) {
      return locationError.message;
    }
    return 'Enable device GPS to calculate your road route here.';
  }, [
    currentUserMapLocation,
    isLoadingLocation,
    locationError?.code,
    locationError?.message,
    permissionDetails.state,
  ]);

  const destinationRoutes = useMemo<MemberDestinationRoute[]>(() => {
    if (!activeDestination || !currentUserMapLocation) return [];
    const suffix = `:${activeDestination.latitude.toFixed(4)},${activeDestination.longitude.toFixed(4)}:${travelMode}`;
    const options = routesByMemberKey[`${activeUser.id}${suffix}`];
    if (!options || options.length === 0) return [];
    const clampedAlt = Math.min(selectedAltRouteIndex, options.length - 1);
    return options.map((opt, idx) => ({
      ...opt,
      isSelected: idx === clampedAlt,
      isAlternative: idx !== clampedAlt,
    }));
  }, [
    activeDestination,
    activeUser.id,
    currentUserMapLocation,
    routesByMemberKey,
    selectedAltRouteIndex,
    travelMode,
  ]);

  const primaryMemberRouteOptions = destinationRoutes;

  const selectedPrimaryRoute = useMemo(
    () =>
      destinationRoutes.find((r) => r.isSelected) ??
      destinationRoutes[0] ??
      null,
    [destinationRoutes]
  );

  const activeNavState = useMemo<ActiveNavigationState | null>(() => {
    if (!navigationActive || !selectedPrimaryRoute || !currentUserMapLocation) {
      return null;
    }
    const evaluated = evaluateNavigationProgress({
      userLat: currentUserMapLocation.latitude,
      userLng: currentUserMapLocation.longitude,
      userHeading: currentLocation?.heading ?? null,
      userSpeedMps: currentLocation?.speed ?? null,
      gpsAccuracyMeters: currentLocation?.accuracy ?? null,
      previousHeadingDegrees: navLastHeadingRef.current,
      routeCoordinates: selectedPrimaryRoute.coordinates,
      totalDistanceMeters: selectedPrimaryRoute.distanceMeters,
      totalDurationSeconds: selectedPrimaryRoute.durationSeconds,
      steps: selectedPrimaryRoute.steps,
      previousStepIndex: navStepIndex,
    });
    if (evaluated.estimatedHeadingDegrees != null) {
      navLastHeadingRef.current = evaluated.estimatedHeadingDegrees;
    }
    return evaluated;
  }, [
    currentLocation?.accuracy,
    currentLocation?.heading,
    currentLocation?.speed,
    currentUserMapLocation,
    navStepIndex,
    navigationActive,
    selectedPrimaryRoute,
  ]);

  useEffect(() => {
    setFullScreenNavigation(navigationActive);
    return () => {
      setFullScreenNavigation(false);
    };
  }, [navigationActive, setFullScreenNavigation]);

  useEffect(() => {
    if (navigationActive && (!activeDestination || !currentUserMapLocation)) {
      setNavigationActive(false);
      navOffRouteCountRef.current = 0;
      navLastHeadingRef.current = null;
    }
  }, [activeDestination, currentUserMapLocation, navigationActive]);

  const handleUserMapGestureStart = useCallback(() => {
    if (navigationActive && navFollowCameraRef.current) {
      navFollowCameraRef.current = false;
      setIsNavFollowing(false);
    }
  }, [navigationActive]);

  useEffect(() => {
    if (!navigationActive || !activeNavState || !currentUserMapLocation) {
      return;
    }
    if (activeNavState.activeStepIndex !== navStepIndex) {
      setNavStepIndex(activeNavState.activeStepIndex);
    }
    const rerouteDecision = shouldTriggerOffRouteRecalculation({
      distanceFromRouteMeters: activeNavState.distanceFromRouteMeters,
      accuracyMeters: currentLocation?.accuracy ?? null,
      consecutiveOffRouteCount: navOffRouteCountRef.current,
      lastRecalculatedAt: navLastRecalcAtRef.current,
    });
    navOffRouteCountRef.current = rerouteDecision.nextConsecutiveCount;
    if (rerouteDecision.shouldRecalculate && !isCalculatingRoutes) {
      navLastRecalcAtRef.current = Date.now();
      routeCacheRef.current = {};
      clearCachedRoadRoutes?.();
      setRouteRetryNonce((n) => n + 1);
    }
  }, [
    activeNavState,
    clearCachedRoadRoutes,
    currentLocation?.accuracy,
    currentUserMapLocation,
    isCalculatingRoutes,
    navStepIndex,
    navigationActive,
  ]);

  // Trigger navigation camera follow ONLY on GPS coordinate / heading updates while user is not exploring
  useEffect(() => {
    if (
      !navigationActive ||
      !navFollowCameraRef.current ||
      !currentUserMapLocation ||
      !activeNavState
    ) {
      return;
    }
    mapRef.current?.followLocation?.(
      currentUserMapLocation.latitude,
      currentUserMapLocation.longitude,
      activeNavState.estimatedHeadingDegrees ?? undefined,
      { isNavigation: true, zoom: 17.5, pitch: 40 }
    );
  }, [
    activeNavState?.estimatedHeadingDegrees,
    currentUserMapLocation?.latitude,
    currentUserMapLocation?.longitude,
    navigationActive,
  ]);

  const handleToggleQuickActions = useCallback(() => {
    if (Platform.OS !== 'web') {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setQuickActionsExpanded((prev) => !prev);
  }, []);

  const handleStartNavigation = useCallback(() => {
    if (!selectedPrimaryRoute || !currentUserMapLocation) {
      showToast(
        'Route Not Ready',
        'Enable device GPS and select a valid destination route first.',
        'warning'
      );
      return;
    }

    const fixAgeMs = currentLocation?.timestamp
      ? Math.max(0, Date.now() - currentLocation.timestamp)
      : Infinity;
    const isCoarseAccuracy =
      typeof currentLocation?.accuracy === 'number' &&
      currentLocation.accuracy > 60;
    if (fixAgeMs > 8000 || isCoarseAccuracy) {
      if (isCoarseAccuracy) {
        showToast(
          'Refining GPS Signal',
          `Current accuracy is ~${Math.round(currentLocation.accuracy!)} m. Locking onto a sharper fix...`,
          'info'
        );
      }
      refreshLocation({
        highAccuracy: true,
        refinePoorAccuracy: true,
      }).catch(() => undefined);
    }

    setSheetExpanded(false);
    setRoomDropdownOpen(false);
    setNavStepIndex(0);
    navOffRouteCountRef.current = 0;
    navLastRecalcAtRef.current = 0;
    navLastHeadingRef.current = null;
    navFollowCameraRef.current = true;
    setIsNavFollowing(true);
    setNavigationActive(true);
    const initialState = evaluateNavigationProgress({
      userLat: currentUserMapLocation.latitude,
      userLng: currentUserMapLocation.longitude,
      userHeading: currentLocation?.heading ?? null,
      userSpeedMps: currentLocation?.speed ?? null,
      gpsAccuracyMeters: currentLocation?.accuracy ?? null,
      previousHeadingDegrees: null,
      routeCoordinates: selectedPrimaryRoute.coordinates,
      totalDistanceMeters: selectedPrimaryRoute.distanceMeters,
      totalDurationSeconds: selectedPrimaryRoute.durationSeconds,
      steps: selectedPrimaryRoute.steps,
      previousStepIndex: 0,
    });
    if (initialState.estimatedHeadingDegrees != null) {
      navLastHeadingRef.current = initialState.estimatedHeadingDegrees;
    }
    mapRef.current?.followLocation?.(
      currentUserMapLocation.latitude,
      currentUserMapLocation.longitude,
      initialState.estimatedHeadingDegrees ?? undefined,
      { isNavigation: true, zoom: 17.5, pitch: 40 }
    );
  }, [
    currentLocation?.accuracy,
    currentLocation?.heading,
    currentLocation?.speed,
    currentLocation?.timestamp,
    currentUserMapLocation,
    refreshLocation,
    selectedPrimaryRoute,
    showToast,
  ]);

  const handleExitNavigation = useCallback(() => {
    setNavigationActive(false);
    setNavStepIndex(0);
    navOffRouteCountRef.current = 0;
    navLastHeadingRef.current = null;
    navFollowCameraRef.current = true;
    setIsNavFollowing(true);
    mapRef.current?.resetNorth();
  }, []);

  const activeBannerRouteError =
    routeErrorsByUserId[activeUser.id] ?? routeError ?? null;

  const canClearDestination = Boolean(
    activeRoom &&
      activeDestination &&
      !isViewingDistinctChatTarget &&
      (activeRoom.currentUserRole === 'ADMIN' ||
        activeRoom.createdByUserId === activeUser.id ||
        activeDestination.sharedByUserId === activeUser.id)
  );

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

  const handleConfirmMapDestination = async (place: ResolvedDestinationPlace) => {
    if (!activeRoom) return;
    const response = await destinationApiService.shareRoomDestination(activeRoom.id, {
      name: place.name,
      address: place.address,
      placeId: place.placeId,
      latitude: place.latitude,
      longitude: place.longitude,
    });
    routeCacheRef.current = {};
    clearCachedRoadRoutes?.();
    setChatTargetDestination(null);
    setSelectedAltRouteIndex(0);
    setRoomDestination(activeRoom.id, response.destination);
    showToast('Target Location Shared', `Route set to "${place.name}" for ${activeRoom.name}.`, 'success');
    setTimeout(() => mapRef.current?.fitAllMembers(), 180);
  };

  const handleConfirmMapCurrentGpsDestination = async (label: string, note: string) => {
    if (!activeRoom) return;
    if (!currentLocation) {
      throw new Error('Enable device GPS first to share your current location as the room target.');
    }
    const cleanName = label.trim() || 'Shared Meetup Target';
    const cleanAddress = note.trim() || `${formatLatitude(currentLocation.latitude, 5)}, ${formatLongitude(currentLocation.longitude, 5)}`;
    const response = await destinationApiService.shareRoomDestination(activeRoom.id, {
      name: cleanName,
      address: cleanAddress,
      placeId: null,
      latitude: currentLocation.latitude,
      longitude: currentLocation.longitude,
    });
    routeCacheRef.current = {};
    clearCachedRoadRoutes?.();
    setChatTargetDestination(null);
    setSelectedAltRouteIndex(0);
    setRoomDestination(activeRoom.id, response.destination);
    showToast('Target Location Shared', `Route set to "${cleanName}" for ${activeRoom.name}.`, 'success');
    setTimeout(() => mapRef.current?.fitAllMembers(), 180);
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

  useEffect(() => {
    if (!backgroundTrackingStatus?.powerSaveMode && dismissedBatteryAdvisory) {
      setDismissedBatteryAdvisory(false);
    }
  }, [backgroundTrackingStatus?.powerSaveMode, dismissedBatteryAdvisory]);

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
    const bgEval = resolveBackgroundWarningState({
      platform:
        Platform.OS === 'ios'
          ? 'ios'
          : Platform.OS === 'android'
          ? 'android'
          : 'web',
      backgroundTrackingEnabled,
      isSharingEnabled,
      foregroundGranted: permissionDetails.granted,
      preciseLocationEnabled: isPreciseLocationEnabled,
      backgroundGranted: permissionDetails.backgroundGranted,
      networkConnected: isNetworkConnected,
      status: backgroundTrackingStatus,
    });

    if (bgEval.kind === 'NONE') {
      return null;
    }
    if (bgEval.kind === 'BATTERY_ADVISORY' && dismissedBatteryAdvisory) {
      return null;
    }

    return {
      title: bgEval.title ?? 'Background Tracking Notice',
      message: bgEval.message ?? '',
      primaryLabel: bgEval.primaryLabel ?? null,
      onPrimary:
        bgEval.actionType === 'LOCATION_SETTINGS'
          ? () => handleOpenSettings(false)
          : bgEval.actionType === 'BATTERY_SETTINGS'
          ? () => {
              backgroundLocationCoordinator
                .openBatteryOptimizationSettings()
                .catch(() => handleOpenSettings(false));
            }
          : bgEval.actionType === 'RETRY_SERVICE'
          ? () => {
              retryBackgroundService?.().catch(() => undefined);
            }
          : undefined,
      secondaryLabel: bgEval.secondaryLabel ?? null,
      onSecondary:
        bgEval.kind === 'BATTERY_ADVISORY'
          ? () => setDismissedBatteryAdvisory(true)
          : bgEval.kind === 'SERVICE_PAUSED'
          ? () => {
              backgroundLocationCoordinator
                .openBatteryOptimizationSettings()
                .catch(() => handleOpenSettings(false));
            }
          : undefined,
    };
  }, [
    backgroundTrackingEnabled,
    backgroundTrackingStatus,
    currentLocation,
    dismissedBatteryAdvisory,
    handleManualRefresh,
    handleOpenSettings,
    hasResolvedInitialPermission,
    isNetworkConnected,
    isPreciseLocationEnabled,
    isSharingEnabled,
    locationError,
    openConsentPrompt,
    permissionDetails.backgroundGranted,
    permissionDetails.granted,
    permissionDetails.state,
    permissionDetails.supported,
    retryBackgroundService,
    staleLocation,
  ]);

  return (
    <View style={styles.root}>
      <StatusBar style={mapType === 'satellite' || theme.isDark ? 'light' : 'dark'} />

      {/* Google Maps Layer (Defaults to Satellite View) */}
      <InteractiveMap
        ref={mapRef}
        roomId={activeRoom?.id ?? selectedRoomId ?? route.params?.roomId ?? null}
        markers={markers}
        currentUserLocation={currentUserMapLocation}
        selectedUserId={selectedUserId}
        mapType={mapType}
        bottomPadding={navigationActive ? Math.max(insets.bottom, 16) + 128 : floatingNavClearance + sheetHeight}
        activeDestination={activeDestination}
        destinationRoutes={destinationRoutes}
        onPressDestination={(dest) =>
          mapRef.current?.focusOnLocation(dest.latitude, dest.longitude)
        }
        onSelectMember={handleSelectMember}
        onSelectCluster={(memberIds) => setClusterMemberIds(memberIds)}
        onSelectRouteIndex={(routeIndex) => {
          if (routeIndex >= 0 && routeIndex < primaryMemberRouteOptions.length) {
            setSelectedAltRouteIndex(routeIndex);
          }
        }}
        onCompassChange={setCompassState}
        onUserGestureStart={handleUserMapGestureStart}
      />

      {navigationActive && activeNavState && activeDestination ? (
        <TurnByTurnNavigationOverlay
          destinationName={activeDestination.name}
          destinationAddress={activeDestination.address}
          travelMode={travelMode}
          navState={activeNavState}
          routeOptions={primaryMemberRouteOptions}
          isRecalculating={isCalculatingRoutes}
          isFollowingCamera={isNavFollowing}
          bearingDegrees={compassState.bearing}
          onResetNorth={() => mapRef.current?.resetNorth()}
          onSelectRouteIndex={(routeIndex) => {
            setSelectedAltRouteIndex(routeIndex);
            setNavStepIndex(0);
          }}
          onRecenter={() => {
            navFollowCameraRef.current = true;
            setIsNavFollowing(true);
            if (currentUserMapLocation) {
              mapRef.current?.followLocation?.(
                currentUserMapLocation.latitude,
                currentUserMapLocation.longitude,
                activeNavState.estimatedHeadingDegrees ?? undefined,
                { isNavigation: true, zoom: 17.5, pitch: 40 }
              );
            }
          }}
          onExit={handleExitNavigation}
        />
      ) : null}

      {/* Top Overlay: Stitch Room Switcher Pill + Satellite/Normal Toggle + Floating Action Strip */}
      {!navigationActive ? (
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
                      setChatTargetDestination(null);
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
            onPress={handleToggleQuickActions}
            accessibilityRole="button"
            accessibilityLabel={
              quickActionsExpanded ? 'Collapse quick actions' : 'Expand quick actions'
            }
            accessibilityState={{ expanded: quickActionsExpanded }}
            testID="map-quick-actions-toggle"
            style={[
              styles.roomChip,
              theme.shadows.card,
              quickActionsExpanded && {
                borderColor: theme.colors.accentPrimary,
              },
            ]}
          >
            <Ionicons
              name={quickActionsExpanded ? 'chevron-back-outline' : 'grid-outline'}
              size={14}
              color={theme.colors.accentSecondary}
            />
            <Text style={styles.roomChipText}>
              {quickActionsExpanded ? 'Actions' : 'Quick Actions'}
            </Text>
          </TouchableOpacity>

          {quickActionsExpanded ? (
            <>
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
            </>
          ) : null}

          {activeRoom ? (
            <TouchableOpacity
              onPress={() => setDestPickerOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Set shared room target location"
              testID="map-set-destination-btn"
              style={[styles.roomChip, theme.shadows.card]}
            >
              <Ionicons
                name="flag-outline"
                size={14}
                color={theme.colors.accentOrange}
              />
              <Text style={styles.roomChipText}>
                {activeDestination ? 'Change Target' : 'Set Target'}
              </Text>
            </TouchableOpacity>
          ) : null}
        </ScrollView>

        {activeDestination && (activeRoom || chatTargetDestination) ? (
          <View
            style={[
              styles.destinationBannerWrap,
              theme.shadows.card,
            ]}
            testID="map-destination-banner"
          >
            <View style={styles.destinationTopRow}>
              <View style={styles.pinnedLeft}>
                <Ionicons name="flag" size={16} color={theme.colors.accentOrange} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pinnedTitle} numberOfLines={1}>
                    {activeDestination.name}
                  </Text>
                  <Text style={styles.pinnedCoords} numberOfLines={2}>
                    {selectedPrimaryRoute
                      ? `Your Route · ${formatRouteDistance(
                          selectedPrimaryRoute.distanceMeters
                        )} · ${formatRouteEta(
                          selectedPrimaryRoute.durationSeconds
                        )} · ${primaryMemberRouteOptions.length} alt route${
                          primaryMemberRouteOptions.length === 1 ? '' : 's'
                        } (${selectedPrimaryRoute.source.toUpperCase()})`
                      : isCalculatingRoutes
                      ? 'Calculating your road route...'
                      : activeBannerRouteError
                      ? activeBannerRouteError
                      : !currentUserMapLocation && selfGpsStatusHint
                      ? selfGpsStatusHint
                      : activeDestination.address ||
                        `${formatLatitude(activeDestination.latitude, 4)}, ${formatLongitude(
                          activeDestination.longitude,
                          4
                        )}`}
                  </Text>
                </View>
              </View>
              {isCalculatingRoutes && !selectedPrimaryRoute ? (
                <ActivityIndicator
                  size="small"
                  color={theme.colors.accentOrange}
                  testID="map-route-loading"
                />
              ) : null}
              <TouchableOpacity
                onPress={() => mapRef.current?.fitAllMembers()}
                style={styles.pinnedFocusBtn}
                testID="map-destination-fit-btn"
              >
                <Text style={styles.pinnedFocusText}>Fit Route</Text>
              </TouchableOpacity>
              {!isViewOnlyTarget && selectedPrimaryRoute && selectedPrimaryRoute.coordinates.length >= 2 ? (
                <TouchableOpacity
                  onPress={handleStartNavigation}
                  testID="map-start-navigation-btn"
                  accessibilityRole="button"
                  accessibilityLabel="Start turn-by-turn navigation"
                  style={[
                    styles.pinnedFocusBtn,
                    {
                      backgroundColor: theme.colors.accentPrimary,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                    },
                  ]}
                >
                  <Ionicons name="navigate" size={11} color={theme.colors.onPrimary} />
                  <Text
                    style={[
                      styles.pinnedFocusText,
                      { color: theme.colors.onPrimary },
                    ]}
                  >
                    Start
                  </Text>
                </TouchableOpacity>
              ) : null}
              {isViewOnlyTarget ? (
                <TouchableOpacity
                  onPress={() =>
                    setChatTargetDestination((prev) =>
                      prev ? { ...prev, action: 'directions' } : prev
                    )
                  }
                  testID="map-start-directions-btn"
                  style={[
                    styles.pinnedFocusBtn,
                    { backgroundColor: theme.colors.accentOrange },
                  ]}
                >
                  <Text
                    style={[
                      styles.pinnedFocusText,
                      { color: theme.colors.white },
                    ]}
                  >
                    Directions
                  </Text>
                </TouchableOpacity>
              ) : null}
              {isViewingDistinctChatTarget ? (
                <TouchableOpacity
                  onPress={() => setChatTargetDestination(null)}
                  accessibilityLabel="Dismiss selected chat location"
                  testID="map-chat-target-dismiss-btn"
                >
                  <Ionicons
                    name="close"
                    size={16}
                    color={theme.colors.textSecondary}
                  />
                </TouchableOpacity>
              ) : canClearDestination && activeRoom ? (
                <TouchableOpacity
                  onPress={() => {
                    clearRoomDestination(activeRoom.id)
                      .then(() => {
                        setChatTargetDestination(null);
                      })
                      .catch((err) =>
                        showToast(
                          'Unable to Clear',
                          err instanceof Error
                            ? err.message
                            : 'Could not remove destination.',
                          'error'
                        )
                      );
                  }}
                  accessibilityLabel="Clear shared destination"
                  testID="map-destination-clear-btn"
                >
                  <Ionicons
                    name="close"
                    size={16}
                    color={theme.colors.textSecondary}
                  />
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Travel Mode Switcher & Alternative Road Routes */}
            <View style={styles.routeControlsRow}>
              <View style={styles.travelModeGroup}>
                {(
                  [
                    { key: 'driving', label: 'Drive', icon: 'car-outline' },
                    { key: 'walking', label: 'Walk', icon: 'walk-outline' },
                    { key: 'bicycling', label: 'Bike', icon: 'bicycle-outline' },
                  ] as Array<{
                    key: TravelMode;
                    label: string;
                    icon: keyof typeof Ionicons.glyphMap;
                  }>
                ).map((modeOpt) => {
                  const active = travelMode === modeOpt.key;
                  return (
                    <TouchableOpacity
                      key={modeOpt.key}
                      onPress={() => {
                        setSelectedAltRouteIndex(0);
                        setTravelMode(modeOpt.key);
                      }}
                      testID={`map-travel-mode-${modeOpt.key}`}
                      style={[
                        styles.travelModeChip,
                        active && styles.travelModeChipActive,
                      ]}
                    >
                      <Ionicons
                        name={modeOpt.icon}
                        size={12}
                        color={active ? theme.colors.onPrimary : theme.colors.textSecondary}
                      />
                      <Text
                        style={[
                          styles.travelModeText,
                          active && styles.travelModeTextActive,
                        ]}
                      >
                        {modeOpt.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {activeBannerRouteError ? (
                <TouchableOpacity
                  onPress={() => {
                    routeCacheRef.current = {};
                    clearCachedRoadRoutes?.();
                    setRouteError(null);
                    setRouteErrorsByUserId({});
                    setRouteRetryNonce((n) => n + 1);
                  }}
                  testID="map-route-retry-btn"
                  style={styles.routeRetryBtn}
                >
                  <Ionicons name="refresh" size={12} color={theme.colors.danger} />
                  <Text style={styles.routeRetryText}>Retry route</Text>
                </TouchableOpacity>
              ) : !currentUserMapLocation && !isCalculatingRoutes ? (
                <TouchableOpacity
                  onPress={() => {
                    if (permissionDetails.state === 'PERMANENTLY_DENIED') {
                      openDeviceSettings();
                    } else {
                      handleManualRefresh();
                    }
                  }}
                  testID="map-route-enable-gps-btn"
                  style={styles.pinnedFocusBtn}
                >
                  <Text style={styles.pinnedFocusText}>Enable GPS</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {!currentUserMapLocation ? (
              <View
                testID="map-self-route-gps-prompt"
                style={[
                  styles.altRoutePill,
                  {
                    borderColor: theme.colors.accentOrange,
                    backgroundColor: theme.colors.backgroundSecondary,
                    alignSelf: 'flex-start',
                  },
                ]}
              >
                <Ionicons
                  name="locate-outline"
                  size={11}
                  color={theme.colors.accentOrange}
                />
                <Text style={styles.altRoutePillText} numberOfLines={1}>
                  Enable GPS to view your personal road route
                </Text>
              </View>
            ) : null}

            {primaryMemberRouteOptions.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.altRoutesRow}
              >
                {primaryMemberRouteOptions.map((opt, idx) => {
                  const selected = Boolean(opt.isSelected);
                  return (
                    <TouchableOpacity
                      key={opt.routeId || `alt-${idx}`}
                      onPress={() => setSelectedAltRouteIndex(idx)}
                      testID={`map-alt-route-${idx}`}
                      style={[
                        styles.altRoutePill,
                        selected && {
                          borderColor: opt.color,
                          backgroundColor: `${opt.color}1C`,
                        },
                      ]}
                    >
                      <View
                        style={[styles.altRouteSwatch, { backgroundColor: opt.color }]}
                      />
                      <Text style={styles.altRoutePillText} numberOfLines={1}>
                        {idx === 0 ? 'Fastest' : `Alt ${idx}`} ·{' '}
                        {formatRouteDistance(opt.distanceMeters)} ·{' '}
                        {formatRouteEta(opt.durationSeconds)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}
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
          <View style={styles.weakAccuracyWrap}>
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
            {currentLocation.accuracy !== null &&
            currentLocation.accuracy > 65 &&
            permissionDetails.granted &&
            isPreciseLocationEnabled ? (
              <TouchableOpacity
                onPress={handleManualRefresh}
                testID="map-weak-gps-retry-btn"
                style={[styles.gpsPrimaryAction, styles.accuracyChip]}
              >
                <Text style={styles.gpsPrimaryActionText}>
                  Retry High-Accuracy GPS
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </SafeAreaView>
      ) : null}

      {/* Right Map Zoom, Recenter & Refresh Controls */}
      {!navigationActive ? (
      <View
        style={[
          styles.controlsOverlay,
          {
            bottom: Math.min(
              Math.max(floatingNavClearance + sheetHeight + 12, floatingNavClearance + 92),
              Math.max(floatingNavClearance + 112, windowHeight - 360)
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
          bearingDegrees={compassState.bearing}
          pitchDegrees={compassState.pitch}
          onResetNorth={() => mapRef.current?.resetNorth()}
        />
      </View>
      ) : null}

      {/* Bottom Sheet: Positioned safely above Instagram-style floating bottom pill */}
      {!navigationActive ? (
      <View
        style={[styles.sheetOverlay, { bottom: floatingNavClearance }]}
        pointerEvents="box-none"
      >
        <MapMemberSheet
          roomName={activeRoom?.name ?? 'Current Device GPS'}
          members={liveMembers}
          locationsByUserId={roomMapLocationsByUserId}
          currentUserDeviceLocation={currentUserMapLocation}
          isSelfSharing={isSharingEnabled}
          isLoadingLocation={isLoadingLocation}
          isLoadingMembers={isLoadingRooms}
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
      ) : null}

      {activeRoom ? (
        <DestinationPickerModal
          visible={destPickerOpen}
          roomId={activeRoom.id}
          currentUserMember={currentUserMember}
          currentCoordinates={
            currentLocation
              ? { latitude: currentLocation.latitude, longitude: currentLocation.longitude }
              : null
          }
          currentAccuracyMeters={currentLocation?.accuracy ?? null}
          onClose={() => setDestPickerOpen(false)}
          onConfirmDestination={handleConfirmMapDestination}
          onConfirmCurrentGpsPin={handleConfirmMapCurrentGpsDestination}
        />
      ) : null}

      <Modal
        visible={Boolean(clusterMemberIds && clusterMemberIds.length > 0)}
        transparent
        animationType="fade"
        onRequestClose={() => setClusterMemberIds(null)}
        testID="map-cluster-picker-modal"
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setClusterMemberIds(null)}
          style={styles.clusterBackdrop}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={() => undefined}
            style={[styles.clusterCard, theme.shadows.floating]}
          >
            <View style={styles.clusterHeaderRow}>
              <Text style={styles.clusterTitle}>
                Nearby Crew Members (
                {markers.filter((m) => clusterMemberIds?.includes(m.member.userId)).length})
              </Text>
              <TouchableOpacity
                onPress={() => setClusterMemberIds(null)}
                accessibilityLabel="Close nearby members list"
                testID="map-cluster-close-btn"
              >
                <Ionicons name="close" size={18} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.clusterList}>
              {markers
                .filter((m) => clusterMemberIds?.includes(m.member.userId))
                .map((entry) => {
                  const statusText = !entry.member.isSharingLocation
                    ? 'Sharing off'
                    : entry.member.locationStatus === 'LIVE'
                    ? 'Live GPS'
                    : entry.member.locationStatus === 'STALE'
                    ? 'Stale GPS'
                    : entry.member.locationStatus === 'BUFFERED'
                    ? 'Buffered'
                    : 'Offline';
                  const accLabel =
                    typeof entry.location.accuracyMeters === 'number'
                      ? ` · ±${Math.round(entry.location.accuracyMeters)}m`
                      : '';
                  return (
                    <TouchableOpacity
                      key={entry.member.userId}
                      onPress={() => {
                        setClusterMemberIds(null);
                        handleSelectMember(entry.member.userId);
                      }}
                      testID={`map-cluster-member-${entry.member.userId}`}
                      style={styles.clusterMemberRow}
                    >
                      <Avatar
                        initials={entry.member.user.avatarInitials}
                        color={entry.member.markerColor}
                        imageUrl={entry.member.user.profileImageUrl}
                        size={38}
                        isOnline={
                          entry.member.isSharingLocation &&
                          entry.member.locationStatus === 'LIVE'
                        }
                      />
                      <View style={styles.clusterMemberMeta}>
                        <Text style={styles.clusterMemberName} numberOfLines={1}>
                          {entry.isCurrentUser
                            ? `${entry.member.user.fullName} (You)`
                            : entry.member.user.fullName}
                        </Text>
                        <Text style={styles.clusterMemberStatus} numberOfLines={1}>
                          {statusText}
                          {accLabel}
                        </Text>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={theme.colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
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
    destinationBanner: {
      borderColor: theme.colors.accentOrange,
    },
    destinationBannerWrap: {
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.accentOrange,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: spacing.xs + 4,
      gap: 6,
    },
    destinationTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    routeControlsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    travelModeGroup: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    travelModeChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radius.full,
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      backgroundColor: theme.colors.backgroundSecondary,
    },
    travelModeChipActive: {
      backgroundColor: theme.colors.accentPrimary,
      borderColor: theme.colors.accentPrimary,
    },
    travelModeText: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.colors.textSecondary,
    },
    travelModeTextActive: {
      color: theme.colors.onPrimary,
    },
    routeRetryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radius.full,
      paddingHorizontal: 9,
      paddingVertical: 4,
      backgroundColor: theme.colors.dangerSoft,
    },
    routeRetryText: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.colors.danger,
    },
    altRoutesRow: {
      gap: 6,
      paddingVertical: 1,
    },
    altRoutePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      backgroundColor: theme.colors.backgroundSecondary,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    altRouteSwatch: {
      width: 9,
      height: 9,
      borderRadius: 5,
    },
    altRoutePillText: {
      fontSize: 11,
      fontWeight: '700',
      color: theme.colors.textPrimary,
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
    weakAccuracyWrap: {
      gap: spacing.xs,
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
      left: spacing.sm,
      right: spacing.sm,
      bottom: 84,
      zIndex: 55,
    },
    clusterBackdrop: {
      flex: 1,
      backgroundColor: 'rgba(20, 24, 21, 0.42)',
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    clusterCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      maxHeight: '62%',
      gap: spacing.sm,
    },
    clusterHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.divider,
    },
    clusterTitle: {
      color: theme.colors.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    clusterList: {
      flexGrow: 0,
    },
    clusterMemberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: theme.colors.divider,
    },
    clusterMemberMeta: {
      flex: 1,
      gap: 2,
    },
    clusterMemberName: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    clusterMemberStatus: {
      color: theme.colors.textSecondary,
      fontSize: 12,
    },
  });
