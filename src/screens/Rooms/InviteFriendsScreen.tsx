import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  AppHeader,
  Avatar,
  EmptyState,
  InviteQrCodeCard,
  MemberRowsSkeleton,
  MockBanner,
  ScreenContainer,
  SearchInput,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { APP_INFO } from '../../constants';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList, User } from '../../types';
import { useAuth, useCrew, useInviteActions, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { formatRelativeTime } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'InviteFriends'>;

export const InviteFriendsScreen: React.FC<Props> = ({ route }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { roomId } = route.params;
  const { user } = useAuth();
  const {
    getRoomById,
    getRoomInvitations,
    fetchRoomDetails,
    searchInvitableUsers,
    sendInvitation,
    isBusy,
  } = useCrew();
  const { copyInviteCode, shareRoomInvite } = useInviteActions();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<User[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchRetryNonce, setSearchRetryNonce] = useState(0);

  const room = getRoomById(roomId);
  const roomInvitations = getRoomInvitations(roomId);
  const activeOpenInvite = useMemo(
    () =>
      roomInvitations.find(
        (inv) =>
          inv.status === 'ACTIVE' &&
          inv.invitedUserId == null &&
          inv.invitationCode === room?.inviteCode
      ) ?? null,
    [room?.inviteCode, roomInvitations]
  );
  const isAdmin =
    Boolean(room) &&
    (room?.currentUserRole === 'ADMIN' || room?.createdByUserId === user?.id);

  useEffect(() => {
    fetchRoomDetails(roomId).catch(() => undefined);
  }, [fetchRoomDetails, roomId]);

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const list = await searchInvitableUsers(roomId, query);
        if (active) {
          setCandidates(list);
        }
      } catch (err) {
        if (active) {
          setSearchError(
            err instanceof Error ? err.message : 'Unable to search users.'
          );
        }
      } finally {
        if (active) {
          setIsSearching(false);
        }
      }
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, roomId, searchInvitableUsers, searchRetryNonce]);

  const invitedUserIds = useMemo(
    () =>
      new Set(
        roomInvitations
          .filter((inv) => inv.status === 'ACTIVE' && inv.invitedUserId)
          .map((inv) => inv.invitedUserId as string)
      ),
    [roomInvitations]
  );

  if (!room) {
    return (
      <ScreenContainer>
        <AppHeader title="Invite Friends" />
        <EmptyState
          icon="person-add-outline"
          title="Room Not Found"
          description="Select an active room to invite friends."
        />
      </ScreenContainer>
    );
  }

  const inviteLink = `${APP_INFO.inviteBaseUrl}/${room.inviteCode}`;

  const handleSendInvite = async (target: User) => {
    try {
      await sendInvitation(room.id, target);
      showToast(
        'Invitation Sent',
        `Invited ${target.fullName} to "${room.name}".`,
        'success'
      );
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Invitation Failed');
      const msg = err instanceof Error ? err.message : 'Unable to send invite.';
      showToast(title, msg, 'error');
    }
  };

  return (
    <ScreenContainer scrollable>
      <AppHeader title="Invite Friends" subtitle={room.name} />

      {!isAdmin ? (
        <MockBanner
          title="Member View"
          message="Copy and share this room's active invite code or QR link to invite trusted friends."
          style={styles.banner}
        />
      ) : null}

      {/* Shareable Code & Link Card */}
      <View style={styles.shareCard}>
        <Text style={styles.shareOverline}>ACTIVE ROOM INVITE</Text>
        <Text style={styles.codeText}>{room.inviteCode}</Text>
        <Text style={styles.linkText} numberOfLines={1}>
          {inviteLink}
        </Text>
        {activeOpenInvite ? (
          <Text style={styles.inviteExpiryMeta}>
            Expires {formatRelativeTime(activeOpenInvite.expiresAt)}
          </Text>
        ) : null}

        <View style={styles.shareActions}>
          <SecondaryButton
            title="Copy Code"
            icon="copy-outline"
            onPress={() => copyInviteCode(room.inviteCode, 'Invite code')}
            style={{ flex: 1 }}
          />
          <SecondaryButton
            title="Share Link"
            icon="share-social-outline"
            variant="outline"
            onPress={() => shareRoomInvite(room.name, room.inviteCode)}
            style={{ flex: 1 }}
          />
        </View>

        <View style={{ marginTop: spacing.md }}>
          <InviteQrCodeCard
            roomName={room.name}
            inviteCode={room.inviteCode}
            qrPayload={`findmycrew://join/${room.inviteCode}`}
            size={152}
            compact
            onCopyCode={() => copyInviteCode(room.inviteCode, 'Invite code')}
            onCopyQrLink={() =>
              copyInviteCode(`findmycrew://join/${room.inviteCode}`, 'QR invite link')
            }
            onShare={() => shareRoomInvite(room.name, room.inviteCode)}
          />
        </View>
      </View>

      {/* Search Friends (Admin sends direct invites) */}
      {isAdmin ? (
        <>
          <Text style={styles.sectionTitle}>Find Crew by Email or Username</Text>
          <SearchInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search @username or email..."
            style={styles.searchBar}
          />

          {searchError ? (
            <View style={{ gap: spacing.sm, marginBottom: spacing.sm }}>
              <MockBanner
                tone="warning"
                title="Search Unavailable"
                message={searchError}
              />
              <SecondaryButton
                title="Retry Search"
                icon="refresh-outline"
                variant="outline"
                onPress={() => setSearchRetryNonce((n) => n + 1)}
                testID="invite-search-retry-btn"
                style={styles.smallActionBtn}
              />
            </View>
          ) : null}

          {isSearching ? (
            <MemberRowsSkeleton count={3} testID="invite-search-skeleton" />
          ) : candidates.length === 0 ? (
            <EmptyState
              icon="people-outline"
              title="No Friends Found"
              description={
                query
                  ? `No registered users outside this room matched "${query}".`
                  : 'All searchable users are already members of this room.'
              }
            />
          ) : (
            candidates.map((candidate) => {
              const isInvited = invitedUserIds.has(candidate.id);
              return (
                <View key={candidate.id} style={styles.userCard}>
                  <Avatar
                    initials={candidate.avatarInitials}
                    color={candidate.avatarColor}
                    imageUrl={candidate.profileImageUrl}
                    size={44}
                  />
                  <View style={styles.userInfo}>
                    <Text style={styles.userName}>{candidate.fullName}</Text>
                    <Text style={styles.userMeta} numberOfLines={1}>
                      @{candidate.username} • {candidate.email}
                    </Text>
                  </View>
                  {isInvited ? (
                    <StatusBadge label="Invited" tone="success" icon="checkmark" />
                  ) : (
                    <SecondaryButton
                      title="Invite"
                      variant="outline"
                      disabled={isBusy}
                      onPress={() => handleSendInvite(candidate)}
                      style={styles.inviteBtn}
                    />
                  )}
                </View>
              );
            })
          )}
        </>
      ) : null}
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    banner: {
      marginBottom: spacing.md,
    },
    shareCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    shareOverline: {
      ...theme.typography.overline,
    },
    codeText: {
      color: theme.colors.textPrimary,
      fontSize: 26,
      fontWeight: '800',
      letterSpacing: 2,
      marginTop: 6,
    },
    linkText: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      marginTop: 4,
      marginBottom: spacing.xs,
    },
    inviteExpiryMeta: {
      color: theme.colors.textMuted,
      fontSize: 11.5,
      fontWeight: '600',
      marginBottom: spacing.md,
    },
    shareActions: {
      flexDirection: 'row',
      gap: spacing.sm + 2,
    },
    smallActionBtn: {
      minHeight: 36,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    sectionTitle: {
      ...theme.typography.h3,
      marginBottom: spacing.sm + 2,
    },
    searchBar: {
      marginBottom: spacing.md,
    },
    userCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md - 2,
      marginBottom: spacing.sm + 2,
    },
    userInfo: {
      flex: 1,
    },
    userName: {
      color: theme.colors.textPrimary,
      fontSize: 15,
      fontWeight: '700',
    },
    userMeta: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    inviteBtn: {
      minHeight: 38,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
  });
