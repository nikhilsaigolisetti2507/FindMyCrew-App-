import { Platform } from 'react-native';
import * as ExpoLocation from 'expo-location';
import { ILocationService } from './locationContracts';
import { locationPermissionService } from './locationPermissionService';
import {
  DEFAULT_LOCATION_TIMEOUT_MS,
  DEFAULT_REFINEMENT_WINDOW_MS,
  DeviceLocation,
  FRESH_LOCATION_MAX_AGE_MS,
  HIGH_ACCURACY_MAX_METERS,
  LocationFetchOptions,
  LocationPermissionDetails,
  LocationPermissionState,
  LocationServiceError,
  REFINE_TRIGGER_ACCURACY_METERS,
  toDeviceLocation,
  toMapLocation,
  validateDeviceLocation,
} from './locationTypes';
import { Location } from '../../types';

function mapLocationRuntimeError(error: unknown): LocationServiceError {
  if (error instanceof LocationServiceError) {
    return error;
  }

  const errObj =
    error && typeof error === 'object'
      ? (error as { code?: string | number; message?: string; name?: string })
      : {};
  const msg = typeof errObj.message === 'string' ? errObj.message : '';
  const lower = msg.toLowerCase();

  if (
    errObj.code === 1 ||
    errObj.code === 'E_LOCATION_UNAUTHORIZED' ||
    lower.includes('permission denied') ||
    lower.includes('not granted')
  ) {
    return new LocationServiceError(
      'PERMISSION_DENIED',
      'Location permission was denied. Grant foreground precise location access to view your GPS position.',
      error
    );
  }

  if (
    errObj.code === 'E_LOCATION_SERVICES_DISABLED' ||
    lower.includes('location services are disabled') ||
    lower.includes('location provider is unavailable')
  ) {
    return new LocationServiceError(
      'SERVICES_DISABLED',
      'Location services are disabled. Please enable GPS in your device settings.',
      error
    );
  }

  if (
    errObj.code === 3 ||
    errObj.code === 'E_LOCATION_TIMEOUT' ||
    lower.includes('timeout') ||
    lower.includes('timed out')
  ) {
    return new LocationServiceError(
      'TIMEOUT',
      'High-accuracy GPS fix timed out. Move near a window or outdoors with a clearer sky view and try again.',
      error
    );
  }

  if (errObj.name === 'UnavailabilityError' || errObj.code === 'ERR_UNAVAILABLE') {
    return new LocationServiceError(
      'UNSUPPORTED_DEVICE',
      'Location services are not supported on this device or browser.',
      error
    );
  }

  return new LocationServiceError(
    'LOCATION_UNAVAILABLE',
    'Unable to determine your current location. Please try again.',
    error
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new LocationServiceError(
              'TIMEOUT',
              'High-accuracy GPS fix timed out. Move near a window or outdoors with a clearer sky view and try again.'
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

async function requestFreshRawLocation(
  timeoutMs: number,
  mayShowUserSettingsDialog: boolean
): Promise<ExpoLocation.LocationObject> {
  // On web, pass maximumAge: 0 directly to avoid ExpoLocation.web's maximumAge: Infinity cache default.
  if (
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    navigator.geolocation?.getCurrentPosition
  ) {
    const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 0,
      });
    });

    return {
      coords: {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        altitude: pos.coords.altitude,
        accuracy: pos.coords.accuracy,
        altitudeAccuracy: pos.coords.altitudeAccuracy,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
      },
      timestamp: pos.timestamp || Date.now(),
    };
  }

  // On native Android/iOS, BestForNavigation maps to FusedLocationProvider PRIORITY_HIGH_ACCURACY
  // (500ms cache max) and CoreLocation kCLLocationAccuracyBestForNavigation.
  return withTimeout(
    ExpoLocation.getCurrentPositionAsync({
      accuracy: ExpoLocation.Accuracy.BestForNavigation,
      mayShowUserSettingsDialog,
    }),
    timeoutMs
  );
}

function pickBetterLocation(
  currentBest: DeviceLocation,
  candidate: DeviceLocation
): DeviceLocation {
  if (currentBest.accuracy === null) {
    return candidate.accuracy !== null ? candidate : candidate.timestamp >= currentBest.timestamp ? candidate : currentBest;
  }
  if (candidate.accuracy === null) {
    return currentBest;
  }
  if (candidate.accuracy < currentBest.accuracy) {
    return candidate;
  }
  if (
    candidate.accuracy === currentBest.accuracy &&
    candidate.timestamp > currentBest.timestamp
  ) {
    return candidate;
  }
  return currentBest;
}

/**
 * Bounded GPS refinement pass when an initial fix is coarse (e.g. initial Wi-Fi/cell lock > 35m).
 * Stops immediately once target accuracy (<= 20m) is reached or refinement budget expires.
 */
