import React, { useMemo, useState } from 'react';
import {
  RefreshControl,
  StyleSheet,
  Switch,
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
  HomeScreenSkeleton,
  MemberRowsSkeleton,
  MockBanner,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { EMPTY_USER_PROFILE, MainTabParamList, RootStackParamList } from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
  useToast,
} from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { formatAccuracy, formatRelativeTime } from '../../utils';

type HomeNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'HomeTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getFormattedHeaderDate(): string {
  try {
    return new Date().toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return 'Today';
  }
}

export const HomeScreen: React.FC = () => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation = useNavigation<HomeNavProp>();
  const { user } = useAuth();
  const {
    rooms,
    totalFriendsCount,
    currentlySharingCount,
    recentActivity,
    unreadNotificationCount,
    isLoadingRooms,
    isLoadingActivity,
    roomsError,
    refreshRooms,
    refreshNotifications,
    refreshActivity,
  } = useCrew();
  const {
    isSharingEnabled,
    isTogglingSharing,
    startLocationSharing,
    stopLocationSharing,
  } = useLiveSync();
  const { currentLocation } = useCurrentLocation();
  const { showToast } = useToast();

  const [refreshing, setRefreshing] = useState(false);

  const activeUser = user ?? EMPTY_USER_PROFILE;
  const firstName = activeUser.fullName.trim().split(/\s+/)[0] || 'Crew';
  const liveCrewCount = Math.max(
    currentlySharingCount,
    rooms.reduce((sum, r) => Math.max(sum, r.activeMemberCount ?? 0), 0)
  );

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        refreshRooms(),
        refreshNotifications(),
        refreshActivity(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleLiveSharing = async (next: boolean) => {
    if (isTogglingSharing) return;
    if (next) {
      if (rooms.length === 0) {
        showToast(
          'Join or Create a Room',
          'Join or create a private crew room before sharing your live location.',
          'info'
        );
        return;
      }
      await startLocationSharing();
    } else {
      const stopped = await stopLocationSharing();
      if (stopped) {
        showToast(
          'Location Sharing Paused',
          'Your pin is now hidden from all rooms.',
          'info'
        );
      }
    }
  };

  return (
    <ScreenContainer
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={refreshing || (isLoadingRooms && rooms.length > 0)}
          onRefresh={handleRefresh}
          tintColor={theme.colors.accentPrimary}
        />
      }
    >
      {/* Top Greeting Header + Notifications Bell */}
      <View style={styles.header}>
        <View style={styles.headerTextWrap}>
          <Text style={styles.dateLabel}>{getFormattedHeaderDate()}</Text>
          <Text style={styles.greetingTitle}>
            {getTimeGreeting()}, {firstName}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => navigation.navigate('Notifications')}
          style={styles.bellBtn}
          accessibilityRole="button"
          accessibilityLabel="Open notifications"
          testID="home-notifications-btn"
        >
          <Ionicons
            name="notifications-outline"
            size={21}
            color={theme.colors.textPrimary}
          />
          {unreadNotificationCount > 0 ? (
            <View
              testID="home-notifications-dot"
              style={styles.unreadDot}
            />
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Live Sharing Status Strip */}
      <View style={styles.statusStrip}>
        <View style={styles.statusLeft}>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: isSharingEnabled
                  ? theme.colors.success
                  : theme.colors.textMuted,
              },
            ]}
          />
          <View style={styles.statusTextCol}>
            <Text style={styles.statusTitle}>
              {isSharingEnabled
                ? 'Sharing live location'
                : 'Location sharing paused'}
            </Text>
            <Text style={styles.statusSub}>
              {isSharingEnabled
                ? `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} · Accuracy ${
                    currentLocation?.accuracy != null
                      ? formatAccuracy(currentLocation.accuracy)
                      : 'GPS active'
                  }`
                : 'Your pin is hidden from all rooms'}
            </Text>
          </View>
        </View>
        <Switch
          value={isSharingEnabled}
          onValueChange={handleToggleLiveSharing}
          disabled={isTogglingSharing}
          trackColor={{
            false: theme.colors.borderStrong,
            true: theme.colors.accentPrimary,
          }}
          thumbColor={
            isSharingEnabled
              ? theme.colors.onPrimary
              : theme.colors.backgroundCard
          }
          accessibilityLabel="Toggle live location sharing"
          testID="home-sharing-switch"
        />
      </View>

      {/* Crew Online Summary Row + Map Shortcut */}
      <View style={styles.crewSummaryRow}>
        <Text style={styles.crewSummaryText}>
          {liveCrewCount > 0
            ? `${liveCrewCount} crew ${
                liveCrewCount === 1 ? 'member' : 'members'
              } online now`
            : `${totalFriendsCount} crew ${
                totalFriendsCount === 1 ? 'member' : 'members'
              } across your rooms`}
        </Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('MapTab')}
          accessibilityRole="button"
          testID="home-open-map-link"
        >
          <Text style={styles.openMapLink}>Open map</Text>
        </TouchableOpacity>
      </View>

      {/* 2-Column Primary Quick Actions */}
      <View style={styles.quickActionsGrid}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() =>
            navigation.navigate('CreateJoinRoom', { initialTab: 'create' })
          }
          style={styles.quickActionPrimary}
          testID="home-create-room-btn"
          accessibilityRole="button"
        >
          <Ionicons
            name="add"
            size={18}
            color={theme.colors.onPrimary}
          />
          <Text style={styles.quickActionPrimaryText}>Create room</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() =>
            navigation.navigate('CreateJoinRoom', { initialTab: 'join' })
          }
          style={styles.quickActionSecondary}
          testID="home-join-room-btn"
          accessibilityRole="button"
        >
          <Ionicons
            name="qr-code-outline"
            size={16}
            color={theme.colors.onSecondary}
          />
          <Text style={styles.quickActionSecondaryText}>Join room</Text>
        </TouchableOpacity>
      </View>

      {roomsError ? (
        <View style={styles.errorWrap}>
          <MockBanner
            title={getApiErrorBannerTitle(roomsError, 'Room Sync Error')}
            tone="warning"
            message={roomsError.message}
            style={styles.banner}
          />
          {rooms.length === 0 ? (
            <SecondaryButton
              title="Retry"
              icon="refresh-outline"
              variant="outline"
              onPress={handleRefresh}
              testID="home-retry-rooms-btn"
            />
          ) : null}
        </View>
      ) : null}

      {/* Active Crew Rooms */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Active crew rooms</Text>
          <TouchableOpacity
            onPress={() => navigation.navigate('RoomsTab')}
            accessibilityRole="button"
          >
            <Text style={styles.seeAllLink}>See all ({rooms.length})</Text>
          </TouchableOpacity>
        </View>

        {isLoadingRooms && rooms.length === 0 ? (
          <HomeScreenSkeleton />
        ) : rooms.length === 0 ? (
          <EmptyState
            icon="compass-outline"
            title="No crew rooms yet"
            description="Create your first private room or join with an invite code to share live locations and chat."
            actionLabel="Create room"
            onAction={() =>
              navigation.navigate('CreateJoinRoom', { initialTab: 'create' })
            }
          />
        ) : (
          <View style={styles.outlinedList}>
            {rooms.slice(0, 4).map((room, index) => (
              <React.Fragment key={room.id}>
                {index > 0 ? <View style={styles.listDivider} /> : null}
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() =>
                    navigation.navigate('RoomDetails', { roomId: room.id })
                  }
                  style={styles.roomRow}
                >
                  <View style={styles.roomRowLeft}>
                    <Avatar
                      initials={room.name.slice(0, 2).toUpperCase()}
                      color={room.accentColor}
                      size={44}
                    />
                    <View style={styles.roomRowText}>
                      <Text style={styles.roomRowName} numberOfLines={1}>
                        {room.name}
                      </Text>
                      <Text style={styles.roomRowMeta} numberOfLines={1}>
                        {room.activeMemberCount} of {room.memberCount} live ·{' '}
                        {room.latestActivityAt
                          ? `Updated ${formatRelativeTime(room.latestActivityAt)}`
                          : room.requireApproval
                          ? 'Approval required'
                          : 'Private room'}
                      </Text>
                    </View>
                  </View>
                  {room.activeMemberCount > 0 ? (
                    <StatusBadge label="Live" tone="success" />
                  ) : (
                    <Ionicons
                      name="chevron-forward"
                      size={18}
                      color={theme.colors.textSecondary}
                    />
                  )}
                </TouchableOpacity>
              </React.Fragment>
            ))}
          </View>
        )}
      </View>

      {/* Recent Activity Feed */}
      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Recent activity</Text>
          {roomsError ? (
            <SecondaryButton
              title="Retry"
              variant="outline"
              onPress={handleRefresh}
              style={styles.inlineRetryBtn}
            />
          ) : null}
        </View>

        {isLoadingActivity && recentActivity.length === 0 ? (
          <MemberRowsSkeleton count={2} testID="home-activity-skeleton" />
        ) : recentActivity.length === 0 ? (
          <View style={styles.emptyActivityBox}>
            <Text style={styles.emptyActivityText}>
              Room arrivals, meetup pins, and sharing updates appear here as your
              crew checks in.
            </Text>
          </View>
        ) : (
          <View style={styles.activityList}>
            {recentActivity.slice(0, 6).map((evt, index) => (
              <React.Fragment key={evt.id}>
                {index > 0 ? <View style={styles.listDivider} /> : null}
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() =>
                    navigation.navigate('RoomDetails', { roomId: evt.roomId })
                  }
                  style={styles.activityRow}
                >
                  <Avatar
                    initials={evt.actorAvatarInitials ?? 'FM'}
                    color={evt.actorAvatarColor ?? theme.colors.accentPrimary}
                    imageUrl={evt.actorProfileImageUrl}
                    size={36}
                  />
                  <View style={styles.activityTextCol}>
                    <Text style={styles.activityTitle} numberOfLines={2}>
                      {evt.title}
                    </Text>
                    <Text style={styles.activityMeta} numberOfLines={1}>
                      {evt.roomName}
                      {evt.accuracyMeters != null
                        ? ` · ${formatAccuracy(evt.accuracyMeters)}`
                        : ''}
                    </Text>
                  </View>
                  <Text style={styles.activityTime}>
                    {formatRelativeTime(evt.createdAt)}
                  </Text>
                </TouchableOpacity>
              </React.Fragment>
            ))}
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
      paddingBottom: spacing.gutterMd,
    },
    headerTextWrap: {
      flex: 1,
      gap: 2,
    },
    dateLabel: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    greetingTitle: {
      ...theme.typography.h1,
    },
    bellBtn: {
      width: 42,
      height: 42,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    unreadDot: {
      position: 'absolute',
      top: 9,
      right: 10,
      width: 8,
      height: 8,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentOrange,
    },
    statusStrip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.colors.secondarySurface,
      borderRadius: radius.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.gutterMd,
      marginBottom: spacing.gutterMd,
      gap: spacing.sm,
    },
    statusLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    statusDot: {
      width: 10,
      height: 10,
      borderRadius: radius.full,
    },
    statusTextCol: {
      flex: 1,
      gap: 2,
    },
    statusTitle: {
      ...theme.typography.bodyMedium,
    },
    statusSub: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    crewSummaryRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderColor: theme.colors.divider,
      marginBottom: spacing.gutterMd,
    },
    crewSummaryText: {
      ...theme.typography.labelLg,
      color: theme.colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    openMapLink: {
      ...theme.typography.labelLg,
      color: theme.colors.accentPrimary,
    },
    quickActionsGrid: {
      flexDirection: 'row',
      gap: spacing.gutterMd,
      marginBottom: spacing.lg,
    },
    quickActionPrimary: {
      flex: 1,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: theme.colors.accentPrimary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.gutterMd,
    },
    quickActionPrimaryText: {
      ...theme.typography.labelLg,
      color: theme.colors.onPrimary,
    },
    quickActionSecondary: {
      flex: 1,
      minHeight: 46,
      borderRadius: radius.md,
      backgroundColor: theme.colors.secondarySurface,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.gutterMd,
    },
    quickActionSecondaryText: {
      ...theme.typography.labelLg,
      color: theme.colors.onSecondary,
    },
    banner: {
      marginBottom: spacing.xs,
    },
    errorWrap: {
      gap: spacing.xs,
      marginBottom: spacing.md,
    },
    sectionBlock: {
      marginBottom: spacing.lg,
      gap: spacing.gutterMd,
    },
    sectionHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    sectionTitle: {
      ...theme.typography.h3,
    },
    seeAllLink: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
    loadingCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.md,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    loadingText: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    outlinedList: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.md,
    },
    listDivider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    roomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.gutterMd,
      gap: spacing.sm,
    },
    roomRowLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    roomRowText: {
      flex: 1,
      gap: 2,
    },
    roomRowName: {
      ...theme.typography.h3,
    },
    roomRowMeta: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    activityList: {
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: theme.colors.divider,
    },
    activityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingVertical: spacing.gutterMd,
    },
    activityTextCol: {
      flex: 1,
      gap: 2,
    },
    activityTitle: {
      ...theme.typography.bodyMedium,
    },
    activityMeta: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    activityTime: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
      flexShrink: 0,
    },
    emptyActivityBox: {
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    emptyActivityText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      lineHeight: 18,
    },
    inlineRetryBtn: {
      minHeight: 36,
      paddingHorizontal: spacing.gutterMd,
    },
  });
