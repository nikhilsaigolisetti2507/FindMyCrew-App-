import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  CompositeNavigationProp,
  useFocusEffect,
  useNavigation,
} from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar,
  ChatConnectionBanner,
  ChatListSkeleton,
  EmptyState,
  MockBanner,
  ScreenContainer,
  SearchInput,
  SecondaryButton,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import {
  ChatRoomSummary,
  EMPTY_USER_PROFILE,
  MainTabParamList,
  RootStackParamList,
} from '../../types';
import { useAuth, useChat, useCrew, useTheme } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { formatShortTime } from '../../utils';

type ChatNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'ChatTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

function formatChatListTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMsg = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfMsg.getTime()) / (24 * 60 * 60 * 1000)
  );

  if (diffDays === 0) {
    return formatShortTime(iso);
  }
  if (diffDays === 1) {
    return 'Yesterday';
  }
  if (diffDays > 1 && diffDays < 7) {
    return date.toLocaleDateString(undefined, { weekday: 'short' });
  }
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const ChatHomeScreen: React.FC = () => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation = useNavigation<ChatNavProp>();
  const { user } = useAuth();
  const { rooms, refreshRooms } = useCrew();
  const {
    chatRooms,
    isLoadingRooms,
    roomsError,
    roomsErrorDetails,
    connectionNotice,
    wsState,
    wsRetryAttempt,
    wsMaxRetries,
    isNetworkConnected,
    totalUnreadCount,
    refreshChatRooms,
    retryWebSocketConnection,
    enterChatScreen,
    leaveChatScreen,
  } = useChat();

  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [webPullDistance, setWebPullDistance] = useState(0);

  const refreshingLockRef = useRef(false);
  const scrollOffsetRef = useRef(0);
  const webTouchStartYRef = useRef<number | null>(null);

  const activeUser = user ?? EMPTY_USER_PROFILE;

  useFocusEffect(
    useCallback(() => {
      enterChatScreen();
      return () => {
        leaveChatScreen();
      };
    }, [enterChatScreen, leaveChatScreen])
  );

  const effectiveRooms: ChatRoomSummary[] = useMemo(() => {
    if (chatRooms.length > 0) return chatRooms;
    if (!roomsError && isLoadingRooms) return [];
    return rooms.map((room) => ({
      roomId: room.id,
      roomName: room.name,
      description: room.description,
      iconName: room.iconName,
      accentColor: room.accentColor,
      currentUserRole: room.currentUserRole ?? 'MEMBER',
      memberCount: room.memberCount,
      activeMemberCount: room.activeMemberCount,
      onlineMemberCount: room.activeMemberCount,
      lastMessage: null,
      unreadCount: 0,
      lastReadSeq: 0,
      latestActivityAt: room.updatedAt ?? room.createdAt,
    }));
  }, [chatRooms, isLoadingRooms, rooms, roomsError]);

  const filteredRooms = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return effectiveRooms;
    return effectiveRooms.filter((item) => {
      const lastContent = item.lastMessage?.content?.toLowerCase() ?? '';
      const lastSender = item.lastMessage?.senderName?.toLowerCase() ?? '';
      return (
        item.roomName.toLowerCase().includes(q) ||
        lastContent.includes(q) ||
        lastSender.includes(q)
      );
    });
  }, [effectiveRooms, query]);

  const handleRefresh = useCallback(async () => {
    if (refreshingLockRef.current) {
      return;
    }
    refreshingLockRef.current = true;
    setRefreshing(true);
    try {
      const tasks: Promise<unknown>[] = [refreshRooms(), refreshChatRooms()];
      if (isNetworkConnected && wsState !== 'CONNECTED') {
        tasks.push(retryWebSocketConnection());
      }
      await Promise.allSettled(tasks);
    } finally {
      refreshingLockRef.current = false;
      setRefreshing(false);
      setWebPullDistance(0);
    }
  }, [
    isNetworkConnected,
    refreshChatRooms,
    refreshRooms,
    retryWebSocketConnection,
    wsState,
  ]);

  const handleScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollOffsetRef.current = e.nativeEvent.contentOffset.y;
  }, []);

  const webTouchProps =
    Platform.OS === 'web'
      ? {
          onTouchStart: (e: { nativeEvent?: { pageY?: number } }) => {
            if (scrollOffsetRef.current <= 2) {
              webTouchStartYRef.current = e.nativeEvent?.pageY ?? null;
            } else {
              webTouchStartYRef.current = null;
            }
          },
          onTouchMove: (e: { nativeEvent?: { pageY?: number } }) => {
            const startY = webTouchStartYRef.current;
            const currentY = e.nativeEvent?.pageY;
            if (startY == null || currentY == null || refreshingLockRef.current) {
              return;
            }
            const delta = currentY - startY;
            if (delta > 8 && scrollOffsetRef.current <= 2) {
              setWebPullDistance(Math.min(84, delta * 0.55));
            } else {
              setWebPullDistance(0);
            }
          },
          onTouchEnd: () => {
            webTouchStartYRef.current = null;
            if (webPullDistance >= 48 && !refreshingLockRef.current) {
              handleRefresh().catch(() => undefined);
            } else {
              setWebPullDistance(0);
            }
          },
        }
      : {};

  const renderRoomItem = ({ item, index }: { item: ChatRoomSummary; index: number }) => {
    const hasUnread = item.unreadCount > 0;
    const unreadLabel = item.unreadCount > 99 ? '99+' : String(item.unreadCount);
    const lastMsg = item.lastMessage;
    const isOwnLast = lastMsg?.senderId === activeUser.id;
    const isSystemLast = lastMsg?.messageType === 'SYSTEM';

    const previewPrefix = !lastMsg
      ? ''
      : isSystemLast
      ? ''
      : isOwnLast
      ? 'You: '
      : `${lastMsg.senderName.split(' ')[0]}: `;

    const isDeletedLast = Boolean(lastMsg?.deletedForEveryone);
    const formattedMsgBody = !lastMsg
      ? ''
      : isDeletedLast
      ? 'This message was deleted'
      : lastMsg.messageType === 'DESTINATION'
      ? `Destination · ${lastMsg.placeLabel ?? lastMsg.content}`
      : lastMsg.messageType === 'LOCATION_PIN'
      ? `${lastMsg.placeLabel ?? 'Shared a pin'} — ${lastMsg.content}`
      : lastMsg.messageType === 'IMAGE'
      ? `Photo · ${lastMsg.content}`
      : lastMsg.content;

    const previewText = lastMsg
      ? `${previewPrefix}${formattedMsgBody}`
      : 'No messages yet · Tap to start crew chat';

    const timestampText = formatChatListTimestamp(
      lastMsg?.createdAt ?? item.latestActivityAt
    );

    return (
      <>
        {index > 0 ? <View style={styles.rowDivider} /> : null}
        <TouchableOpacity
          activeOpacity={0.84}
          onPress={() => navigation.navigate('RoomChat', { roomId: item.roomId })}
          style={styles.roomRow}
          accessibilityRole="button"
          accessibilityLabel={`Open group chat for ${item.roomName}`}
          testID={`chat-room-item-${item.roomId}`}
        >
          <View style={styles.avatarContainer}>
            <Avatar
              initials={item.roomName.slice(0, 2).toUpperCase()}
              color={item.accentColor}
              size={48}
            />
            {item.onlineMemberCount > 0 ? (
              <View
                style={styles.onlineDot}
                accessibilityLabel={`${item.onlineMemberCount} online`}
              />
            ) : null}
          </View>

          <View style={styles.roomContent}>
            <View style={styles.topLine}>
              <Text style={styles.roomName} numberOfLines={1}>
                {item.roomName}
              </Text>
              <Text
                style={[
                  styles.timestamp,
                  hasUnread && styles.timestampUnread,
                ]}
                numberOfLines={1}
              >
                {timestampText}
              </Text>
            </View>

            <View style={styles.bottomLine}>
              <Text
                style={[
                  styles.previewText,
                  hasUnread && styles.previewTextUnread,
                ]}
                numberOfLines={1}
              >
                {previewText}
              </Text>

              {hasUnread ? (
                <View style={styles.unreadBadge} testID={`chat-unread-${item.roomId}`}>
                  <Text style={styles.unreadBadgeText}>{unreadLabel}</Text>
                </View>
              ) : null}
            </View>

            <Text style={styles.onlineMetaText} numberOfLines={1}>
              {item.onlineMemberCount > 0
                ? `${item.onlineMemberCount} online now`
                : `${item.memberCount} ${
                    item.memberCount === 1 ? 'member' : 'members'
                  }`}
            </Text>
          </View>
        </TouchableOpacity>
      </>
    );
  };

  const errorBannerTitle =
    roomsErrorDetails?.title ??
    getApiErrorBannerTitle(roomsError, 'Unable to Sync Chats');
  const errorBannerMessage =
    roomsErrorDetails?.message ??
    roomsError?.message ??
    'Unable to load crew chats. Tap Retry to try again.';

  return (
    <ScreenContainer style={styles.screenPad} padded={false}>
      <View style={styles.headerBlock}>
        <View style={styles.header}>
          <Text style={styles.title}>Crew Chats</Text>
          <View style={styles.headerRight}>
            {totalUnreadCount > 0 ? (
              <Text style={styles.unreadHeaderCount}>
                {totalUnreadCount} unread
              </Text>
            ) : null}
            <TouchableOpacity
              onPress={() => handleRefresh()}
              disabled={refreshing}
              style={styles.refreshIconBtn}
              accessibilityRole="button"
              accessibilityLabel="Refresh crew chats"
              testID="chat-list-refresh-btn"
            >
              {refreshing ? (
                <ActivityIndicator
                  size="small"
                  color={theme.colors.accentPrimary}
                />
              ) : (
                <Ionicons
                  name="refresh-outline"
                  size={18}
                  color={theme.colors.textPrimary}
                />
              )}
            </TouchableOpacity>
          </View>
        </View>

        <ChatConnectionBanner
          notice={connectionNotice}
          retryAttempt={wsRetryAttempt}
          maxRetries={wsMaxRetries}
          onRetry={retryWebSocketConnection}
        />

        <SearchInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search rooms or messages"
          style={styles.searchBar}
        />

        {roomsError ? (
          <View style={styles.errorBox} testID="chat-rooms-error-box">
            <MockBanner
              tone="warning"
              title={errorBannerTitle}
              message={errorBannerMessage}
            />
            <SecondaryButton
              title={refreshing ? 'Retrying...' : 'Retry'}
              icon="refresh-outline"
              variant="outline"
              onPress={handleRefresh}
              disabled={refreshing}
            />
          </View>
        ) : null}
      </View>

      {Platform.OS === 'web' && (webPullDistance > 0 || refreshing) ? (
        <View style={styles.webPullBanner} testID="chat-web-pull-indicator">
          <ActivityIndicator
            size="small"
            color={theme.colors.accentPrimary}
          />
          <Text style={styles.webPullText}>
            {refreshing
              ? 'Refreshing crew chats...'
              : webPullDistance >= 48
              ? 'Release to refresh'
              : 'Pull down to refresh'}
          </Text>
        </View>
      ) : null}

      {isLoadingRooms && effectiveRooms.length === 0 ? (
        <View style={styles.loadingState} testID="chat-rooms-loading">
          <ChatListSkeleton />
        </View>
      ) : (
        <View style={styles.listWrap} {...webTouchProps}>
          <FlatList
            data={filteredRooms}
            keyExtractor={(item) => item.roomId}
            renderItem={renderRoomItem}
            onScroll={handleScroll}
            scrollEventThrottle={16}
            testID="chat-rooms-list"
            contentContainerStyle={
              filteredRooms.length === 0
                ? styles.emptyListContent
                : styles.listContent
            }
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
                tintColor={theme.colors.accentPrimary}
                colors={[theme.colors.accentPrimary]}
                progressBackgroundColor={theme.colors.backgroundCard}
              />
            }
            ListEmptyComponent={
              roomsError && !query ? undefined : (
                <EmptyState
                  icon="chatbubbles-outline"
                  title={query ? 'No Matching Chats' : 'No Crew Chats Yet'}
                  description={
                    query
                      ? `No rooms or recent messages matched "${query}".`
                      : 'No crew chats available yet. Create a private crew room or enter a friend’s invitation code to start group messaging together.'
                  }
                  actionLabel={query ? 'Clear Search' : 'Create a Room'}
                  onAction={() =>
                    query
                      ? setQuery('')
                      : navigation.navigate('CreateJoinRoom', {
                          initialTab: 'create',
                        })
                  }
                  secondaryActionLabel={query ? undefined : 'Join by Code'}
                  onSecondaryAction={
                    query
                      ? undefined
                      : () =>
                          navigation.navigate('CreateJoinRoom', {
                            initialTab: 'join',
                          })
                  }
                />
              )
            }
          />
        </View>
      )}
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    screenPad: {
      flex: 1,
    },
    headerBlock: {
      paddingHorizontal: spacing.pageMargin,
      paddingTop: spacing.xs,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.gutterMd,
    },
    title: {
      ...theme.typography.h1,
    },
    headerRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    unreadHeaderCount: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
      fontVariant: ['tabular-nums'],
    },
    refreshIconBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    searchBar: {
      marginBottom: spacing.gutterMd,
    },
    errorBox: {
      marginBottom: spacing.gutterMd,
      gap: spacing.sm,
    },
    webPullBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs + 2,
      marginHorizontal: spacing.pageMargin,
      marginBottom: spacing.xs,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    webPullText: {
      ...theme.typography.caption,
      fontWeight: '600',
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
    listWrap: {
      flex: 1,
    },
    listContent: {
      paddingHorizontal: spacing.pageMargin,
      paddingBottom: 112,
    },
    emptyListContent: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.pageMargin,
      paddingBottom: 112,
    },
    rowDivider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    roomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingVertical: spacing.md,
    },
    avatarContainer: {
      position: 'relative',
    },
    onlineDot: {
      position: 'absolute',
      bottom: 0,
      right: 0,
      width: 12,
      height: 12,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentPrimary,
      borderWidth: 2,
      borderColor: theme.colors.backgroundPrimary,
    },
    roomContent: {
      flex: 1,
      gap: 2,
    },
    topLine: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    roomName: {
      ...theme.typography.h3,
      flex: 1,
    },
    timestamp: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    timestampUnread: {
      color: theme.colors.accentPrimary,
      fontWeight: '700',
    },
    bottomLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    previewText: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      flex: 1,
    },
    previewTextUnread: {
      color: theme.colors.textPrimary,
      fontWeight: '600',
    },
    unreadBadge: {
      minWidth: 20,
      height: 20,
      borderRadius: radius.full,
      paddingHorizontal: 6,
      backgroundColor: theme.colors.accentPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unreadBadgeText: {
      ...theme.typography.overline,
      color: theme.colors.onPrimary,
      fontVariant: ['tabular-nums'],
    },
    onlineMetaText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
  });