async function refineLocationFix(
  initial: DeviceLocation,
  targetAccuracyMeters: number,
  refinementWindowMs: number,
  maxAgeMs: number
): Promise<DeviceLocation> {
  let best = initial;
  let cleaned = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopWatch: (() => void) | null = null;

  return new Promise<DeviceLocation>((resolve) => {
    const finish = () => {
      if (cleaned) return;
      cleaned = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (stopWatch) {
        stopWatch();
        stopWatch = null;
      }
      resolve(best);
    };

    timer = setTimeout(finish, refinementWindowMs);

    startForegroundDeviceWatchImpl(
      (update) => {
        const check = validateDeviceLocation(update, { maxAgeMs });
        if (!check.valid) return;
        best = pickBetterLocation(best, update);
        if (best.accuracy !== null && best.accuracy <= targetAccuracyMeters) {
          finish();
        }
      },
      () => {
        // Ignore transient watch error during refinement and keep best fix
      },
      {
        highAccuracy: true,
        timeIntervalMs: 1000,
        distanceIntervalMeters: 0,
      }
    )
      .then((cleanup) => {
        if (cleaned) {
          cleanup();
        } else {
          stopWatch = cleanup;
        }
      })
      .catch(() => {
        finish();
      });
  });
}

async function startForegroundDeviceWatchImpl(
  onUpdate: (loc: DeviceLocation) => void,
  onError?: (err: LocationServiceError) => void,
  options: {
    highAccuracy?: boolean;
    timeIntervalMs?: number;
    distanceIntervalMeters?: number;
    maxAgeMs?: number;
  } = {}
): Promise<() => void> {
  const details = await locationPermissionService.getPermissionDetails();
  if (!details.supported || !details.granted || !details.servicesEnabled) {
    return () => {};
  }

  let isDisposed = false;
  let webWatchId: number | null = null;
  let subscription: ExpoLocation.LocationSubscription | null = null;

  if (
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    navigator.geolocation?.watchPosition
  ) {
    webWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        if (isDisposed) return;
        const candidate = toDeviceLocation({
          coords: {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
            altitude: pos.coords.altitude,
            accuracy: pos.coords.accuracy,
            altitudeAccuracy: pos.coords.altitudeAccuracy,
            heading: pos.coords.heading,
            speed: pos.coords.speed,
          },
          timestamp: pos.timestamp || Date.now(),
        });
        const check = validateDeviceLocation(candidate, {
          maxAgeMs: options.maxAgeMs ?? FRESH_LOCATION_MAX_AGE_MS,
        });
        if (check.valid) {
          onUpdate(candidate);
        }
      },
      (geoErr) => {
        if (!isDisposed && onError) {
          onError(mapLocationRuntimeError(geoErr));
        }
      },
      {
        enableHighAccuracy: options.highAccuracy !== false,
        maximumAge: 0,
        timeout: DEFAULT_LOCATION_TIMEOUT_MS,
      }
    );

    return () => {
      if (isDisposed) return;
      isDisposed = true;
      if (webWatchId !== null && navigator.geolocation?.clearWatch) {
        navigator.geolocation.clearWatch(webWatchId);
        webWatchId = null;
      }
    };
  }

  try {
    subscription = await ExpoLocation.watchPositionAsync(
      {
        accuracy:
          options.highAccuracy !== false
            ? ExpoLocation.Accuracy.BestForNavigation
            : ExpoLocation.Accuracy.Balanced,
        timeInterval: options.timeIntervalMs ?? 6000,
        distanceInterval: options.distanceIntervalMeters ?? 5,
        mayShowUserSettingsDialog: false,
      },
      (locObj) => {
        if (isDisposed) return;
        const candidate = toDeviceLocation(locObj);
        const check = validateDeviceLocation(candidate, {
          maxAgeMs: options.maxAgeMs ?? FRESH_LOCATION_MAX_AGE_MS,
        });
        if (check.valid) {
          onUpdate(candidate);
        }
      },
      (reason) => {
        if (!isDisposed && onError) {
          onError(mapLocationRuntimeError(new Error(reason)));
        }
      }
    );

    if (isDisposed) {
      subscription.remove();
      subscription = null;
    }
  } catch (err) {
    if (!isDisposed && onError) {
      onError(mapLocationRuntimeError(err));
    }
  }

  return () => {
    if (isDisposed) return;
    isDisposed = true;
    if (subscription) {
      subscription.remove();
      subscription = null;
    }
  };
}

