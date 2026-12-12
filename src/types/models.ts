/**
 * Core domain models for FindMyCrew.
 * Phase 2 & 3 connect Users, Rooms, Memberships, and Invitations to Spring Boot + PostgreSQL.
 */

export type RoomRole = 'ADMIN' | 'MEMBER';

export type MembershipStatus = 'ACTIVE' | 'LEFT' | 'REMOVED';

export type PresenceStatus = 'ONLINE' | 'OFFLINE' | 'SHARING_DISABLED';

export type RoomInvitationStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'FULL';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | RoomInvitationStatus;

export type RoomIconName =
  | 'compass'
  | 'car-sport'
  | 'walk'
  | 'cafe'
  | 'musical-notes'
  | 'airplane'
  | 'bicycle'
  | 'bonfire';

export interface User {
  id: string;
  fullName: string;
  username: string;
  email: string;
  avatarColor: string;
  avatarInitials: string;
  profileImageUrl?: string | null;
  bio?: string;
  createdAt: string;
}

export interface Room {
  id: string;
  name: string;
  description: string;
  inviteCode: string;
  iconName: RoomIconName;
  accentColor: string;
  createdByUserId: string;
  createdByName?: string;
  currentUserRole?: RoomRole;
  isActive?: boolean;
  createdAt: string;
  updatedAt?: string;
  memberCount: number;
  activeMemberCount: number;
  isPinned?: boolean;
  currentUserLocationShared?: boolean;
}

export interface RoomMember {
  id: string;
  roomId: string;
  userId: string;
  user: User;
  role: RoomRole;
  membershipStatus?: MembershipStatus;
  joinedAt: string;
  presenceStatus: PresenceStatus;
  locationStatus?:
    | 'LIVE'
    | 'BUFFERED'
    | 'STALE'
    | 'OFFLINE'
    | 'SHARING_DISABLED'
    | 'LOCATION_UNAVAILABLE';
  isSharingLocation: boolean;
  locationShared?: boolean;
  markerColor: string;
  lastSeenAt: string;
}

export interface RoomInvitation {
  id: string;
  roomId: string;
  roomName: string;
  roomIconName: RoomIconName;
  roomAccentColor: string;
  invitedByUserId: string;
  invitedByName: string;
  invitedUserId?: string | null;
  invitationCode: string;
  invitationLink: string;
  expiresAt: string;
  status: RoomInvitationStatus;
  createdAt: string;
  maxUses: number | null;
  usageCount: number;
}

export interface CreateRoomRequest {
  roomName: string;
  description?: string;
  iconName?: RoomIconName;
  accentColor?: string;
}

export interface JoinRoomRequest {
  invitationCode: string;
}

export interface RoomDetailsResponse {
  room: Room;
  members: RoomMember[];
  invitations: RoomInvitation[];
}

/**
 * Geographical coordinate model representing either device GPS or room sample telemetry.
 * In Phase 4, the logged-in user's device location uses isSample: false while
 * room member broadcasting remains deferred to Phase 5.
 */
export interface Location {
  id: string;
  userId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  altitudeMeters?: number | null;
  speedMps: number | null;
  headingDegrees?: number | null;
  placeLabel: string;
  updatedAt: string;
  isSample: boolean;
  locationStatus?:
    | 'LIVE'
    | 'BUFFERED'
    | 'STALE'
    | 'OFFLINE'
    | 'SHARING_DISABLED'
    | 'LOCATION_UNAVAILABLE';
  quality?: 'HIGH' | 'MODERATE' | 'LOW' | 'UNAVAILABLE';
  isStale?: boolean;
  buffered?: boolean;
  online?: boolean;
  updateSequence?: number;
}

export interface Invitation {
  id: string;
  roomId: string;
  roomName: string;
  roomIconName: RoomIconName;
  roomAccentColor: string;
  invitedByUserId: string;
  invitedByName: string;
  invitedUserId?: string;
  invitedEmail?: string;
  invitationCode: string;
  invitationLink: string;
  expiresAt: string;
  status: InvitationStatus;
  createdAt: string;
  maxUses?: number | null;
  usageCount?: number;
}

export interface UserSettings {
  userId: string;
  /** Always OFF by default for privacy-first behavior */
  isLocationSharingEnabled: boolean;
  notificationsEnabled: boolean;
  darkThemeEnabled: boolean;
  highAccuracyPreferred: boolean;
  backgroundConsentGranted: boolean;
  lastUpdated: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  isRead: boolean;
  type: 'INVITE' | 'ROOM' | 'PRIVACY' | 'SYSTEM';
  eventType?: string;
  relatedRoomId?: string | null;
  actorName?: string | null;
}

export interface NotificationPreference {
  notificationsEnabled: boolean;
  roomMembershipAlerts: boolean;
  locationSharingAlerts: boolean;
  offlineSyncAlerts: boolean;
  extendedOfflineAlerts: boolean;
  updatedAt?: string;
}

export interface NotificationPageResponse {
  items: NotificationItem[];
  unreadCount: number;
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  hasMore: boolean;
}

export interface OnboardingSlide {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  accentColor: string;
  badgeText: string;
}
