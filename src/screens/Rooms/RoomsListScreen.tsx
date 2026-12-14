import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar,
  EmptyState,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SearchInput,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { MainTabParamList, RootStackParamList } from '../../types';
import { useAuth, useCrew, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { MOCK_CURRENT_USER } from '../../mock';
import { formatRelativeTime } from '../../utils';

type RoomsNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'RoomsTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export const RoomsListScreen: React.FC = () => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation = useNavigation<RoomsNavProp>();
  const { user } = useAuth();
  const {
    rooms,
    invitations,
    respondToInvitation,
    refreshRooms,
    isLoadingRooms,
    roomsError,
    isBusy,
  } = useCrew();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');
  const activeUser = user ?? MOCK_CURRENT_USER;

  const pendingInvites = useMemo(
    () => invitations.filter((inv) => inv.status === 'ACTIVE'),
    [invitations]
  );

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.inviteCode.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
    );
  }, [query, rooms]);

  const handleInviteDecision = async (inviteId: string, accept: boolean) => {
    try {
      const joined = await respondToInvitation(inviteId, accept);
      if (accept && joined) {
        showToast('Joined Room', `You joined "${joined.name}".`, 'success');
        navigation.navigate('RoomDetails', { roomId: joined.id });
      } else {
        showToast('Invitation Declined', 'Removed from pending invites.', 'info');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process invite.';
      showToast('Invite Error', msg, 'error');
    }
  };

  return (
    <ScreenContainer
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={isLoadingRooms && rooms.length > 0}
          onRefresh={() => {
            refreshRooms();
          }}
          tintColor={theme.colors.accentPrimary}
        />
      }
    >
      {/* Page Header + Join / Create Pill Actions */}
      <View style={styles.header}>
        <Text style={styles.title}>Your rooms</Text>
        <View style={styles.headerBtns}>
          <TouchableOpacity
            onPress={() =>
              navigation.navigate('CreateJoinRoom', { initialTab: 'join' })
            }
            style={styles.joinPillBtn}
            accessibilityRole="button"
            accessibilityLabel="Join room"
            testID="rooms-join-btn"
          >
            <Ionicons
              name="qr-code-outline"
              size={16}
              color={theme.colors.onSecondary}
            />
            <Text style={styles.joinPillText}>Join</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() =>
              navigation.navigate('CreateJoinRoom', { initialTab: 'create' })
            }
            style={styles.createPillBtn}
            accessibilityRole="button"
            accessibilityLabel="Create room"
            testID="rooms-create-btn"
          >
            <Ionicons name="add" size={17} color={theme.colors.onPrimary} />
            <Text style={styles.createPillText}>Create</Text>
          </TouchableOpacity>
        </View>
      </View>

      <SearchInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search rooms or invite code..."
        style={styles.searchBar}
      />

      {pendingInvites.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Pending Invitations</Text>
            <StatusBadge label={`${pendingInvites.length} New`} tone="accent" />
          </View>
          {pendingInvites.map((invite) => (
            <View key={invite.id} style={styles.inviteCard}>
              <View style={styles.inviteTop}>
                <Avatar
                  initials={invite.roomName.slice(0, 2).toUpperCase()}
                  color={invite.roomAccentColor}
                  size={44}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.inviteRoomName}>{invite.roomName}</Text>
                  <Text style={styles.inviteMeta}>
                    Invited by {invite.invitedByName} •{' '}
                    {formatRelativeTime(invite.createdAt)}
                  </Text>
                </View>
                <StatusBadge label={invite.invitationCode} tone="neutral" />
              </View>

              <View style={styles.inviteActions}>
                <SecondaryButton
                  title="Decline"
                  onPress={() => handleInviteDecision(invite.id, false)}
                  disabled={isBusy}
                  style={{ flex: 1, minHeight: 42 }}
                />
                <PrimaryButton
                  title="Accept & Join"
                  onPress={() => handleInviteDecision(invite.id, true)}
                  loading={isBusy}
                  style={{ flex: 1.4 }}
                />
              </View>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Your Rooms ({filteredRooms.length})</Text>
        </View>

        {roomsError ? (
          <View style={styles.errorStack}>
            <MockBanner
              tone="warning"
              title={getApiErrorBannerTitle(roomsError, 'Unable to Load Rooms')}
              message={roomsError.message}
            />
            <SecondaryButton
              title="Retry"
              icon="refresh-outline"
              variant="outline"
              onPress={() => {
                refreshRooms();
              }}
            />
          </View>
        ) : null}

        {isLoadingRooms && rooms.length === 0 ? (
          <View style={styles.loadingState}>
            <ActivityIndicator size="small" color={theme.colors.accentPrimary} />
            <Text style={styles.subtitle}>Loading your crew rooms...</Text>
          </View>
        ) : filteredRooms.length === 0 ? (
          <EmptyState
            icon="albums-outline"
            title={query ? 'No matching rooms' : 'No Rooms Joined'}
            description={
              query
                ? `No rooms matched "${query}". Try a different keyword or clear search.`
                : 'Create a private room or enter an invitation code from a friend.'
            }
            actionLabel={query ? 'Clear Search' : 'Create a Room'}
            onAction={() =>
              query
                ? setQuery('')
                : navigation.navigate('CreateJoinRoom', { initialTab: 'create' })
            }
            secondaryActionLabel={query ? undefined : 'Join a Room'}
            onSecondaryAction={
              query
                ? undefined
                : () =>
                    navigation.navigate('CreateJoinRoom', { initialTab: 'join' })
            }
          />
        ) : (
          <View style={styles.roomsCard}>
            {filteredRooms.map((room, idx) => {
              const isHost =
                room.currentUserRole === 'ADMIN' ||
                room.createdByUserId === activeUser.id;
              return (
                <React.Fragment key={room.id}>
                  {idx > 0 ? <View style={styles.divider} /> : null}
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() =>
                      navigation.navigate('RoomDetails', { roomId: room.id })
                    }
                    style={styles.roomRow}
                    testID={`rooms-item-${room.id}`}
                  >
                    <View style={styles.roomTopRow}>
                      <View style={styles.roomLeft}>
                        <Avatar
                          initials={room.name.slice(0, 2).toUpperCase()}
                          color={room.accentColor}
                          size={48}
                        />
                        <View style={styles.roomTitleWrap}>
                          <View style={styles.roomNameRow}>
                            <Text style={styles.roomName} numberOfLines={1}>
                              {room.name}
                            </Text>
                            {isHost ? (
                              <Ionicons
                                name="star"
                                size={14}
                                color={theme.colors.accentOrange}
                                accessibilityLabel="You are host"
                              />
                            ) : null}
                          </View>
                          <Text style={styles.roomMeta} numberOfLines={1}>
                            {room.memberCount}{' '}
                            {room.memberCount === 1 ? 'member' : 'members'} ·{' '}
                            {room.activeMemberCount} online ·{' '}
                            {room.requireApproval
                              ? 'Approval'
                              : 'Private'}
                          </Text>
                        </View>
                      </View>

                      <TouchableOpacity
                        onPress={() =>
                          navigation.navigate('MapTab', { roomId: room.id })
                        }
                        style={styles.mapCircleBtn}
                        accessibilityRole="button"
                        accessibilityLabel={`View ${room.name} on map`}
                      >
                        <Ionicons
                          name="map-outline"
                          size={18}
                          color={theme.colors.onSecondary}
                        />
                      </TouchableOpacity>
                    </View>

                    <View style={styles.roomBottomRow}>
                      <Text style={styles.roomActivityText} numberOfLines={1}>
                        {room.latestActivitySummary
                          ? `${room.latestActivitySummary} · ${formatRelativeTime(
                              room.latestActivityAt ?? room.createdAt
                            )}`
                          : room.description || `Code ${room.inviteCode}`}
                      </Text>

                      <View style={styles.roomLinksRow}>
                        <TouchableOpacity
                          onPress={() =>
                            navigation.navigate('InviteFriends', {
                              roomId: room.id,
                            })
                          }
                          accessibilityRole="button"
                        >
                          <Text style={styles.linkPrimary}>Invite</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            navigation.navigate('RoomDetails', {
                              roomId: room.id,
                            })
                          }
                          accessibilityRole="button"
                        >
                          <Text style={styles.linkMuted}>Settings</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </TouchableOpacity>
                </React.Fragment>
              );
            })}
          </View>
        )}
      </View>
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: spacing.xs,
      paddingBottom: spacing.md,
    },
    title: {
      ...theme.typography.h1,
    },
    subtitle: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    headerBtns: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    joinPillBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: theme.colors.secondarySurface,
    },
    joinPillText: {
      ...theme.typography.labelMd,
      color: theme.colors.onSecondary,
    },
    createPillBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: theme.colors.accentPrimary,
    },
    createPillText: {
      ...theme.typography.labelMd,
      color: theme.colors.onPrimary,
    },
    searchBar: {
      marginBottom: spacing.md,
    },
    section: {
      marginBottom: spacing.lg,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm + 2,
    },
    sectionTitle: {
      ...theme.typography.labelMd,
      color: theme.colors.textSecondary,
      textTransform: 'uppercase',
    },
    errorStack: {
      marginBottom: spacing.md,
      gap: spacing.sm,
    },
    loadingState: {
      paddingVertical: spacing.xl,
      alignItems: 'center',
      gap: spacing.sm,
    },
    roomsCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.md,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    roomRow: {
      paddingVertical: spacing.md,
      gap: spacing.sm + 2,
    },
    roomTopRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.gutterMd,
    },
    roomLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    roomTitleWrap: {
      flex: 1,
      gap: 2,
    },
    roomNameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
    },
    roomName: {
      ...theme.typography.h3,
      flexShrink: 1,
    },
    roomMeta: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    mapCircleBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      backgroundColor: theme.colors.secondarySurface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roomBottomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingLeft: 60,
      gap: spacing.sm,
    },
    roomActivityText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      flex: 1,
    },
    roomLinksRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    linkPrimary: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
    linkMuted: {
      ...theme.typography.labelMd,
      color: theme.colors.textSecondary,
    },
    inviteCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      marginBottom: spacing.sm + 2,
      gap: spacing.md,
    },
    inviteTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    inviteRoomName: {
      ...theme.typography.h3,
    },
    inviteMeta: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      marginTop: 2,
    },
    inviteActions: {
      flexDirection: 'row',
      gap: spacing.sm + 2,
    },
  });
