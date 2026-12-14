import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  RefreshControl,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  ConfirmModal,
  EmptyState,
  IconButton,
  MemberCard,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
  StatCard,
  StatusBadge,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RoomMember, RootStackParamList } from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useInviteActions,
  useLiveSync,
  useToast,
} from '../../hooks';
import { getApiErrorBannerTitle, toMapLocation } from '../../services';
import { MOCK_CURRENT_USER } from '../../mock';

type Props = NativeStackScreenProps<RootStackParamList, 'RoomDetails'>;

export const RoomDetailsScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { roomId } = route.params;
  const { user } = useAuth();
  const {
    getRoomById,
    getRoomMembers,
    fetchRoomDetails,
    leaveRoom,
    deleteRoom,
    regenerateRoomInviteCode,
    toggleRoomLocationSharing,
    removeMember,
    updateMemberRole,
    isBusy,
  } = useCrew();
  const {
    isSharingEnabled,
    getRoomMapLocations,
    getRoomMemberPresence,
    refreshRoomLocations,
  } = useLiveSync();
  const { currentLocation } = useCurrentLocation();
  const { copyInviteCode, shareRoomInvite } = useInviteActions();
  const { showToast } = useToast();

  const [isLoadingDetails, setIsLoadingDetails] = useState(true);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<RoomMember | null>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);

  const activeUser = user ?? MOCK_CURRENT_USER;
  const room = getRoomById(roomId);
  const rawMembers = getRoomMembers(roomId);

  const selfMapLocation = useMemo(
    () =>
      currentLocation ? toMapLocation(activeUser.id, currentLocation) : undefined,
    [activeUser.id, currentLocation]
  );

  const roomPresenceByUserId = useMemo(
    () => getRoomMemberPresence(roomId),
    [getRoomMemberPresence, roomId]
  );

  const roomMapLocationsByUserId = useMemo(
    () => getRoomMapLocations(roomId),
    [getRoomMapLocations, roomId]
  );

  const members = useMemo(
    () =>
      rawMembers.map((m) => {
        if (m.userId === activeUser.id) {
          return {
            ...m,
            isSharingLocation: isSharingEnabled,
            presenceStatus: isSharingEnabled ? ('ONLINE' as const) : ('SHARING_DISABLED' as const),
            locationStatus: isSharingEnabled
              ? selfMapLocation
                ? ('LIVE' as const)
                : ('LOCATION_UNAVAILABLE' as const)
              : ('SHARING_DISABLED' as const),
            lastSeenAt: selfMapLocation?.updatedAt ?? m.lastSeenAt,
          };
        }
        const synced = roomPresenceByUserId[m.userId];
        if (!synced) return m;
        return {
          ...m,
          presenceStatus: synced.presenceStatus,
          locationStatus: synced.locationStatus,
          isSharingLocation: synced.isSharingLocation,
          lastSeenAt: synced.lastSeenAt,
        };
      }),
    [
      activeUser.id,
      isSharingEnabled,
      rawMembers,
      roomPresenceByUserId,
      selfMapLocation,
    ]
  );

  const loadDetails = useCallback(async () => {
    setIsLoadingDetails(true);
    setLoadError(null);
    try {
      await Promise.all([
        fetchRoomDetails(roomId),
        refreshRoomLocations(roomId),
      ]);
    } catch (err) {
      setLoadError(err);
    } finally {
      setIsLoadingDetails(false);
    }
  }, [fetchRoomDetails, refreshRoomLocations, roomId]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  const { activeCount, offlineCount } = useMemo(() => {
    const active = members.filter(
      (m) => m.isSharingLocation && m.presenceStatus !== 'OFFLINE'
    ).length;
    const offline = members.filter((m) => m.presenceStatus === 'OFFLINE').length;
    return { activeCount: active, offlineCount: offline };
  }, [members]);

  if (isLoadingDetails && !room) {
    return (
      <ScreenContainer>
        <AppHeader title="Room Details" />
        <View style={{ paddingVertical: spacing.xxl, alignItems: 'center', gap: spacing.sm }}>
          <ActivityIndicator size="small" color={theme.colors.accentSecondary} />
          <Text style={styles.sectionHint}>Loading room details and members...</Text>
        </View>
      </ScreenContainer>
    );
  }

  if (!room) {
    const errorTitle = loadError
      ? getApiErrorBannerTitle(loadError, 'Room Unavailable')
      : 'Room Unavailable';
    const errorMessage =
      loadError instanceof Error
        ? loadError.message
        : 'This room may have been deleted or you are no longer a member.';
    return (
      <ScreenContainer>
        <AppHeader title="Room Details" />
        <EmptyState
          icon="alert-circle-outline"
          title={errorTitle}
          description={errorMessage}
          actionLabel="Back to Rooms"
          onAction={() => navigation.navigate('MainTabs', { screen: 'RoomsTab' })}
          secondaryActionLabel={loadError ? 'Retry' : undefined}
          onSecondaryAction={loadError ? loadDetails : undefined}
        />
      </ScreenContainer>
    );
  }

  const isAdmin =
    room.currentUserRole === 'ADMIN' || room.createdByUserId === activeUser.id;
  const adminMember = members.find((m) => m.role === 'ADMIN');

  const handleLeaveConfirmed = async () => {
    setConfirmLeaveOpen(false);
    setSettingsSheetOpen(false);
    try {
      await leaveRoom(room.id);
      showToast('Left Room', `You left "${room.name}".`, 'info');
      navigation.navigate('MainTabs', { screen: 'RoomsTab' });
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Leave Room');
      const msg = err instanceof Error ? err.message : 'Unable to leave room.';
      showToast(title, msg, 'error');
    }
  };

  const handleDeleteConfirmed = async () => {
    setConfirmDeleteOpen(false);
    setSettingsSheetOpen(false);
    try {
      await deleteRoom(room.id);
      showToast('Room Deleted', `"${room.name}" has been removed.`, 'warning');
      navigation.navigate('MainTabs', { screen: 'RoomsTab' });
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Unable to Delete Room');
      const msg = err instanceof Error ? err.message : 'Unable to delete room.';
      showToast(title, msg, 'error');
    }
  };

  const handleToggleRoomLocationSharing = async (nextShared: boolean) => {
    try {
      await toggleRoomLocationSharing(room.id, nextShared);
      await refreshRoomLocations(room.id);
      showToast(
        nextShared ? 'Sharing Enabled for Room' : 'Sharing Paused for Room',
        nextShared
          ? `Your live GPS can now be seen in "${room.name}" while sharing is ON.`
          : `Members of "${room.name}" can no longer see your coordinates.`,
        'info'
      );
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Room Privacy Update Failed');
      const msg =
        err instanceof Error ? err.message : 'Unable to update room privacy setting.';
      showToast(title, msg, 'error');
    }
  };

  const handleRegenerateInviteConfirmed = async () => {
    setConfirmRegenOpen(false);
    try {
      const updated = await regenerateRoomInviteCode(room.id);
      showToast(
        'Invite Code Regenerated',
        `New room code is ${updated.inviteCode}. Previous code has been revoked.`,
        'success'
      );
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Regenerate Failed');
      const msg =
        err instanceof Error ? err.message : 'Unable to regenerate room invite code.';
      showToast(title, msg, 'error');
    }
  };

  const handleToggleMemberRole = async (member: RoomMember) => {
    const nextRole = member.role === 'ADMIN' ? 'MEMBER' : 'ADMIN';
    setSelectedMember(null);
    try {
      await updateMemberRole(room.id, member.userId, nextRole);
      showToast(
        'Role Updated',
        `${member.user.fullName} is now ${nextRole === 'ADMIN' ? 'Room Admin' : 'Crew Member'}.`,
        'success'
      );
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Role Update Failed');
      const msg = err instanceof Error ? err.message : 'Unable to update member role.';
      showToast(title, msg, 'error');
    }
  };

  const handleRemoveConfirmed = async () => {
    if (!selectedMember) return;
    const target = selectedMember;
    setConfirmRemoveOpen(false);
    setSelectedMember(null);
    try {
      await removeMember(room.id, target.userId);
      showToast('Member Removed', `${target.user.fullName} was removed from "${room.name}".`, 'info');
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Removal Failed');
      const msg = err instanceof Error ? err.message : 'Unable to remove member.';
      showToast(title, msg, 'error');
    }
  };

  return (
    <ScreenContainer
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={isLoadingDetails}
          onRefresh={loadDetails}
          tintColor={theme.colors.accentSecondary}
        />
      }
    >
      <AppHeader
        title="Room Details"
        subtitle={isAdmin ? 'You are Room Admin' : 'Private Crew Room'}
        rightSlot={
          <IconButton
            icon="settings-outline"
            onPress={() => setSettingsSheetOpen(true)}
            accessibilityLabel="Room settings"
            size={42}
          />
        }
      />

      {loadError ? (
        <MockBanner
          tone="warning"
          title={getApiErrorBannerTitle(loadError, 'Sync Error')}
          message={
            loadError instanceof Error
              ? loadError.message
              : 'Unable to refresh room details.'
          }
          style={styles.banner}
        />
      ) : null}

      {/* Room Hero Card */}
      <View style={[styles.heroCard, theme.shadows.card]}>
        <View style={styles.heroTop}>
          <View
            style={[
              styles.roomIconBox,
              {
                backgroundColor: `${room.accentColor}24`,
                borderColor: `${room.accentColor}55`,
              },
            ]}
          >
            <Ionicons name={room.iconName} size={30} color={room.accentColor} />
          </View>
          <View style={styles.heroInfo}>
            <View style={styles.nameBadgeRow}>
              <Text style={styles.roomName}>{room.name}</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {room.requireApproval ? (
                  <StatusBadge label="Approval" tone="warning" icon="lock-closed-outline" />
                ) : null}
                {isAdmin ? (
                  <StatusBadge label="Admin" tone="accent" icon="shield-checkmark" />
                ) : (
                  <StatusBadge label="Member" tone="neutral" />
                )}
              </View>
            </View>
            <Text style={styles.roomDesc}>{room.description}</Text>
            <Text style={[styles.sectionHint, { marginTop: 6 }]} numberOfLines={1}>
              Creator: {room.createdByName ?? adminMember?.user.fullName ?? 'Room Admin'} • ID: {room.id}
            </Text>
          </View>
        </View>

        {/* Invite code pill */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => copyInviteCode(room.inviteCode, 'Room invite code')}
          style={styles.codeStrip}
        >
          <View>
            <Text style={styles.codeStripLabel}>ROOM INVITE CODE</Text>
            <Text style={styles.codeStripValue}>{room.inviteCode}</Text>
          </View>
          <View style={styles.copyChip}>
            <Ionicons name="copy-outline" size={15} color={theme.colors.accentSecondary} />
            <Text style={styles.copyChipText}>Copy</Text>
          </View>
        </TouchableOpacity>

        {/* Primary Room Actions */}
        <View style={styles.primaryActionsRow}>
          <SecondaryButton
            title="Invite Friends"
            icon="person-add-outline"
            variant="outline"
            onPress={() => navigation.navigate('InviteFriends', { roomId: room.id })}
            style={{ flex: 1 }}
          />
          <PrimaryButton
            title="Open Live Map"
            icon="map"
            onPress={() =>
              navigation.navigate('MainTabs', {
                screen: 'MapTab',
                params: { roomId: room.id },
              })
            }
            style={{ flex: 1.15 }}
          />
        </View>
        <SecondaryButton
          title="Open Crew Chat"
          icon="chatbubbles-outline"
          variant="default"
          onPress={() => navigation.navigate('RoomChat', { roomId: room.id })}
          style={{ marginTop: spacing.sm + 2 }}
        />
      </View>

      {/* Stats Row */}
      <View style={styles.statsRow}>
        <StatCard
          label="Total Members"
          value={members.length}
          icon="people-outline"
          accentColor={theme.colors.accentPrimary}
        />
        <StatCard
          label="Active Sharing"
          value={activeCount}
          icon="radio-outline"
          accentColor={theme.colors.success}
        />
        <StatCard
          label="Offline"
          value={offlineCount}
          icon="moon-outline"
          accentColor={theme.colors.textMuted}
        />
      </View>

      {/* Admin Privacy & Pending Join Requests */}
      {isAdmin
        ? React.createElement(
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            require('../../components/rooms/RoomJoinRequestsCard')
              .RoomJoinRequestsCard,
            {
              room,
              isAdmin,
              onUpdated: loadDetails,
            }
          )
        : null}

      {/* Members List */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Crew Members ({members.length})</Text>
        <Text style={styles.sectionHint}>
          {isAdmin ? 'Tap member to manage or inspect' : 'Tap member for details'}
        </Text>
      </View>

      {members.map((member) => (
        <MemberCard
          key={member.id}
          member={member}
          location={
            member.userId === activeUser.id
              ? isSharingEnabled
                ? selfMapLocation
                : undefined
              : roomMapLocationsByUserId[member.userId]
          }
          isCurrentUser={member.userId === activeUser.id}
          onPress={() => {
            if (isAdmin && member.userId !== activeUser.id) {
              setSelectedMember(member);
            } else {
              navigation.navigate('MemberDetails', {
                roomId: room.id,
                memberId: member.id,
              });
            }
          }}
        />
      ))}

      {/* Admin Member Management Modal */}
      <Modal
        transparent
        visible={selectedMember !== null && !confirmRemoveOpen}
        animationType="fade"
        onRequestClose={() => setSelectedMember(null)}
      >
        <TouchableWithoutFeedback onPress={() => setSelectedMember(null)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={[styles.sheetCard, theme.shadows.floating]}>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>
                    {selectedMember?.user.fullName ?? 'Manage Member'}
                  </Text>
                  <TouchableOpacity onPress={() => setSelectedMember(null)}>
                    <Ionicons name="close" size={22} color={theme.colors.textSecondary} />
                  </TouchableOpacity>
                </View>
                <Text style={[styles.adminInfoText, { marginBottom: spacing.md }]}>
                  @{selectedMember?.user.username} • Current Role: {selectedMember?.role}
                </Text>

                <View style={styles.sheetActions}>
                  <SecondaryButton
                    title="View Member Details"
                    icon="person-outline"
                    variant="outline"
                    onPress={() => {
                      if (!selectedMember) return;
                      const targetId = selectedMember.id;
                      setSelectedMember(null);
                      navigation.navigate('MemberDetails', {
                        roomId: room.id,
                        memberId: targetId,
                      });
                    }}
                  />

                  {selectedMember ? (
                    <SecondaryButton
                      title={
                        selectedMember.role === 'ADMIN'
                          ? 'Change Role to Member'
                          : 'Make Room Admin'
                      }
                      icon="shield-outline"
                      variant="outline"
                      disabled={isBusy}
                      onPress={() => handleToggleMemberRole(selectedMember)}
                    />
                  ) : null}

                  <SecondaryButton
                    title="Remove from Room"
                    icon="person-remove-outline"
                    variant="danger"
                    disabled={isBusy}
                    onPress={() => setConfirmRemoveOpen(true)}
                  />
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Room Settings Modal */}
      <Modal
        transparent
        visible={settingsSheetOpen}
        animationType="fade"
        onRequestClose={() => setSettingsSheetOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setSettingsSheetOpen(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={[styles.sheetCard, theme.shadows.floating]}>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>Room Settings</Text>
                  <TouchableOpacity onPress={() => setSettingsSheetOpen(false)}>
                    <Ionicons name="close" size={22} color={theme.colors.textSecondary} />
                  </TouchableOpacity>
                </View>

                <View style={styles.adminInfoBox}>
                  <Ionicons
                    name="shield-checkmark"
                    size={18}
                    color={theme.colors.accentSecondary}
                  />
                  <Text style={styles.adminInfoText}>
                    Room Admin:{' '}
                    <Text style={{ color: theme.colors.textPrimary, fontWeight: '700' }}>
                      {adminMember?.user.fullName ?? 'Creator'}
                    </Text>
                  </Text>
                </View>

                <View style={styles.sheetActions}>
                  <View
                    style={[
                      styles.adminInfoBox,
                      { justifyContent: 'space-between', marginBottom: spacing.xs },
                    ]}
                  >
                    <View style={{ flex: 1, paddingRight: spacing.sm }}>
                      <Text
                        style={{
                          color: theme.colors.textPrimary,
                          fontSize: 13,
                          fontWeight: '700',
                        }}
                      >
                        Share Location with This Room
                      </Text>
                      <Text style={styles.sectionHint}>
                        Allow members of "{room.name}" to see your live GPS while sharing is ON.
                      </Text>
                    </View>
                    <Switch
                      value={room.currentUserLocationShared ?? true}
                      disabled={isBusy}
                      onValueChange={(nextVal) =>
                        handleToggleRoomLocationSharing(nextVal)
                      }
                      trackColor={{
                        false: theme.colors.borderStrong,
                        true: theme.colors.accentPrimary,
                      }}
                      thumbColor={theme.colors.white}
                      accessibilityLabel="Toggle room location sharing"
                    />
                  </View>

                  {isAdmin ? (
                    <SecondaryButton
                      title="Regenerate Invite Code"
                      icon="refresh-outline"
                      variant="outline"
                      disabled={isBusy}
                      onPress={() => {
                        setSettingsSheetOpen(false);
                        setConfirmRegenOpen(true);
                      }}
                    />
                  ) : null}

                  <SecondaryButton
                    title="Share Invitation Link"
                    icon="share-social-outline"
                    variant="outline"
                    onPress={() => {
                      setSettingsSheetOpen(false);
                      shareRoomInvite(room.name, room.inviteCode);
                    }}
                  />

                  <SecondaryButton
                    title="Leave Room"
                    icon="exit-outline"
                    variant="danger"
                    onPress={() => setConfirmLeaveOpen(true)}
                  />

                  {isAdmin ? (
                    <SecondaryButton
                      title="Delete Room (Admin)"
                      icon="trash-outline"
                      variant="danger"
                      onPress={() => setConfirmDeleteOpen(true)}
                    />
                  ) : null}
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <ConfirmModal
        visible={confirmLeaveOpen}
        title="Leave Room?"
        message={`You will stop seeing locations from "${room.name}" and disappear from this room's member list.`}
        confirmLabel="Leave"
        destructive
        icon="exit-outline"
        onConfirm={handleLeaveConfirmed}
        onCancel={() => setConfirmLeaveOpen(false)}
      />

      <ConfirmModal
        visible={confirmRegenOpen}
        title="Regenerate Invite Code?"
        message={`This will revoke "${room.inviteCode}" immediately and issue a brand new invite code for "${room.name}".`}
        confirmLabel="Regenerate Code"
        icon="refresh-outline"
        onCancel={() => setConfirmRegenOpen(false)}
        onConfirm={handleRegenerateInviteConfirmed}
      />

      <ConfirmModal
        visible={confirmDeleteOpen}
        title="Delete Room?"
        message={`As Room Admin, deleting "${room.name}" permanently removes this room along with all membership and invitation records.`}
        confirmLabel="Delete Room"
        destructive
        icon="trash-outline"
        onConfirm={handleDeleteConfirmed}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      <ConfirmModal
        visible={confirmRemoveOpen}
        title="Remove Member?"
        message={`Remove ${selectedMember?.user.fullName ?? 'this member'} from "${room.name}"? They will need a new invitation code to rejoin.`}
        confirmLabel="Remove"
        destructive
        icon="person-remove-outline"
        onConfirm={handleRemoveConfirmed}
        onCancel={() => setConfirmRemoveOpen(false)}
      />
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    banner: {
      marginBottom: spacing.md,
    },
    heroCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      marginBottom: spacing.md,
    },
    heroTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
    },
    roomIconBox: {
      width: 60,
      height: 60,
      borderRadius: radius.lg,
      borderWidth: 1,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroInfo: {
      flex: 1,
    },
    nameBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    roomName: {
      ...theme.typography.h2,
      flex: 1,
    },
    roomDesc: {
      ...theme.typography.caption,
      marginTop: 4,
      lineHeight: 19,
    },
    codeStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.colors.backgroundSecondary,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      paddingHorizontal: spacing.md,
      paddingVertical: 12,
      marginVertical: spacing.md + 2,
    },
    codeStripLabel: {
      color: theme.colors.textMuted,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 0.8,
    },
    codeStripValue: {
      color: theme.colors.textPrimary,
      fontSize: 18,
      fontWeight: '800',
      letterSpacing: 1.8,
      marginTop: 2,
    },
    copyChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: theme.colors.accentSoft,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: radius.full,
    },
    copyChipText: {
      color: theme.colors.accentSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    primaryActionsRow: {
      flexDirection: 'row',
      gap: spacing.sm + 2,
    },
    statsRow: {
      flexDirection: 'row',
      gap: spacing.sm + 2,
      marginBottom: spacing.lg,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm + 4,
    },
    sectionTitle: {
      ...theme.typography.h3,
    },
    sectionHint: {
      color: theme.colors.textMuted,
      fontSize: 12,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.lg,
    },
    sheetCard: {
      width: '100%',
      maxWidth: 420,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
    },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.md,
    },
    sheetTitle: {
      ...theme.typography.h2,
    },
    adminInfoBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.colors.backgroundSecondary,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      marginBottom: spacing.md,
    },
    adminInfoText: {
      color: theme.colors.textSecondary,
      fontSize: 13,
    },
    sheetActions: {
      gap: spacing.sm + 2,
    },
  });
