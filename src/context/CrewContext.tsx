import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import {
  DEFAULT_USER_SETTINGS,
  EMPTY_USER_PROFILE,
  Location,
  NotificationItem,
  Room,
  RoomActivityEvent,
  RoomDetailsResponse,
  RoomIconName,
  RoomInvitation,
  RoomMember,
  RoomRole,
  User,
  UserSettings,
} from '../types';
import {
  CreateInvitationPayload,
  invitationApiService,
  locationWebSocketClient,
  memberApiService,
  notificationApiService,
  roomApiService,
  smartNotificationService,
} from '../services';
import { useAuth } from './AuthContext';

interface CreateRoomInput {
  name: string;
  description: string;
  iconName: RoomIconName;
  accentColor: string;
  requireApproval?: boolean;
}

interface CrewContextValue {
  rooms: Room[];
  roomMembersByRoomId: Record<string, RoomMember[]>;
  roomInvitationsByRoomId: Record<string, RoomInvitation[]>;
  sampleLocationsByUserId: Record<string, Location>;
  invitations: RoomInvitation[];
  sentInvitations: RoomInvitation[];
  notifications: NotificationItem[];
  recentActivity: RoomActivityEvent[];
  isLoadingActivity: boolean;
  isLoadingNotifications: boolean;
  notificationsError: string | null;
  unreadNotificationCount: number;
  settings: UserSettings;
  isLoadingRooms: boolean;
  isBusy: boolean;
  roomsError: Error | null;
  totalFriendsCount: number;
  currentlySharingCount: number;
  refreshRooms: () => Promise<void>;
  refreshActivity: () => Promise<void>;
  fetchRoomDetails: (roomId: string) => Promise<RoomDetailsResponse>;
  getRoomById: (roomId: string) => Room | undefined;
  getRoomMembers: (roomId: string) => RoomMember[];
  getRoomInvitations: (roomId: string) => RoomInvitation[];
  createRoom: (input: CreateRoomInput) => Promise<Room>;
  joinRoomByCode: (rawCode: string) => Promise<Room>;
  joinRoomWithOutcome: (rawCode: string) => Promise<RoomDetailsResponse>;
  leaveRoom: (roomId: string) => Promise<void>;
  deleteRoom: (roomId: string) => Promise<void>;
  regenerateRoomInviteCode: (roomId: string) => Promise<Room>;
  updateRoomPrivacy: (roomId: string, requireApproval: boolean) => Promise<Room>;
  toggleRoomLocationSharing: (roomId: string, shared: boolean) => Promise<RoomMember>;
  removeMember: (roomId: string, userId: string) => Promise<void>;
  updateMemberRole: (
    roomId: string,
    userId: string,
    role: RoomRole
  ) => Promise<RoomMember>;
  searchInvitableUsers: (roomId: string, query: string) => Promise<User[]>;
  createInvitation: (
    roomId: string,
    payload?: CreateInvitationPayload
  ) => Promise<RoomInvitation>;
  sendInvitation: (roomId: string, targetUser: User) => Promise<RoomInvitation>;
  respondToInvitation: (
    invitationId: string,
    accept: boolean
  ) => Promise<Room | null>;
  acceptIncomingInvitation: (invitationId: string) => Promise<RoomDetailsResponse>;
  listPendingJoinRequests: (roomId: string) => Promise<RoomMember[]>;
  approveJoinRequest: (roomId: string, userId: string) => Promise<RoomMember>;
  declineJoinRequest: (roomId: string, userId: string) => Promise<void>;
  toggleLocationSharing: (enabled: boolean) => void;
  updateSettings: (partial: Partial<UserSettings>) => void;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => void;
}

const CrewContext = createContext<CrewContextValue | undefined>(undefined);

