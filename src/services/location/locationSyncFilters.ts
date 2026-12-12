import { DeviceLocation } from '../../types/location';
import { FRESH_LOCATION_MAX_AGE_MS, validateDeviceLocation } from './locationTypes';

export const DEFAULT_SYNC_MIN_MOVEMENT_METERS = 5;
export const DEFAULT_SYNC_MAX_UPDATE_INTERVAL_MS = 5000;
export const DEFAULT_SYNC_KEEPALIVE_INTERVAL_MS = 25000;
export const DEFAULT_SYNC_MIN_THROTTLE_MS = 1500;

export interface LocationSyncDecisionOptions {
  minMovementMeters?: number;
  maxUpdateIntervalMs?: number;
  keepaliveIntervalMs?: number;
  minThrottleMs?: number;
  lastSentAtMs?: number | null;
  nowMs?: number;
}

export interface LocationSyncDecision {
  shouldTransmit: boolean;
  reason:
    | 'INITIAL_FIX'
    | 'MEANINGFUL_MOVEMENT'
    | 'ACCURACY_IMPROVED'
    | 'HEARTBEAT_KEEPALIVE'
    | 'INVALID_OR_STALE'
    | 'OUT_OF_ORDER'
    | 'THROTTLED'
    | 'UNCHANGED';
  distanceMeters: number;
}

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const earthRadiusMeters = 6371000;
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

export function evaluateLocationTransmission(
  candidate: DeviceLocation | null | undefined,
  lastSent: DeviceLocation | null | undefined,
  options: LocationSyncDecisionOptions = {}
): LocationSyncDecision {
  const validation = validateDeviceLocation(candidate, {
    maxAgeMs: FRESH_LOCATION_MAX_AGE_MS,
    allowStale: false,
  });

  if (!candidate || !validation.valid) {
    return {
      shouldTransmit: false,
      reason: 'INVALID_OR_STALE',
      distanceMeters: 0,
    };
  }

  if (!lastSent) {
    return {
      shouldTransmit: true,
      reason: 'INITIAL_FIX',
      distanceMeters: 0,
    };
  }

  if (candidate.timestamp < lastSent.timestamp) {
    return {
      shouldTransmit: false,
      reason: 'OUT_OF_ORDER',
      distanceMeters: 0,
    };
  }

  const minMovementMeters =
    options.minMovementMeters ?? DEFAULT_SYNC_MIN_MOVEMENT_METERS;
  const maxUpdateIntervalMs =
    options.maxUpdateIntervalMs ?? DEFAULT_SYNC_MAX_UPDATE_INTERVAL_MS;
  const keepaliveIntervalMs =
    options.keepaliveIntervalMs ?? DEFAULT_SYNC_KEEPALIVE_INTERVAL_MS;
  const minThrottleMs = options.minThrottleMs ?? DEFAULT_SYNC_MIN_THROTTLE_MS;
  const nowMs = options.nowMs ?? Date.now();
  const elapsedMs =
    typeof options.lastSentAtMs === 'number'
      ? Math.max(0, nowMs - options.lastSentAtMs)
      : maxUpdateIntervalMs;

  const distanceMeters = calculateDistanceMeters(
    lastSent.latitude,
    lastSent.longitude,
    candidate.latitude,
    candidate.longitude
  );

  const accuracyImproved =
    candidate.accuracy !== null &&
    lastSent.accuracy !== null &&
    lastSent.accuracy - candidate.accuracy >= 15;

  if (distanceMeters >= 25 && elapsedMs >= 800) {
    return {
      shouldTransmit: true,
      reason: 'MEANINGFUL_MOVEMENT',
      distanceMeters,
    };
  }

  if (elapsedMs < minThrottleMs) {
    return {
      shouldTransmit: false,
      reason: 'THROTTLED',
      distanceMeters,
    };
  }

  if (distanceMeters >= minMovementMeters) {
    return {
      shouldTransmit: true,
      reason: 'MEANINGFUL_MOVEMENT',
      distanceMeters,
    };
  }

  if (accuracyImproved && elapsedMs >= maxUpdateIntervalMs) {
    return {
      shouldTransmit: true,
      reason: 'ACCURACY_IMPROVED',
      distanceMeters,
    };
  }

  if (candidate.timestamp === lastSent.timestamp) {
    return {
      shouldTransmit: false,
      reason: 'UNCHANGED',
      distanceMeters,
    };
  }

  if (elapsedMs >= maxUpdateIntervalMs && distanceMeters >= 1.5) {
    return {
      shouldTransmit: true,
      reason: 'MEANINGFUL_MOVEMENT',
      distanceMeters,
    };
  }

  if (elapsedMs >= keepaliveIntervalMs) {
    return {
      shouldTransmit: true,
      reason: 'HEARTBEAT_KEEPALIVE',
      distanceMeters,
    };
  }

  return {
    shouldTransmit: false,
    reason: 'UNCHANGED',
    distanceMeters,
  };
}