export const locationService: ILocationService & {
  startForegroundDeviceWatch: typeof startForegroundDeviceWatchImpl;
  getLastKnownStalePosition: () => Promise<DeviceLocation | null>;
} = {
  async getPermissionStatus(): Promise<LocationPermissionState> {
    const details = await locationPermissionService.getPermissionDetails();
    return details.state;
  },

  async getPermissionDetails(): Promise<LocationPermissionDetails> {
    return locationPermissionService.getPermissionDetails();
  },

  async requestForegroundPermission(): Promise<LocationPermissionState> {
    const details = await locationPermissionService.requestForegroundPermission();
    return details.state;
  },

  async requestBackgroundPermission(): Promise<LocationPermissionState> {
    const details = await locationPermissionService.requestBackgroundPermission();
    return details.state;
  },

  async getLastKnownStalePosition(): Promise<DeviceLocation | null> {
    try {
      const lastKnown = await ExpoLocation.getLastKnownPositionAsync();
      if (!lastKnown) return null;
      const converted = toDeviceLocation(lastKnown, true);
      const check = validateDeviceLocation(converted, { allowStale: true });
      return check.valid ? converted : null;
    } catch {
      return null;
    }
  },

  async getCurrentDevicePosition(
    options: LocationFetchOptions = {}
  ): Promise<DeviceLocation> {
    const details = await locationPermissionService.getPermissionDetails();

    if (!details.supported) {
      throw new LocationServiceError(
        'UNSUPPORTED_DEVICE',
        'Location services are not supported on this device or browser.'
      );
    }

    if (!details.granted) {
      if (details.state === 'PERMANENTLY_DENIED') {
        throw new LocationServiceError(
          'PERMISSION_PERMANENTLY_DENIED',
          'Location access was denied permanently. Open device settings to allow foreground location access.'
        );
      }
      throw new LocationServiceError(
        'PERMISSION_DENIED',
        'Location permission is required to detect your current position.'
      );
    }

    if (!details.servicesEnabled) {
      throw new LocationServiceError(
        'SERVICES_DISABLED',
        'Location services are disabled. Please enable GPS in your device settings.'
      );
    }

    const timeoutMs = options.timeoutMs ?? DEFAULT_LOCATION_TIMEOUT_MS;
    const maxAgeMs = options.maxAgeMs ?? FRESH_LOCATION_MAX_AGE_MS;
    const mayPromptDialog = Boolean(options.mayPromptAndroidAccuracyDialog);

    let candidate: DeviceLocation;
    try {
      let raw = await requestFreshRawLocation(timeoutMs, mayPromptDialog);
      candidate = toDeviceLocation(raw, false);

      let validation = validateDeviceLocation(candidate, { maxAgeMs });
      if (!validation.valid) {
        // Retry once cleanly when an invalid or stale cached coordinate was received.
        raw = await requestFreshRawLocation(timeoutMs, false);
        candidate = toDeviceLocation(raw, false);
        validation = validateDeviceLocation(candidate, { maxAgeMs });

        if (!validation.valid) {
          if (validation.reason === 'INVALID_COORDINATES') {
            throw new LocationServiceError(
              'INVALID_COORDINATES',
              'Received invalid GPS coordinates from device. Please refresh outdoors.'
            );
          }
          throw new LocationServiceError(
            'STALE_LOCATION',
            'Device returned only a stale cached location instead of a fresh GPS fix. Please move to a clearer area and retry.'
          );
        }
      }

      const shouldRefine =
        options.refinePoorAccuracy !== false &&
        (candidate.accuracy === null ||
          candidate.accuracy > REFINE_TRIGGER_ACCURACY_METERS);

      if (shouldRefine) {
        candidate = await refineLocationFix(
          candidate,
          options.targetAccuracyMeters ?? HIGH_ACCURACY_MAX_METERS,
          options.refinementWindowMs ?? DEFAULT_REFINEMENT_WINDOW_MS,
          maxAgeMs
        );
      }

      return candidate;
    } catch (err) {
      throw mapLocationRuntimeError(err);
    }
  },

  async getCurrentPosition(
    options: LocationFetchOptions = {}
  ): Promise<Location | null> {
    const deviceLoc = await locationService.getCurrentDevicePosition(options);
    return toMapLocation('self', deviceLoc);
  },

  startForegroundDeviceWatch: startForegroundDeviceWatchImpl,

  async startForegroundWatch(
    onUpdate: (loc: Location) => void,
    onError?: (reason: string) => void
  ): Promise<() => void> {
    return startForegroundDeviceWatchImpl(
      (deviceLoc) => onUpdate(toMapLocation('self', deviceLoc)),
      (err) => onError?.(err.message),
      { highAccuracy: true }
    );
  },

  async startBackgroundTracking(config?: {
    apiBaseUrl: string;
    authToken: string;
    distanceMeters?: number;
    intervalMs?: number;
  }): Promise<void> {
    // Lazy require breaks module cycle between TaskManager, API client, and LocationService
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { backgroundLocationCoordinator } = require('./backgroundTaskManager');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { resolveApiBaseUrl } = require('../api/httpClient');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { tokenStorage } = require('../storage/tokenStorage');

    const apiBaseUrl = config?.apiBaseUrl ?? resolveApiBaseUrl();
    const authToken = config?.authToken ?? (await tokenStorage.getToken()) ?? '';
    await backgroundLocationCoordinator.start({
      apiBaseUrl,
      authToken,
      distanceMeters: config?.distanceMeters,
      intervalMs: config?.intervalMs,
    });
  },

  async stopBackgroundTracking(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { backgroundLocationCoordinator } = require('./backgroundTaskManager');
    await backgroundLocationCoordinator.stop();
  },
};
