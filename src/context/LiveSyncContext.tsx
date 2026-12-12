import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DeviceLocation,
  Location,
  LocationBroadcastEventDto,
  LocationUpdateRequestDto,
  MemberLocationDto,
  MemberLocationStatus,
  PresenceStatus,
  RoomLocationSnapshotDto,
  SharingStatusDto,
  WebSocketConnectionState,
} from '../types';
import {
  evaluateLocationTransmission,
  FRESH_LOCATION_MAX_AGE_MS,
  locationApiService,
  locationWebSocketClient,
  mapStatusToPresence,
  memberLocationDtoToMapLocation,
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
  roomSnapshotsByRoomId: Record<string, RoomLocationSnapshotDto>;
  memberLocationsByUserId: Record<string, MemberLocationDto>;
  memberMapLocationsByUserId: Record<string, Location>;
  memberPresenceByUserId: Record<string, MemberPresenceSummary>;
  startLocationSharing: () => Promise<boolean>;
  stopLocationSharing: () => Promise<void>;
  refreshSharingStatus: () => Promise<SharingStatusDto | null>;
  refreshRoomLocations: (roomId: string) => Promise<RoomLocationSnapshotDto | null>;
  resyncAllSubscribedRooms: () => Promise<void>;
  clearSyncError: () => void;
}

