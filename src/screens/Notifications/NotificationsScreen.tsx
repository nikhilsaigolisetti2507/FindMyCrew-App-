import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  EmptyState,
  IconButton,
  MockBanner,
  NotificationsSkeleton,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { NotificationItem, RootStackParamList } from '../../types';
import { useCrew, useToast } from '../../hooks';
import { formatRelativeTime } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'Notifications'>;

function getNotificationIcon(item: NotificationItem): {
  name: keyof typeof Ionicons.glyphMap;
  isUrgent?: boolean;
} {
  if (item.eventType === 'LOW_SIGNAL_ALERT') {
    return { name: 'battery-dead-outline', isUrgent: true };
  }
  if (item.eventType === 'CHAT_IMAGE') {
    return { name: 'image-outline' };
  }
  if (item.eventType === 'CHAT_MESSAGE' || item.type === 'CHAT') {
    return { name: 'chatbubble-ellipses-outline' };
  }
  if (item.eventType === 'JOIN_REQUEST' || item.eventType === 'ROOM_INVITATION' || item.type === 'INVITE') {
    return { name: 'person-add-outline' };
  }
  if (item.eventType === 'SHARING_STARTED' || item.eventType === 'SHARING_STOPPED' || item.type === 'PRIVACY') {
    return { name: 'locate-outline' };
  }
  if (item.type === 'ROOM') {
    return { name: 'people-outline' };
  }
  return { name: 'shield-checkmark-outline' };
}

