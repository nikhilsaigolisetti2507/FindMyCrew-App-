import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  Avatar,
  EmptyState,
  MockBanner,
  ScreenContainer,
  SearchInput,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { APP_INFO } from '../../constants';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RoomInvitationStatus, RootStackParamList, User } from '../../types';
import { useAuth, useCrew, useInviteActions, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { formatRelativeTime } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'InviteFriends'>;

const INVITE_TONE: Record<
  RoomInvitationStatus,
  'success' | 'warning' | 'danger' | 'neutral'
> = {
  ACTIVE: 'success',
  FULL: 'warning',
  EXPIRED: 'neutral',
  REVOKED: 'danger',
};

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
    createInvitation,
    sendInvitation,
    revokeInvitation,
    isBusy,
  } = useCrew();
  const { copyInviteCode, shareRoomInvite } = useInviteActions();
  const { showToast } = useToast();

  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<User[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [maxUsesPreset, setMaxUsesPreset] = useState<number | null>(null);

  const room = getRoomById(roomId);
  const roomInvitations = getRoomInvitations(roomId);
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
  }, [query, roomId, searchInvitableUsers]);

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

  const handleGenerateNewCode = async () => {
    try {
      const created = await createInvitation(room.id, {
        expiresInHours: 72,
        maxUses: maxUsesPreset,
        rotateRoomCode: true,
      });
      showToast(
        'New Invitation Code',
        `Generated ${created.invitationCode}`,
        'success'
      );
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Invite Creation Failed');
      const msg = err instanceof Error ? err.message : 'Unable to generate code.';
      showToast(title, msg, 'error');
    }
  };

  const handleRevoke = async (invitationId: string, code: string) => {
    try {
      await revokeInvitation(room.id, invitationId);
      showToast('Invitation Revoked', `Code ${code} is no longer valid.`, 'warning');
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Revoke Failed');
      const msg = err instanceof Error ? err.message : 'Unable to revoke code.';
      showToast(title, msg, 'error');
    }
  };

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
          message="You can copy and share this room's active invite link. Only room administrators can generate or revoke invitation codes."
          style={styles.banner}
        />
      ) : null}

      {/* Shareable Code & Link Card */}
      <View style={styles.shareCard}>
        <Text style={styles.shareOverline}>PRIVATE INVITATION LINK</Text>
        <Text style={styles.codeText}>{room.inviteCode}</Text>
        <Text style={styles.linkText} numberOfLines={1}>
          {inviteLink}
        </Text>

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

        {isAdmin ? (
          <View style={styles.adminControlsBox}>
            <View style={styles.limitRow}>
              <Text style={styles.limitLabel}>Max uses for new code:</Text>
              <View style={styles.limitChips}>
                {[
                  { label: 'Unlimited', value: null },
                  { label: '5 uses', value: 5 },
                  { label: '1 use', value: 1 },
                ].map((opt) => {
                  const selected = maxUsesPreset === opt.value;
                  return (
                    <SecondaryButton
                      key={opt.label}
                      title={opt.label}
                      variant={selected ? 'default' : 'outline'}
                      onPress={() => setMaxUsesPreset(opt.value)}
                      style={
                        selected
                          ? {
                              ...styles.limitChipBtn,
                              borderColor: theme.colors.accentPrimary,
                              backgroundColor: theme.colors.accentSoft,
                            }
                          : styles.limitChipBtn
                      }
                    />
                  );
                })}
              </View>
            </View>
            <SecondaryButton
              title="Generate New Code"
              icon="refresh-outline"
              variant="outline"
              disabled={isBusy}
              onPress={handleGenerateNewCode}
            />
          </View>
        ) : null}
      </View>

      {/* Active & Past Room Invitations */}
      {roomInvitations.length > 0 ? (
        <View style={styles.invitationsSection}>
          <Text style={styles.sectionTitle}>
            Room Invitations ({roomInvitations.length})
          </Text>
          {roomInvitations.map((inv) => (
            <View key={inv.id} style={styles.inviteItemCard}>
              <View style={styles.inviteItemTop}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inviteItemCode}>{inv.invitationCode}</Text>
                  <Text style={styles.inviteItemMeta}>
                    Uses: {inv.usageCount}
                    {inv.maxUses !== null ? ` / ${inv.maxUses}` : ' (Unlimited)'} •
                    Expires {formatRelativeTime(inv.expiresAt)}
                  </Text>
                </View>
                <StatusBadge label={inv.status} tone={INVITE_TONE[inv.status]} />
              </View>

              <View style={styles.inviteItemActions}>
                <SecondaryButton
                  title="Copy"
                  icon="copy-outline"
                  variant="outline"
                  onPress={() => copyInviteCode(inv.invitationCode, 'Invite code')}
                  style={styles.smallActionBtn}
                />
                {isAdmin && inv.status === 'ACTIVE' ? (
                  <SecondaryButton
                    title="Revoke"
                    icon="close-circle-outline"
                    variant="danger"
                    disabled={isBusy}
                    onPress={() => handleRevoke(inv.id, inv.invitationCode)}
                    style={styles.smallActionBtn}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}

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
            <MockBanner
              tone="warning"
              title="Search Unavailable"
              message={searchError}
              style={styles.banner}
            />
          ) : null}

          {isSearching ? (
            <View style={{ paddingVertical: spacing.lg, alignItems: 'center' }}>
              <ActivityIndicator size="small" color={theme.colors.accentSecondary} />
            </View>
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
      marginBottom: spacing.md,
    },
    shareActions: {
      flexDirection: 'row',
      gap: spacing.sm + 2,
    },
    adminControlsBox: {
      marginTop: spacing.md,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: theme.colors.borderSubtle,
      gap: spacing.sm + 2,
    },
    limitRow: {
      gap: spacing.xs + 2,
    },
    limitLabel: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
    },
    limitChips: {
      flexDirection: 'row',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    limitChipBtn: {
      minHeight: 34,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    invitationsSection: {
      marginBottom: spacing.lg,
    },
    inviteItemCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      marginBottom: spacing.sm + 2,
      gap: spacing.sm,
    },
    inviteItemTop: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    inviteItemCode: {
      color: theme.colors.textPrimary,
      fontSize: 16,
      fontWeight: '800',
      letterSpacing: 1.2,
    },
    inviteItemMeta: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    inviteItemActions: {
      flexDirection: 'row',
      gap: spacing.sm,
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
