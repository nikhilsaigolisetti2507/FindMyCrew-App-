import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, StatusBadge } from '..';
import { useCrew, useToast } from '../../hooks';
import { useTheme } from '../../context/ThemeContext';
import { AppTheme, radius, spacing } from '../../theme';
import { Room, RoomMember } from '../../types';
import { formatRelativeTime } from '../../utils';

interface RoomJoinRequestsCardProps {
  room: Room;
  isAdmin: boolean;
  onUpdated?: () => void;
}

export const RoomJoinRequestsCard: React.FC<RoomJoinRequestsCardProps> = ({
  room,
  isAdmin,
  onUpdated,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { showToast } = useToast();
  const {
    listPendingJoinRequests,
    approveJoinRequest,
    declineJoinRequest,
    updateRoomPrivacy,
    isBusy,
  } = useCrew();

  const [pendingRequests, setPendingRequests] = useState<RoomMember[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(false);
  const [updatingPrivacy, setUpdatingPrivacy] = useState(false);

  const loadPending = useCallback(async () => {
    if (!isAdmin) return;
    setLoadingRequests(true);
    try {
      const list = await listPendingJoinRequests(room.id);
      setPendingRequests(list);
    } catch {
      // Keep quiet on passive refresh; action errors surface explicitly.
    } finally {
      setLoadingRequests(false);
    }
  }, [isAdmin, listPendingJoinRequests, room.id]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  if (!isAdmin) {
    return null;
  }

  const handleToggleApproval = async (nextRequireApproval: boolean) => {
    if (updatingPrivacy) return;
    setUpdatingPrivacy(true);
    try {
      await updateRoomPrivacy(room.id, nextRequireApproval);
      showToast(
        nextRequireApproval ? 'Approval Required' : 'Open Invite Code Enabled',
        nextRequireApproval
          ? 'New members joining by code will wait for host approval.'
          : 'Anyone with an active invite code can join immediately.',
        'info'
      );
      onUpdated?.();
    } catch (err) {
      showToast(
        'Privacy Update Failed',
        err instanceof Error ? err.message : 'Unable to update room privacy.',
        'error'
      );
    } finally {
      setUpdatingPrivacy(false);
    }
  };

  const handleApprove = async (member: RoomMember) => {
    try {
      await approveJoinRequest(room.id, member.userId);
      setPendingRequests((prev) =>
        prev.filter((item) => item.userId !== member.userId)
      );
      showToast(
        'Member Approved',
        `${member.user.fullName} joined "${room.name}".`,
        'success'
      );
      onUpdated?.();
    } catch (err) {
      showToast(
        'Approval Failed',
        err instanceof Error ? err.message : 'Unable to approve request.',
        'error'
      );
    }
  };

  const handleDecline = async (member: RoomMember) => {
    try {
      await declineJoinRequest(room.id, member.userId);
      setPendingRequests((prev) =>
        prev.filter((item) => item.userId !== member.userId)
      );
      showToast(
        'Request Declined',
        `Declined ${member.user.fullName}'s request.`,
        'info'
      );
      onUpdated?.();
    } catch (err) {
      showToast(
        'Decline Failed',
        err instanceof Error ? err.message : 'Unable to decline request.',
        'error'
      );
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.privacyCard}>
        <View style={styles.privacyLeft}>
          <View style={styles.privacyIcon}>
            <Ionicons
              name="lock-closed-outline"
              size={18}
              color={theme.colors.accentSecondary}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.privacyTitle}>Require Host Approval</Text>
            <Text style={styles.privacyDesc}>
              {room.requireApproval
                ? 'Invite-code requests wait here until an admin approves.'
                : 'Off — friends with the invite code join immediately.'}
            </Text>
          </View>
        </View>
        <Switch
          value={Boolean(room.requireApproval)}
          disabled={updatingPrivacy || isBusy}
          onValueChange={handleToggleApproval}
          trackColor={{
            false: theme.colors.borderStrong,
            true: theme.colors.accentPrimary,
          }}
          thumbColor={theme.colors.white}
          accessibilityLabel="Require host approval for new members"
        />
      </View>

      {loadingRequests && pendingRequests.length === 0 ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color={theme.colors.accentSecondary} />
          <Text style={styles.loadingText}>Checking pending join requests...</Text>
        </View>
      ) : null}

      {pendingRequests.length > 0 ? (
        <View style={styles.requestsCard}>
          <View style={styles.requestsHeader}>
            <Text style={styles.requestsTitle}>
              Pending Join Requests ({pendingRequests.length})
            </Text>
            <StatusBadge label="Action needed" tone="warning" />
          </View>
          {pendingRequests.map((req, idx) => (
            <View
              key={req.id || req.userId}
              style={[
                styles.requestRow,
                idx > 0 && styles.requestRowBorder,
              ]}
            >
              <Avatar
                initials={req.user.avatarInitials}
                color={req.user.avatarColor}
                imageUrl={req.user.profileImageUrl}
                size={38}
              />
              <View style={styles.requestInfo}>
                <Text style={styles.requestName} numberOfLines={1}>
                  {req.user.fullName}
                </Text>
                <Text style={styles.requestMeta} numberOfLines={1}>
                  @{req.user.username} • Requested {formatRelativeTime(req.joinedAt)}
                </Text>
              </View>
              <View style={styles.requestActions}>
                <TouchableOpacity
                  onPress={() => handleDecline(req)}
                  disabled={isBusy}
                  style={styles.declineBtn}
                  accessibilityLabel={`Decline ${req.user.fullName}`}
                >
                  <Ionicons name="close" size={16} color={theme.colors.danger} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleApprove(req)}
                  disabled={isBusy}
                  style={styles.approveBtn}
                  accessibilityLabel={`Approve ${req.user.fullName}`}
                >
                  <Ionicons name="checkmark" size={16} color={theme.colors.onPrimary} />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      gap: spacing.sm + 4,
      marginBottom: spacing.lg,
    },
    privacyCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm + 2,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
    },
    privacyLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
    },
    privacyIcon: {
      width: 38,
      height: 38,
      borderRadius: radius.md,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    privacyTitle: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    privacyDesc: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 2,
    },
    loadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.xs,
    },
    loadingText: {
      color: theme.colors.textSecondary,
      fontSize: 12,
    },
    requestsCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.warning,
      padding: spacing.md,
      gap: spacing.sm,
    },
    requestsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    requestsTitle: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    requestRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      paddingTop: spacing.sm,
    },
    requestRowBorder: {
      borderTopWidth: 1,
      borderTopColor: theme.colors.divider,
    },
    requestInfo: {
      flex: 1,
    },
    requestName: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    requestMeta: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      marginTop: 2,
    },
    requestActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
    },
    declineBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.full,
      backgroundColor: theme.colors.dangerSoft,
      borderWidth: 1,
      borderColor: theme.colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
    },
    approveBtn: {
      width: 34,
      height: 34,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
