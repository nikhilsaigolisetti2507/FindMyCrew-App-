/**
 * Phase 4 + Enhancement Device GPS, Precision & Validation domain types.
 */

export type LocationPermissionState =
  | 'UNDETERMINED'
  | 'FOREGROUND_GRANTED'
  | 'BACKGROUND_GRANTED'
  | 'DENIED'
  | 'PERMANENTLY_DENIED'
  | 'SERVICES_DISABLED'
  | 'UNSUPPORTED';

export type PrecisionLevel = 'PRECISE' | 'APPROXIMATE' | 'UNKNOWN';

export type AccuracyClassification =
  | 'HIGH'
  | 'MODERATE'
  | 'LOW'
  | 'UNAVAILABLE';

export type LocationErrorCode =
  | 'PERMISSION_DENIED'
  | 'PERMISSION_PERMANENTLY_DENIED'
  | 'PRECISE_LOCATION_DISABLED'
  | 'SERVICES_DISABLED'
  | 'LOCATION_UNAVAILABLE'
  | 'STALE_LOCATION'
  | 'INVALID_COORDINATES'
  | 'TIMEOUT'
  | 'UNSUPPORTED_DEVICE'
  | 'UNKNOWN';

export interface DeviceLocation {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  timestamp: number;
  isMocked?: boolean;
  isStale?: boolean;
}

export interface LocationPermissionDetails {
  state: LocationPermissionState;
  granted: boolean;
  canAskAgain: boolean;
  servicesEnabled: boolean;
  backgroundGranted: boolean;
  supported: boolean;
  precisionLevel: PrecisionLevel;
  gpsHardwareAvailable: boolean;
}

export interface LocationFetchOptions {
  highAccuracy?: boolean;
  timeoutMs?: number;
  maxAgeMs?: number;
  refinePoorAccuracy?: boolean;
  targetAccuracyMeters?: number;
  refinementWindowMs?: number;
  mayPromptAndroidAccuracyDialog?: boolean;
  allowLastKnownFallback?: boolean;
}

export type LocationQuality = AccuracyClassification;

export type MemberLocationStatus =
  | 'LIVE'
  | 'STALE'
  | 'OFFLINE'
  | 'SHARING_DISABLED'
  | 'LOCATION_UNAVAILABLE';

export type LocationBroadcastEventType =
  | 'LOCATION_UPDATED'
  | 'SHARING_STARTED'
  | 'SHARING_STOPPED'
  | 'MEMBER_OFFLINE'
  | 'MEMBER_LEFT_ROOM'
  | 'MEMBER_REMOVED'
  | 'ROOM_DELETED';

export type WebSocketConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'ERROR';

export interface MemberLocationDto {
  userId: string;
  fullName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  profileImageUrl?: string | null;
  markerColor: string;
  sharingEnabled: boolean;
  status: MemberLocationStatus;
  online: boolean;
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  quality: LocationQuality;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  deviceTimestamp: string | null;
  serverReceivedAt: string | null;
  updateSequence: number;
}

export interface SharingStatusDto {
  sharingEnabled: boolean;
  activeRoomCount: number;
  activeRoomIds: string[];
  status: MemberLocationStatus;
  lastUpdated: string | null;
  latestLocation: MemberLocationDto | null;
}

export interface RoomLocationSnapshotDto {
  roomId: string;
  roomName: string;
  totalMembers: number;
  sharingMemberCount: number;
  liveMemberCount: number;
  serverTime: string;
  members: MemberLocationDto[];
}

export interface LocationBroadcastEventDto {
  eventType: LocationBroadcastEventType;
  roomId: string;
  userId: string | null;
  memberLocation: MemberLocationDto | null;
  eventTimestamp: string;
}

export interface LocationUpdateRequestDto {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  deviceTimestamp: number;
  updateSequence?: number;
}

export interface LocationShareStartRequestDto {
  latitude?: number;
  longitude?: number;
  accuracy?: number | null;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  deviceTimestamp?: number;
  updateSequence?: number;
}
