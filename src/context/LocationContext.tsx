import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { ConfirmModal } from '../components/common/ConfirmModal';
import {
  AccuracyClassification,
  DeviceLocation,
  LOCATION_PERMISSION_RATIONALE,
  LocationFetchOptions,
  LocationPermissionDetails,
  LocationServiceError,
  classifyGpsAccuracy,
  isPoorGpsAccuracy,
  locationPermissionService,
  locationService,
} from '../services/location';
import type { OpenSettingsResult } from '../services/location/locationPermissionService';

const INITIAL_PERMISSION_DETAILS: LocationPermissionDetails = {
  state: 'UNDETERMINED',
  granted: false,
  canAskAgain: true,
  servicesEnabled: true,
  backgroundGranted: false,
  supported: true,
  precisionLevel: 'UNKNOWN',
  gpsHardwareAvailable: true,
};

interface LocationContextValue {
  permissionDetails: LocationPermissionDetails;
  currentLocation: DeviceLocation | null;
  staleLocation: DeviceLocation | null;
  isCheckingPermission: boolean;
  hasResolvedInitialPermission: boolean;
  isLoadingLocation: boolean;
  locationError: LocationServiceError | null;
  hasPoorAccuracy: boolean;
  accuracyClassification: AccuracyClassification;
  isPreciseLocationEnabled: boolean;
  isNetworkConnected: boolean;
  consentPromptVisible: boolean;
  appStateStatus: AppStateStatus;
  checkPermissionStatus: () => Promise<LocationPermissionDetails>;
  openConsentPrompt: () => void;
  dismissConsentPrompt: () => void;
  confirmConsentAndRequest: (
    options?: LocationFetchOptions
  ) => Promise<LocationPermissionDetails>;
  refreshLocation: (
    options?: LocationFetchOptions & { promptIfUndetermined?: boolean }
  ) => Promise<DeviceLocation | null>;
  openDeviceSettings: (forGpsServices?: boolean) => Promise<OpenSettingsResult>;
  acquireForegroundWatch: (options?: { highAccuracy?: boolean }) => () => void;
}

const LocationContext = createContext<LocationContextValue | undefined>(
  undefined
);

