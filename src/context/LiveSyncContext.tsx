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
  MemberLocationDto,
  MemberLocationStatus,
  NativeBackgroundSyncStatus,
  PresenceStatus,
  RoomLocationSnapshotDto,
  SharingStatusDto,
  WebSocketConnectionState,
} from '../types';
import {
  backgroundLocationCoordinator,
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

export interface MemberPresenceSummary {
  presenceStatus: PresenceStatus;
  locationStatus: MemberLocationStatus;
  isSharingLocation: boolean;
  lastSeenAt: string;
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
  backgroundTrackingStatus: NativeBackgroundSyncStatus | null;
  roomSnapshotsByRoomId: Record<string, RoomLocationSnapshotDto>;
  roomLocationsByRoomId: Record<string, Record<string, MemberLocationDto>>;
  memberLocationsByUserId: Record<string, MemberLocationDto>;
  memberMapLocationsByUserId: Record<string, Location>;
  memberPresenceByUserId: Record<string, MemberPresenceSummary>;
  getRoomMemberLocations: (roomId: string) => Record<string, MemberLocationDto>;
  getRoomMapLocations: (roomId: string) => Record<string, Location>;
  getRoomMemberPresence: (roomId: string) => Record<string, MemberPresenceSummary>;
  startLocationSharing: () => Promise<boolean>;
  stopLocationSharing: () => Promise<void>;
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
  const [backgroundTrackingStatus, setBackgroundTrackingStatus] =
    useState<NativeBackgroundSyncStatus | null>(null);
  const [roomSnapshotsByRoomId, setRoomSnapshotsByRoomId] = useState<
    Record<string, RoomLocationSnapshotDto>
  >({});
  const [roomLocationsByRoomId, setRoomLocationsByRoomId] = useState<
    Record<string, Record<string, MemberLocationDto>>
  >({});
  const [memberLocationsByUserId, setMemberLocationsByUserId] = useState<
    Record<string, MemberLocationDto>
  >({});
  const [stalenessTickNowMs, setStalenessTickNowMs] = useState<number>(() =>
    Date.now()
  );

  const isMountedRef = useRef(true);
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

        if (enabled && Platform.OS !== 'web') {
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
        } else if (!enabled) {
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
      setMemberLocationsByUserId({});
      setSyncError(null);
      setLastSyncedAt(null);
      setPendingOfflineCount(0);
      setBackgroundTrackingStatus(null);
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

    if (
      isNetworkConnected &&
      isSharingEnabled &&
      (!wasOnline || appStateStatus === 'active')
    ) {
      if (!wasOnline) {
        locationWebSocketClient.connect().catch(() => undefined);
      }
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
          refreshRooms().catch(() => undefined);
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

    const unsubscribers = activeIds.map((rid) => {
      refreshRoomLocations(rid).catch(() => undefined);
      return locationWebSocketClient.subscribeRoomLocations(
        rid,
        createRoomEventHandler(rid)
      );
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

    setIsTogglingSharing(true);
    setSyncError(null);

    try {
      locationWebSocketClient.connect().catch(() => undefined);

      let initialFix: DeviceLocation | null = currentLocation;
      const validExisting = validateDeviceLocation(initialFix, {
        maxAgeMs: FRESH_LOCATION_MAX_AGE_MS,
        allowStale: false,
      });
      if (!validExisting.valid) {
        initialFix = await refreshLocation({
          highAccuracy: true,
          refinePoorAccuracy: true,
        });
      }

      const nextSeq = ++sequenceRef.current;
      const batteryLevel = await readDeviceBatteryLevel();
      const startPayload =
        initialFix &&
        validateDeviceLocation(initialFix, { maxAgeMs: FRESH_LOCATION_MAX_AGE_MS })
          .valid
          ? {
              latitude: initialFix.latitude,
              longitude: initialFix.longitude,
              accuracy: initialFix.accuracy,
              altitude: initialFix.altitude,
              speed: initialFix.speed,
              heading: initialFix.heading,
              deviceTimestamp: initialFix.timestamp,
              updateSequence: nextSeq,
              ...(batteryLevel !== null ? { batteryLevel } : {}),
            }
          : batteryLevel !== null
          ? { batteryLevel }
          : undefined;

      const status = await locationApiService.startSharing(startPayload);
      if (!isMountedRef.current) return false;

      setSharingStatus(status);
      setIsSharingEnabled(Boolean(status.sharingEnabled));
      syncCrewSettingsSharing(Boolean(status.sharingEnabled));
      setLastSyncedAt(status.lastUpdated ?? new Date().toISOString());

      if (initialFix && startPayload) {
        lastSentLocationRef.current = initialFix;
        lastSentAtRef.current = Date.now();
      }
      if (status.latestLocation) {
        mergeMemberDto(status.latestLocation, true);
      }

      if (status.sharingEnabled && Platform.OS !== 'web') {
        if (!permissionDetails.backgroundGranted) {
          await locationPermissionService.requestBackgroundPermission();
          await checkPermissionStatus();
        } else {
          await locationPermissionService.ensureNotificationPermission();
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
          await backgroundLocationCoordinator.syncAuthConfig(
            baseUrl,
            token,
            refreshToken
          );
        }
      }
      await refreshBackgroundSyncStatus();

      resyncAllSubscribedRooms().catch(() => undefined);
      refreshRooms().catch(() => undefined);
      return true;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to start live location sharing.';
      if (isMountedRef.current) {
        setSyncError(msg);
        showToast('Unable to Start Sharing', msg, 'error');
      }
      return false;
    } finally {
      if (isMountedRef.current) {
        setIsTogglingSharing(false);
      }
    }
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

  const stopLocationSharing = useCallback(async (): Promise<void> => {
    setIsTogglingSharing(true);
    setIsSharingEnabled(false);
    syncCrewSettingsSharing(false);
    setPendingOfflineCount(0);
    lastSentLocationRef.current = null;
    lastSentAtRef.current = null;

    await backgroundLocationCoordinator.stop().catch(() => undefined);
    refreshBackgroundSyncStatus().catch(() => undefined);

    const primaryRoomId = roomsRef.current[0]?.id;
    if (primaryRoomId && locationWebSocketClient.isConnected()) {
      locationWebSocketClient.publishStopSharing(primaryRoomId);
    }

    try {
      const status = await locationApiService.stopSharing();
      if (!isMountedRef.current) return;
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
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Error stopping location sharing.';
      if (isMountedRef.current) {
        setSyncError(msg);
      }
    } finally {
      if (isMountedRef.current) {
        setIsTogglingSharing(false);
      }
    }
  }, [refreshRooms, syncCrewSettingsSharing, user]);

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
        const effectiveStatus = computeEffectiveMemberStatus(
          rawDto,
          stalenessTickNowMs
        );
        const effectiveDto: MemberLocationDto =
          effectiveStatus === rawDto.status
            ? rawDto
            : {
                ...rawDto,
                status: effectiveStatus,
                online:
                  effectiveStatus === 'LIVE' ||
                  effectiveStatus === 'BUFFERED' ||
                  effectiveStatus === 'STALE',
              };

        presence[effectiveDto.userId] = {
          presenceStatus: mapStatusToPresence(
            effectiveDto.status,
            effectiveDto.sharingEnabled
          ),
          locationStatus: effectiveDto.status,
          isSharingLocation: effectiveDto.sharingEnabled,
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
  }, [roomLocationsByRoomId, stalenessTickNowMs]);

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

  const { memberMapLocationsByUserId, memberPresenceByUserId } = useMemo(() => {
    const mapLocs: Record<string, Location> = {};
    const presence: Record<string, MemberPresenceSummary> = {};

    Object.values(memberLocationsByUserId).forEach((rawDto) => {
      const effectiveStatus = computeEffectiveMemberStatus(
        rawDto,
        stalenessTickNowMs
      );
      const effectiveDto: MemberLocationDto =
        effectiveStatus === rawDto.status
          ? rawDto
          : {
              ...rawDto,
              status: effectiveStatus,
              online:
                effectiveStatus === 'LIVE' ||
                effectiveStatus === 'BUFFERED' ||
                effectiveStatus === 'STALE',
            };

      presence[effectiveDto.userId] = {
        presenceStatus: mapStatusToPresence(
          effectiveDto.status,
          effectiveDto.sharingEnabled
        ),
        locationStatus: effectiveDto.status,
        isSharingLocation: effectiveDto.sharingEnabled,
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
  }, [memberLocationsByUserId, stalenessTickNowMs]);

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
        backgroundTrackingStatus,
        roomSnapshotsByRoomId,
        roomLocationsByRoomId,
        memberLocationsByUserId,
        memberMapLocationsByUserId,
        memberPresenceByUserId,
        getRoomMemberLocations,
        getRoomMapLocations,
        getRoomMemberPresence,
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
