/**
 * Core domain models for FindMyCrew.
 * Phase 2 & 3 connect Users, Rooms, Memberships, and Invitations to Spring Boot + PostgreSQL.
 */

export type RoomRole = 'ADMIN' | 'MEMBER';

export type MembershipStatus = 'ACTIVE' | 'PENDING' | 'LEFT' | 'REMOVED';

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

export type SharingPrecision = 'PRECISE' | 'APPROXIMATE';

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
  sharingPrecision?: SharingPrecision;
  termsAcceptedAt?: string | null;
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
  requireApproval?: boolean;
  latestActivitySummary?: string | null;
  latestActivityAt?: string | null;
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
  online?: boolean;
  lastActiveAt?: string | null;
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
  qrPayload?: string;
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
  requireApproval?: boolean;
}

export interface JoinRoomRequest {
  invitationCode: string;
}

export interface RoomDetailsResponse {
  room: Room;
  members: RoomMember[];
  invitations: RoomInvitation[];
  membershipOutcome?: 'JOINED' | 'PENDING_APPROVAL';
}

export interface RoomActivityEvent {
  id: string;
  roomId: string;
  roomName: string;
  actorUserId?: string | null;
  actorName?: string | null;
  actorAvatarColor?: string | null;
  actorAvatarInitials?: string | null;
  actorProfileImageUrl?: string | null;
  eventType: string;
  title: string;
  subtitle?: string | null;
  placeLabel?: string | null;
  accuracyMeters?: number | null;
  createdAt: string;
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
  batteryLevel?: number | null;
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
  qrPayload?: string;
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
  type: 'INVITE' | 'CHAT' | 'ROOM' | 'PRIVACY' | 'SYSTEM';
  eventType?: string;
  relatedRoomId?: string | null;
  relatedInvitationId?: string | null;
  relatedUserId?: string | null;
  actionStatus?: string | null;
  actorName?: string | null;
  relatedMessageId?: string | null;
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

export type ChatMessageType =
  | 'TEXT'
  | 'SYSTEM'
  | 'IMAGE'
  | 'LOCATION_PIN'
  | 'DESTINATION';

export interface RoomChatMessageReply {
  messageId: string;
  senderId?: string | null;
  senderName?: string | null;
  messageType: ChatMessageType | string;
  preview: string;
}

export type ChatMessageDeliveryStatus =
  | 'SENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED';

export interface RoomChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderAvatarColor: string;
  senderAvatarInitials: string;
  senderProfileImageUrl?: string | null;
  messageType: ChatMessageType;
  content: string;
  messageSeq: number;
  clientMessageId?: string | null;
  deliveryStatus: ChatMessageDeliveryStatus;
  mediaUrl?: string | null;
  thumbnailUrl?: string | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  mediaSizeBytes?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  locationAccuracy?: number | null;
  placeLabel?: string | null;
  deletedForEveryone?: boolean;
  deletedAt?: string | null;
  createdAt: string;
  replyTo?: RoomChatMessageReply | null;
}

export interface RoomChatClearResult {
  roomId: string;
  clearedByUserId: string;
  clearedUpToSeq: number;
  clearedAt: string;
}

export interface UploadedMediaResponse {
  id: string;
  url: string;
  thumbnailUrl?: string | null;
  contentType: string;
  sizeBytes: number;
  width?: number | null;
  height?: number | null;
  fileName: string;
  createdAt?: string | null;
}

export interface ChatRoomSummary {
  roomId: string;
  roomName: string;
  description: string;
  iconName: RoomIconName;
  accentColor: string;
  currentUserRole: RoomRole;
  memberCount: number;
  activeMemberCount: number;
  onlineMemberCount: number;
  lastMessage: RoomChatMessage | null;
  unreadCount: number;
  lastReadSeq: number;
  latestActivityAt: string;
}

export interface RoomChatHistoryResponse {
  roomId: string;
  messages: RoomChatMessage[];
  hasMore: boolean;
  nextCursorSeq: number | null;
  unreadCount: number;
  lastReadSeq: number;
}

export interface RoomChatReadAck {
  roomId: string;
  userId: string;
  lastReadSeq: number;
  unreadCount: number;
  readAt: string;
  readMessageIds?: string[];
}

export interface RoomChatDeliveryAck {
  roomId: string;
  userId: string;
  deliveredUpToSeq: number;
  deliveredMessageIds: string[];
  deliveredAt: string;
}

export type RoomMessageDeleteScope = 'ME' | 'EVERYONE';

export interface RoomChatDeleteResult {
  roomId: string;
  messageId: string;
  deletedByUserId: string;
  scope: RoomMessageDeleteScope;
  deletedAt: string;
  updatedMessage?: RoomChatMessage | null;
}

export interface MessageReceiptRecipient {
  userId: string;
  fullName: string;
  username: string;
  avatarColor: string;
  avatarInitials: string;
  profileImageUrl?: string | null;
  deliveredAt?: string | null;
  readAt?: string | null;
}

export interface RoomMessageInfo {
  messageId: string;
  roomId: string;
  senderId: string;
  messageType: ChatMessageType;
  content: string;
  mediaUrl?: string | null;
  placeLabel?: string | null;
  sentAt: string;
  deletedForEveryone: boolean;
  deletedAt?: string | null;
  deliveryStatus: ChatMessageDeliveryStatus;
  readBy: MessageReceiptRecipient[];
  deliveredTo: MessageReceiptRecipient[];
  totalRecipients: number;
}

export type RoomChatEventType =
  | 'MESSAGE_CREATED'
  | 'READ_RECEIPT'
  | 'DELIVERY_RECEIPT'
  | 'MESSAGE_DELETED'
  | 'MEMBER_PRESENCE'
  | 'DESTINATION_UPDATED'
  | 'DESTINATION_CLEARED'
  | 'ROOM_DELETED'
  | 'MEMBER_REMOVED'
  | 'MEMBER_LEFT_ROOM';

export interface RoomDestination {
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
}

export interface ShareDestinationRequest {
  name: string;
  address?: string | null;
  placeId?: string | null;
  latitude: number;
  longitude: number;
  clientMessageId?: string;
}

export interface RoomDestinationShareResponse {
  destination: RoomDestination;
  message: RoomChatMessage;
}

export interface RoomChatEvent {
  eventType: RoomChatEventType;
  roomId: string;
  userId?: string | null;
  message?: RoomChatMessage | null;
  readAck?: RoomChatReadAck | null;
  deliveryAck?: RoomChatDeliveryAck | null;
  messageDeleted?: RoomChatDeleteResult | null;
  actorOnline?: boolean | null;
  destination?: RoomDestination | null;
  eventTimestamp: string;
}

export interface SendRoomMessageRequest {
  content: string;
  clientMessageId?: string;
  messageType?: ChatMessageType;
  mediaUrl?: string;
  thumbnailUrl?: string;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  mediaSizeBytes?: number | null;
  latitude?: number;
  longitude?: number;
  locationAccuracy?: number | null;
  placeLabel?: string;
  replyToMessageId?: string;
}

export const EMPTY_USER_PROFILE: User = {
  id: '',
  fullName: '',
  username: '',
  email: '',
  avatarColor: '#789579',
  avatarInitials: '',
  profileImageUrl: null,
  bio: '',
  createdAt: '',
  sharingPrecision: 'PRECISE',
};

export const DEFAULT_USER_SETTINGS: UserSettings = {
  userId: '',
  isLocationSharingEnabled: false,
  notificationsEnabled: true,
  darkThemeEnabled: false,
  highAccuracyPreferred: false,
  backgroundConsentGranted: false,
  lastUpdated: '',
};
