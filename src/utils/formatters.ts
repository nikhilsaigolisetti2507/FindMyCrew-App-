import { PresenceStatus } from '../types';

export function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs)) return 'Just now';

  const diffMins = Math.max(0, Math.floor(diffMs / 60000));
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export function formatSpeed(speedMps: number | null): string {
  if (speedMps === null || speedMps === undefined) return 'Unavailable';
  if (speedMps < 0.4) return 'Stationary';
  const kmh = Math.round(speedMps * 3.6);
  return `${kmh} km/h`;
}

export function formatAccuracy(accuracyMeters: number | null): string {
  if (accuracyMeters === null || accuracyMeters === undefined) return 'N/A';
  return `±${Math.round(accuracyMeters)} m`;
}

export function formatAccuracyMeters(
  accuracyMeters: number | null | undefined
): string {
  if (
    accuracyMeters === null ||
    accuracyMeters === undefined ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0
  ) {
    return 'Accuracy unavailable';
  }
  const rounded = Math.round(accuracyMeters);
  return `±${rounded} ${rounded === 1 ? 'meter' : 'meters'}`;
}

export function formatLatitude(latitude: number, decimals = 5): string {
  const latDir = latitude >= 0 ? 'N' : 'S';
  return `${Math.abs(latitude).toFixed(decimals)}° ${latDir}`;
}

export function formatLongitude(longitude: number, decimals = 5): string {
  const lngDir = longitude >= 0 ? 'E' : 'W';
  return `${Math.abs(longitude).toFixed(decimals)}° ${lngDir}`;
}

export function formatCoordinates(latitude: number, longitude: number): string {
  return `${formatLatitude(latitude, 4)}, ${formatLongitude(longitude, 4)}`;
}

export function formatAltitude(altitudeMeters: number | null | undefined): string {
  if (altitudeMeters === null || altitudeMeters === undefined || Number.isNaN(altitudeMeters)) {
    return 'Unavailable';
  }
  return `${Math.round(altitudeMeters)} m`;
}

export function formatTimestampTime(timestampMs: number | string): string {
  const date = typeof timestampMs === 'number' ? new Date(timestampMs) : new Date(timestampMs);
  if (Number.isNaN(date.getTime())) {
    return 'Unavailable';
  }
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function getPresenceLabel(status: PresenceStatus): string {
  switch (status) {
    case 'ONLINE':
      return 'Sharing Live';
    case 'SHARING_DISABLED':
      return 'Sharing Off';
    case 'OFFLINE':
      return 'Offline';
  }
}

export function generateMockInviteCode(prefixSeed?: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cleanSeed = (prefixSeed ?? '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 4);

  let prefix = cleanSeed;
  while (prefix.length < 4) {
    prefix += chars[Math.floor(Math.random() * 24)];
  }

  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += Math.floor(Math.random() * 10).toString();
  }

  return `${prefix}-${suffix}`;
}

export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceAway(
  fromLat: number | null | undefined,
  fromLon: number | null | undefined,
  toLat: number | null | undefined,
  toLon: number | null | undefined
): string | null {
  if (
    typeof fromLat !== 'number' ||
    typeof fromLon !== 'number' ||
    typeof toLat !== 'number' ||
    typeof toLon !== 'number'
  ) {
    return null;
  }
  const meters = calculateDistanceMeters(fromLat, fromLon, toLat, toLon);
  if (!Number.isFinite(meters) || meters < 0) return null;
  if (meters < 150) {
    return `${Math.round(meters)} m away`;
  }
  const miles = meters / 1609.344;
  if (miles < 10) {
    return `${miles.toFixed(1)} mi away`;
  }
  return `${Math.round(miles)} mi away`;
}

export function formatShortTime(timestampMs: number | string): string {
  const date = typeof timestampMs === 'number' ? new Date(timestampMs) : new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}
