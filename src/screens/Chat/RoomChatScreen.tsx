import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { CompositeNavigationProp, useFocusEffect } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  AppTextInput,
  Avatar,
  ChatConnectionBanner,
  EmptyState,
  MockBanner,
  PrimaryButton,
  SecondaryButton,
} from '../../components';
import { DEFAULT_MAP_CENTER } from '../../constants';
import { AppTheme, radius, spacing } from '../../theme';
import {
  MainTabParamList,
  RoomChatMessage,
  RootStackParamList,
} from '../../types';
import {
  useAuth,
  useChat,
  useCrew,
  useLiveSync,
  useOptionalLocationContext,
  useTheme,
  useToast,
} from '../../hooks';
import { MOCK_CURRENT_USER } from '../../mock';
import { formatAccuracy, formatShortTime } from '../../utils';

type RoomChatNavProp = CompositeNavigationProp<
  NativeStackScreenProps<RootStackParamList, 'RoomChat'>['navigation'],
  CompositeNavigationProp<
    BottomTabNavigationProp<MainTabParamList>,
    NativeStackNavigationProp<RootStackParamList>
  >
>;

type Props = {
  navigation: RoomChatNavProp;
  route: NativeStackScreenProps<RootStackParamList, 'RoomChat'>['route'];
};

type ChatTimelineItem =
  | {
      kind: 'date';
      key: string;
      label: string;
    }
  | {
      kind: 'message';
      key: string;
      message: RoomChatMessage;
      showSenderHeader: boolean;
      showAvatar: boolean;
    };

function getDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDateSeparatorLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Messages';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfMsg = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffDays = Math.round(
    (startOfToday.getTime() - startOfMsg.getTime()) / (24 * 60 * 60 * 1000)
  );

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

