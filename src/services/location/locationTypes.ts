import type { LocationObject } from 'expo-location';
import type {
  AccuracyClassification,
  DeviceLocation,
  LocationErrorCode,
  LocationFetchOptions,
  LocationPermissionDetails,
  LocationPermissionState,
  PrecisionLevel,
} from '../../types/location';
import type { Location } from '../../types/models';

export type {
  AccuracyClassification,
  DeviceLocation,
  LocationErrorCode,
  LocationFetchOptions,
  LocationPermissionDetails,
  LocationPermissionState,
  PrecisionLevel,
};

export const LOCATION_PERMISSION_RATIONALE =
  'FindMyCrew needs access to your location so you can see your position on the map and share your location with your selected crew when you choose to enable sharing.';

export const BACKGROUND_PERMISSION_RATIONALE =
  'Allow background ("Always") location access so FindMyCrew can continue collecting your consented live GPS position when minimized or locked, and display a persistent status notification while active.';

export const BROWSER_BACKGROUND_LIMITATION_NOTICE =
  'Browser tabs cannot guarantee background or closed-tab GPS tracking. Install the native Android/iOS FindMyCrew build for continuous background & offline tracking.';

/**
 * GPS Horizontal Accuracy Classification Thresholds (meters):
 * - HIGH: <= 20 m (typical outdoor GNSS / satellite lock)
 * - MODERATE: 21 m to 65 m (hybrid GNSS + Wi-Fi)
 * - LOW: > 65 m (indoor / weak satellite signal / approximate cell or IP fix)
 */
export const HIGH_ACCURACY_MAX_METERS = 20;
export const MODERATE_ACCURACY_MAX_METERS = 65;
export const POOR_ACCURACY_THRESHOLD_METERS = MODERATE_ACCURACY_MAX_METERS;
export const REFINE_TRIGGER_ACCURACY_METERS = 35;

/** Fresh location maximum cache age (30 seconds) and timeout defaults */
export const FRESH_LOCATION_MAX_AGE_MS = 30000;
export const DEFAULT_LOCATION_TIMEOUT_MS = 20000;
export const DEFAULT_REFINEMENT_WINDOW_MS = 2800;

export class LocationServiceError extends Error {
  readonly code: LocationErrorCode;
  readonly causeError?: unknown;

  constructor(code: LocationErrorCode, message: string, causeError?: unknown) {
    super(message);
    this.name = 'LocationServiceError';
    this.code = code;
    this.causeError = causeError;
  }
}

export function classifyGpsAccuracy(
  accuracyMeters: number | null | undefined
): AccuracyClassification {
  if (
    typeof accuracyMeters !== 'number' ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0
  ) {
    return 'UNAVAILABLE';
  }
  if (accuracyMeters <= HIGH_ACCURACY_MAX_METERS) {
    return 'HIGH';
  }
  if (accuracyMeters <= MODERATE_ACCURACY_MAX_METERS) {
    return 'MODERATE';
  }
  return 'LOW';
}

export function getAccuracyDescription(
  classification: AccuracyClassification
): string {
  switch (classification) {
    case 'HIGH':
      return 'High accuracy';
    case 'MODERATE':
      return 'Moderate accuracy';
    case 'LOW':
      return 'Low accuracy';
    case 'UNAVAILABLE':
      return 'Accuracy unavailable';
  }
}

export function isPoorGpsAccuracy(
  accuracyMeters: number | null | undefined
): boolean {
  return classifyGpsAccuracy(accuracyMeters) === 'LOW';
}

function sanitizeNullableMetric(
  value: number | null | undefined,
  allowNegative: boolean
): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  if (!allowNegative && value < 0) {
    return null;
  }
  return value;
}

export function isValidCoordinatePair(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): boolean {
  return (
    typeof latitude === 'number' &&
    typeof longitude === 'number' &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export function validateDeviceLocation(
  loc: DeviceLocation | null | undefined,
  options: { maxAgeMs?: number; allowStale?: boolean } = {}
): {
  valid: boolean;
  isStale: boolean;
  reason?: 'INVALID_COORDINATES' | 'STALE_LOCATION';
} {
  if (!loc || !isValidCoordinatePair(loc.latitude, loc.longitude)) {
    return { valid: false, isStale: false, reason: 'INVALID_COORDINATES' };
  }

  if (typeof loc.timestamp !== 'number' || !Number.isFinite(loc.timestamp) || loc.timestamp <= 0) {
    return { valid: false, isStale: true, reason: 'STALE_LOCATION' };
  }

  const maxAgeMs = options.maxAgeMs ?? FRESH_LOCATION_MAX_AGE_MS;
  const ageMs = Date.now() - loc.timestamp;
  const isStale = Boolean(loc.isStale) || ageMs > maxAgeMs;

  if (isStale && !options.allowStale) {
    return { valid: false, isStale: true, reason: 'STALE_LOCATION' };
  }

  return { valid: true, isStale };
}

export function toDeviceLocation(
  obj: LocationObject,
  isStale = false
): DeviceLocation {
  return {
    latitude: obj.coords.latitude,
    longitude: obj.coords.longitude,
    accuracy: sanitizeNullableMetric(obj.coords.accuracy, false),
    altitude: sanitizeNullableMetric(obj.coords.altitude, true),
    speed: sanitizeNullableMetric(obj.coords.speed, false),
    heading: sanitizeNullableMetric(obj.coords.heading, false),
    timestamp:
      typeof obj.timestamp === 'number' && Number.isFinite(obj.timestamp)
        ? obj.timestamp
        : Date.now(),
    isMocked: obj.mocked,
    isStale,
  };
}

export function toMapLocation(userId: string, device: DeviceLocation): Location {
  return {
    id: `gps-${device.timestamp}`,
    userId,
    latitude: device.latitude,
    longitude: device.longitude,
    accuracyMeters: device.accuracy,
    altitudeMeters: device.altitude,
    speedMps: device.speed,
    headingDegrees: device.heading,
    placeLabel: device.isStale ? 'Last Known (Stale)' : 'Current Device Location',
    updatedAt: new Date(device.timestamp).toISOString(),
    isSample: false,
  };
}
