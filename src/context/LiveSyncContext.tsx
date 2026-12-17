import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import * as Battery from 'expo-battery';

async function readDeviceBatteryLevel(): Promise<number | null> {
  try {
    if (typeof Battery?.getBatteryLevelAsync !== 'function') {
      return null;
    }
    const level = await Battery.getBatteryLevelAsync();
    if (typeof level === 'number' && Number.isFinite(level) && level >= 0 && level <= 1) {
      return Math.round(level * 100);
    }
  } catch {
    // Battery API unavailable on simulator/restricted browser context
  }
  return null;
}
import {
  BatchSyncFlushResult,
  DeviceLocation,
  Location,
  LocationBroadcastEventDto,
  LocationUpdateRequestDto,
  MemberDestinationRoute,
  MemberLocationDto,
  MemberLocationStatus,
  NativeBackgroundSyncStatus,
  PresenceStatus,
  RoomDestination,
  RoomLocationSnapshotDto,
  SharingStatusDto,
  TravelMode,
  WebSocketConnectionState,
} from '../types';
import {
  backgroundLocationCoordinator,
  backgroundTrackingStorage,
  destinationApiService,
  evaluateLocationTransmission,
  FRESH_LOCATION_MAX_AGE_MS,
  locationApiService,
  locationPermissionService,
  locationWebSocketClient,
  mapStatusToPresence,
  memberLocationDtoToMapLocation,
  offlineLocationQueue,
  refreshAccessTokenSingleFlight,
  resolveApiBaseUrl,
  tokenStorage,
  validateDeviceLocation,
} from '../services';
import { useAuth } from './AuthContext';
import { useCrew } from './CrewContext';
import { useLocationContext } from './LocationContext';
import { useToast } from './ToastContext';

const LOCAL_STALE_THRESHOLD_MS = 45000;
const LOCAL_OFFLINE_THRESHOLD_MS = 120000;
const FOREGROUND_KEEPALIVE_CHECK_MS = 10000;
const SESSION_ROUTE_CACHE_TTL_MS = 3 * 60 * 1000;

export interface SessionRouteCacheEntry {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  mode: TravelMode;
  fetchedAt: number;
  routes: MemberDestinationRoute[];
}

export interface MemberPresenceSummary {
  presenceStatus: PresenceStatus;
  locationStatus: MemberLocationStatus;
  isSharingLocation: boolean;
  isOnline: boolean;
  lastSeenAt: string;
}

async function readDeviceBatteryFast(): Promise<number | null> {
  return Promise.race([
    readDeviceBatteryLevel(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 120)),
  ]);
}

interface LiveSyncContextValue {
  isSharingEnabled: boolean;
  isTogglingSharing: boolean;
  sharingStatus: SharingStatusDto | null;
  wsConnectionState: WebSocketConnectionState;
  syncError: string | null;
  lastSyncedAt: string | null;
  pendingOfflineCount: number;
  isFlushingOfflineQueue: boolean;
  backgroundTrackingEnabled?: boolean;
  setBackgroundTrackingEnabled?: (enabled: boolean) => Promise<boolean>;
  retryBackgroundService?: () => Promise<boolean>;
  backgroundTrackingStatus: NativeBackgroundSyncStatus | null;
  roomSnapshotsByRoomId: Record<string, RoomLocationSnapshotDto>;
  roomLocationsByRoomId: Record<string, Record<string, MemberLocationDto>>;
  roomDestinationsByRoomId: Record<string, RoomDestination | null>;
  memberLocationsByUserId: Record<string, MemberLocationDto>;
  memberMapLocationsByUserId: Record<string, Location>;
  memberPresenceByUserId: Record<string, MemberPresenceSummary>;
  getRoomMemberLocations: (roomId: string) => Record<string, MemberLocationDto>;
  getRoomMapLocations: (roomId: string) => Record<string, Location>;
  getRoomMemberPresence: (roomId: string) => Record<string, MemberPresenceSummary>;
  getRoomDestination: (roomId: string) => RoomDestination | null;
  setRoomDestination: (roomId: string, destination: RoomDestination | null) => void;
  clearRoomDestination: (roomId: string) => Promise<void>;
  getCachedRoadRoutes: (cacheKey: string) => SessionRouteCacheEntry | null;
  setCachedRoadRoutes: (cacheKey: string, entry: SessionRouteCacheEntry) => void;
  clearCachedRoadRoutes: () => void;
  startLocationSharing: () => Promise<boolean>;
  stopLocationSharing: () => Promise<boolean>;
  refreshSharingStatus: () => Promise<SharingStatusDto | null>;
  refreshRoomLocations: (roomId: string) => Promise<RoomLocationSnapshotDto | null>;
  resyncAllSubscribedRooms: () => Promise<void>;
  flushOfflineQueueNow: () => Promise<BatchSyncFlushResult>;
  refreshBackgroundSyncStatus: () => Promise<NativeBackgroundSyncStatus>;
  clearSyncError: () => void;
}

const LiveSyncContext = createContext<LiveSyncContextValue | undefined>(undefined);

const EMPTY_MEMBER_DTOS: Record<string, MemberLocationDto> = {};
const EMPTY_MAP_LOCATIONS: Record<string, Location> = {};
const EMPTY_PRESENCE_MAP: Record<string, MemberPresenceSummary> = {};

function isSameDestination(
  a: RoomDestination | null | undefined,
  b: RoomDestination | null | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.roomId === b.roomId &&
    a.latitude === b.latitude &&
    a.longitude === b.longitude &&
    a.name === b.name &&
    (a.address ?? null) === (b.address ?? null) &&
    (a.updatedAt ?? null) === (b.updatedAt ?? null)
  );
}

function sanitizeIncomingMemberDto(dto: MemberLocationDto): MemberLocationDto {
  if (dto.latitude === null || dto.longitude === null) {
    return dto;
  }
  const coordsValid =
    Number.isFinite(dto.latitude) &&
    Number.isFinite(dto.longitude) &&
    dto.latitude >= -90 &&
    dto.latitude <= 90 &&
    dto.longitude >= -180 &&
    dto.longitude <= 180;

  if (coordsValid) {
    return dto;
  }
  return {
    ...dto,
    latitude: null,
    longitude: null,
    accuracy: null,
    quality: 'UNAVAILABLE',
    altitude: null,
    speed: null,
    heading: null,
    status: dto.sharingEnabled ? 'LOCATION_UNAVAILABLE' : 'SHARING_DISABLED',
    online: false,
  };
}

function shouldAcceptIncomingMemberDto(
  existing: MemberLocationDto | undefined,
  incoming: MemberLocationDto,
  forceOverride: boolean
): boolean {
  if (forceOverride || !existing) {
    return true;
  }
  const incomingSeq = incoming.updateSequence ?? 0;
  const existingSeq = existing.updateSequence ?? 0;
  if (incomingSeq > 0 && existingSeq > 0 && incomingSeq < existingSeq) {
    return false;
  }
  if (incoming.deviceTimestamp && existing.deviceTimestamp) {
    const incomingMs = Date.parse(incoming.deviceTimestamp);
    const existingMs = Date.parse(existing.deviceTimestamp);
    if (!Number.isNaN(incomingMs) && !Number.isNaN(existingMs) && incomingMs < existingMs) {
      return false;
    }
  }
  return true;
}