export const RoomChatScreen: React.FC<Props> = ({ navigation, route }) => {
  const { roomId } = route.params;
  const { theme, isDark } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { user } = useAuth();
  const { getRoomById, getRoomMembers, fetchRoomDetails } = useCrew();
  const { getRoomMemberPresence } = useLiveSync();
  const locationCtx = useOptionalLocationContext();
  const { showToast } = useToast();
  const {
    chatRooms,
    messagesByRoomId,
    paginationByRoomId,
    isLoadingMessagesByRoomId,
    isLoadingMoreByRoomId,
    messagesErrorByRoomId,
    connectionNotice,
    wsState,
    wsRetryAttempt,
    wsMaxRetries,
    isNetworkConnected,
    loadRoomMessages,
    loadOlderMessages,
    sendRoomMessage,
    retryFailedMessage,
    retryWebSocketConnection,
    markRoomRead,
    setActiveChatRoomId,
    enterChatScreen,
    leaveChatScreen,
  } = useChat();

  const [draftText, setDraftText] = useState('');
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [topRefreshing, setTopRefreshing] = useState(false);
  const [webPullDistance, setWebPullDistance] = useState(0);

  // Attachment modals
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoCaption, setPhotoCaption] = useState('');
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinNote, setPinNote] = useState('');

  const flatListRef = useRef<FlatList<ChatTimelineItem>>(null);
  const isNearBottomRef = useRef(true);
  const previousMsgCountRef = useRef(0);
  const initialScrollDoneRef = useRef(false);
  const topRefreshLockRef = useRef(false);
  const fetchedDetailsForRoomRef = useRef<string | null>(null);
  const scrollOffsetRef = useRef(0);
  const contentHeightRef = useRef(0);
  const prePrependHeightRef = useRef<number | null>(null);
  const isPrependingRef = useRef(false);
  const webTouchStartYRef = useRef<number | null>(null);

  const activeUser = user ?? MOCK_CURRENT_USER;
  const room = getRoomById(roomId);
  const chatSummary = useMemo(
    () => chatRooms.find((c) => c.roomId === roomId) ?? null,
    [chatRooms, roomId]
  );
  const members = getRoomMembers(roomId);
  const presenceMap = getRoomMemberPresence(roomId);

  const messages = useMemo(
    () => messagesByRoomId[roomId] ?? [],
    [messagesByRoomId, roomId]
  );
  const pagination = paginationByRoomId[roomId] ?? {
    hasMore: false,
    nextCursorSeq: null,
  };
  const isLoading = Boolean(isLoadingMessagesByRoomId[roomId]);
  const isLoadingMore = Boolean(isLoadingMoreByRoomId[roomId]);
  const loadError = messagesErrorByRoomId[roomId] ?? null;

  const roomName = room?.name ?? chatSummary?.roomName ?? 'Crew Chat';
  const roomAccent =
    room?.accentColor ?? chatSummary?.accentColor ?? theme.colors.accentPrimary;

  const memberCount = Math.max(
    members.length,
    room?.memberCount ?? 0,
    chatSummary?.memberCount ?? 0
  );

  const liveOnlineCount = useMemo(() => {
    if (members.length > 0) {
      return members.filter((m) => {
        if (m.userId === activeUser.id) return true;
        const synced = presenceMap[m.userId];
        return Boolean(m.online) || synced?.presenceStatus === 'ONLINE';
      }).length;
    }
    return chatSummary?.onlineMemberCount ?? 0;
  }, [activeUser.id, chatSummary?.onlineMemberCount, members, presenceMap]);

  useFocusEffect(
    useCallback(() => {
      enterChatScreen();
      return () => {
        leaveChatScreen();
      };
    }, [enterChatScreen, leaveChatScreen])
  );

  useEffect(() => {
    initialScrollDoneRef.current = false;
    previousMsgCountRef.current = 0;
    setActiveChatRoomId(roomId);
    loadRoomMessages(roomId).catch(() => undefined);

    return () => {
      setActiveChatRoomId(null);
    };
  }, [loadRoomMessages, roomId, setActiveChatRoomId]);

  useEffect(() => {
    if (fetchedDetailsForRoomRef.current === roomId) return;
    if (!room || members.length === 0) {
      fetchedDetailsForRoomRef.current = roomId;
      fetchRoomDetails(roomId).catch(() => undefined);
    }
  }, [fetchRoomDetails, members.length, room, roomId]);

  useEffect(() => {
    if (messages.length === 0) return;
    const lastConfirmed = [...messages]
      .reverse()
      .find((m) => m.messageSeq > 0);
    if (!lastConfirmed) return;
    if ((chatSummary?.unreadCount ?? 0) > 0) {
      markRoomRead(roomId, lastConfirmed.messageSeq).catch(() => undefined);
    }
  }, [chatSummary?.unreadCount, markRoomRead, messages, roomId]);

  const timelineItems: ChatTimelineItem[] = useMemo(() => {
    const rows: ChatTimelineItem[] = [];
    let lastDateKey: string | null = null;
    let lastSenderId: string | null = null;

    messages.forEach((msg, index) => {
      const dateKey = getDateKey(msg.createdAt);
      if (dateKey !== lastDateKey) {
        rows.push({
          kind: 'date',
          key: `date-${dateKey}-${index}`,
          label: formatDateSeparatorLabel(msg.createdAt),
        });
        lastDateKey = dateKey;
        lastSenderId = null;
      }

      const isSystem = msg.messageType === 'SYSTEM';
      const isOwn = msg.senderId === activeUser.id;
      const isFirstInRun = !isSystem && msg.senderId !== lastSenderId;

      rows.push({
        kind: 'message',
        key: msg.id,
        message: msg,
        showSenderHeader: !isOwn && isFirstInRun,
        showAvatar: !isOwn && isFirstInRun,
      });

      lastSenderId = isSystem ? null : msg.senderId;
    });

    return rows;
  }, [activeUser.id, messages]);

  const scrollToLatest = useCallback((animated = true) => {
    setTimeout(() => {
      try {
        flatListRef.current?.scrollToEnd({ animated });
      } catch {
        // Guard non-measured layout in tests
      }
    }, 50);
  }, []);

  useEffect(() => {
    const prevCount = previousMsgCountRef.current;
    const curCount = messages.length;
    previousMsgCountRef.current = curCount;

    if (curCount === 0) return;

    if (!initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      scrollToLatest(false);
      return;
    }

    if (curCount > prevCount && !isPrependingRef.current) {
      const latest = messages[messages.length - 1];
      const addedAtTail =
        latest?.senderId === activeUser.id || isNearBottomRef.current;
      if (addedAtTail) {
        scrollToLatest(true);
      } else {
        setShowScrollToBottom(true);
      }
    }
  }, [activeUser.id, messages, scrollToLatest]);

  const handleLoadOlder = useCallback(async () => {
    if (isLoadingMore || !pagination.hasMore || topRefreshLockRef.current) {
      return;
    }
    topRefreshLockRef.current = true;
    isPrependingRef.current = true;
    prePrependHeightRef.current = contentHeightRef.current;
    try {
      await loadOlderMessages(roomId);
    } finally {
      setTimeout(() => {
        isPrependingRef.current = false;
        prePrependHeightRef.current = null;
        topRefreshLockRef.current = false;
      }, 300);
    }
  }, [isLoadingMore, loadOlderMessages, pagination.hasMore, roomId]);

  const handleTopRefresh = useCallback(async () => {
    if (topRefreshLockRef.current || isLoadingMore) {
      return;
    }
    topRefreshLockRef.current = true;
    setTopRefreshing(true);
    try {
      if (pagination.hasMore) {
        isPrependingRef.current = true;
        prePrependHeightRef.current = contentHeightRef.current;
        await loadOlderMessages(roomId);
      } else {
        const tasks: Promise<unknown>[] = [
          loadRoomMessages(roomId, { silent: true }),
        ];
        if (isNetworkConnected && wsState !== 'CONNECTED') {
          tasks.push(retryWebSocketConnection());
        }
        await Promise.allSettled(tasks);
      }
    } finally {
      setTopRefreshing(false);
      setWebPullDistance(0);
      setTimeout(() => {
        isPrependingRef.current = false;
        prePrependHeightRef.current = null;
        topRefreshLockRef.current = false;
      }, 300);
    }
  }, [
    isLoadingMore,
    isNetworkConnected,
    loadOlderMessages,
    loadRoomMessages,
    pagination.hasMore,
    retryWebSocketConnection,
    roomId,
    wsState,
  ]);

  const handleRetryLoad = useCallback(async () => {
    if (topRefreshLockRef.current) return;
    topRefreshLockRef.current = true;
    try {
      const tasks: Promise<unknown>[] = [loadRoomMessages(roomId)];
      if (isNetworkConnected && wsState !== 'CONNECTED') {
        tasks.push(retryWebSocketConnection());
      }
      await Promise.allSettled(tasks);
    } finally {
      topRefreshLockRef.current = false;
    }
  }, [
    isNetworkConnected,
    loadRoomMessages,
    retryWebSocketConnection,
    roomId,
    wsState,
  ]);

  const handleContentSizeChange = useCallback((_w: number, nextHeight: number) => {
    const prevPrepend = prePrependHeightRef.current;
    contentHeightRef.current = nextHeight;

    if (
      Platform.OS === 'web' &&
      isPrependingRef.current &&
      prevPrepend != null &&
      nextHeight > prevPrepend
    ) {
      const deltaY = nextHeight - prevPrepend;
      prePrependHeightRef.current = nextHeight;
      try {
        flatListRef.current?.scrollToOffset({
          offset: Math.max(0, scrollOffsetRef.current + deltaY),
          animated: false,
        });
      } catch {
        // Ignore in test environment
      }
    }
  }, []);

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      scrollOffsetRef.current = contentOffset.y;
      const distanceFromBottom =
        contentSize.height - (contentOffset.y + layoutMeasurement.height);
      const nearBottom = distanceFromBottom <= 90;
      isNearBottomRef.current = nearBottom;
      if (nearBottom && showScrollToBottom) {
        setShowScrollToBottom(false);
      }

      if (
        contentOffset.y <= 36 &&
        pagination.hasMore &&
        !isLoadingMore &&
        messages.length > 0 &&
        !topRefreshLockRef.current
      ) {
        handleLoadOlder().catch(() => undefined);
      }
    },
    [
      handleLoadOlder,
      isLoadingMore,
      messages.length,
      pagination.hasMore,
      showScrollToBottom,
    ]
  );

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
            if (
              startY == null ||
              currentY == null ||
              topRefreshLockRef.current ||
              isLoadingMore
            ) {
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
            if (
              webPullDistance >= 48 &&
              !topRefreshLockRef.current &&
              !isLoadingMore
            ) {
              handleTopRefresh().catch(() => undefined);
            } else {
              setWebPullDistance(0);
            }
          },
        }
      : {};

  const handleSend = useCallback(() => {
    const text = draftText.trim();
    if (!text) return;
    setDraftText('');
    isNearBottomRef.current = true;
    sendRoomMessage(roomId, text)
      .then(() => {
        scrollToLatest(true);
      })
      .catch(() => undefined);
  }, [draftText, roomId, scrollToLatest, sendRoomMessage]);

  const handleSendPhoto = () => {
    const cleanUrl = photoUrl.trim();
    if (!cleanUrl || (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://'))) {
      showToast(
        'Valid Image URL Required',
        'Enter an https:// or http:// image link to attach a photo.',
        'warning'
      );
      return;
    }
    setPhotoModalOpen(false);
    isNearBottomRef.current = true;
    sendRoomMessage(roomId, photoCaption.trim() || 'Shared a photo', {
      messageType: 'IMAGE',
      mediaUrl: cleanUrl,
    })
      .then(() => {
        setPhotoUrl('');
        setPhotoCaption('');
        scrollToLatest(true);
      })
      .catch(() => undefined);
  };

  const handleSendPin = () => {
    const devLoc = locationCtx?.currentLocation;
    const lat = devLoc?.latitude ?? DEFAULT_MAP_CENTER.latitude;
    const lng = devLoc?.longitude ?? DEFAULT_MAP_CENTER.longitude;
    const acc = devLoc?.accuracy ?? 8;
    const resolvedLabel = pinLabel.trim() || 'Meetup Trailhead';
    const note = pinNote.trim() || `Dropped pin at ${resolvedLabel}`;

    setPinModalOpen(false);
    isNearBottomRef.current = true;
    sendRoomMessage(roomId, note, {
      messageType: 'LOCATION_PIN',
      latitude: lat,
      longitude: lng,
      locationAccuracy: acc,
      placeLabel: resolvedLabel,
    })
      .then(() => {
        setPinLabel('');
        setPinNote('');
        scrollToLatest(true);
      })
      .catch(() => undefined);
  };

  const openMembersScreen = useCallback(() => {
    navigation.navigate('RoomMembers', { roomId });
  }, [navigation, roomId]);

  const openRoomMap = useCallback(
    (msg?: RoomChatMessage) => {
      navigation.navigate('MainTabs', {
        screen: 'MapTab',
        params: {
          roomId,
          ...(msg?.latitude != null && msg?.longitude != null
            ? {
                targetLatitude: msg.latitude,
                targetLongitude: msg.longitude,
                targetLabel: msg.placeLabel ?? msg.content,
              }
            : {}),
        },
      });
    },
    [navigation, roomId]
  );

  const renderDeliveryStatus = (msg: RoomChatMessage) => {
    switch (msg.deliveryStatus) {
      case 'SENDING':
        return (
          <Ionicons
            name="time-outline"
            size={13}
            color={theme.colors.chatOutgoingMeta}
            accessibilityLabel="Sending"
          />
        );
      case 'SENT':
        return (
          <Ionicons
            name="checkmark"
            size={14}
            color={theme.colors.chatOutgoingMeta}
            accessibilityLabel="Sent"
          />
        );
      case 'DELIVERED':
        return (
          <Ionicons
            name="checkmark-done"
            size={14}
            color={theme.colors.chatOutgoingMeta}
            accessibilityLabel="Delivered"
          />
        );
      case 'READ':
        return (
          <Ionicons
            name="checkmark-done"
            size={14}
            color={theme.colors.chatReadTick}
            accessibilityLabel="Read"
          />
        );
      case 'FAILED':
        return (
          <Ionicons
            name="alert-circle-outline"
            size={14}
            color={theme.colors.danger}
            accessibilityLabel="Failed to send"
          />
        );
      default:
        return null;
    }
  };

  const renderRichContent = (msg: RoomChatMessage, isOwn: boolean) => {
    if (msg.messageType === 'IMAGE' && msg.mediaUrl) {
      return (
        <View style={styles.mediaContentWrap}>
          <Image
            source={{ uri: msg.mediaUrl }}
            style={styles.attachmentImage}
            resizeMode="cover"
          />
          {msg.content ? (
            <Text style={isOwn ? styles.outgoingText : styles.incomingText}>
              {msg.content}
            </Text>
          ) : null}
        </View>
      );
    }

    if (msg.messageType === 'LOCATION_PIN') {
      return (
        <View style={styles.pinContentWrap}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => openRoomMap(msg)}
            style={styles.pinCard}
            accessibilityRole="button"
            accessibilityLabel={`View pin ${msg.placeLabel ?? 'Shared location'} on map`}
          >
            <Ionicons
              name="location-sharp"
              size={22}
              color={theme.colors.accentPrimary}
            />
            <View style={{ flex: 1 }}>
              <Text style={styles.pinCardTitle} numberOfLines={1}>
                {msg.placeLabel || 'Meetup Pin'}
              </Text>
              <Text style={styles.pinCardSub} numberOfLines={1}>
                Live pin ·{' '}
                {msg.locationAccuracy != null
                  ? formatAccuracy(msg.locationAccuracy)
                  : 'GPS'}{' '}
                · Tap to view
              </Text>
            </View>
          </TouchableOpacity>
          {msg.content && msg.content !== msg.placeLabel ? (
            <Text style={isOwn ? styles.outgoingText : styles.incomingText}>
              {msg.content}
            </Text>
          ) : null}
        </View>
      );
    }

    return (
      <Text style={isOwn ? styles.outgoingText : styles.incomingText}>
        {msg.content}
      </Text>
    );
  };

  const renderTimelineItem = ({ item }: { item: ChatTimelineItem }) => {
    if (item.kind === 'date') {
      return (
        <View style={styles.dateRow}>
          <View style={styles.datePill}>
            <Text style={styles.datePillText}>{item.label}</Text>
          </View>
        </View>
      );
    }

    const { message: msg, showSenderHeader, showAvatar } = item;

    if (msg.messageType === 'SYSTEM') {
      return (
        <View style={styles.systemRow}>
          <View style={styles.systemPill}>
            <Text style={styles.systemText}>{msg.content}</Text>
          </View>
        </View>
      );
    }

    const isOwn = msg.senderId === activeUser.id;
    const isFailed = msg.deliveryStatus === 'FAILED';

    if (isOwn) {
      return (
        <View style={styles.outgoingRow} testID={`chat-msg-${msg.id}`}>
          <TouchableOpacity
            activeOpacity={isFailed ? 0.75 : 1}
            disabled={!isFailed}
            onPress={() =>
              retryFailedMessage(roomId, msg.clientMessageId || msg.id)
            }
            style={[styles.bubble, styles.outgoingBubble, isFailed && styles.failedBubble]}
          >
            {renderRichContent(msg, true)}
            <View style={styles.metaRow}>
              <Text style={styles.outgoingTime}>
                {formatShortTime(msg.createdAt)}
              </Text>
              {renderDeliveryStatus(msg)}
            </View>
            {isFailed ? (
              <Text style={styles.retryHint}>Failed to send • Tap to retry</Text>
            ) : null}
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View
        style={[
          styles.incomingRow,
          !showAvatar && styles.incomingRowGrouped,
        ]}
        testID={`chat-msg-${msg.id}`}
      >
        <View style={styles.avatarSlot}>
          {showAvatar ? (
            <Avatar
              initials={msg.senderAvatarInitials}
              color={msg.senderAvatarColor || theme.colors.accentPrimary}
              imageUrl={msg.senderProfileImageUrl}
              size={28}
            />
          ) : null}
        </View>

        <View style={[styles.bubble, styles.incomingBubble]}>
          {showSenderHeader ? (
            <Text style={styles.senderName} numberOfLines={1}>
              {msg.senderName}
            </Text>
          ) : null}
          {renderRichContent(msg, false)}
          <View style={styles.metaRow}>
            <Text style={styles.incomingTime}>
              {formatShortTime(msg.createdAt)}
            </Text>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom', 'left', 'right']}
      style={styles.safeRoot}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 12}
      >
        {/* Stitch Top Fixed Conversation Header */}
        <View style={styles.toolbar}>
          <TouchableOpacity
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.navigate('MainTabs', { screen: 'ChatTab' });
              }
            }}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Back to chats"
          >
            <Ionicons
              name="arrow-back"
              size={20}
              color={theme.colors.textPrimary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={openMembersScreen}
            style={styles.roomInfoTouch}
            accessibilityRole="button"
            accessibilityLabel={`View members of ${roomName}`}
            testID="chat-toolbar-room-info"
          >
            <Avatar
              initials={roomName.slice(0, 2).toUpperCase()}
              color={roomAccent}
              size={40}
            />
            <View style={styles.roomTitleWrap}>
              <Text style={styles.roomTitle} numberOfLines={1}>
                {roomName}
              </Text>
              <Text style={styles.roomSubtitle} numberOfLines={1}>
                {memberCount > 0
                  ? `${liveOnlineCount} of ${memberCount} online · Tap for members`
                  : 'Tap for members'}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => openRoomMap()}
            style={styles.toolbarMapBtn}
            accessibilityRole="button"
            accessibilityLabel="View room on map"
            testID="chat-open-map-btn"
          >
            <Ionicons
              name="map-outline"
              size={18}
              color={theme.colors.onSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={openMembersScreen}
            style={styles.toolbarInfoBtn}
            accessibilityRole="button"
            accessibilityLabel="Room member information"
            testID="chat-members-info-btn"
          >
            <Ionicons
              name="people-outline"
              size={18}
              color={theme.colors.textPrimary}
            />
          </TouchableOpacity>
        </View>

        <ChatConnectionBanner
          notice={connectionNotice}
          retryAttempt={wsRetryAttempt}
          maxRetries={wsMaxRetries}
          onRetry={retryWebSocketConnection}
          compact
        />

        {loadError && messages.length > 0 ? (
          <View style={styles.errorBannerWrap} testID="chat-room-error-banner">
            <MockBanner
              tone="warning"
              title="Chat Sync Notice"
              message={loadError}
            />
            <SecondaryButton
              title="Retry"
              icon="refresh-outline"
              variant="outline"
              onPress={handleRetryLoad}
            />
          </View>
        ) : null}

        {/* Messages Thread */}
        <View style={styles.chatCanvas} {...webTouchProps}>
          {Platform.OS === 'web' && (webPullDistance > 0 || topRefreshing) ? (
            <View style={styles.webPullBanner} testID="chat-room-web-pull">
              <ActivityIndicator
                size="small"
                color={theme.colors.accentPrimary}
              />
              <Text style={styles.webPullText}>
                {topRefreshing
                  ? pagination.hasMore
                    ? 'Loading earlier messages...'
                    : 'Refreshing conversation...'
                  : webPullDistance >= 48
                  ? pagination.hasMore
                    ? 'Release to load older messages'
                    : 'Release to refresh chat'
                  : 'Pull down to refresh'}
              </Text>
            </View>
          ) : null}

          {isLoading && messages.length === 0 ? (
            <View style={styles.loadingState} testID="chat-room-loading">
              <ActivityIndicator
                size="small"
                color={theme.colors.accentPrimary}
              />
              <Text style={styles.loadingText}>Loading group messages...</Text>
            </View>
          ) : loadError && messages.length === 0 ? (
            <View style={styles.emptyListContent} testID="chat-room-error-empty">
              <View style={styles.emptyWrap}>
                <EmptyState
                  icon="alert-circle-outline"
                  title="Unable to Open Chat"
                  description={loadError}
                />
                <PrimaryButton
                  title="Retry"
                  icon="refresh-outline"
                  onPress={handleRetryLoad}
                  style={styles.retryPrimaryBtn}
                  testID="chat-room-retry-btn"
                />
              </View>
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              data={timelineItems}
              keyExtractor={(item) => item.key}
              renderItem={renderTimelineItem}
              onScroll={handleScroll}
              onContentSizeChange={handleContentSizeChange}
              scrollEventThrottle={120}
              testID="chat-messages-list"
              keyboardShouldPersistTaps="handled"
              maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
              refreshControl={
                <RefreshControl
                  refreshing={topRefreshing || isLoadingMore}
                  onRefresh={handleTopRefresh}
                  tintColor={theme.colors.accentPrimary}
                  colors={[theme.colors.accentPrimary]}
                  progressBackgroundColor={theme.colors.backgroundCard}
                />
              }
              contentContainerStyle={
                timelineItems.length === 0
                  ? styles.emptyListContent
                  : styles.messagesContent
              }
              ListHeaderComponent={
                pagination.hasMore ? (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    disabled={isLoadingMore || topRefreshing}
                    onPress={() => handleLoadOlder()}
                    style={styles.loadOlderBtn}
                    testID="chat-load-older-btn"
                  >
                    {isLoadingMore ? (
                      <ActivityIndicator
                        size="small"
                        color={theme.colors.accentPrimary}
                      />
                    ) : (
                      <Ionicons
                        name="arrow-up-circle-outline"
                        size={16}
                        color={theme.colors.accentPrimary}
                      />
                    )}
                    <Text style={styles.loadOlderText}>
                      {isLoadingMore
                        ? 'Loading earlier messages...'
                        : 'Load older messages'}
                    </Text>
                  </TouchableOpacity>
                ) : undefined
              }
              ListEmptyComponent={
                <View style={styles.emptyWrap}>
                  <EmptyState
                    icon="chatbubble-ellipses-outline"
                    title="Start the Crew Conversation"
                    description={`Messages in "${roomName}" are shared only with verified room members.`}
                  />
                </View>
              }
            />
          )}

          {showScrollToBottom ? (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setShowScrollToBottom(false);
                scrollToLatest(true);
              }}
              style={[styles.scrollBottomBtn, theme.shadows.floating]}
              accessibilityLabel="Scroll to latest message"
            >
              <Ionicons
                name="chevron-down"
                size={20}
                color={theme.colors.accentPrimary}
              />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Bottom Composer Bar with Photo & Location Pin */}
        <View style={styles.composerContainer}>
          <TouchableOpacity
            onPress={() => setPhotoModalOpen(true)}
            style={styles.attachBtn}
            accessibilityRole="button"
            accessibilityLabel="Attach photo"
            testID="chat-attach-photo-btn"
          >
            <Ionicons
              name="camera-outline"
              size={21}
              color={theme.colors.textSecondary}
            />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              setPinLabel('');
              setPinNote('');
              setPinModalOpen(true);
            }}
            style={styles.attachBtn}
            accessibilityRole="button"
            accessibilityLabel="Share live location"
            testID="chat-share-pin-btn"
          >
            <Ionicons
              name="location-outline"
              size={21}
              color={theme.colors.accentPrimary}
            />
          </TouchableOpacity>

          <View style={styles.inputShell}>
            <TextInput
              value={draftText}
              onChangeText={setDraftText}
              placeholder={`Message ${roomName}`}
              placeholderTextColor={theme.colors.textSecondary}
              multiline
              maxLength={2000}
              style={styles.composerInput}
              testID="chat-message-input"
              accessibilityLabel="Message input field"
            />
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={draftText.trim().length === 0}
            onPress={handleSend}
            style={[
              styles.sendBtn,
              draftText.trim().length === 0 && styles.sendBtnDisabled,
            ]}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            testID="chat-send-btn"
          >
            <Ionicons
              name="send"
              size={18}
              color={
                draftText.trim().length > 0
                  ? theme.colors.onPrimary
                  : theme.colors.textSecondary
              }
            />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* Photo Attachment Modal */}
      <Modal
        transparent
        visible={photoModalOpen}
        animationType="fade"
        onRequestClose={() => setPhotoModalOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setPhotoModalOpen(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Attach photo</Text>
                <AppTextInput
                  label="Photo URL"
                  placeholder="https://..."
                  value={photoUrl}
                  onChangeText={setPhotoUrl}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                <AppTextInput
                  label="Caption (optional)"
                  placeholder="Reached the overlook"
                  value={photoCaption}
                  onChangeText={setPhotoCaption}
                />
                <View style={styles.modalActions}>
                  <SecondaryButton
                    title="Cancel"
                    variant="outline"
                    onPress={() => setPhotoModalOpen(false)}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Send photo"
                    onPress={handleSendPhoto}
                    style={{ flex: 1 }}
                    testID="chat-confirm-photo-btn"
                  />
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Drop Live Location Pin Modal */}
      <Modal
        transparent
        visible={pinModalOpen}
        animationType="fade"
        onRequestClose={() => setPinModalOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setPinModalOpen(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Share meetup pin</Text>
                <Text style={styles.modalSub}>
                  Drops your current GPS pin ({
                    locationCtx?.currentLocation?.accuracy != null
                      ? formatAccuracy(locationCtx.currentLocation.accuracy)
                      : 'GPS ready'
                  }) directly into this room thread.
                </Text>
                <AppTextInput
                  label="Place label"
                  placeholder="e.g., Emerald Bay Trailhead"
                  value={pinLabel}
                  onChangeText={setPinLabel}
                />
                <AppTextInput
                  label="Note (optional)"
                  placeholder="Plenty of parking on the north side."
                  value={pinNote}
                  onChangeText={setPinNote}
                />
                <View style={styles.modalActions}>
                  <SecondaryButton
                    title="Cancel"
                    variant="outline"
                    onPress={() => setPinModalOpen(false)}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title="Share pin"
                    onPress={handleSendPin}
                    style={{ flex: 1 }}
                    testID="chat-confirm-pin-btn"
                  />
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </SafeAreaView>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    safeRoot: {
      flex: 1,
      backgroundColor: theme.colors.backgroundPrimary,
    },
    flex: {
      flex: 1,
    },
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.sm + 2,
      backgroundColor: theme.colors.backgroundSecondary,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.borderSubtle,
    },
    backBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    roomInfoTouch: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
    },
    roomTitleWrap: {
      flex: 1,
    },
    roomTitle: {
      ...theme.typography.h3,
    },
    roomSubtitle: {
      ...theme.typography.caption,
      color: theme.colors.accentPrimary,
      fontVariant: ['tabular-nums'],
    },
    toolbarMapBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: theme.colors.secondarySurface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    toolbarInfoBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    errorBannerWrap: {
      paddingHorizontal: spacing.md,
      paddingTop: spacing.sm,
      gap: spacing.xs + 2,
    },
    chatCanvas: {
      flex: 1,
      backgroundColor: theme.colors.backgroundPrimary,
      position: 'relative',
    },
    webPullBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs + 2,
      marginHorizontal: spacing.md,
      marginTop: spacing.xs,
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
    messagesContent: {
      paddingHorizontal: spacing.pageMargin,
      paddingVertical: spacing.md,
    },
    emptyListContent: {
      flexGrow: 1,
      justifyContent: 'center',
      padding: spacing.lg,
    },
    emptyWrap: {
      width: '100%',
      maxWidth: 420,
      alignSelf: 'center',
      gap: spacing.md,
    },
    retryPrimaryBtn: {
      alignSelf: 'center',
      minWidth: 160,
    },
    loadOlderBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      alignSelf: 'center',
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: 14,
      paddingVertical: 7,
      marginBottom: spacing.md,
    },
    loadOlderText: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
    dateRow: {
      alignItems: 'center',
      marginVertical: spacing.sm,
    },
    datePill: {
      backgroundColor: theme.colors.chatDatePillBg,
      borderRadius: radius.full,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.xs,
    },
    datePillText: {
      ...theme.typography.overline,
      color: theme.colors.textPrimary,
    },
    systemRow: {
      alignItems: 'center',
      marginVertical: 5,
    },
    systemPill: {
      backgroundColor: theme.colors.backgroundElevated,
      borderRadius: radius.md,
      paddingHorizontal: 12,
      paddingVertical: 5,
      maxWidth: '86%',
    },
    systemText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      textAlign: 'center',
    },
    outgoingRow: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      marginBottom: 8,
    },
    incomingRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      marginBottom: 8,
    },
    incomingRowGrouped: {
      marginBottom: 4,
    },
    avatarSlot: {
      width: 28,
      alignItems: 'center',
    },
    bubble: {
      maxWidth: '82%',
      borderRadius: radius.lg,
      borderWidth: 1,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.sm,
    },
    outgoingBubble: {
      backgroundColor: theme.colors.chatOutgoingBg,
      borderColor: theme.colors.chatOutgoingBorder,
      borderBottomRightRadius: radius.xs,
    },
    failedBubble: {
      borderColor: theme.colors.danger,
    },
    incomingBubble: {
      backgroundColor: theme.colors.chatIncomingBg,
      borderColor: theme.colors.chatIncomingBorder,
      borderBottomLeftRadius: radius.xs,
    },
    senderName: {
      ...theme.typography.overline,
      color: theme.colors.accentPrimary,
      marginBottom: 2,
    },
    outgoingText: {
      color: theme.colors.chatOutgoingText,
      fontSize: 14,
      lineHeight: 20,
    },
    incomingText: {
      color: theme.colors.chatIncomingText,
      fontSize: 14,
      lineHeight: 20,
    },
    mediaContentWrap: {
      gap: spacing.xs + 2,
    },
    attachmentImage: {
      width: 220,
      height: 144,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
    },
    pinContentWrap: {
      gap: spacing.xs + 2,
    },
    pinCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.secondarySurface,
    },
    pinCardTitle: {
      ...theme.typography.labelLg,
      color: theme.colors.onSecondary,
    },
    pinCardSub: {
      ...theme.typography.caption,
      color: theme.colors.onSecondary,
      fontVariant: ['tabular-nums'],
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 4,
      marginTop: 4,
    },
    outgoingTime: {
      color: theme.colors.chatOutgoingMeta,
      fontSize: 11,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    incomingTime: {
      color: theme.colors.chatIncomingMeta,
      fontSize: 11,
      fontWeight: '600',
      fontVariant: ['tabular-nums'],
    },
    retryHint: {
      color: theme.colors.danger,
      fontSize: 11,
      fontWeight: '700',
      marginTop: 2,
      textAlign: 'right',
    },
    scrollBottomBtn: {
      position: 'absolute',
      right: spacing.md,
      bottom: spacing.md,
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    composerContainer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.sm,
      backgroundColor: theme.colors.backgroundSecondary,
      borderTopWidth: 1,
      borderTopColor: theme.colors.borderSubtle,
    },
    attachBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    inputShell: {
      flex: 1,
      backgroundColor: theme.colors.chatInputBg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.full,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: Platform.OS === 'ios' ? 8 : 2,
      minHeight: 40,
      maxHeight: 112,
      justifyContent: 'center',
    },
    composerInput: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      lineHeight: 20,
      maxHeight: 96,
    },
    sendBtn: {
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    sendBtnDisabled: {
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      justifyContent: 'center',
      padding: spacing.pageMargin,
    },
    modalCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      gap: spacing.sm,
    },
    modalTitle: {
      ...theme.typography.h2,
    },
    modalSub: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      marginBottom: spacing.xs,
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
  });
