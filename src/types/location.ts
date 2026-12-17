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
  | 'BUFFERED'
  | 'STALE'
  | 'OFFLINE'
  | 'SHARING_DISABLED'
  | 'LOCATION_UNAVAILABLE';

export type LocationBroadcastEventType =
  | 'LOCATION_UPDATED'
  | 'SHARING_STARTED'
  | 'SHARING_STOPPED'
  | 'MEMBER_JOINED_ROOM'
  | 'MEMBER_OFFLINE'
  | 'MEMBER_LEFT_ROOM'
  | 'MEMBER_REMOVED'
  | 'ROOM_DELETED'
  | 'DESTINATION_UPDATED'
  | 'DESTINATION_CLEARED';

export type TravelMode = 'driving' | 'walking' | 'bicycling';

export interface LatLngPoint {
  latitude: number;
  longitude: number;
}

export interface NavigationStep {
  instruction: string;
  maneuverType: string;
  maneuverModifier?: string | null;
  streetName?: string | null;
  distanceMeters: number;
  durationSeconds: number;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
}

export interface MemberDestinationRoute {
  routeId?: string;
  routeIndex?: number;
  summary?: string;
  userId: string;
  memberName: string;
  color: string;
  isSelected?: boolean;
  isAlternative?: boolean;
  travelMode?: TravelMode;
  coordinates: LatLngPoint[];
  steps?: NavigationStep[];
  distanceMeters: number;
  durationSeconds: number;
  source: 'google' | 'osrm';
}

export type WebSocketConnectionState =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING'
  | 'OFFLINE'
  | 'FAILED'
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
  buffered?: boolean;
  batteryLevel?: number | null;
  placeLabel?: string | null;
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
  activeDestination?: {
    roomId: string;
    sharedByUserId?: string | null;
    sharedByName?: string | null;
    placeId?: string | null;
    name: string;
    address?: string | null;
    latitude: number;
    longitude: number;
    messageId?: string | null;
    updatedAt: string;
  } | null;
}

export interface LocationBroadcastEventDto {
  eventType: LocationBroadcastEventType;
  roomId: string;
  userId: string | null;
  memberLocation: MemberLocationDto | null;
  destination?: {
    roomId: string;
    sharedByUserId?: string | null;
    sharedByName?: string | null;
    placeId?: string | null;
    name: string;
    address?: string | null;
    latitude: number;
    longitude: number;
    messageId?: string | null;
    updatedAt: string;
  } | null;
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
  batteryLevel?: number | null;
  placeLabel?: string | null;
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
  batteryLevel?: number | null;
  placeLabel?: string | null;
}

export interface OfflineLocationPointRequestDto {
  clientFixId: string;
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  altitude?: number | null;
  speed?: number | null;
  heading?: number | null;
  deviceTimestamp: number;
  updateSequence?: number;
  batteryLevel?: number | null;
  placeLabel?: string | null;
}

export interface LocationBatchSyncRequestDto {
  points: OfflineLocationPointRequestDto[];
}

export interface LocationBatchSyncResponseDto {
  receivedCount: number;
  acceptedCount: number;
  duplicateCount: number;
  ignoredOlderCount: number;
  rejectedCount: number;
  syncedFixIds: string[];
  rejectedFixIds: string[];
  latestLocation: MemberLocationDto;
}

export interface OfflineQueuedFix extends OfflineLocationPointRequestDto {
  createdAt: number;
}

export type AndroidBackgroundBatteryMode =
  | 'UNRESTRICTED'
  | 'OPTIMIZED_ALLOWED'
  | 'POWER_SAVE'
  | 'RESTRICTED';

export interface NativeBackgroundSyncStatus {
  supported: boolean;
  platform: 'android' | 'ios' | 'web';
  mode: 'NATIVE_FOREGROUND_SERVICE' | 'IOS_TASK_MANAGER' | 'BROWSER_FOREGROUND_ONLY';
  sharingEnabled: boolean;
  serviceRunning: boolean;
  taskManagerActive: boolean;
  online: boolean;
  pendingQueueCount: number;
  lastFixAt: number | null;
  lastSyncAt: number | null;
  batteryOptimizationIgnored: boolean;
  backgroundRestricted?: boolean;
  powerSaveMode?: boolean;
  appStandbyBucket?: number;
  batteryMode?: AndroidBackgroundBatteryMode;
  oemAggressiveBatteryManagement?: boolean;
  manufacturer?: string | null;
  browserLimitationNotice: string | null;
}

export interface BatchSyncFlushResult {
  syncedCount: number;
  remainingCount: number;
  online: boolean;
  latestLocation?: MemberLocationDto | null;
  error?: string | null;
}