export const LocationProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [permissionDetails, setPermissionDetails] =
    useState<LocationPermissionDetails>(INITIAL_PERMISSION_DETAILS);
  const [currentLocation, setCurrentLocation] =
    useState<DeviceLocation | null>(null);
  const [staleLocation, setStaleLocation] = useState<DeviceLocation | null>(
    null
  );
  const [isCheckingPermission, setIsCheckingPermission] = useState(false);
  const [hasResolvedInitialPermission, setHasResolvedInitialPermission] =
    useState(false);
  const [isLoadingLocation, setIsLoadingLocation] = useState(false);
  const [locationError, setLocationError] =
    useState<LocationServiceError | null>(null);
  const [consentPromptVisible, setConsentPromptVisible] = useState(false);
  const [appStateStatus, setAppStateStatus] = useState<AppStateStatus>(
    AppState.currentState === 'background' ||
      AppState.currentState === 'inactive'
      ? AppState.currentState
      : 'active'
  );
  const [isNetworkConnected, setIsNetworkConnected] = useState<boolean>(() => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'onLine' in navigator) {
      return Boolean(navigator.onLine);
    }
    return true;
  });
  const [watcherCount, setWatcherCount] = useState(0);
  const [watchHighAccuracy, setWatchHighAccuracy] = useState(true);

  const isMountedRef = useRef(true);
  const refreshInFlightRef = useRef<Promise<DeviceLocation | null> | null>(null);
  const watchCleanupRef = useRef<(() => void) | null>(null);
  const permissionRef = useRef<LocationPermissionDetails>(
    INITIAL_PERMISSION_DETAILS
  );
  const lastLocationRef = useRef<DeviceLocation | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (watchCleanupRef.current) {
        watchCleanupRef.current();
        watchCleanupRef.current = null;
      }
    };
  }, []);

  // Track network connectivity across Android, iOS (NetInfo), and Web (GPS remains independent).
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (
        typeof window === 'undefined' ||
        typeof window.addEventListener !== 'function'
      ) {
        return;
      }
      const initialOnline =
        typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
          ? navigator.onLine
          : true;
      setIsNetworkConnected(initialOnline);
      const handleOnline = () => setIsNetworkConnected(true);
      const handleOffline = () => setIsNetworkConnected(false);
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      return () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }

    let unsubscribe: (() => void) | undefined;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const rawNetInfo = require('@react-native-community/netinfo') as {
        default?: {
          fetch?: () => Promise<{
            isConnected?: boolean | null;
            isInternetReachable?: boolean | null;
          }>;
          addEventListener?: (
            cb: (state: {
              isConnected?: boolean | null;
              isInternetReachable?: boolean | null;
            }) => void
          ) => () => void;
        };
        fetch?: () => Promise<{
          isConnected?: boolean | null;
          isInternetReachable?: boolean | null;
        }>;
        addEventListener?: (
          cb: (state: {
            isConnected?: boolean | null;
            isInternetReachable?: boolean | null;
          }) => void
        ) => () => void;
      };
      const NetInfo = rawNetInfo?.default ?? rawNetInfo;

      const applyNetState = (state: {
        isConnected?: boolean | null;
        isInternetReachable?: boolean | null;
      }) => {
        if (!isMountedRef.current) return;
        const connected =
          state.isConnected === true && state.isInternetReachable !== false;
        setIsNetworkConnected(connected);
      };

      if (typeof NetInfo.fetch === 'function') {
        NetInfo.fetch().then(applyNetState).catch(() => undefined);
      }
      if (typeof NetInfo.addEventListener === 'function') {
        unsubscribe = NetInfo.addEventListener(applyNetState);
      }
    } catch {
      // Fallback cleanly if NetInfo native module is unavailable in test runner
    }

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, []);

  const syncPermissionState = useCallback(
    (details: LocationPermissionDetails) => {
      permissionRef.current = details;
      if (!isMountedRef.current) return;
      setPermissionDetails(details);

      if (!details.supported) {
        setCurrentLocation(null);
        setStaleLocation(null);
        lastLocationRef.current = null;
        setLocationError(
          new LocationServiceError(
            'UNSUPPORTED_DEVICE',
            'Location services are not supported on this device or browser.'
          )
        );
      } else if (details.state === 'PERMANENTLY_DENIED') {
        setCurrentLocation(null);
        setStaleLocation(null);
        lastLocationRef.current = null;
        setLocationError(
          new LocationServiceError(
            'PERMISSION_PERMANENTLY_DENIED',
            'Location access is blocked in settings. Open device settings to enable precise location while using FindMyCrew.'
          )
        );
      } else if (details.state === 'DENIED') {
        setCurrentLocation(null);
        setStaleLocation(null);
        lastLocationRef.current = null;
        setLocationError(
          new LocationServiceError(
            'PERMISSION_DENIED',
            'Location access was denied. Grant foreground location permission to display your position on the map.'
          )
        );
      } else if (details.state === 'SERVICES_DISABLED' || !details.servicesEnabled) {
        setCurrentLocation(null);
        lastLocationRef.current = null;
        setLocationError(
          new LocationServiceError(
            'SERVICES_DISABLED',
            'Location services are disabled. Please enable GPS in your device settings.'
          )
        );
      } else {
        setLocationError((prev) =>
          prev &&
          (prev.code === 'PERMISSION_DENIED' ||
            prev.code === 'PERMISSION_PERMANENTLY_DENIED' ||
            prev.code === 'SERVICES_DISABLED' ||
            prev.code === 'UNSUPPORTED_DEVICE')
            ? null
            : prev
        );
      }
    },
    []
  );

  const checkPermissionStatus =
    useCallback(async (): Promise<LocationPermissionDetails> => {
      if (isMountedRef.current) {
        setIsCheckingPermission(true);
      }
      try {
        const details = await locationPermissionService.getPermissionDetails();
        syncPermissionState(details);
        return details;
      } finally {
        if (isMountedRef.current) {
          setIsCheckingPermission(false);
          setHasResolvedInitialPermission(true);
        }
      }
    }, [syncPermissionState]);

  const refreshLocation = useCallback(
    async (
      options: LocationFetchOptions & { promptIfUndetermined?: boolean } = {}
    ): Promise<DeviceLocation | null> => {
      if (refreshInFlightRef.current) {
        return refreshInFlightRef.current;
      }

      const task = (async () => {
        if (isMountedRef.current) {
          setIsLoadingLocation(true);
        }

        try {
          const details = await locationPermissionService.getPermissionDetails();
          syncPermissionState(details);

          if (!details.supported) {
            return null;
          }

          if (details.state === 'UNDETERMINED') {
            if (options.promptIfUndetermined && isMountedRef.current) {
              setConsentPromptVisible(true);
            }
            return null;
          }

          if (!details.granted || !details.servicesEnabled) {
            return null;
          }

          const deviceLoc = await locationService.getCurrentDevicePosition({
            highAccuracy: true,
            refinePoorAccuracy: true,
            ...options,
          });
          if (isMountedRef.current) {
            lastLocationRef.current = deviceLoc;
            setCurrentLocation(deviceLoc);
            setStaleLocation(null);
            setLocationError(null);
          }
          return deviceLoc;
        } catch (err) {
          const mapped =
            err instanceof LocationServiceError
              ? err
              : new LocationServiceError(
                  'LOCATION_UNAVAILABLE',
                  'Unable to determine your current location. Please try again.',
                  err
                );

          let fallbackStale: DeviceLocation | null = null;
          if (
            mapped.code === 'STALE_LOCATION' ||
            mapped.code === 'TIMEOUT' ||
            mapped.code === 'LOCATION_UNAVAILABLE'
          ) {
            fallbackStale = await locationService.getLastKnownStalePosition();
          }

          if (isMountedRef.current) {
            if (
              mapped.code === 'PERMISSION_DENIED' ||
              mapped.code === 'PERMISSION_PERMANENTLY_DENIED' ||
              mapped.code === 'SERVICES_DISABLED' ||
              mapped.code === 'STALE_LOCATION' ||
              mapped.code === 'INVALID_COORDINATES'
            ) {
              lastLocationRef.current = null;
              setCurrentLocation(null);
            }
            if (fallbackStale) {
              setStaleLocation(fallbackStale);
            }
            setLocationError(mapped);
          }
          return null;
        } finally {
          if (isMountedRef.current) {
            setIsLoadingLocation(false);
          }
          refreshInFlightRef.current = null;
        }
      })();

      refreshInFlightRef.current = task;
      return task;
    },
    [syncPermissionState]
  );

  const openConsentPrompt = useCallback(() => {
    setConsentPromptVisible(true);
  }, []);

  const dismissConsentPrompt = useCallback(() => {
    setConsentPromptVisible(false);
  }, []);

  const confirmConsentAndRequest = useCallback(
    async (
      options: LocationFetchOptions = {}
    ): Promise<LocationPermissionDetails> => {
      setConsentPromptVisible(false);
      if (isMountedRef.current) {
        setIsCheckingPermission(true);
      }
      let details: LocationPermissionDetails;
      try {
        details = await locationPermissionService.requestForegroundPermission();
        syncPermissionState(details);
      } finally {
        if (isMountedRef.current) {
          setIsCheckingPermission(false);
          setHasResolvedInitialPermission(true);
        }
      }

      if (details.granted && details.servicesEnabled) {
        await refreshLocation({
          highAccuracy: true,
          refinePoorAccuracy: true,
          mayPromptAndroidAccuracyDialog: true,
          ...options,
        });
      }
      return details;
    },
    [refreshLocation, syncPermissionState]
  );

  const openDeviceSettings = useCallback(async (forGpsServices = false) => {
    if (forGpsServices) {
      return locationPermissionService.openDeviceGpsSettings();
    }
    return locationPermissionService.openLocationSettings();
  }, []);

  const acquireForegroundWatch = useCallback(
    (options: { highAccuracy?: boolean } = {}) => {
      if (typeof options.highAccuracy === 'boolean') {
        setWatchHighAccuracy(options.highAccuracy);
      }
      setWatcherCount((c) => c + 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        setWatcherCount((c) => Math.max(0, c - 1));
      };
    },
    []
  );

  useEffect(() => {
    checkPermissionStatus();
  }, [checkPermissionStatus]);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      async (nextState: AppStateStatus) => {
        if (!isMountedRef.current) return;
        setAppStateStatus(nextState);

        if (nextState === 'background' || nextState === 'inactive') {
          if (watchCleanupRef.current) {
            watchCleanupRef.current();
            watchCleanupRef.current = null;
          }
          return;
        }

        if (nextState !== 'active') {
          return;
        }

        const prevDetails = permissionRef.current;
        const nextDetails = await checkPermissionStatus();
        const newlyReady =
          (!prevDetails.granted ||
            !prevDetails.servicesEnabled ||
            prevDetails.precisionLevel !== nextDetails.precisionLevel) &&
          nextDetails.granted &&
          nextDetails.servicesEnabled;

        if (
          newlyReady ||
          (nextDetails.granted &&
            nextDetails.servicesEnabled &&
            !lastLocationRef.current &&
            watcherCount > 0)
        ) {
          refreshLocation({ highAccuracy: true, refinePoorAccuracy: true });
        }
      }
    );

    return () => {
      subscription.remove();
    };
  }, [checkPermissionStatus, refreshLocation, watcherCount]);

  useEffect(() => {
    const canWatch =
      watcherCount > 0 &&
      appStateStatus === 'active' &&
      permissionDetails.supported &&
      permissionDetails.granted &&
      permissionDetails.servicesEnabled;

    if (!canWatch) {
      if (watchCleanupRef.current) {
        watchCleanupRef.current();
        watchCleanupRef.current = null;
      }
      return;
    }

    let cancelled = false;
    locationService
      .startForegroundDeviceWatch(
        (deviceLoc) => {
          if (!isMountedRef.current || cancelled || deviceLoc.isStale) return;
          if (
            lastLocationRef.current &&
            deviceLoc.timestamp < lastLocationRef.current.timestamp
          ) {
            return;
          }
          const prevLoc = lastLocationRef.current;
          if (
            prevLoc &&
            Date.now() - prevLoc.timestamp < 45000 &&
            typeof prevLoc.accuracy === 'number' &&
            prevLoc.accuracy <= 35 &&
            typeof deviceLoc.accuracy === 'number' &&
            deviceLoc.accuracy > 150 &&
            deviceLoc.accuracy > prevLoc.accuracy * 3
          ) {
            return;
          }
          lastLocationRef.current = deviceLoc;
          setCurrentLocation(deviceLoc);
          setStaleLocation(null);
          setLocationError(null);
        },
        (err) => {
          if (!isMountedRef.current || cancelled) return;
          setLocationError(err);
        },
        { highAccuracy: watchHighAccuracy }
      )
      .then((cleanup) => {
        if (cancelled) {
          cleanup();
        } else {
          watchCleanupRef.current = cleanup;
        }
      });

    return () => {
      cancelled = true;
      if (watchCleanupRef.current) {
        watchCleanupRef.current();
        watchCleanupRef.current = null;
      }
    };
  }, [
    appStateStatus,
    permissionDetails.granted,
    permissionDetails.servicesEnabled,
    permissionDetails.supported,
    watchHighAccuracy,
    watcherCount,
  ]);

  const accuracyClassification = classifyGpsAccuracy(
    currentLocation?.accuracy ?? null
  );
  const hasPoorAccuracy = isPoorGpsAccuracy(currentLocation?.accuracy ?? null);
  const isPreciseLocationEnabled =
    permissionDetails.precisionLevel !== 'APPROXIMATE';

  return (
    <LocationContext.Provider
      value={{
        permissionDetails,
        currentLocation,
        staleLocation,
        isCheckingPermission,
        hasResolvedInitialPermission,
        isLoadingLocation,
        locationError,
        hasPoorAccuracy,
        accuracyClassification,
        isPreciseLocationEnabled,
        isNetworkConnected,
        consentPromptVisible,
        appStateStatus,
        checkPermissionStatus,
        openConsentPrompt,
        dismissConsentPrompt,
        confirmConsentAndRequest,
        refreshLocation,
        openDeviceSettings,
        acquireForegroundWatch,
      }}
    >
      {children}
      <ConfirmModal
        visible={consentPromptVisible}
        title="Allow Location Access?"
        message={LOCATION_PERMISSION_RATIONALE}
        confirmLabel="Allow Location"
        cancelLabel="Not Now"
        icon="navigate-outline"
        onConfirm={() => {
          confirmConsentAndRequest();
        }}
        onCancel={dismissConsentPrompt}
      />
    </LocationContext.Provider>
  );
};

export function useLocationContext(): LocationContextValue {
  const ctx = useContext(LocationContext);
  if (!ctx) {
    throw new Error('useLocationContext must be used within a LocationProvider');
  }
  return ctx;
}

export function useOptionalLocationContext(): LocationContextValue | undefined {
  return useContext(LocationContext);
}