const LiveSyncContext = createContext<LiveSyncContextValue | undefined>(undefined);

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
    acquireForegroundWatch,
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
  const [roomSnapshotsByRoomId, setRoomSnapshotsByRoomId] = useState<
    Record<string, RoomLocationSnapshotDto>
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
  const roomsRef = useRef(rooms);
  roomsRef.current = rooms;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const clearSyncError = useCallback(() => setSyncError(null), []);

  const mergeMemberDto = useCallback(
    (dto: MemberLocationDto, forceOverride = false) => {
      setMemberLocationsByUserId((prev) => {
        const existing = prev[dto.userId];
        if (!forceOverride && existing) {
          const incomingSeq = dto.updateSequence ?? 0;
          const existingSeq = existing.updateSequence ?? 0;
          if (incomingSeq > 0 && existingSeq > 0 && incomingSeq < existingSeq) {
            return prev;
          }
          if (
            dto.deviceTimestamp &&
            existing.deviceTimestamp &&
            Date.parse(dto.deviceTimestamp) < Date.parse(existing.deviceTimestamp)
          ) {
            return prev;
          }
        }
        return {
          ...prev,
          [dto.userId]: dto,
        };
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

        setRoomSnapshotsByRoomId((prev) => ({
          ...prev,
          [roomId]: snapshot,
        }));
        setMemberLocationsByUserId((prev) => {
          const next = { ...prev };
          snapshot.members.forEach((m) => {
            next[m.userId] = m;
          });
          return next;
        });
        setLastSyncedAt(snapshot.serverTime || new Date().toISOString());
        return snapshot;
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

  const refreshSharingStatus =
    useCallback(async (): Promise<SharingStatusDto | null> => {
      if (!isAuthenticated || !user) return null;
      try {
        const status = await locationApiService.getSharingStatus();
        if (!isMountedRef.current) return null;
        setSharingStatus(status);
        setIsSharingEnabled(Boolean(status.sharingEnabled));
        syncCrewSettingsSharing(Boolean(status.sharingEnabled));
        if (status.latestLocation) {
          mergeMemberDto(status.latestLocation, true);
        }
        return status;
      } catch {
        return null;
      }
    }, [isAuthenticated, mergeMemberDto, syncCrewSettingsSharing, user]);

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
        }
      }
    );

    const unsubErrors = locationWebSocketClient.subscribeErrors((wsErr) => {
      if (!isMountedRef.current) return;
      setSyncError(wsErr.message);
    });

    return () => {
      unsubState();
      unsubErrors();
    };
  }, [resyncAllSubscribedRooms]);

  // Load initial sharing status (default OFF) and tear down everything cleanly on logout
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setIsSharingEnabled(false);
      syncCrewSettingsSharing(false);
      setSharingStatus(null);
      setRoomSnapshotsByRoomId({});
      setMemberLocationsByUserId({});
      setSyncError(null);
      setLastSyncedAt(null);
      lastSentLocationRef.current = null;
      lastSentAtRef.current = null;
      sequenceRef.current = 0;
      locationWebSocketClient.disconnect(true).catch(() => undefined);
      return;
    }

    refreshSharingStatus().catch(() => undefined);
  }, [isAuthenticated, refreshSharingStatus, syncCrewSettingsSharing, user]);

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
      if (isAuthenticated) {
        locationWebSocketClient.disconnect(true).catch(() => undefined);
      }
      return;
    }

    const activeIds = roomIdsKey.split(',').filter(Boolean);
    locationWebSocketClient.connect().catch(() => undefined);

    const handleRoomEvent = (event: LocationBroadcastEventDto) => {
      if (!isMountedRef.current) return;
      setLastSyncedAt(event.eventTimestamp || new Date().toISOString());

      if (event.eventType === 'ROOM_DELETED') {
        setRoomSnapshotsByRoomId((prev) => {
          const clone = { ...prev };
          delete clone[event.roomId];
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
          refreshRooms().catch(() => undefined);
        } else {
          fetchRoomDetails(event.roomId).catch(() => undefined);
          refreshRoomLocations(event.roomId).catch(() => undefined);
        }
        return;
      }

      if (event.memberLocation) {
        const force =
          event.eventType === 'SHARING_STOPPED' ||
          event.eventType === 'MEMBER_OFFLINE';
        mergeMemberDto(event.memberLocation, force);
      }
    };

    const unsubscribers = activeIds.map((rid) => {
      refreshRoomLocations(rid).catch(() => undefined);
      return locationWebSocketClient.subscribeRoomLocations(rid, handleRoomEvent);
    });

    return () => {
      unsubscribers.forEach((unsub) => unsub());
    };
  }, [
    fetchRoomDetails,
    isAuthenticated,
    mergeMemberDto,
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
      const payload: LocationUpdateRequestDto = {
        latitude: loc.latitude,
        longitude: loc.longitude,
        accuracy: loc.accuracy,
        altitude: loc.altitude,
        speed: loc.speed,
        heading: loc.heading,
        deviceTimestamp: loc.timestamp,
        updateSequence: nextSeq,
      };

      lastSentLocationRef.current = loc;
      lastSentAtRef.current = Date.now();

      try {
        const sentViaWs = locationWebSocketClient.publishLocationUpdate(
          activeRooms[0].id,
          payload
        );
        if (sentViaWs) {
          setSyncError(null);
          setLastSyncedAt(new Date().toISOString());
          return;
        }
        // Fallback smoothly to REST if WebSocket is reconnecting
        const updatedDto = await locationApiService.updateLocation(payload);
        if (isMountedRef.current) {
          mergeMemberDto(updatedDto, false);
          setSyncError(null);
          setLastSyncedAt(updatedDto.serverReceivedAt ?? new Date().toISOString());
        }
      } catch (err) {
        if (isMountedRef.current) {
          setSyncError(
            err instanceof Error ? err.message : 'Unable to sync GPS update.'
          );
        }
      } finally {
        transmitInFlightRef.current = false;
      }
    },
    [isAuthenticated, isSharingEnabled, mergeMemberDto, user]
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
            }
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
    currentLocation,
    isAuthenticated,
    mergeMemberDto,
    openConsentPrompt,
    permissionDetails.granted,
    permissionDetails.servicesEnabled,
    permissionDetails.supported,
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
    lastSentLocationRef.current = null;
    lastSentAtRef.current = null;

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
        setMemberLocationsByUserId((prev) => {
          const existing = prev[user.id];
          if (!existing) return prev;
          return {
            ...prev,
            [user.id]: {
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
              serverReceivedAt: status.lastUpdated ?? new Date().toISOString(),
            },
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
                effectiveStatus === 'LIVE' || effectiveStatus === 'STALE',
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
        roomSnapshotsByRoomId,
        memberLocationsByUserId,
        memberMapLocationsByUserId,
        memberPresenceByUserId,
        startLocationSharing,
        stopLocationSharing,
        refreshSharingStatus,
        refreshRoomLocations,
        resyncAllSubscribedRooms,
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
