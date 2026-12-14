import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  AppHeader,
  Avatar,
  EmptyState,
  MockBanner,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { RoomMember, RootStackParamList } from '../../types';
import {
  useAuth,
  useCrew,
  useLiveSync,
  useTheme,
} from '../../hooks';
import { chatApiService, getApiErrorBannerTitle } from '../../services';
import { MOCK_CURRENT_USER } from '../../mock';
import { formatRelativeTime } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'RoomMembers'>;

export const RoomMembersScreen: React.FC<Props> = ({ navigation, route }) => {
  const { roomId } = route.params;
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { user } = useAuth();
  const { getRoomById, getRoomMembers, fetchRoomDetails } = useCrew();
  const { getRoomMemberPresence, isSharingEnabled } = useLiveSync();

  const [fetchedMembers, setFetchedMembers] = useState<RoomMember[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);

  const activeUser = user ?? MOCK_CURRENT_USER;
  const room = getRoomById(roomId);
  const roomRef = useRef(room);
  roomRef.current = room;
  const cachedMembers = getRoomMembers(roomId);
  const presenceMap = getRoomMemberPresence(roomId);

  const loadMembers = useCallback(
    async (refresh = false) => {
      if (refresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setLoadError(null);
      try {
        const [apiMembers] = await Promise.all([
          chatApiService.getRoomMembers(roomId),
          roomRef.current
            ? Promise.resolve()
            : fetchRoomDetails(roomId).catch(() => undefined),
        ]);
        setFetchedMembers(apiMembers);
      } catch (err) {
        setLoadError(
          err instanceof Error ? err : new Error('Unable to load room members.')
        );
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [fetchRoomDetails, roomId]
  );

  useEffect(() => {
    loadMembers(false).catch(() => undefined);
  }, [loadMembers]);

  const members: RoomMember[] = useMemo(() => {
    const base = fetchedMembers ?? cachedMembers;
    return [...base].sort((a, b) => {
      if (a.userId === activeUser.id) return -1;
      if (b.userId === activeUser.id) return 1;
      if (a.role === 'ADMIN' && b.role !== 'ADMIN') return -1;
      if (b.role === 'ADMIN' && a.role !== 'ADMIN') return 1;
      return a.user.fullName.localeCompare(b.user.fullName);
    });
  }, [activeUser.id, cachedMembers, fetchedMembers]);

  const onlineCount = useMemo(
    () =>
      members.filter((m) => {
        if (m.userId === activeUser.id) return true;
        const live = presenceMap[m.userId];
        return Boolean(m.online) || live?.presenceStatus === 'ONLINE';
      }).length,
    [activeUser.id, members, presenceMap]
  );

  const renderMember = ({ item }: { item: RoomMember }) => {
    const isSelf = item.userId === activeUser.id;
    const synced = presenceMap[item.userId];
    const isOnline = isSelf
      ? true
      : Boolean(item.online) || synced?.presenceStatus === 'ONLINE';

    const avatarPresence = isOnline
      ? ('ONLINE' as const)
      : synced?.presenceStatus ?? ('OFFLINE' as const);

    const permittedLastActive = item.lastActiveAt ?? null;
    const lastActiveText = isOnline
      ? isSelf && isSharingEnabled
        ? 'Online • Live location active'
        : 'Online now'
      : permittedLastActive
      ? `Last active ${formatRelativeTime(permittedLastActive)}`
      : 'Offline • Last active hidden by privacy';

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() =>
          navigation.navigate('MemberDetails', { roomId, memberId: item.id })
        }
        style={styles.memberCard}
        testID={`room-member-row-${item.userId}`}
      >
        <Avatar
          initials={item.user.avatarInitials}
          color={item.user.avatarColor}
          imageUrl={item.user.profileImageUrl}
          size={50}
          presenceStatus={avatarPresence}
          ringColor={item.markerColor}
        />

        <View style={styles.memberBody}>
          <View style={styles.nameRow}>
            <Text style={styles.memberName} numberOfLines={1}>
              {item.user.fullName}
            </Text>
            {isSelf ? (
              <StatusBadge label="You" tone="accent" />
            ) : null}
            {item.role === 'ADMIN' ? (
              <StatusBadge
                label="Admin"
                tone="success"
                icon="shield-checkmark"
              />
            ) : null}
          </View>

          <Text style={styles.username} numberOfLines={1}>
            @{item.user.username}
          </Text>

          <View style={styles.statusLine}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: isOnline
                    ? theme.colors.success
                    : theme.colors.textMuted,
                },
              ]}
            />
            <Text
              style={[
                styles.statusText,
                isOnline && styles.statusTextOnline,
              ]}
              numberOfLines={1}
            >
              {lastActiveText}
            </Text>
          </View>
        </View>

        <Ionicons
          name="chevron-forward"
          size={18}
          color={theme.colors.textMuted}
        />
      </TouchableOpacity>
    );
  };

  return (
    <ScreenContainer style={styles.screen} padded={false}>
      <View style={styles.headerWrap}>
        <AppHeader
          title="Room Members"
          subtitle={
            room
              ? `${room.name} • ${members.length} members (${onlineCount} online)`
              : `${members.length} members`
          }
          rightSlot={
            room ? (
              <TouchableOpacity
                onPress={() => navigation.navigate('RoomChat', { roomId: room.id })}
                accessibilityRole="button"
                accessibilityLabel="Open group chat"
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: radius.full,
                  backgroundColor: theme.colors.backgroundCard,
                  borderWidth: 1,
                  borderColor: theme.colors.borderSubtle,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={19}
                  color={theme.colors.accentSecondary}
                />
              </TouchableOpacity>
            ) : undefined
          }
        />

        {loadError ? (
          <View style={styles.errorWrap}>
            <MockBanner
              tone="warning"
              title={getApiErrorBannerTitle(loadError, 'Unable to Refresh Members')}
              message={loadError.message}
            />
            <SecondaryButton
              title="Retry"
              icon="refresh-outline"
              variant="outline"
              onPress={() => loadMembers(true)}
            />
          </View>
        ) : null}
      </View>

      {isLoading && members.length === 0 ? (
        <View style={styles.loadingState}>
          <ActivityIndicator size="small" color={theme.colors.accentSecondary} />
          <Text style={styles.loadingText}>Loading room members...</Text>
        </View>
      ) : (
        <FlatList
          data={members}
          keyExtractor={(item) => item.id}
          renderItem={renderMember}
          contentContainerStyle={
            members.length === 0 ? styles.emptyContent : styles.listContent
          }
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={() => loadMembers(true)}
              tintColor={theme.colors.accentSecondary}
              colors={[theme.colors.accentPrimary]}
            />
          }
          ListHeaderComponent={
            room ? (
              <View style={styles.roomBannerCard}>
                <View
                  style={[
                    styles.roomBannerIcon,
                    {
                      backgroundColor: `${room.accentColor}22`,
                      borderColor: `${room.accentColor}4A`,
                    },
                  ]}
                >
                  <Ionicons
                    name={room.iconName}
                    size={26}
                    color={room.accentColor}
                  />
                </View>
                <View style={styles.roomBannerInfo}>
                  <Text style={styles.roomBannerTitle} numberOfLines={1}>
                    {room.name}
                  </Text>
                  <Text style={styles.roomBannerSub} numberOfLines={2}>
                    {room.description || 'Private FindMyCrew room'}
                  </Text>
                </View>
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyState
              icon="people-outline"
              title="No Active Members"
              description="Active members belonging to this room will appear here."
            />
          }
        />
      )}
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    screen: {
      flex: 1,
    },
    headerWrap: {
      paddingHorizontal: spacing.md + 4,
    },
    errorWrap: {
      marginBottom: spacing.sm + 4,
      gap: spacing.sm,
    },
    loadingState: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    loadingText: {
      ...theme.typography.caption,
    },
    listContent: {
      paddingHorizontal: spacing.md + 4,
      paddingBottom: spacing.xl,
      gap: spacing.sm + 2,
    },
    emptyContent: {
      flexGrow: 1,
      paddingHorizontal: spacing.md + 4,
      paddingBottom: spacing.xl,
    },
    roomBannerCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: theme.colors.backgroundSecondary,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md,
      marginBottom: spacing.xs,
    },
    roomBannerIcon: {
      width: 52,
      height: 52,
      borderRadius: radius.md,
      borderWidth: 1.5,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roomBannerInfo: {
      flex: 1,
    },
    roomBannerTitle: {
      ...theme.typography.h3,
      fontSize: 17,
    },
    roomBannerSub: {
      ...theme.typography.caption,
      marginTop: 2,
    },
    memberCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.md - 2,
    },
    memberBody: {
      flex: 1,
      gap: 2,
    },
    nameRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      flexWrap: 'wrap',
    },
    memberName: {
      ...theme.typography.bodyMedium,
      fontWeight: '700',
      flexShrink: 1,
    },
    username: {
      color: theme.colors.textMuted,
      fontSize: 12,
      fontWeight: '500',
    },
    statusLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      marginTop: 2,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: radius.full,
    },
    statusText: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    statusTextOnline: {
      color: theme.colors.success,
    },
  });