export const NotificationsScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const {
    notifications,
    unreadNotificationCount,
    invitations,
    isLoadingNotifications,
    notificationsError,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
    respondToInvitation,
    approveJoinRequest,
    declineJoinRequest,
    isBusy,
  } = useCrew();
  const { showToast } = useToast();

  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshNotifications();
    } finally {
      setRefreshing(false);
    }
  };

  const handleNotificationPress = async (item: NotificationItem) => {
    await markNotificationRead(item.id);
    if (item.relatedRoomId) {
      if (
        item.type === 'CHAT' ||
        item.eventType === 'CHAT_MESSAGE' ||
        item.eventType === 'CHAT_IMAGE'
      ) {
        navigation.navigate('RoomChat', { roomId: item.relatedRoomId });
      } else {
        navigation.navigate('RoomDetails', { roomId: item.relatedRoomId });
      }
    }
  };

  const resolveInvitationId = (item: NotificationItem): string | null => {
    if (item.relatedInvitationId) return item.relatedInvitationId;
    if (item.id.startsWith('notif-')) return item.id.slice('notif-'.length);
    const matching = invitations.find(
      (inv) => inv.roomId === item.relatedRoomId
    );
    return matching?.id ?? null;
  };

  const handleInvitationAction = async (
    item: NotificationItem,
    accept: boolean
  ) => {
    const invitationId = resolveInvitationId(item);
    if (!invitationId) {
      showToast('Invitation Updated', 'Please view the room or enter the invite code.', 'info');
      return;
    }
    try {
      const room = await respondToInvitation(invitationId, accept);
      await markNotificationRead(item.id);
      if (accept && room) {
        showToast('Joined Room', `You joined "${room.name}".`, 'success');
        navigation.navigate('RoomDetails', { roomId: room.id });
      } else {
        showToast('Invitation Declined', 'Removed from pending invitations.', 'info');
      }
    } catch (err) {
      showToast(
        'Action Failed',
        err instanceof Error ? err.message : 'Unable to process invitation.',
        'error'
      );
    }
  };

  const handleJoinRequestAction = async (
    item: NotificationItem,
    approve: boolean
  ) => {
    if (!item.relatedRoomId || !item.relatedUserId) return;
    try {
      if (approve) {
        await approveJoinRequest(item.relatedRoomId, item.relatedUserId);
        showToast('Member Approved', 'They can now view crew locations and chat.', 'success');
      } else {
        await declineJoinRequest(item.relatedRoomId, item.relatedUserId);
        showToast('Request Declined', 'The join request was declined.', 'info');
      }
      await markNotificationRead(item.id);
    } catch (err) {
      showToast(
        'Action Failed',
        err instanceof Error ? err.message : 'Unable to process join request.',
        'error'
      );
    }
  };

  return (
    <ScreenContainer
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={handleRefresh}
          tintColor={theme.colors.accentPrimary}
        />
      }
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <IconButton
            icon="arrow-back"
            onPress={() => navigation.goBack()}
            accessibilityLabel="Back"
            size={40}
          />
          <Text style={styles.headerTitle}>Notifications</Text>
        </View>
        {unreadNotificationCount > 0 ? (
          <TouchableOpacity
            onPress={markAllNotificationsRead}
            accessibilityRole="button"
            testID="notifications-mark-all-btn"
          >
            <Text style={styles.markAllText}>Mark all read</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {notificationsError ? (
        <View style={{ gap: spacing.xs, marginBottom: spacing.sm }}>
          <MockBanner
            tone="warning"
            title="Unable to Sync Notifications"
            message={notificationsError}
          />
          <SecondaryButton
            title="Retry"
            icon="refresh-outline"
            variant="outline"
            onPress={() => refreshNotifications()}
            testID="notifications-retry-btn"
          />
        </View>
      ) : null}

      {isLoadingNotifications && notifications.length === 0 ? (
        <NotificationsSkeleton />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon="notifications-outline"
          title="All caught up"
          description="Room invitations, join requests, and crew location updates will appear here."
        />
      ) : (
        <View style={styles.listContainer}>
          {notifications.map((item, idx) => {
            const iconMeta = getNotificationIcon(item);
            const showInviteActions =
              (item.eventType === 'ROOM_INVITATION' ||
                (item.type === 'INVITE' && item.eventType !== 'JOIN_REQUEST')) &&
              item.actionStatus !== 'ACCEPTED' &&
              item.actionStatus !== 'DECLINED' &&
              resolveInvitationId(item) !== null;

            const showJoinRequestActions =
              item.eventType === 'JOIN_REQUEST' &&
              Boolean(item.relatedRoomId) &&
              Boolean(item.relatedUserId) &&
              item.actionStatus !== 'APPROVED' &&
              item.actionStatus !== 'DECLINED';

            return (
              <React.Fragment key={item.id}>
                {idx > 0 ? <View style={styles.divider} /> : null}
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => handleNotificationPress(item)}
                  style={[
                    styles.rowItem,
                    !item.isRead && styles.rowUnread,
                  ]}
                >
                  <View style={styles.rowTop}>
                    <View
                      style={[
                        styles.iconCircle,
                        iconMeta.isUrgent && styles.iconCircleUrgent,
                      ]}
                    >
                      <Ionicons
                        name={iconMeta.name}
                        size={18}
                        color={
                          iconMeta.isUrgent
                            ? theme.colors.accentOrange
                            : theme.colors.accentPrimary
                        }
                      />
                    </View>
                    <View style={styles.contentCol}>
                      <View style={styles.titleRow}>
                        <Text style={styles.rowTitle}>{item.title}</Text>
                        <Text style={styles.rowTime}>
                          {formatRelativeTime(item.timestamp)}
                        </Text>
                      </View>
                      <Text style={styles.rowBody}>{item.message}</Text>
                      {item.actionStatus && item.actionStatus !== 'PENDING' ? (
                        <View style={styles.actedBadgeWrap}>
                          <StatusBadge
                            label={item.actionStatus}
                            tone={
                              item.actionStatus === 'ACCEPTED' ||
                              item.actionStatus === 'APPROVED'
                                ? 'success'
                                : 'neutral'
                            }
                          />
                        </View>
                      ) : null}
                    </View>
                  </View>

                  {showInviteActions ? (
                    <View style={styles.actionButtonsRow}>
                      <TouchableOpacity
                        disabled={isBusy}
                        onPress={() => handleInvitationAction(item, true)}
                        style={styles.acceptBtn}
                        testID={`notif-accept-${item.id}`}
                      >
                        <Text style={styles.acceptBtnText}>Accept</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={isBusy}
                        onPress={() => handleInvitationAction(item, false)}
                        style={styles.declineBtn}
                        testID={`notif-decline-${item.id}`}
                      >
                        <Text style={styles.declineBtnText}>Decline</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {showJoinRequestActions ? (
                    <View style={styles.actionButtonsRow}>
                      <TouchableOpacity
                        disabled={isBusy}
                        onPress={() => handleJoinRequestAction(item, true)}
                        style={styles.acceptBtn}
                        testID={`notif-approve-${item.id}`}
                      >
                        <Text style={styles.acceptBtnText}>Approve</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        disabled={isBusy}
                        onPress={() => handleJoinRequestAction(item, false)}
                        style={styles.declineBtn}
                        testID={`notif-decline-join-${item.id}`}
                      >
                        <Text style={styles.declineBtnText}>Decline</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </TouchableOpacity>
              </React.Fragment>
            );
          })}
        </View>
      )}
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.gutterMd,
      marginBottom: spacing.sm,
    },
    headerLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    headerTitle: {
      ...theme.typography.h2,
    },
    markAllText: {
      ...theme.typography.labelLg,
      color: theme.colors.accentPrimary,
    },
    listContainer: {
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: theme.colors.divider,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    rowItem: {
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    rowUnread: {
      backgroundColor: theme.colors.backgroundCard,
    },
    rowTop: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.gutterMd,
    },
    iconCircle: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: theme.colors.secondarySurface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconCircleUrgent: {
      backgroundColor: theme.colors.secondarySoft,
    },
    contentCol: {
      flex: 1,
      gap: 2,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    rowTitle: {
      ...theme.typography.h3,
      flex: 1,
    },
    rowTime: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    rowBody: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    actedBadgeWrap: {
      marginTop: spacing.xs,
    },
    actionButtonsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingLeft: 48,
    },
    acceptBtn: {
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.xs + 3,
      borderRadius: radius.md,
      backgroundColor: theme.colors.accentPrimary,
    },
    acceptBtnText: {
      ...theme.typography.labelMd,
      color: theme.colors.onPrimary,
    },
    declineBtn: {
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.xs + 3,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    declineBtnText: {
      ...theme.typography.labelMd,
      color: theme.colors.textPrimary,
    },
  });
