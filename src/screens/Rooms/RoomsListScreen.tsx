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
  EmptyState,
  MockBanner,
  PrimaryButton,
  RoomCard,
  ScreenContainer,
  SearchInput,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { colors, radius, spacing, typography } from '../../theme';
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
          tintColor={colors.accentSecondary}
        />
      }
    >
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Crew Rooms</Text>
          <Text style={styles.subtitle}>
            Manage private groups and pending invitations
          </Text>
        </View>
        <View style={styles.headerBtns}>
          <TouchableOpacity
            onPress={() => navigation.navigate('JoinRoom')}
            style={styles.iconPill}
            accessibilityLabel="Join room"
          >
            <Ionicons name="enter-outline" size={18} color={colors.accentSecondary} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => navigation.navigate('CreateRoom')}
            style={[styles.iconPill, styles.createPill]}
            accessibilityLabel="Create room"
          >
            <Ionicons name="add" size={20} color={colors.onPrimary} />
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
                <View
                  style={[
                    styles.inviteIcon,
                    { backgroundColor: `${invite.roomAccentColor}22` },
                  ]}
                >
                  <Ionicons
                    name={invite.roomIconName}
                    size={22}
                    color={invite.roomAccentColor}
                  />
                </View>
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
          <View style={{ marginBottom: spacing.md, gap: spacing.sm }}>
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
          <View style={{ paddingVertical: spacing.xl, alignItems: 'center', gap: spacing.sm }}>
            <ActivityIndicator size="small" color={colors.accentSecondary} />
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
              query ? setQuery('') : navigation.navigate('CreateRoom')
            }
            secondaryActionLabel={query ? undefined : 'Join a Room'}
            onSecondaryAction={
              query ? undefined : () => navigation.navigate('JoinRoom')
            }
          />
        ) : (
          filteredRooms.map((room) => (
            <RoomCard
              key={room.id}
              room={room}
              isAdmin={
                room.currentUserRole === 'ADMIN' ||
                room.createdByUserId === activeUser.id
              }
              onViewRoom={() =>
                navigation.navigate('RoomDetails', { roomId: room.id })
              }
              onOpenMap={() =>
                navigation.navigate('MapTab', { roomId: room.id })
              }
            />
          ))
        )}
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  title: {
    ...typography.h1,
  },
  subtitle: {
    ...typography.caption,
    marginTop: 2,
  },
  headerBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconPill: {
    width: 42,
    height: 42,
    borderRadius: radius.md,
    backgroundColor: colors.backgroundSecondary,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  createPill: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  searchBar: {
    marginBottom: spacing.lg,
  },
  section: {
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm + 4,
  },
  sectionTitle: {
    ...typography.h3,
  },
  inviteCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    marginBottom: spacing.sm + 4,
    gap: spacing.md,
  },
  inviteTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
  },
  inviteIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inviteRoomName: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  inviteMeta: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  inviteActions: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
  },
});