function computeEffectiveMemberStatus(
  dto: MemberLocationDto,
  nowMs: number
): MemberLocationStatus {
  if (!dto.sharingEnabled || dto.status === 'SHARING_DISABLED') {
    return 'SHARING_DISABLED';
  }
  if (dto.status === 'OFFLINE') {
    return 'OFFLINE';
  }
  if (
    dto.latitude === null ||
    dto.longitude === null ||
    dto.status === 'LOCATION_UNAVAILABLE'
  ) {
    return 'LOCATION_UNAVAILABLE';
  }

  const refTimeStr = dto.serverReceivedAt ?? dto.deviceTimestamp;
  const refMs = refTimeStr ? Date.parse(refTimeStr) : NaN;
  if (Number.isNaN(refMs)) {
    return dto.status;
  }

  const ageMs = Math.max(0, nowMs - refMs);
  if (ageMs >= LOCAL_OFFLINE_THRESHOLD_MS) {
    return 'OFFLINE';
  }
  if (ageMs >= LOCAL_STALE_THRESHOLD_MS) {
    return 'STALE';
  }
  return dto.status;
}

export const LiveSyncProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isAuthenticated } = useAuth();
  const {
    rooms,
    refreshRooms,
    fetchRoomDetails,
    toggleLocationSharing: syncCrewSettingsSharing,
  } = useCrew();
  const {
    permissionDetails,
    currentLocation,
    appStateStatus,
    isNetworkConnected,
    acquireForegroundWatch,
    checkPermissionStatus,
    refreshLocation,
    openConsentPrompt,
  } = useLocationContext();
  const { showToast } = useToast();

  const [isSharingEnabled, setIsSharingEnabled] = useState(false);
  const [isTogglingSharing, setIsTogglingSharing] = useState(false);
  const [sharingStatus, setSharingStatus] = useState<SharingStatusDto | null>(null);
  const [wsConnectionState, setWsConnectionState] =
    useState<WebSocketConnectionState>('DISCONNECTED');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [isFlushingOfflineQueue, setIsFlushingOfflineQueue] = useState(false);
  const [backgroundTrackingEnabled, setBackgroundTrackingEnabledState] =
    useState<boolean>(false);
  const backgroundTrackingEnabledRef = useRef<boolean>(false);
  const [backgroundTrackingStatus, setBackgroundTrackingStatus] =
    useState<NativeBackgroundSyncStatus | null>(null);
  const [roomSnapshotsByRoomId, setRoomSnapshotsByRoomId] = useState<
    Record<string, RoomLocationSnapshotDto>
  >({});
  const [roomLocationsByRoomId, setRoomLocationsByRoomId] = useState<
    Record<string, Record<string, MemberLocationDto>>
  >({});
  const [roomDestinationsByRoomId, setRoomDestinationsByRoomId] = useState<
    Record<string, RoomDestination | null>
  >({});
  const [memberLocationsByUserId, setMemberLocationsByUserId] = useState<
    Record<string, MemberLocationDto>
  >({});
  const [stalenessTickNowMs, setStalenessTickNowMs] = useState<number>(() =>
    Date.now()
  );
  const sessionRouteCacheRef = useRef<Map<string, SessionRouteCacheEntry>>(
    new Map()
  );

  const getCachedRoadRoutes = useCallback(
    (cacheKey: string): SessionRouteCacheEntry | null => {
      const entry = sessionRouteCacheRef.current.get(cacheKey);
      if (!entry) return null;
      if (Date.now() - entry.fetchedAt > SESSION_ROUTE_CACHE_TTL_MS) {
        sessionRouteCacheRef.current.delete(cacheKey);
        return null;
      }
      return entry;
    },
    []
  );

  const setCachedRoadRoutes = useCallback(
    (cacheKey: string, entry: SessionRouteCacheEntry): void => {
      sessionRouteCacheRef.current.set(cacheKey, entry);
    },
    []
  );

  const clearCachedRoadRoutes = useCallback((): void => {
    sessionRouteCacheRef.current.clear();
  }, []);
  const [wsOnlineByUserId, setWsOnlineByUserId] = useState<
    Record<string, boolean>
  >({});

  const isMountedRef = useRef(true);
  const toggleInFlightRef = useRef<boolean>(false);
  const startPromiseRef = useRef<Promise<boolean> | null>(null);
  const stopPromiseRef = useRef<Promise<boolean> | null>(null);
  const lastSentLocationRef = useRef<DeviceLocation | null>(null);
  const lastSentAtRef = useRef<number | null>(null);
  const sequenceRef = useRef<number>(0);
  const transmitInFlightRef = useRef<boolean>(false);
  const prevWsStateRef = useRef<WebSocketConnectionState>('DISCONNECTED');
  const prevNetworkConnectedRef = useRef<boolean>(isNetworkConnected);
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;
  const isSharingEnabledRef = useRef(isSharingEnabled);
  isSharingEnabledRef.current = isSharingEnabled;
  const isNetworkConnectedRef = useRef(isNetworkConnected);
  isNetworkConnectedRef.current = isNetworkConnected;

  useEffect(() => {
    isMountedRef.current = true;
    backgroundTrackingStorage
      .getBackgroundTrackingEnabled()
      .then((enabled) => {
        if (!isMountedRef.current) return;
        backgroundTrackingEnabledRef.current = enabled;
        setBackgroundTrackingEnabledState(enabled);
      })
      .catch(() => undefined);
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearSyncError = useCallback(() => setSyncError(null), []);

  const mergeRoomMemberDto = useCallback(
    (roomId: string, rawDto: MemberLocationDto, forceOverride = false) => {
      const dto = sanitizeIncomingMemberDto(rawDto);
      setRoomLocationsByRoomId((prev) => {
        const roomMap = prev[roomId] ?? {};
        const existing = roomMap[dto.userId];
        if (!shouldAcceptIncomingMemberDto(existing, dto, forceOverride)) {
          return prev;
        }
        return {
          ...prev,
          [roomId]: {
            ...roomMap,
            [dto.userId]: dto,
          },
        };
      });
      setMemberLocationsByUserId((prev) => {
        const existing = prev[dto.userId];
        if (!shouldAcceptIncomingMemberDto(existing, dto, forceOverride)) {
          return prev;
        }
        return {
          ...prev,
          [dto.userId]: dto,
        };
      });
    },
    []
  );

  const mergeMemberDto = useCallback(
    (rawDto: MemberLocationDto, forceOverride = false) => {
      const dto = sanitizeIncomingMemberDto(rawDto);
      setMemberLocationsByUserId((prev) => {
        const existing = prev[dto.userId];
        if (!shouldAcceptIncomingMemberDto(existing, dto, forceOverride)) {
          return prev;
        }
        return {
          ...prev,
          [dto.userId]: dto,
        };
      });
      setRoomLocationsByRoomId((prev) => {
        const next: Record<string, Record<string, MemberLocationDto>> = {};
        let changed = false;
        roomsRef.current.forEach((room) => {
          const roomMap = prev[room.id] ?? {};
          const existing = roomMap[dto.userId];
          if (shouldAcceptIncomingMemberDto(existing, dto, forceOverride)) {
            changed = true;
            next[room.id] = {
              ...roomMap,
              [dto.userId]: existing
                ? { ...dto, markerColor: existing.markerColor || dto.markerColor }
                : dto,
            };
          } else {
            next[room.id] = roomMap;
          }
        });
        Object.keys(prev).forEach((rid) => {
          if (!next[rid]) {
            next[rid] = prev[rid];
          }
        });
        return changed ? next : prev;
      });
    },
    []
  );

  const refreshRoomLocations = useCallback(
    async (roomId: string): Promise<RoomLocationSnapshotDto | null> => {
      if (!isAuthenticated || !user) return null;
      try {
        const snapshot = await locationApiService.getRoomLocationsSnapshot(roomId);
        if (!isMountedRef.current) return null;

        const sanitizedMembers = snapshot.members.map(sanitizeIncomingMemberDto);
        const sanitizedSnapshot: RoomLocationSnapshotDto = {
          ...snapshot,
          members: sanitizedMembers,
        };

        setRoomSnapshotsByRoomId((prev) => ({
          ...prev,
          [roomId]: sanitizedSnapshot,
        }));
        if (snapshot.activeDestination !== undefined) {
          const nextDest = snapshot.activeDestination ?? null;
          setRoomDestinationsByRoomId((prev) =>
            isSameDestination(prev[roomId], nextDest)
              ? prev
              : { ...prev, [roomId]: nextDest }
          );
        }
        setRoomLocationsByRoomId((prev) => {
          const roomMap: Record<string, MemberLocationDto> = {};
          sanitizedMembers.forEach((m) => {
            roomMap[m.userId] = m;
          });
          return {
            ...prev,
            [roomId]: roomMap,
          };
        });
        setMemberLocationsByUserId((prev) => {
          const next = { ...prev };
          sanitizedMembers.forEach((m) => {
            next[m.userId] = m;
          });
          return next;
        });
        setLastSyncedAt(snapshot.serverTime || new Date().toISOString());
        return sanitizedSnapshot;
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load room location snapshot.';
        if (isMountedRef.current) {
          setSyncError(message);
        }
        return null;
      }
    },
    [isAuthenticated, user]
  );

  const resyncAllSubscribedRooms = useCallback(async (): Promise<void> => {
    const activeRooms = roomsRef.current;
    if (!isAuthenticated || !user || activeRooms.length === 0) return;
    await Promise.all(
      activeRooms.map((room) => refreshRoomLocations(room.id))
    );
  }, [isAuthenticated, refreshRoomLocations, user]);

  const refreshBackgroundSyncStatus =
    useCallback(async (): Promise<NativeBackgroundSyncStatus> => {
      const status = await backgroundLocationCoordinator.getStatus(
        isNetworkConnectedRef.current
      );
      if (isMountedRef.current) {
        setBackgroundTrackingStatus(status);
        setPendingOfflineCount(status.pendingQueueCount);
      }
      return status;
    }, []);

  const flushOfflineQueueNow =
    useCallback(async (): Promise<BatchSyncFlushResult> => {
      if (!isAuthenticated || !user || !isSharingEnabledRef.current) {
        await refreshBackgroundSyncStatus();
        return {
          syncedCount: 0,
          remainingCount: 0,
          online: isNetworkConnectedRef.current,
          error: null,
        };
      }
      if (!isNetworkConnectedRef.current) {
        const status = await refreshBackgroundSyncStatus();
        return {
          syncedCount: 0,
          remainingCount: status.pendingQueueCount,
          online: false,
          error: null,
        };
      }

      if (isMountedRef.current) {
        setIsFlushingOfflineQueue(true);
      }
      try {
        const result = await backgroundLocationCoordinator.flushAllOfflineQueues();
        if (!isMountedRef.current) return result;
        setPendingOfflineCount(result.remainingCount);
        if (result.latestLocation) {
          mergeMemberDto(result.latestLocation, false);
          setLastSyncedAt(
            result.latestLocation.serverReceivedAt ?? new Date().toISOString()
          );
        }
        if (result.error) {
          setSyncError(result.error);
        } else if (result.syncedCount > 0) {
          setSyncError(null);
          resyncAllSubscribedRooms().catch(() => undefined);
        }
        refreshBackgroundSyncStatus().catch(() => undefined);
        return result;
      } finally {
        if (isMountedRef.current) {
          setIsFlushingOfflineQueue(false);
        }
      }
    }, [
      isAuthenticated,
      mergeMemberDto,
      refreshBackgroundSyncStatus,
      resyncAllSubscribedRooms,
      user,
    ]);

  const refreshSharingStatus =
    useCallback(async (): Promise<SharingStatusDto | null> => {
      if (!isAuthenticated || !user) return null;
      try {
        const status = await locationApiService.getSharingStatus();
        if (!isMountedRef.current) return null;
        const enabled = Boolean(status.sharingEnabled);
        setSharingStatus(status);
        setIsSharingEnabled(enabled);
        syncCrewSettingsSharing(enabled);
        if (status.latestLocation) {
          mergeMemberDto(status.latestLocation, true);
        }

        if (enabled && backgroundTrackingEnabledRef.current && Platform.OS !== 'web') {
          const [permDetails, token, refreshToken] = await Promise.all([
            locationPermissionService.getPermissionDetails(),
            tokenStorage.getToken(),
            tokenStorage.getRefreshToken(),
          ]);
          if (token && permDetails.granted) {
            const baseUrl = resolveApiBaseUrl();
            backgroundLocationCoordinator
              .start({
                apiBaseUrl: baseUrl,
                authToken: token,
              })
              .then(() =>
                backgroundLocationCoordinator.syncAuthConfig(
                  baseUrl,
                  token,
                  refreshToken
                )
              )
              .then(() => refreshBackgroundSyncStatus())
              .catch(() => undefined);
          } else if (token) {
            // Never start ForegroundService(type=location) on launch before OS location permission is granted.
            refreshBackgroundSyncStatus().catch(() => undefined);
          }
        } else {
          backgroundLocationCoordinator
            .stop()
            .then(() => refreshBackgroundSyncStatus())
            .catch(() => undefined);
        }

        return status;
      } catch {
        refreshBackgroundSyncStatus().catch(() => undefined);
        return null;
      }
    }, [
      isAuthenticated,
      mergeMemberDto,
      refreshBackgroundSyncStatus,
      syncCrewSettingsSharing,
      user,
    ]);

  // Monitor WebSocket connection state and recover REST snapshots after reconnection
  useEffect(() => {
    const unsubState = locationWebSocketClient.subscribeConnectionState(
      (nextState) => {
        if (!isMountedRef.current) return;
        const prevState = prevWsStateRef.current;
        prevWsStateRef.current = nextState;
        setWsConnectionState(nextState);

        if (
          nextState === 'CONNECTED' &&
          prevState !== 'CONNECTED' &&
          roomsRef.current.length > 0
        ) {
          resyncAllSubscribedRooms().catch(() => undefined);
          if (isSharingEnabledRef.current) {
            refreshLocation({ highAccuracy: true, refinePoorAccuracy: false }).catch(
              () => undefined
            );
          }
        }
      }
    );

    const unsubErrors = locationWebSocketClient.subscribeErrors((wsErr) => {
      if (!isMountedRef.current) return;
      const errText = `${wsErr.code ?? ''} ${wsErr.message ?? ''}`.toLowerCase();
      if (
        errText.includes('token_expired') ||
        errText.includes('expired') ||
        errText.includes('unauthorized')
      ) {
        refreshAccessTokenSingleFlight()
          .then((newToken) => {
            if (newToken) {
              return locationWebSocketClient.reconnectKeepingSubscriptions();
            }
            return undefined;
          })
          .catch(() => undefined);
      }
      setSyncError(wsErr.message);
    });

    return () => {
      unsubState();
      unsubErrors();
    };
  }, [refreshLocation, resyncAllSubscribedRooms]);

  // Load initial sharing status (default OFF) and tear down everything cleanly on logout
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setIsSharingEnabled(false);
      syncCrewSettingsSharing(false);
      setSharingStatus(null);
      setRoomSnapshotsByRoomId({});
      setRoomLocationsByRoomId({});
      setRoomDestinationsByRoomId({});
      setMemberLocationsByUserId({});
      setWsOnlineByUserId({});
      setSyncError(null);
      setLastSyncedAt(null);
      setPendingOfflineCount(0);
      setBackgroundTrackingStatus(null);
      sessionRouteCacheRef.current.clear();
      toggleInFlightRef.current = false;
      startPromiseRef.current = null;
      stopPromiseRef.current = null;
      isSharingEnabledRef.current = false;
      lastSentLocationRef.current = null;
      lastSentAtRef.current = null;
      sequenceRef.current = 0;
      locationWebSocketClient.disconnect(true).catch(() => undefined);
      backgroundLocationCoordinator.stop().catch(() => undefined);
      return;
    }

    refreshSharingStatus().catch(() => undefined);
    refreshBackgroundSyncStatus().catch(() => undefined);
  }, [
    isAuthenticated,
    refreshBackgroundSyncStatus,
    refreshSharingStatus,
    syncCrewSettingsSharing,
    user,
  ]);

  const prevPermissionGrantedRef = useRef(permissionDetails.granted);
  useEffect(() => {
    const prevGranted = prevPermissionGrantedRef.current;
    prevPermissionGrantedRef.current = permissionDetails.granted;
    if (
      !prevGranted &&
      permissionDetails.granted &&
      isAuthenticated &&
      user &&
      isSharingEnabled &&
      Platform.OS !== 'web'
    ) {
      refreshSharingStatus().catch(() => undefined);
    }
  }, [
    isAuthenticated,
    isSharingEnabled,
    permissionDetails.granted,
    refreshSharingStatus,
    user,
  ]);

  // Listen for native Android notification Stop Sharing and background WorkManager queue sync events
  useEffect(() => {
    const unsubNative = backgroundLocationCoordinator.subscribeNativeEvents({
      onNativeSharingStopped: () => {
        if (!isMountedRef.current) return;
        setIsSharingEnabled(false);
        syncCrewSettingsSharing(false);
        setPendingOfflineCount(0);
        lastSentLocationRef.current = null;
        lastSentAtRef.current = null;
        refreshSharingStatus().catch(() => undefined);
        refreshBackgroundSyncStatus().catch(() => undefined);
      },
      onNativeQueueSynced: () => {
        if (!isMountedRef.current) return;
        refreshBackgroundSyncStatus().catch(() => undefined);
        resyncAllSubscribedRooms().catch(() => undefined);
      },
    });
    return unsubNative;
  }, [
    refreshBackgroundSyncStatus,
    refreshSharingStatus,
    resyncAllSubscribedRooms,
    syncCrewSettingsSharing,
  ]);

  // Automatically flush queued offline GPS fixes when connectivity returns or app resumes foreground
  useEffect(() => {
    const wasOnline = prevNetworkConnectedRef.current;
    prevNetworkConnectedRef.current = isNetworkConnected;

    if (!isAuthenticated || !user) return;
    refreshBackgroundSyncStatus().catch(() => undefined);

    if (Platform.OS !== 'web' && appStateStatus === 'active') {
      const delayedRecheck = setTimeout(() => {
        if (isMountedRef.current) {
          refreshBackgroundSyncStatus().catch(() => undefined);
        }
      }, 350);

      if (isNetworkConnected && !wasOnline) {
        locationWebSocketClient.connect().catch(() => undefined);
      }
      if (isNetworkConnected) {
        resyncAllSubscribedRooms().catch(() => undefined);
      }
      if (isNetworkConnected && isSharingEnabled) {
        flushOfflineQueueNow().then((res) => {
          if (!wasOnline && isMountedRef.current && res.syncedCount > 0) {
            showToast(
              'Offline GPS Synced',
              `Synced ${res.syncedCount} buffered location fix(es) to your crew.`,
              'success'
            );
          }
        });
        if (!wasOnline) {
          refreshLocation({ highAccuracy: true, refinePoorAccuracy: false }).catch(
            () => undefined
          );
        }
      }
      return () => clearTimeout(delayedRecheck);
    }

    if (isNetworkConnected && (!wasOnline || appStateStatus === 'active')) {
      if (!wasOnline) {
        locationWebSocketClient.connect().catch(() => undefined);
      }
      resyncAllSubscribedRooms().catch(() => undefined);
    }

    if (
      isNetworkConnected &&
      isSharingEnabled &&
      (!wasOnline || appStateStatus === 'active')
    ) {
      flushOfflineQueueNow().then((res) => {
        if (!wasOnline && isMountedRef.current && res.syncedCount > 0) {
          showToast(
            'Offline GPS Synced',
            `Synced ${res.syncedCount} buffered location fix(es) to your crew.`,
            'success'
          );
        }
      });
      if (!wasOnline) {
        refreshLocation({ highAccuracy: true, refinePoorAccuracy: false }).catch(
          () => undefined
        );
      }
    }
    return undefined;
  }, [
    appStateStatus,
    flushOfflineQueueNow,
    isAuthenticated,
    isNetworkConnected,
    isSharingEnabled,
    refreshBackgroundSyncStatus,
    refreshLocation,
    showToast,
    user,
  ]);

  // Subscribe to authorized room streams + fetch initial snapshots when room memberships change
  const roomIdsKey = useMemo(
    () =>
      rooms
        .map((r) => r.id)
        .sort()
        .join(','),
    [rooms]
  );

  useEffect(() => {
    if (!isAuthenticated || !user || !roomIdsKey) {
      return;
    }

    const activeIds = roomIdsKey.split(',').filter(Boolean);
    const activeIdSet = new Set(activeIds);

    setRoomLocationsByRoomId((prev) => {
      const next: Record<string, Record<string, MemberLocationDto>> = {};
      let changed = false;
      Object.entries(prev).forEach(([rid, membersMap]) => {
        if (activeIdSet.has(rid)) {
          next[rid] = membersMap;
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    setRoomSnapshotsByRoomId((prev) => {
      const next: Record<string, RoomLocationSnapshotDto> = {};
      let changed = false;
      Object.entries(prev).forEach(([rid, snap]) => {
        if (activeIdSet.has(rid)) {
          next[rid] = snap;
        } else {
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    locationWebSocketClient.connect().catch(() => undefined);

    const createRoomEventHandler =
      (subscribedRoomId: string) => (event: LocationBroadcastEventDto) => {
        if (!isMountedRef.current) return;
        const targetRoomId = event.roomId || subscribedRoomId;
        if (targetRoomId !== subscribedRoomId) {
          return;
        }
        setLastSyncedAt(event.eventTimestamp || new Date().toISOString());

        if (event.eventType === 'ROOM_DELETED') {
          setRoomSnapshotsByRoomId((prev) => {
            const clone = { ...prev };
            delete clone[targetRoomId];
            return clone;
          });
          setRoomLocationsByRoomId((prev) => {
            const clone = { ...prev };
            delete clone[targetRoomId];
            return clone;
          });
          setRoomDestinationsByRoomId((prev) => {
            const clone = { ...prev };
            delete clone[targetRoomId];
            return clone;
          });
          refreshRooms().catch(() => undefined);
          return;
        }

        if (event.eventType === 'DESTINATION_UPDATED' && event.destination) {
          const nextDest = event.destination;
          setRoomDestinationsByRoomId((prev) =>
            isSameDestination(prev[targetRoomId], nextDest)
              ? prev
              : { ...prev, [targetRoomId]: nextDest }
          );
          return;
        }

        if (event.eventType === 'DESTINATION_CLEARED') {
          sessionRouteCacheRef.current.clear();
          setRoomDestinationsByRoomId((prev) =>
            prev[targetRoomId] === null ? prev : { ...prev, [targetRoomId]: null }
          );
          return;
        }

        if (
          event.eventType === 'MEMBER_LEFT_ROOM' ||
          event.eventType === 'MEMBER_REMOVED'
        ) {
          if (event.userId && event.userId === user.id) {
            setRoomSnapshotsByRoomId((prev) => {
              const clone = { ...prev };
              delete clone[targetRoomId];
              return clone;
            });
            setRoomLocationsByRoomId((prev) => {
              const clone = { ...prev };
              delete clone[targetRoomId];
              return clone;
            });
            refreshRooms().catch(() => undefined);
          } else {
            if (event.userId) {
              const leftUserId = event.userId;
              setRoomLocationsByRoomId((prev) => {
                const roomMap = prev[targetRoomId];
                if (!roomMap || !roomMap[leftUserId]) return prev;
                const nextRoomMap = { ...roomMap };
                delete nextRoomMap[leftUserId];
                return {
                  ...prev,
                  [targetRoomId]: nextRoomMap,
                };
              });
            }
            fetchRoomDetails(targetRoomId).catch(() => undefined);
            refreshRoomLocations(targetRoomId).catch(() => undefined);
          }
          return;
        }

        if (event.eventType === 'MEMBER_JOINED_ROOM') {
          if (event.memberLocation) {
            mergeRoomMemberDto(targetRoomId, event.memberLocation, true);
          }
          fetchRoomDetails(targetRoomId).catch(() => undefined);
          return;
        }

        if (event.memberLocation) {
          const force =
            event.eventType === 'SHARING_STOPPED' ||
            event.eventType === 'MEMBER_OFFLINE';
          mergeRoomMemberDto(targetRoomId, event.memberLocation, force);
        }
      };

    const unsubscribers = activeIds.flatMap((rid) => {
      refreshRoomLocations(rid).catch(() => undefined);
      const unsubLocation = locationWebSocketClient.subscribeRoomLocations(
        rid,
        createRoomEventHandler(rid)
      );
      const unsubPresence = locationWebSocketClient.subscribeRoomChat?.(
        rid,
        (chatEvent) => {
          if (!isMountedRef.current) return;
          if (
            chatEvent.eventType === 'MEMBER_PRESENCE' &&
            chatEvent.userId
          ) {
            const targetUserId = chatEvent.userId;
            const online = Boolean(chatEvent.actorOnline);
            setWsOnlineByUserId((prev) =>
              prev[targetUserId] === online ? prev : { ...prev, [targetUserId]: online }
            );
            setLastSyncedAt(
              chatEvent.eventTimestamp || new Date().toISOString()
            );
          } else if (
            chatEvent.eventType === 'DESTINATION_UPDATED' &&
            chatEvent.destination
          ) {
            const nextDest = chatEvent.destination;
            setRoomDestinationsByRoomId((prev) =>
              isSameDestination(prev[rid], nextDest)
                ? prev
                : { ...prev, [rid]: nextDest }
            );
          } else if (chatEvent.eventType === 'DESTINATION_CLEARED') {
            sessionRouteCacheRef.current.clear();
            setRoomDestinationsByRoomId((prev) =>
              prev[rid] === null ? prev : { ...prev, [rid]: null }
            );
          }
        }
      );
      return unsubPresence ? [unsubLocation, unsubPresence] : [unsubLocation];
    });

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [
    fetchRoomDetails,
    isAuthenticated,
    mergeRoomMemberDto,
    refreshRoomLocations,
    refreshRooms,
    roomIdsKey,
    user,
  ]);

  // Periodic local freshness re-evaluation while members are sharing
  const hasAnySharingMember = useMemo(
    () => Object.values(memberLocationsByUserId).some((m) => m.sharingEnabled),
    [memberLocationsByUserId]
  );

  useEffect(() => {
    if (!isAuthenticated || !hasAnySharingMember) return;
    const timer = setInterval(() => {
      setStalenessTickNowMs(Date.now());
    }, FOREGROUND_KEEPALIVE_CHECK_MS);
    return () => clearInterval(timer);
  }, [hasAnySharingMember, isAuthenticated]);

  const sendLocationFix = useCallback(
    async (loc: DeviceLocation): Promise<void> => {
      if (!isAuthenticated || !user || !isSharingEnabled) return;
      const activeRooms = roomsRef.current;
      if (activeRooms.length === 0) return;

      const decision = evaluateLocationTransmission(
        loc,
        lastSentLocationRef.current,
        { lastSentAtMs: lastSentAtRef.current }
      );
      if (!decision.shouldTransmit || transmitInFlightRef.current) {
        return;
      }

      transmitInFlightRef.current = true;
      const nextSeq = ++sequenceRef.current;

      try {
        // Offline GPS buffering: capture fix locally in persistent queue when offline
        if (!isNetworkConnectedRef.current) {
          const queued = await offlineLocationQueue.enqueueFix(loc, nextSeq);
          if (queued) {
            lastSentLocationRef.current = loc;
            lastSentAtRef.current = Date.now();
          }
          if (isMountedRef.current) {
            setSyncError(null);
            await refreshBackgroundSyncStatus();
          }
          return;
        }

        // Flush any previously buffered offline points chronologically before sending a fresh live update
        const pendingBefore = await offlineLocationQueue.getPendingCount();
        if (pendingBefore > 0) {
          await backgroundLocationCoordinator.flushAllOfflineQueues();
        }

        const batteryLevel = await readDeviceBatteryLevel();
        const payload: LocationUpdateRequestDto = {
          latitude: loc.latitude,
          longitude: loc.longitude,
          accuracy: loc.accuracy,
          altitude: loc.altitude,
          speed: loc.speed,
          heading: loc.heading,
          deviceTimestamp: loc.timestamp,
          updateSequence: nextSeq,
          ...(batteryLevel !== null ? { batteryLevel } : {}),
        };

        const sentViaWs = locationWebSocketClient.publishLocationUpdate(
          activeRooms[0].id,
          payload
        );
        if (sentViaWs) {
          lastSentLocationRef.current = loc;
          lastSentAtRef.current = Date.now();
          setSyncError(null);
          setLastSyncedAt(new Date().toISOString());
          return;
        }

        const updatedDto = await locationApiService.updateLocation(payload);
        lastSentLocationRef.current = loc;
        lastSentAtRef.current = Date.now();
        if (isMountedRef.current) {
          mergeMemberDto(updatedDto, false);
          setSyncError(null);
          setLastSyncedAt(updatedDto.serverReceivedAt ?? new Date().toISOString());
        }
      } catch (err) {
        // Buffer failed live fix locally so intermittent cellular drops are synced later cleanly
        const queued = await offlineLocationQueue.enqueueFix(loc, nextSeq);
        if (queued) {
          lastSentLocationRef.current = loc;
          lastSentAtRef.current = Date.now();
        }
        if (isMountedRef.current) {
          await refreshBackgroundSyncStatus();
          setSyncError(
            err instanceof Error ? err.message : 'Unable to sync GPS update.'
          );
        }
      } finally {
        transmitInFlightRef.current = false;
      }
    },
    [isAuthenticated, isSharingEnabled, mergeMemberDto, refreshBackgroundSyncStatus, user]
  );

  // Foreground watch strictly while sharing is ON & app is in foreground (Phase 7 owns background)
  const canForegroundShare =
    isAuthenticated &&
    Boolean(user) &&
    isSharingEnabled &&
    rooms.length > 0 &&
    appStateStatus === 'active' &&
    permissionDetails.supported &&
    permissionDetails.granted &&
    permissionDetails.servicesEnabled;

  useEffect(() => {
    if (!canForegroundShare) {
      return;
    }
    return acquireForegroundWatch({ highAccuracy: true });
  }, [acquireForegroundWatch, canForegroundShare]);

  // React to valid GPS location fixes when foreground sharing is active
  useEffect(() => {
    if (!canForegroundShare || !currentLocation) return;
    sendLocationFix(currentLocation).catch(() => undefined);
  }, [canForegroundShare, currentLocation, sendLocationFix]);

  // Keep stationary users LIVE in active foreground by requesting a periodic fresh fix near keepalive
  useEffect(() => {
    if (!canForegroundShare) return;
    const timer = setInterval(() => {
      const elapsed =
        lastSentAtRef.current !== null
          ? Date.now() - lastSentAtRef.current
          : Infinity;
      if (elapsed >= 25000) {
        refreshLocation({ highAccuracy: true, refinePoorAccuracy: false }).catch(
          () => undefined
        );
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [canForegroundShare, refreshLocation]);

  const startLocationSharing = useCallback(async (): Promise<boolean> => {
    if (!isAuthenticated || !user) return false;
    if (startPromiseRef.current) {
      return startPromiseRef.current;
    }
    if (toggleInFlightRef.current) {
      return isSharingEnabledRef.current;
    }

    if (!permissionDetails.supported) {
      showToast(
        'Location Unsupported',
        'GPS services are not available on this device or browser.',
        'error'
      );
      return false;
    }
    if (!permissionDetails.servicesEnabled) {
      showToast(
        'Device GPS Disabled',
        'Turn on GPS / Location Services in device settings before sharing.',
        'warning'
      );
      return false;
    }
    if (!permissionDetails.granted) {
      openConsentPrompt();
      return false;
    }
    if (roomsRef.current.length === 0) {
      showToast(
        'Join or Create a Room',
        'Location sharing is room-scoped. Join or create a private crew room first.',
        'info'
      );
      return false;
    }

    const previousSharing = isSharingEnabledRef.current;
    toggleInFlightRef.current = true;
    isSharingEnabledRef.current = true;
    setIsSharingEnabled(true);
    syncCrewSettingsSharing(true);
    setIsTogglingSharing(true);
    setSyncError(null);

    const task = (async (): Promise<boolean> => {
      try {
        locationWebSocketClient.connect().catch(() => undefined);

        // Fast path: never stall switch responsiveness on slow GPS refine; use cached fresh fix immediately
        const cachedFix: DeviceLocation | null = currentLocation;
        const hasValidCachedFix =
          cachedFix != null &&
          validateDeviceLocation(cachedFix, {
            maxAgeMs: FRESH_LOCATION_MAX_AGE_MS,
            allowStale: false,
          }).valid;

        if (!hasValidCachedFix) {
          refreshLocation({
            highAccuracy: true,
            refinePoorAccuracy: false,
          })
            .then((fresh) => {
              if (
                fresh &&
                isMountedRef.current &&
                isSharingEnabledRef.current &&
                !lastSentLocationRef.current
              ) {
                lastSentLocationRef.current = fresh;
                lastSentAtRef.current = Date.now();
              }
            })
            .catch(() => undefined);
        }

        const nextSeq = ++sequenceRef.current;
        const batteryLevel = await readDeviceBatteryFast();
        const startPayload = hasValidCachedFix && cachedFix
          ? {
              latitude: cachedFix.latitude,
              longitude: cachedFix.longitude,
              accuracy: cachedFix.accuracy,
              altitude: cachedFix.altitude,
              speed: cachedFix.speed,
              heading: cachedFix.heading,
              deviceTimestamp: cachedFix.timestamp,
              updateSequence: nextSeq,
              ...(batteryLevel !== null ? { batteryLevel } : {}),
            }
          : batteryLevel !== null
          ? { batteryLevel }
          : undefined;

        const status = await locationApiService.startSharing(startPayload);
        if (!isMountedRef.current) return false;
        if (!status?.sharingEnabled) {
          throw new Error('Unable to activate live location sharing on backend.');
        }

        isSharingEnabledRef.current = true;
        setSharingStatus(status);
        setIsSharingEnabled(true);
        syncCrewSettingsSharing(true);
        setLastSyncedAt(status.lastUpdated ?? new Date().toISOString());

        if (hasValidCachedFix && cachedFix && startPayload) {
          lastSentLocationRef.current = cachedFix;
          lastSentAtRef.current = Date.now();
        }
        if (status.latestLocation) {
          mergeMemberDto(status.latestLocation, true);
        }

        if (Platform.OS !== 'web' && backgroundTrackingEnabledRef.current) {
          if (!permissionDetails.backgroundGranted) {
            locationPermissionService
              .requestBackgroundPermission()
              .then(() => checkPermissionStatus())
              .catch(() => undefined);
          } else {
            locationPermissionService.ensureNotificationPermission().catch(() => undefined);
          }
          const [token, refreshToken] = await Promise.all([
            tokenStorage.getToken(),
            tokenStorage.getRefreshToken(),
          ]);
          if (token) {
            const baseUrl = resolveApiBaseUrl();
            await backgroundLocationCoordinator.start({
              apiBaseUrl: baseUrl,
              authToken: token,
            });
            backgroundLocationCoordinator
              .syncAuthConfig(baseUrl, token, refreshToken)
              .catch(() => undefined);
          }
        } else if (Platform.OS !== 'web') {
          backgroundLocationCoordinator.stop().catch(() => undefined);
        }
        refreshBackgroundSyncStatus().catch(() => undefined);
        resyncAllSubscribedRooms().catch(() => undefined);
        refreshRooms().catch(() => undefined);
        return true;
      } catch (err) {
        // Strict rollback so switch never displays ON when backend fails
        isSharingEnabledRef.current = previousSharing;
        if (isMountedRef.current) {
          setIsSharingEnabled(previousSharing);
          syncCrewSettingsSharing(previousSharing);
          const msg =
            err instanceof Error
              ? err.message
              : 'Unable to start live location sharing.';
          setSyncError(msg);
          showToast('Unable to Start Sharing', msg, 'error');
        }
        if (!previousSharing) {
          backgroundLocationCoordinator.stop().catch(() => undefined);
        }
        return false;
      } finally {
        toggleInFlightRef.current = false;
        startPromiseRef.current = null;
        if (isMountedRef.current) {
          setIsTogglingSharing(false);
        }
      }
    })();

    startPromiseRef.current = task;
    return task;
  }, [
    checkPermissionStatus,
    currentLocation,
    isAuthenticated,
    mergeMemberDto,
    openConsentPrompt,
    permissionDetails.backgroundGranted,
    permissionDetails.granted,
    permissionDetails.servicesEnabled,
    permissionDetails.supported,
    refreshBackgroundSyncStatus,
    refreshLocation,
    refreshRooms,
    resyncAllSubscribedRooms,
    showToast,
    syncCrewSettingsSharing,
    user,
  ]);

  const stopLocationSharing = useCallback(async (): Promise<boolean> => {
    if (stopPromiseRef.current) {
      return stopPromiseRef.current;
    }
    if (toggleInFlightRef.current) {
      return !isSharingEnabledRef.current;
    }
    const previousSharing = isSharingEnabledRef.current;
    const prevLastSentLoc = lastSentLocationRef.current;
    const prevLastSentAt = lastSentAtRef.current;

    toggleInFlightRef.current = true;
    setIsTogglingSharing(true);
    isSharingEnabledRef.current = false;
    setIsSharingEnabled(false);
    syncCrewSettingsSharing(false);
    setPendingOfflineCount(0);
    lastSentLocationRef.current = null;
    lastSentAtRef.current = null;

    backgroundLocationCoordinator
      .stop()
      .then(() => refreshBackgroundSyncStatus())
      .catch(() => undefined);

    const primaryRoomId = roomsRef.current[0]?.id;
    if (primaryRoomId && locationWebSocketClient.isConnected()) {
      locationWebSocketClient.publishStopSharing(primaryRoomId);
    }

    const task = (async (): Promise<boolean> => {
      try {
        const status = await locationApiService.stopSharing();
        if (!isMountedRef.current) return true;
        setSharingStatus(status);
        setLastSyncedAt(status.lastUpdated ?? new Date().toISOString());
        setSyncError(null);

        if (user) {
          const stoppedAtIso = status.lastUpdated ?? new Date().toISOString();
          const clearMemberEntry = (existing: MemberLocationDto): MemberLocationDto => ({
            ...existing,
            sharingEnabled: false,
            status: 'SHARING_DISABLED',
            online: false,
            latitude: null,
            longitude: null,
            accuracy: null,
            quality: 'UNAVAILABLE',
            altitude: null,
            speed: null,
            heading: null,
            deviceTimestamp: null,
            serverReceivedAt: stoppedAtIso,
          });

          setRoomLocationsByRoomId((prev) => {
            const next: Record<string, Record<string, MemberLocationDto>> = {};
            let changed = false;
            Object.entries(prev).forEach(([rid, roomMap]) => {
              const existing = roomMap[user.id];
              if (existing) {
                changed = true;
                next[rid] = {
                  ...roomMap,
                  [user.id]: clearMemberEntry(existing),
                };
              } else {
                next[rid] = roomMap;
              }
            });
            return changed ? next : prev;
          });

          setMemberLocationsByUserId((prev) => {
            const existing = prev[user.id];
            if (!existing) return prev;
            return {
              ...prev,
              [user.id]: clearMemberEntry(existing),
            };
          });
        }
        refreshRooms().catch(() => undefined);
        return true;
      } catch (err) {
        // Roll back switch to previous state on backend error
        isSharingEnabledRef.current = previousSharing;
        lastSentLocationRef.current = prevLastSentLoc;
        lastSentAtRef.current = prevLastSentAt;
        const msg =
          err instanceof Error ? err.message : 'Error stopping location sharing.';
        if (isMountedRef.current) {
          setIsSharingEnabled(previousSharing);
          syncCrewSettingsSharing(previousSharing);
          setSyncError(msg);
          showToast('Unable to Stop Sharing', msg, 'error');
        }
        return false;
      } finally {
        toggleInFlightRef.current = false;
        stopPromiseRef.current = null;
        if (isMountedRef.current) {
          setIsTogglingSharing(false);
        }
      }
    })();

    stopPromiseRef.current = task;
    return task;
  }, [refreshBackgroundSyncStatus, refreshRooms, showToast, syncCrewSettingsSharing, user]);

  const roomDerivedByRoomId = useMemo(() => {
    const derived: Record<
      string,
      {
        mapLocations: Record<string, Location>;
        presence: Record<string, MemberPresenceSummary>;
      }
    > = {};

    Object.entries(roomLocationsByRoomId).forEach(([roomId, membersMap]) => {
      const mapLocations: Record<string, Location> = {};
      const presence: Record<string, MemberPresenceSummary> = {};

      Object.values(membersMap).forEach((rawDto) => {
        const profileSyncedDto: MemberLocationDto =
          user && rawDto.userId === user.id
            ? {
                ...rawDto,
                fullName: user.fullName || rawDto.fullName,
                profileImageUrl: user.profileImageUrl ?? rawDto.profileImageUrl,
              }
            : rawDto;
        const effectiveStatus = computeEffectiveMemberStatus(
          profileSyncedDto,
          stalenessTickNowMs
        );
        const isWsOnline =
          profileSyncedDto.userId === user?.id
            ? wsConnectionState === 'CONNECTED' || profileSyncedDto.online
            : wsOnlineByUserId[profileSyncedDto.userId] ??
              (profileSyncedDto.online ||
                effectiveStatus === 'LIVE' ||
                effectiveStatus === 'BUFFERED' ||
                effectiveStatus === 'STALE');
        const effectiveDto: MemberLocationDto =
          effectiveStatus === profileSyncedDto.status &&
          profileSyncedDto.online === isWsOnline
            ? profileSyncedDto
            : {
                ...profileSyncedDto,
                status: effectiveStatus,
                online: Boolean(isWsOnline),
              };

        presence[effectiveDto.userId] = {
          presenceStatus: mapStatusToPresence(
            effectiveDto.status,
            effectiveDto.sharingEnabled
          ),
          locationStatus: effectiveDto.status,
          isSharingLocation: effectiveDto.sharingEnabled,
          isOnline: Boolean(isWsOnline),
          lastSeenAt:
            effectiveDto.deviceTimestamp ??
            effectiveDto.serverReceivedAt ??
            new Date().toISOString(),
        };

        const mapped = memberLocationDtoToMapLocation(effectiveDto);
        if (mapped) {
          mapLocations[effectiveDto.userId] = mapped;
        }
      });

      derived[roomId] = { mapLocations, presence };
    });

    return derived;
  }, [roomLocationsByRoomId, stalenessTickNowMs, user, wsConnectionState, wsOnlineByUserId]);

  const getRoomMemberLocations = useCallback(
    (roomId: string): Record<string, MemberLocationDto> =>
      roomLocationsByRoomId[roomId] ?? EMPTY_MEMBER_DTOS,
    [roomLocationsByRoomId]
  );

  const getRoomMapLocations = useCallback(
    (roomId: string): Record<string, Location> =>
      roomDerivedByRoomId[roomId]?.mapLocations ?? EMPTY_MAP_LOCATIONS,
    [roomDerivedByRoomId]
  );

  const getRoomMemberPresence = useCallback(
    (roomId: string): Record<string, MemberPresenceSummary> =>
      roomDerivedByRoomId[roomId]?.presence ?? EMPTY_PRESENCE_MAP,
    [roomDerivedByRoomId]
  );

  const getRoomDestination = useCallback(
    (roomId: string): RoomDestination | null =>
      roomDestinationsByRoomId[roomId] ?? null,
    [roomDestinationsByRoomId]
  );

  const setRoomDestination = useCallback(
    (roomId: string, destination: RoomDestination | null) => {
      setRoomDestinationsByRoomId((prev) => ({
        ...prev,
        [roomId]: destination,
      }));
    },
    []
  );

  const clearRoomDestination = useCallback(
    async (roomId: string): Promise<void> => {
      const previous = roomDestinationsByRoomId[roomId] ?? null;
      setRoomDestinationsByRoomId((prev) => ({ ...prev, [roomId]: null }));
      sessionRouteCacheRef.current.clear();
      try {
        await destinationApiService.clearRoomDestination(roomId);
      } catch (err) {
        setRoomDestinationsByRoomId((prev) => ({
          ...prev,
          [roomId]: previous,
        }));
        throw err;
      }
    },
    [roomDestinationsByRoomId]
  );

  const { memberMapLocationsByUserId, memberPresenceByUserId } = useMemo(() => {
    const mapLocs: Record<string, Location> = {};
    const presence: Record<string, MemberPresenceSummary> = {};

    Object.values(memberLocationsByUserId).forEach((rawDto) => {
      const profileSyncedDto: MemberLocationDto =
        user && rawDto.userId === user.id
          ? {
              ...rawDto,
              fullName: user.fullName || rawDto.fullName,
              profileImageUrl: user.profileImageUrl ?? rawDto.profileImageUrl,
            }
          : rawDto;
      const effectiveStatus = computeEffectiveMemberStatus(
        profileSyncedDto,
        stalenessTickNowMs
      );
      const isWsOnline =
        profileSyncedDto.userId === user?.id
          ? wsConnectionState === 'CONNECTED' || profileSyncedDto.online
          : wsOnlineByUserId[profileSyncedDto.userId] ??
            (profileSyncedDto.online ||
              effectiveStatus === 'LIVE' ||
              effectiveStatus === 'BUFFERED' ||
              effectiveStatus === 'STALE');
      const effectiveDto: MemberLocationDto =
        effectiveStatus === profileSyncedDto.status &&
        profileSyncedDto.online === isWsOnline
          ? profileSyncedDto
          : {
              ...profileSyncedDto,
              status: effectiveStatus,
              online: Boolean(isWsOnline),
            };

      presence[effectiveDto.userId] = {
        presenceStatus: mapStatusToPresence(
          effectiveDto.status,
          effectiveDto.sharingEnabled
        ),
        locationStatus: effectiveDto.status,
        isSharingLocation: effectiveDto.sharingEnabled,
        isOnline: Boolean(isWsOnline),
        lastSeenAt:
          effectiveDto.deviceTimestamp ??
          effectiveDto.serverReceivedAt ??
          new Date().toISOString(),
      };

      const mapped = memberLocationDtoToMapLocation(effectiveDto);
      if (mapped) {
        mapLocs[effectiveDto.userId] = mapped;
      }
    });

    return {
      memberMapLocationsByUserId: mapLocs,
      memberPresenceByUserId: presence,
    };
  }, [memberLocationsByUserId, stalenessTickNowMs, user, wsConnectionState, wsOnlineByUserId]);

  const setBackgroundTrackingEnabled = useCallback(
    async (enabled: boolean): Promise<boolean> => {
      backgroundTrackingEnabledRef.current = enabled;
      if (isMountedRef.current) {
        setBackgroundTrackingEnabledState(enabled);
      }
      await backgroundTrackingStorage.saveBackgroundTrackingEnabled(enabled);

      if (Platform.OS === 'web') {
        return false;
      }

      if (!enabled) {
        await backgroundLocationCoordinator.stop().catch(() => false);
        await refreshBackgroundSyncStatus().catch(() => undefined);
        return false;
      }

      await locationPermissionService.ensureNotificationPermission().catch(() => undefined);
      const updatedPerms = await locationPermissionService
        .requestBackgroundPermission()
        .catch(() => permissionDetails);
      await checkPermissionStatus().catch(() => undefined);

      if (isSharingEnabledRef.current && (updatedPerms.granted || permissionDetails.granted)) {
        const [token, refreshToken] = await Promise.all([
          tokenStorage.getToken(),
          tokenStorage.getRefreshToken(),
        ]);
        if (token) {
          const baseUrl = resolveApiBaseUrl();
          await backgroundLocationCoordinator
            .start({
              apiBaseUrl: baseUrl,
              authToken: token,
            })
            .catch(() => false);
          backgroundLocationCoordinator
            .syncAuthConfig(baseUrl, token, refreshToken)
            .catch(() => undefined);
        }
      }

      await refreshBackgroundSyncStatus().catch(() => undefined);
      return Boolean(updatedPerms.backgroundGranted);
    },
    [checkPermissionStatus, permissionDetails, refreshBackgroundSyncStatus]
  );

  const retryBackgroundService = useCallback(async (): Promise<boolean> => {
    if (Platform.OS === 'web' || !isAuthenticated || !user) {
      return false;
    }
    const perm = await checkPermissionStatus().catch(() => permissionDetails);
    if (!perm.granted || !isSharingEnabledRef.current || !backgroundTrackingEnabledRef.current) {
      await refreshBackgroundSyncStatus().catch(() => undefined);
      return false;
    }
    const [token, refreshToken] = await Promise.all([
      tokenStorage.getToken(),
      tokenStorage.getRefreshToken(),
    ]);
    if (!token) {
      await refreshBackgroundSyncStatus().catch(() => undefined);
      return false;
    }
    const baseUrl = resolveApiBaseUrl();
    const res = await backgroundLocationCoordinator
      .start({ apiBaseUrl: baseUrl, authToken: token })
      .catch(() => ({ started: false }));
    await backgroundLocationCoordinator
      .syncAuthConfig(baseUrl, token, refreshToken)
      .catch(() => undefined);
    const updated = await refreshBackgroundSyncStatus().catch(() => null);
    return Boolean(res.started && updated?.serviceRunning);
  }, [checkPermissionStatus, isAuthenticated, permissionDetails, refreshBackgroundSyncStatus, user]);

  return (
    <LiveSyncContext.Provider
      value={{
        isSharingEnabled,
        isTogglingSharing,
        sharingStatus,
        wsConnectionState,
        syncError,
        lastSyncedAt,
        pendingOfflineCount,
        isFlushingOfflineQueue,
        backgroundTrackingEnabled,
        setBackgroundTrackingEnabled,
        retryBackgroundService,
        backgroundTrackingStatus,
        roomSnapshotsByRoomId,
        roomLocationsByRoomId,
        roomDestinationsByRoomId,
        memberLocationsByUserId,
        memberMapLocationsByUserId,
        memberPresenceByUserId,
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
        refreshSharingStatus,
        refreshRoomLocations,
        resyncAllSubscribedRooms,
        flushOfflineQueueNow,
        refreshBackgroundSyncStatus,
        clearSyncError,
      }}
    >
      {children}
    </LiveSyncContext.Provider>
  );
};

export function useLiveSync(): LiveSyncContextValue {
  const ctx = useContext(LiveSyncContext);
  if (!ctx) {
    throw new Error('useLiveSync must be used within a LiveSyncProvider');
  }
  return ctx;
}