export const CrewProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isAuthenticated } = useAuth();
  const activeUser = user ?? EMPTY_USER_PROFILE;

  const [rooms, setRooms] = useState<Room[]>([]);
  const [backendNotifications, setBackendNotifications] = useState<NotificationItem[]>([]);
  const [roomMembersByRoomId, setRoomMembersByRoomId] = useState<
    Record<string, RoomMember[]>
  >({});
  const [roomInvitationsByRoomId, setRoomInvitationsByRoomId] = useState<
    Record<string, RoomInvitation[]>
  >({});
  const [invitations, setInvitations] = useState<RoomInvitation[]>([]);
  const [sentInvitations, setSentInvitations] = useState<RoomInvitation[]>([]);
  const [readNotifIds, setReadNotifIds] = useState<Record<string, boolean>>({});
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [recentActivity, setRecentActivity] = useState<RoomActivityEvent[]>([]);
  const [isLoadingActivity, setIsLoadingActivity] = useState(false);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [notificationsError, setNotificationsError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [roomsError, setRoomsError] = useState<Error | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const notifInFlightRef = useRef<Promise<void> | null>(null);
  const roomDetailsInFlightRef = useRef<Record<string, Promise<RoomDetailsResponse>>>({});

  const sampleLocationsByUserId: Record<string, Location> = {};

  const refreshRooms = useCallback(async (): Promise<void> => {
    if (!isAuthenticated || !user) {
      return;
    }
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const task = (async () => {
      setIsLoadingRooms(true);
      setRoomsError(null);
      try {
        const [fetchedRooms, incomingInvites] = await Promise.all([
          roomApiService.getRooms(),
          invitationApiService.listIncomingInvitations().catch(() => []),
        ]);
        setRooms(fetchedRooms);
        setInvitations(incomingInvites);
      } catch (err) {
        setRoomsError(
          err instanceof Error
            ? err
            : new Error('Unable to load your crew rooms.')
        );
      } finally {
        setIsLoadingRooms(false);
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = task;
    return task;
  }, [isAuthenticated, user]);

  const refreshNotifications = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    if (typeof notificationApiService?.listNotifications !== 'function') {
      return;
    }
    if (notifInFlightRef.current) {
      return notifInFlightRef.current;
    }
    const task = (async () => {
      setIsLoadingNotifications(true);
      setNotificationsError(null);
      try {
        const page = await notificationApiService.listNotifications(0, 30);
        if (page && Array.isArray(page.items)) {
          setBackendNotifications(page.items);
        }
      } catch (err) {
        setNotificationsError(
          err instanceof Error
            ? err.message
            : 'Unable to load notifications right now.'
        );
      } finally {
        setIsLoadingNotifications(false);
        notifInFlightRef.current = null;
      }
    })();
    notifInFlightRef.current = task;
    return task;
  }, [isAuthenticated, user]);

  const refreshActivity = useCallback(async () => {
    if (!isAuthenticated || !user) return;
    if (typeof roomApiService?.getRecentActivity !== 'function') {
      return;
    }
    setIsLoadingActivity(true);
    try {
      const items = await roomApiService.getRecentActivity(20);
      if (Array.isArray(items)) {
        setRecentActivity(items);
      }
    } catch {
      // Keep UI resilient if activity fetch fails temporarily
    } finally {
      setIsLoadingActivity(false);
    }
  }, [isAuthenticated, user]);

  useEffect(() => {
    if (isAuthenticated && user) {
      refreshRooms();
      refreshNotifications().catch(() => undefined);
      refreshActivity().catch(() => undefined);
    } else {
      setRooms([]);
      setBackendNotifications([]);
      setRecentActivity([]);
      setRoomMembersByRoomId({});
      setRoomInvitationsByRoomId({});
      setInvitations([]);
      setSentInvitations([]);
      setRoomsError(null);
      setIsLoadingRooms(false);
    }
  }, [isAuthenticated, user, refreshRooms, refreshNotifications, refreshActivity]);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      return;
    }
    const unsub = locationWebSocketClient.subscribeUserNotifications?.((incoming) => {
      if (!incoming || !incoming.id) return;
      setBackendNotifications((prev) => {
        if (prev.some((existing) => existing.id === incoming.id)) {
          return prev;
        }
        return [incoming, ...prev].slice(0, 60);
      });

      if (incoming.eventType === 'ROOM_INVITATION') {
        invitationApiService
          .listIncomingInvitations()
          .then((list) => {
            if (Array.isArray(list)) setInvitations(list);
          })
          .catch(() => undefined);
      }

      const activeChatRoomId = smartNotificationService?.getActiveChatRoomId?.() ?? null;
      const isCurrentlyViewingThatChat =
        Boolean(incoming.relatedRoomId) &&
        incoming.relatedRoomId === activeChatRoomId &&
        (incoming.type === 'CHAT' ||
          incoming.eventType === 'CHAT_MESSAGE' ||
          incoming.eventType === 'CHAT_IMAGE');

      const alreadyNotifiedViaPush =
        Boolean(incoming.relatedMessageId) &&
        Boolean(smartNotificationService?.hasMessageBeenNotified?.(incoming.relatedMessageId));

      if (!isCurrentlyViewingThatChat && !alreadyNotifiedViaPush && Platform.OS !== 'web') {
        smartNotificationService?.presentPrivacySafeLocalNotification?.(incoming).catch(
          () => undefined
        );
      }
    });
    return () => {
      unsub?.();
    };
  }, [isAuthenticated, user]);

  const applyRoomDetails = useCallback((details: RoomDetailsResponse) => {
    setRooms((prev) => {
      const idx = prev.findIndex((r) => r.id === details.room.id);
      if (idx === -1) {
        return [details.room, ...prev];
      }
      const next = [...prev];
      next[idx] = details.room;
      return next;
    });
    setRoomMembersByRoomId((prev) => ({
      ...prev,
      [details.room.id]: details.members,
    }));
    setRoomInvitationsByRoomId((prev) => ({
      ...prev,
      [details.room.id]: details.invitations,
    }));
  }, []);

  const fetchRoomDetails = useCallback(
    async (roomId: string): Promise<RoomDetailsResponse> => {
      const existing = roomDetailsInFlightRef.current[roomId];
      if (existing) {
        return existing;
      }
      const task = (async () => {
        try {
          const details = await roomApiService.getRoomDetails(roomId);
          applyRoomDetails(details);
          return details;
        } finally {
          delete roomDetailsInFlightRef.current[roomId];
        }
      })();
      roomDetailsInFlightRef.current[roomId] = task;
      return task;
    },
    [applyRoomDetails]
  );

  const syncedRoomMembersByRoomId = useMemo(() => {
    const next: Record<string, RoomMember[]> = {};
    for (const [roomId, members] of Object.entries(roomMembersByRoomId)) {
      next[roomId] = members.map((member) => {
        if (member.userId === activeUser.id) {
          return {
            ...member,
            user: activeUser,
            locationShared: member.locationShared ?? true,
            isSharingLocation:
              settings.isLocationSharingEnabled && (member.locationShared ?? true),
            presenceStatus:
              settings.isLocationSharingEnabled && (member.locationShared ?? true)
                ? 'ONLINE'
                : 'SHARING_DISABLED',
          };
        }
        return member;
      });
    }
    return next;
  }, [activeUser, roomMembersByRoomId, settings.isLocationSharingEnabled]);

  const syncedRooms = useMemo(() => {
    return rooms.map((room) => {
      const members = syncedRoomMembersByRoomId[room.id];
      if (!members) {
        return room;
      }
      const activeCount = members.filter(
        (m) => m.presenceStatus === 'ONLINE' && m.isSharingLocation
      ).length;
      return {
        ...room,
        memberCount: members.length,
        activeMemberCount: activeCount,
      };
    });
  }, [rooms, syncedRoomMembersByRoomId]);

  const notifications = useMemo<NotificationItem[]>(() => {
    const merged: NotificationItem[] = backendNotifications.map((item) => ({
      ...item,
      isRead: item.isRead || Boolean(readNotifIds[item.id]),
    }));

    const existingInviteRoomIds = new Set(
      merged
        .filter((n) => n.type === 'INVITE' && n.relatedRoomId)
        .map((n) => n.relatedRoomId!)
    );

    invitations.forEach((inv) => {
      if (existingInviteRoomIds.has(inv.roomId)) {
        return;
      }
      const id = `notif-${inv.id}`;
      merged.push({
        id,
        title: `Invite: ${inv.roomName}`,
        message: `${inv.invitedByName} invited you using code ${inv.invitationCode}.`,
        timestamp: inv.createdAt,
        isRead: Boolean(readNotifIds[inv.id] || readNotifIds[id]),
        type: 'INVITE',
        relatedRoomId: inv.roomId,
      });
    });

    return merged.sort(
      (a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)
    );
  }, [backendNotifications, invitations, readNotifIds]);

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const { totalFriendsCount, currentlySharingCount } = useMemo(() => {
    const uniqueFriends = new Set<string>();
    const activeSharing = new Set<string>();

    for (const members of Object.values(syncedRoomMembersByRoomId)) {
      for (const member of members) {
        if (member.userId !== activeUser.id) {
          uniqueFriends.add(member.userId);
        }
        if (member.presenceStatus === 'ONLINE' && member.isSharingLocation) {
          activeSharing.add(member.userId);
        }
      }
    }
    const estimatedFriends =
      uniqueFriends.size > 0
        ? uniqueFriends.size
        : syncedRooms.reduce(
            (sum, r) => sum + Math.max(0, r.memberCount - 1),
            0
          );

    return {
      totalFriendsCount: estimatedFriends,
      currentlySharingCount: activeSharing.size,
    };
  }, [activeUser.id, syncedRoomMembersByRoomId, syncedRooms]);

  const getRoomById = useCallback(
    (roomId: string) => syncedRooms.find((r) => r.id === roomId),
    [syncedRooms]
  );

  const getRoomMembers = useCallback(
    (roomId: string) => syncedRoomMembersByRoomId[roomId] ?? [],
    [syncedRoomMembersByRoomId]
  );

  const getRoomInvitations = useCallback(
    (roomId: string) => roomInvitationsByRoomId[roomId] ?? [],
    [roomInvitationsByRoomId]
  );

  const createRoom = useCallback(
    async (input: CreateRoomInput): Promise<Room> => {
      setIsBusy(true);
      try {
        const created = await roomApiService.createRoom({
          roomName: input.name.trim(),
          description: input.description.trim(),
          iconName: input.iconName,
          accentColor: input.accentColor,
          requireApproval: input.requireApproval,
        });
        setRooms((prev) => [created, ...prev]);
        // Load full details (members + initial invitation) in background state
        roomApiService
          .getRoomDetails(created.id)
          .then(applyRoomDetails)
          .catch(() => undefined);
        refreshActivity().catch(() => undefined);
        return created;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails, refreshActivity]
  );

  const joinRoomWithOutcome = useCallback(
    async (rawCode: string): Promise<RoomDetailsResponse> => {
      setIsBusy(true);
      try {
        const details = await invitationApiService.joinRoomByCode({
          invitationCode: rawCode.trim().toUpperCase(),
        });
        if (details.membershipOutcome !== 'PENDING_APPROVAL') {
          applyRoomDetails(details);
          setInvitations((prev) =>
            prev.filter(
              (inv) =>
                inv.invitationCode.toUpperCase() !==
                  details.room.inviteCode.toUpperCase() &&
                inv.roomId !== details.room.id
            )
          );
          refreshActivity().catch(() => undefined);
        }
        return details;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails, refreshActivity]
  );

  const joinRoomByCode = useCallback(
    async (rawCode: string): Promise<Room> => {
      const details = await joinRoomWithOutcome(rawCode);
      return details.room;
    },
    [joinRoomWithOutcome]
  );

  const leaveRoom = useCallback(async (roomId: string): Promise<void> => {
    setIsBusy(true);
    try {
      await roomApiService.leaveRoom(roomId);
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
      setRoomMembersByRoomId((prev) => {
        const clone = { ...prev };
        delete clone[roomId];
        return clone;
      });
      setRoomInvitationsByRoomId((prev) => {
        const clone = { ...prev };
        delete clone[roomId];
        return clone;
      });
    } finally {
      setIsBusy(false);
    }
  }, []);

  const deleteRoom = useCallback(async (roomId: string): Promise<void> => {
    setIsBusy(true);
    try {
      await roomApiService.deleteRoom(roomId);
      setRooms((prev) => prev.filter((r) => r.id !== roomId));
      setRoomMembersByRoomId((prev) => {
        const clone = { ...prev };
        delete clone[roomId];
        return clone;
      });
      setRoomInvitationsByRoomId((prev) => {
        const clone = { ...prev };
        delete clone[roomId];
        return clone;
      });
    } finally {
      setIsBusy(false);
    }
  }, []);

  const removeMember = useCallback(
    async (roomId: string, userId: string): Promise<void> => {
      setIsBusy(true);
      try {
        await memberApiService.removeMember(roomId, userId);
        const details = await roomApiService.getRoomDetails(roomId);
        applyRoomDetails(details);
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails]
  );

  const updateMemberRole = useCallback(
    async (
      roomId: string,
      userId: string,
      role: RoomRole
    ): Promise<RoomMember> => {
      setIsBusy(true);
      try {
        const updated = await memberApiService.updateMemberRole(
          roomId,
          userId,
          role
        );
        const details = await roomApiService.getRoomDetails(roomId);
        applyRoomDetails(details);
        return updated;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails]
  );

  const searchInvitableUsers = useCallback(
    async (roomId: string, query: string): Promise<User[]> => {
      return memberApiService.searchUsers(query, roomId);
    },
    []
  );

  const createInvitation = useCallback(
    async (
      roomId: string,
      payload: CreateInvitationPayload = {}
    ): Promise<RoomInvitation> => {
      setIsBusy(true);
      try {
        const created = await invitationApiService.createInvitation(
          roomId,
          payload
        );
        const details = await roomApiService.getRoomDetails(roomId);
        applyRoomDetails(details);
        return created;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails]
  );

  const sendInvitation = useCallback(
    async (roomId: string, targetUser: User): Promise<RoomInvitation> => {
      setIsBusy(true);
      try {
        const created = await invitationApiService.createInvitation(roomId, {
          invitedUserId: targetUser.id,
          expiresInHours: 72,
          maxUses: 1,
          rotateRoomCode: false,
        });
        setSentInvitations((prev) => [created, ...prev]);
        setRoomInvitationsByRoomId((prev) => ({
          ...prev,
          [roomId]: [created, ...(prev[roomId] ?? [])],
        }));
        return created;
      } finally {
        setIsBusy(false);
      }
    },
    []
  );

  const respondToInvitation = useCallback(
    async (invitationId: string, accept: boolean): Promise<Room | null> => {
      const targetInvite = invitations.find((i) => i.id === invitationId);

      setIsBusy(true);
      try {
        if (!accept) {
          await invitationApiService.declineIncomingInvitation(invitationId);
          setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
          setBackendNotifications((prev) =>
            prev.map((n) =>
              n.relatedInvitationId === invitationId
                ? { ...n, isRead: true, actionStatus: 'DECLINED' }
                : n
            )
          );
          return null;
        }

        const details =
          typeof invitationApiService.acceptIncomingInvitation === 'function'
            ? await invitationApiService.acceptIncomingInvitation(invitationId)
            : targetInvite
            ? await invitationApiService.joinRoomByCode({
                invitationCode: targetInvite.invitationCode,
              })
            : null;
        if (!details) return null;

        if (details.membershipOutcome !== 'PENDING_APPROVAL') {
          applyRoomDetails(details);
          refreshActivity().catch(() => undefined);
        }
        setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
        setBackendNotifications((prev) =>
          prev.map((n) =>
            n.relatedInvitationId === invitationId
              ? { ...n, isRead: true, actionStatus: 'ACCEPTED' }
              : n
          )
        );
        return details.room;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails, invitations, refreshActivity]
  );

  const acceptIncomingInvitation = useCallback(
    async (invitationId: string): Promise<RoomDetailsResponse> => {
      setIsBusy(true);
      try {
        const details = await invitationApiService.acceptIncomingInvitation(invitationId);
        if (details.membershipOutcome !== 'PENDING_APPROVAL') {
          applyRoomDetails(details);
          refreshActivity().catch(() => undefined);
        }
        setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
        setBackendNotifications((prev) =>
          prev.map((n) =>
            n.relatedInvitationId === invitationId
              ? { ...n, isRead: true, actionStatus: 'ACCEPTED' }
              : n
          )
        );
        return details;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails, refreshActivity]
  );

  const listPendingJoinRequests = useCallback(
    async (roomId: string): Promise<RoomMember[]> => {
      if (typeof invitationApiService.listPendingJoinRequests !== 'function') {
        return [];
      }
      return invitationApiService.listPendingJoinRequests(roomId);
    },
    []
  );

  const approveJoinRequest = useCallback(
    async (roomId: string, userId: string): Promise<RoomMember> => {
      setIsBusy(true);
      try {
        const approved = await invitationApiService.approveJoinRequest(roomId, userId);
        setBackendNotifications((prev) =>
          prev.map((n) =>
            n.relatedRoomId === roomId &&
            n.relatedUserId === userId &&
            n.eventType === 'JOIN_REQUEST'
              ? { ...n, isRead: true, actionStatus: 'APPROVED' }
              : n
          )
        );
        roomApiService
          .getRoomDetails(roomId)
          .then(applyRoomDetails)
          .catch(() => undefined);
        refreshActivity().catch(() => undefined);
        return approved;
      } finally {
        setIsBusy(false);
      }
    },
    [applyRoomDetails, refreshActivity]
  );

  const declineJoinRequest = useCallback(
    async (roomId: string, userId: string): Promise<void> => {
      setIsBusy(true);
      try {
        await invitationApiService.declineJoinRequest(roomId, userId);
        setBackendNotifications((prev) =>
          prev.map((n) =>
            n.relatedRoomId === roomId &&
            n.relatedUserId === userId &&
            n.eventType === 'JOIN_REQUEST'
              ? { ...n, isRead: true, actionStatus: 'DECLINED' }
              : n
          )
        );
      } finally {
        setIsBusy(false);
      }
    },
    []
  );

  const updateRoomPrivacy = useCallback(
    async (roomId: string, requireApproval: boolean): Promise<Room> => {
      setIsBusy(true);
      try {
        const updated = await roomApiService.updateRoomPrivacy(
          roomId,
          requireApproval
        );
        setRooms((prev) =>
          prev.map((r) => (r.id === roomId ? { ...r, ...updated } : r))
        );
        return updated;
      } finally {
        setIsBusy(false);
      }
    },
    []
  );

  const toggleLocationSharing = useCallback((enabled: boolean) => {
    setSettings((prev) => ({
      ...prev,
      isLocationSharingEnabled: enabled,
      backgroundConsentGranted: enabled ? prev.backgroundConsentGranted : false,
      lastUpdated: new Date().toISOString(),
    }));
  }, []);

  const updateSettings = useCallback((partial: Partial<UserSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...partial,
      lastUpdated: new Date().toISOString(),
    }));
  }, []);

  const regenerateRoomInviteCode = useCallback(
    async (roomId: string): Promise<Room> => {
      setIsBusy(true);
      try {
        const updatedRoom = await roomApiService.regenerateInviteCode(roomId);
        setRooms((prev) =>
          prev.map((r) => (r.id === roomId ? { ...r, ...updatedRoom } : r))
        );
        await fetchRoomDetails(roomId).catch(() => undefined);
        return updatedRoom;
      } finally {
        setIsBusy(false);
      }
    },
    [fetchRoomDetails]
  );

  const toggleRoomLocationSharing = useCallback(
    async (roomId: string, shared: boolean): Promise<RoomMember> => {
      setIsBusy(true);
      try {
        const updatedMember = await roomApiService.updateRoomLocationSharing(
          roomId,
          shared
        );
        setRooms((prev) =>
          prev.map((r) =>
            r.id === roomId ? { ...r, currentUserLocationShared: shared } : r
          )
        );
        setRoomMembersByRoomId((prev) => {
          const list = prev[roomId];
          if (!list) return prev;
          return {
            ...prev,
            [roomId]: list.map((m) =>
              m.userId === updatedMember.userId ? updatedMember : m
            ),
          };
        });
        return updatedMember;
      } finally {
        setIsBusy(false);
      }
    },
    []
  );

  const markNotificationRead = useCallback(async (notificationId: string) => {
    setReadNotifIds((prev) => ({
      ...prev,
      [notificationId]: true,
    }));
    setBackendNotifications((prev) =>
      prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
    );
    if (!notificationId.startsWith('notif-')) {
      await notificationApiService?.markRead?.(notificationId).catch(() => undefined);
    }
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setReadNotifIds((prev) => {
      const next = { ...prev };
      for (const inv of invitations) {
        next[inv.id] = true;
      }
      for (const item of backendNotifications) {
        next[item.id] = true;
      }
      return next;
    });
    setBackendNotifications((prev) =>
      prev.map((item) => ({ ...item, isRead: true }))
    );
    notificationApiService?.markAllRead?.().catch(() => undefined);
  }, [backendNotifications, invitations]);

  return (
    <CrewContext.Provider
      value={{
        rooms: syncedRooms,
        roomMembersByRoomId: syncedRoomMembersByRoomId,
        roomInvitationsByRoomId,
        sampleLocationsByUserId,
        invitations,
        sentInvitations,
        notifications,
        recentActivity,
        isLoadingActivity,
        isLoadingNotifications,
        notificationsError,
        unreadNotificationCount,
        settings,
        isLoadingRooms,
        isBusy,
        roomsError,
        totalFriendsCount,
        currentlySharingCount,
        refreshRooms,
        refreshActivity,
        fetchRoomDetails,
        getRoomById,
        getRoomMembers,
        getRoomInvitations,
        createRoom,
        joinRoomByCode,
        joinRoomWithOutcome,
        leaveRoom,
        deleteRoom,
        regenerateRoomInviteCode,
        updateRoomPrivacy,
        toggleRoomLocationSharing,
        removeMember,
        updateMemberRole,
        searchInvitableUsers,
        createInvitation,
        sendInvitation,
        respondToInvitation,
        acceptIncomingInvitation,
        listPendingJoinRequests,
        approveJoinRequest,
        declineJoinRequest,
        toggleLocationSharing,
        updateSettings,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
      }}
    >
      {children}
    </CrewContext.Provider>
  );
};

export function useCrew(): CrewContextValue {
  const ctx = useContext(CrewContext);
  if (!ctx) {
    throw new Error('useCrew must be used within a CrewProvider');
  }
  return ctx;
}
