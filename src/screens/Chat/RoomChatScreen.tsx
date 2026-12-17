import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  LayoutChangeEvent,
  TouchableOpacity,
  TouchableWithoutFeedback,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Clipboard from 'expo-clipboard';
import { CompositeNavigationProp, useFocusEffect } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  Avatar,
  ChatAttachmentImage,
  ChatConnectionBanner,
  ChatImageViewerModal,
  ChatLocationCard,
  ChatMediaPickerModal,
  ChatMessagesSkeleton,
  ChatViewerImageItem,
  ConfirmModal,
  DestinationPickerModal,
  EmptyState,
  MockBanner,
  PrimaryButton,
  SecondaryButton,
  SwipeToReplyWrapper,
} from '../../components';
import { DEFAULT_MAP_CENTER } from '../../constants';
import {
  ResolvedDestinationPlace,
  resolveMediaUrl,
  RoomReadingPosition,
} from '../../services';
import { AppTheme, radius, spacing } from '../../theme';
import {
  EMPTY_USER_PROFILE,
  MainTabParamList,
  RoomChatMessage,
  RootStackParamList,
  UploadedMediaResponse,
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
import { formatShortTime } from '../../utils';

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
      isLastInRun: boolean;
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

function buildMessageReplyPreview(msg: RoomChatMessage): string {
  if (msg.deletedForEveryone) return 'This message was deleted';
  if (msg.messageType === 'IMAGE') {
    const c = msg.content?.trim();
    return c && c !== 'Shared a photo' ? `Photo: ${c}` : 'Photo';
  }
  if (msg.messageType === 'DESTINATION' || msg.messageType === 'LOCATION_PIN') {
    const label = msg.placeLabel?.trim() || msg.content?.trim() || 'Shared location';
    return `Location: ${label}`;
  }
  const text = (msg.content ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

interface ChatComposerBarProps {
  roomName: string;
  isCompactHeight: boolean;
  bottomInsetWhenClosed: number;
  isKeyboardOpen: boolean;
  replyingToMessage: RoomChatMessage | null;
  onCancelReply: () => void;
  onOpenPhotoModal: () => void;
  onOpenPinModal: () => void;
  onSendMessageText: (trimmedText: string) => boolean | void;
  onContentHeightGrow: () => void;
  composerInputRef: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  theme: AppTheme;
  styles: ReturnType<typeof createStyles>;
}

const ChatComposerBar: React.FC<ChatComposerBarProps> = React.memo(
  ({
    roomName,
    isCompactHeight,
    bottomInsetWhenClosed,
    isKeyboardOpen,
    replyingToMessage,
    onCancelReply,
    onOpenPhotoModal,
    onOpenPinModal,
    onSendMessageText,
    onContentHeightGrow,
    composerInputRef,
    theme,
    styles,
  }) => {
    const [draftText, setDraftText] = useState('');
    const [inputContentHeight, setInputContentHeight] = useState(24);
    const hasTrimmedText = draftText.trim().length > 0;

    const handlePressSend = useCallback(() => {
      const trimmed = draftText.trim();
      if (!trimmed) {
        composerInputRef.current?.focus();
        return;
      }
      const dispatched = onSendMessageText(trimmed);
      if (dispatched !== false) {
        setDraftText('');
        setInputContentHeight(24);
      }
      requestAnimationFrame(() => {
        composerInputRef.current?.focus();
      });
    }, [composerInputRef, draftText, onSendMessageText]);

    return (
      <>
        {replyingToMessage ? (
          <View style={styles.replyComposerBar} testID="chat-reply-preview-bar">
            <View style={styles.replyComposerStripe} />
            <View style={styles.replyComposerBody}>
              <Text style={styles.replyComposerSender} numberOfLines={1}>
                Replying to {replyingToMessage.senderName}
              </Text>
              <Text style={styles.replyComposerPreview} numberOfLines={1}>
                {buildMessageReplyPreview(replyingToMessage)}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onCancelReply}
              style={styles.replyCancelBtn}
              accessibilityRole="button"
              accessibilityLabel="Cancel reply"
              testID="chat-reply-cancel-btn"
            >
              <Ionicons name="close" size={18} color={theme.colors.textSecondary} />
            </TouchableOpacity>
          </View>
        ) : null}

        <View
          style={[
            styles.composerContainer,
            !isKeyboardOpen &&
              Platform.OS === 'ios' &&
              bottomInsetWhenClosed > 0 && {
                paddingBottom: spacing.sm + bottomInsetWhenClosed,
              },
          ]}
          testID="chat-composer-bar"
        >
          <TouchableOpacity
            onPress={onOpenPhotoModal}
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
            onPress={onOpenPinModal}
            style={styles.attachBtn}
            accessibilityRole="button"
            accessibilityLabel="Share destination or location"
            testID="chat-share-pin-btn"
          >
            <Ionicons
              name="location-outline"
              size={21}
              color={theme.colors.accentPrimary}
            />
          </TouchableOpacity>

          <View
            style={[
              styles.inputShell,
              isCompactHeight && styles.inputShellCompact,
            ]}
          >
            <TextInput
              ref={composerInputRef}
              value={draftText}
              onChangeText={setDraftText}
              onContentSizeChange={(e) => {
                const h = e.nativeEvent?.contentSize?.height;
                if (typeof h === 'number' && Number.isFinite(h)) {
                  setInputContentHeight(h);
                }
                onContentHeightGrow();
              }}
              placeholder={`Message ${roomName}`}
              placeholderTextColor={theme.colors.textSecondary}
              multiline
              scrollEnabled
              blurOnSubmit={false}
              underlineColorAndroid="transparent"
              returnKeyType="send"
              submitBehavior={Platform.OS === 'web' ? 'newline' : 'submit'}
              onSubmitEditing={handlePressSend}
              onKeyPress={(e) => {
                const webEvent = e.nativeEvent as unknown as {
                  key?: string;
                  shiftKey?: boolean;
                };
                if (
                  Platform.OS === 'web' &&
                  webEvent.key === 'Enter' &&
                  !webEvent.shiftKey
                ) {
                  (e as unknown as { preventDefault?: () => void }).preventDefault?.();
                  handlePressSend();
                }
              }}
              maxLength={2000}
              style={[
                styles.composerInput,
                isCompactHeight && styles.composerInputCompact,
              ]}
              testID="chat-message-input"
              accessibilityLabel="Message input field"
            />
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={handlePressSend}
            style={[styles.sendBtn, !hasTrimmedText && styles.sendBtnDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !hasTrimmedText }}
            accessibilityLabel="Send message"
            testID="chat-send-btn"
          >
            <Ionicons
              name="send"
              size={18}
              color={hasTrimmedText ? theme.colors.onPrimary : theme.colors.textSecondary}
            />
          </TouchableOpacity>
        </View>
      </>
    );
  }
);

export const RoomChatScreen: React.FC<Props> = ({ navigation, route }) => {
  const { roomId } = route.params;
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isCompactHeight = windowHeight < 500;
  const locationCardWidth = Math.min(268, Math.max(216, Math.round(windowWidth * 0.68)));
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { user } = useAuth();
  const { getRoomById, getRoomMembers, fetchRoomDetails } = useCrew();
  const { getRoomMemberPresence, setRoomDestination } = useLiveSync();
  const locationCtx = useOptionalLocationContext();
  const { showToast } = useToast();
  const {
    chatRooms,
    messagesByRoomId,
    paginationByRoomId,
    readingPositionByRoomId,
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
    deleteRoomMessage,
    clearRoomChat,
    setActiveChatRoomId,
    saveRoomReadingPosition,
    enterChatScreen,
    leaveChatScreen,
  } = useChat();

  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [measuredKeyboardOverlap, setMeasuredKeyboardOverlap] = useState<number | null>(null);
  const [webKeyboardInset, setWebKeyboardInset] = useState(0);
  const [containerLayoutHeight, setContainerLayoutHeight] = useState(0);
  const maxUnobscuredHeightRef = useRef(0);
  const keyboardScreenYRef = useRef<number | null>(null);
  const keyboardContainerRef = useRef<React.ComponentRef<typeof View>>(null);
  const pendingRestoreRetryIndexRef = useRef<number | null>(null);
  const restoreOlderFetchAttemptsRef = useRef(0);
  const loadOlderForRestoreRef = useRef<(() => Promise<void>) | null>(null);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [topRefreshing, setTopRefreshing] = useState(false);
  const [webPullDistance, setWebPullDistance] = useState(0);

  // Focus & app foreground tracking for Seen vs Delivered separation
  const [isScreenFocused, setIsScreenFocused] = useState(true);
  const [isAppActive, setIsAppActive] = useState(
    () =>
      AppState.currentState !== 'background' &&
      AppState.currentState !== 'inactive'
  );

  // WhatsApp-style single-message selection, reply & contextual menu/delete state
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(
    null
  );
  const [replyingToMessage, setReplyingToMessage] =
    useState<RoomChatMessage | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(
    null
  );
  const [overflowMenuOpen, setOverflowMenuOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [isDeletingMessage, setIsDeletingMessage] = useState(false);
  const [clearChatModalOpen, setClearChatModalOpen] = useState(false);
  const [isClearingChat, setIsClearingChat] = useState(false);

  // Attachment & viewer modals
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [viewerImage, setViewerImage] = useState<ChatViewerImageItem | null>(
    null
  );
  // WhatsApp-style Priority 3 media deferral: let text + scroll position settle before loading offscreen images
  const [mediaGateReady, setMediaGateReady] = useState(false);
  const [visibleRange, setVisibleRange] = useState<{ min: number; max: number } | null>(
    null
  );

  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollToLatestTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flatListRef = useRef<FlatList<ChatTimelineItem>>(null);
  const isNearBottomRef = useRef(true);
  const previousMsgCountRef = useRef(0);
  const previousTailMessageIdRef = useRef<string | null>(null);
  const previousTailSeqRef = useRef(0);
  const initialScrollDoneRef = useRef(false);
  const isInitialBottomPinningRef = useRef(true);
  const initialPinExpireAtRef = useRef(0);
  const pendingRestorePosRef = useRef<RoomReadingPosition | null>(null);
  const restoreDoneRef = useRef(true);
  const hasUserInteractedScrollRef = useRef(false);
  const appliedHydratedRestoreRef = useRef<string | null>(null);
  const programmaticRestoreUntilRef = useRef(0);
  const restoreDeadlineAtRef = useRef(0);
  const topAutoLoadCooldownUntilRef = useRef(0);
  const topRefreshLockRef = useRef(false);
  const fetchedDetailsForRoomRef = useRef<string | null>(null);
  const scrollOffsetRef = useRef(0);
  const contentHeightRef = useRef(0);
  const prePrependHeightRef = useRef<number | null>(null);
  const isPrependingRef = useRef(false);
  const webTouchStartYRef = useRef<number | null>(null);
  const highestVisibleSeqRef = useRef(0);
  const lastMarkedReadSeqRef = useRef(0);
  const lastVisibleAnchorRef = useRef<{
    messageId: string | null;
    messageSeq: number | null;
  }>({ messageId: null, messageSeq: null });
  const persistPosTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;
  const readingPositionByRoomIdRef = useRef(readingPositionByRoomId);
  readingPositionByRoomIdRef.current = readingPositionByRoomId;
  const saveRoomReadingPositionRef = useRef(saveRoomReadingPosition);
  saveRoomReadingPositionRef.current = saveRoomReadingPosition;
  const isScreenFocusedRef = useRef(isScreenFocused);
  isScreenFocusedRef.current = isScreenFocused;
  const isAppActiveRef = useRef(isAppActive);
  isAppActiveRef.current = isAppActive;
  const markRoomReadRef = useRef(markRoomRead);
  markRoomReadRef.current = markRoomRead;
  const enterChatScreenRef = useRef(enterChatScreen);
  enterChatScreenRef.current = enterChatScreen;
  const leaveChatScreenRef = useRef(leaveChatScreen);
  leaveChatScreenRef.current = leaveChatScreen;
  const viewabilityConfigRef = useRef({ itemVisiblePercentThreshold: 35 });

  const activeUser = user ?? EMPTY_USER_PROFILE;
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
        return synced ? synced.isOnline : Boolean(m.online);
      }).length;
    }
    return chatSummary?.onlineMemberCount ?? 0;
  }, [activeUser.id, chatSummary?.onlineMemberCount, members, presenceMap]);

  const selectedMessage = useMemo(
    () =>
      selectedMessageId
        ? messages.find((m) => m.id === selectedMessageId) ?? null
        : null,
    [messages, selectedMessageId]
  );

  useEffect(() => {
    if (selectedMessageId && !selectedMessage) {
      setSelectedMessageId(null);
      setOverflowMenuOpen(false);
      setDeleteDialogOpen(false);
    }
  }, [selectedMessage, selectedMessageId]);

  const flushSaveReadingPosition = useCallback((targetRoomId?: string) => {
    const rid = targetRoomId ?? roomIdRef.current;
    if (!rid) return;
    if (persistPosTimerRef.current) {
      clearTimeout(persistPosTimerRef.current);
      persistPosTimerRef.current = null;
    }
    if (!hasUserInteractedScrollRef.current) {
      return;
    }
    saveRoomReadingPositionRef.current(rid, {
      lastVisibleMessageId: lastVisibleAnchorRef.current.messageId,
      lastVisibleMessageSeq: lastVisibleAnchorRef.current.messageSeq,
      scrollOffset: scrollOffsetRef.current,
      atBottom: isNearBottomRef.current,
    });
  }, []);

  const schedulePersistReadingPosition = useCallback(() => {
    if (persistPosTimerRef.current) {
      clearTimeout(persistPosTimerRef.current);
    }
    persistPosTimerRef.current = setTimeout(() => {
      persistPosTimerRef.current = null;
      flushSaveReadingPosition();
    }, 200);
  }, [flushSaveReadingPosition]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const activeNow =
        nextState !== 'background' && nextState !== 'inactive';
      setIsAppActive(activeNow);
      if (!activeNow) {
        flushSaveReadingPosition();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [flushSaveReadingPosition]);

  useEffect(() => {
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (deleteDialogOpen) {
        setDeleteDialogOpen(false);
        return true;
      }
      if (overflowMenuOpen) {
        setOverflowMenuOpen(false);
        return true;
      }
      if (selectedMessageId) {
        setSelectedMessageId(null);
        return true;
      }
      return false;
    });
    return () => {
      backSub.remove();
    };
  }, [deleteDialogOpen, overflowMenuOpen, selectedMessageId]);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      enterChatScreenRef.current();
      return () => {
        flushSaveReadingPosition();
        setIsScreenFocused(false);
        setOverflowMenuOpen(false);
        setDeleteDialogOpen(false);
        setSelectedMessageId(null);
        leaveChatScreenRef.current();
      };
    }, [flushSaveReadingPosition])
  );

  useEffect(() => {
    if (isScreenFocused && isAppActive) {
      setActiveChatRoomId(roomId);
    } else {
      setActiveChatRoomId(null);
    }
    return () => {
      setActiveChatRoomId(null);
    };
  }, [isAppActive, isScreenFocused, roomId, setActiveChatRoomId]);

  useEffect(() => {
    const savedPos = readingPositionByRoomIdRef.current[roomId];
    const shouldRestoreSaved = Boolean(
      savedPos &&
        !savedPos.atBottom &&
        (savedPos.scrollOffset > 0 || savedPos.lastVisibleMessageId)
    );

    initialScrollDoneRef.current = false;
    previousMsgCountRef.current = 0;
    previousTailMessageIdRef.current = null;
    previousTailSeqRef.current = 0;
    hasUserInteractedScrollRef.current = false;
    appliedHydratedRestoreRef.current = null;
    highestVisibleSeqRef.current = 0;
    lastMarkedReadSeqRef.current = 0;
    contentHeightRef.current = 0;
    setVisibleRange(null);
    setMediaGateReady(false);

    if (shouldRestoreSaved && savedPos) {
      isInitialBottomPinningRef.current = false;
      initialPinExpireAtRef.current = 0;
      restoreOlderFetchAttemptsRef.current = 0;
      pendingRestoreRetryIndexRef.current = null;
      pendingRestorePosRef.current = savedPos;
      restoreDoneRef.current = false;
      restoreDeadlineAtRef.current = Date.now() + 1400;
      isNearBottomRef.current = false;
      scrollOffsetRef.current = savedPos.scrollOffset;
      lastVisibleAnchorRef.current = {
        messageId: savedPos.lastVisibleMessageId,
        messageSeq: savedPos.lastVisibleMessageSeq,
      };
      setShowScrollToBottom(true);
    } else {
      isInitialBottomPinningRef.current = true;
      initialPinExpireAtRef.current = Date.now() + 900;
      pendingRestorePosRef.current = null;
      restoreDoneRef.current = true;
      restoreDeadlineAtRef.current = 0;
      isNearBottomRef.current = true;
      scrollOffsetRef.current = 0;
      lastVisibleAnchorRef.current = { messageId: null, messageSeq: null };
      setShowScrollToBottom(false);
    }

    setSelectedMessageId(null);
    setReplyingToMessage(null);
    setHighlightedMessageId(null);
    setOverflowMenuOpen(false);
    setDeleteDialogOpen(false);
    setClearChatModalOpen(false);

    const frameId = requestAnimationFrame(() => {
      setMediaGateReady(true);
    });

    return () => {
      cancelAnimationFrame(frameId);
      if (scrollToLatestTimerRef.current) {
        clearTimeout(scrollToLatestTimerRef.current);
        scrollToLatestTimerRef.current = null;
      }
      if (previousMsgCountRef.current > 0) {
        flushSaveReadingPosition(roomId);
      }
    };
  }, [flushSaveReadingPosition, roomId]);

  useEffect(() => {
    loadRoomMessages(roomId).catch(() => undefined);
  }, [loadRoomMessages, roomId]);

  useEffect(() => {
    const savedPos = readingPositionByRoomId[roomId];
    if (!savedPos || savedPos.atBottom || hasUserInteractedScrollRef.current) {
      return;
    }
    if (!(savedPos.scrollOffset > 0 || savedPos.lastVisibleMessageId)) {
      return;
    }
    const restoreStamp = `${roomId}:${savedPos.updatedAt}`;
    if (appliedHydratedRestoreRef.current === restoreStamp) {
      return;
    }
    appliedHydratedRestoreRef.current = restoreStamp;

    isInitialBottomPinningRef.current = false;
    initialPinExpireAtRef.current = 0;
    pendingRestorePosRef.current = savedPos;
    restoreDoneRef.current = false;
    restoreDeadlineAtRef.current = Date.now() + 1400;
    isNearBottomRef.current = false;
    scrollOffsetRef.current = savedPos.scrollOffset;
    lastVisibleAnchorRef.current = {
      messageId: savedPos.lastVisibleMessageId,
      messageSeq: savedPos.lastVisibleMessageSeq,
    };
    if (scrollToLatestTimerRef.current) {
      clearTimeout(scrollToLatestTimerRef.current);
      scrollToLatestTimerRef.current = null;
    }
    setShowScrollToBottom(true);
  }, [readingPositionByRoomId, roomId]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (fetchedDetailsForRoomRef.current === roomId) return;
    if (!room || members.length === 0) {
      fetchedDetailsForRoomRef.current = roomId;
      fetchRoomDetails(roomId).catch(() => undefined);
    }
  }, [fetchRoomDetails, members.length, room, roomId]);

  const syncVisibleReadUpTo = useCallback(
    (seq: number) => {
      if (!isScreenFocusedRef.current || !isAppActiveRef.current) return;
      if (seq <= 0 || seq <= lastMarkedReadSeqRef.current) return;
      lastMarkedReadSeqRef.current = seq;
      markRoomReadRef.current(roomIdRef.current, seq).catch(() => undefined);
    },
    []
  );

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: Array<{ index?: number | null; item?: unknown }> }) => {
      let maxVisibleSeq = highestVisibleSeqRef.current;
      let minIdx = Infinity;
      let maxIdx = -1;
      let topAnchorIndex = Infinity;
      let firstVisibleAnchor: { messageId: string | null; messageSeq: number | null } | null = null;

      viewableItems.forEach((token) => {
        if (typeof token.index === 'number') {
          if (token.index < minIdx) minIdx = token.index;
          if (token.index > maxIdx) maxIdx = token.index;
        }
        const entry = token.item as ChatTimelineItem | undefined;
        if (entry?.kind === 'message') {
          const itemIndex = typeof token.index === 'number' ? token.index : Infinity;
          if (!firstVisibleAnchor || itemIndex < topAnchorIndex) {
            topAnchorIndex = itemIndex;
            firstVisibleAnchor = {
              messageId: entry.message.id,
              messageSeq: entry.message.messageSeq > 0 ? entry.message.messageSeq : null,
            };
          }
          if (entry.message.messageSeq > maxVisibleSeq) {
            maxVisibleSeq = entry.message.messageSeq;
          }
        }
      });

      if (firstVisibleAnchor) {
        lastVisibleAnchorRef.current = firstVisibleAnchor;
      }

      if (minIdx <= maxIdx) {
        setVisibleRange((prev) =>
          prev &&
          Math.abs(prev.min - minIdx) <= 3 &&
          Math.abs(prev.max - maxIdx) <= 3
            ? prev
            : { min: minIdx, max: maxIdx }
        );
      }

      if (!isScreenFocusedRef.current || !isAppActiveRef.current) return;
      if (maxVisibleSeq > highestVisibleSeqRef.current) {
        highestVisibleSeqRef.current = maxVisibleSeq;
      }
      if (maxVisibleSeq > 0) {
        syncVisibleReadUpTo(maxVisibleSeq);
      }
    }
  ).current;

  useEffect(() => {
    if (!isScreenFocused || !isAppActive || messages.length === 0) return;
    const unreadRemaining = (chatSummary?.unreadCount ?? 0) > 0;
    const targetSeq =
      highestVisibleSeqRef.current > 0
        ? highestVisibleSeqRef.current
        : isNearBottomRef.current
        ? ([...messages].reverse().find((m) => m.messageSeq > 0)?.messageSeq ?? 0)
        : 0;
    if (unreadRemaining && targetSeq > 0) {
      syncVisibleReadUpTo(targetSeq);
    }
  }, [
    chatSummary?.unreadCount,
    isAppActive,
    isScreenFocused,
    messages,
    syncVisibleReadUpTo,
  ]);

  const timelineItems: ChatTimelineItem[] = useMemo(() => {
    const rows: ChatTimelineItem[] = [];
    const seenDateKeys = new Set<string>();
    let lastDateKey: string | null = null;
    let lastSenderId: string | null = null;

    messages.forEach((msg, index) => {
      const dateKey = getDateKey(msg.createdAt);
      if (dateKey !== lastDateKey) {
        const stableKey = seenDateKeys.has(dateKey)
          ? `date-${dateKey}-${msg.id}`
          : `date-${dateKey}`;
        seenDateKeys.add(dateKey);
        rows.push({
          kind: 'date',
          key: stableKey,
          label: formatDateSeparatorLabel(msg.createdAt),
        });
        lastDateKey = dateKey;
        lastSenderId = null;
      }

      const isSystem = msg.messageType === 'SYSTEM';
      const isOwn = msg.senderId === activeUser.id;
      const isFirstInRun = !isSystem && msg.senderId !== lastSenderId;
      const nextMsg = index < messages.length - 1 ? messages[index + 1] : null;
      const nextSameDay = nextMsg ? getDateKey(nextMsg.createdAt) === dateKey : false;
      const isLastInRun =
        isSystem ||
        !nextMsg ||
        nextMsg.messageType === 'SYSTEM' ||
        !nextSameDay ||
        nextMsg.senderId !== msg.senderId;

      rows.push({
        kind: 'message',
        key: msg.id,
        message: msg,
        showSenderHeader: !isOwn && isFirstInRun,
        showAvatar: !isOwn && isFirstInRun,
        isLastInRun,
      });

      lastSenderId = isSystem ? null : msg.senderId;
    });

    return rows;
  }, [activeUser.id, messages]);

  const scrollToLatest = useCallback((animated = true) => {
    if (scrollToLatestTimerRef.current) {
      clearTimeout(scrollToLatestTimerRef.current);
    }
    scrollToLatestTimerRef.current = setTimeout(() => {
      scrollToLatestTimerRef.current = null;
      try {
        flatListRef.current?.scrollToEnd({ animated });
      } catch {
        // Guard non-measured layout in tests
      }
    }, 32);
  }, []);

  const restoreSavedReadingOffset = useCallback(() => {
    const saved = pendingRestorePosRef.current;
    if (!saved || restoreDoneRef.current || timelineItems.length === 0) {
      return;
    }

    if (hasUserInteractedScrollRef.current) {
      pendingRestorePosRef.current = null;
      restoreDoneRef.current = true;
      return;
    }

    // Prefer exact stable message anchor when available so prepends/image height changes don't offset-drift
    if (saved.lastVisibleMessageId || saved.lastVisibleMessageSeq != null) {
      const idx = timelineItems.findIndex(
        (item) =>
          item.kind === 'message' &&
          (item.message.id === saved.lastVisibleMessageId ||
            (saved.lastVisibleMessageSeq != null &&
              item.message.messageSeq === saved.lastVisibleMessageSeq))
      );
      if (idx >= 0) {
        pendingRestoreRetryIndexRef.current = idx;
        pendingRestorePosRef.current = null;
        restoreDoneRef.current = true;
        isNearBottomRef.current = false;
        programmaticRestoreUntilRef.current = Date.now() + 300;
        try {
          flatListRef.current?.scrollToIndex({
            index: idx,
            animated: false,
            viewPosition: 0,
          });
        } catch {
          // Guard non-measured layout in tests
        }
        return;
      }

      const firstLoadedSeq = messages.find((m) => m.messageSeq > 0)?.messageSeq ?? null;
      if (
        saved.lastVisibleMessageSeq != null &&
        firstLoadedSeq != null &&
        saved.lastVisibleMessageSeq < firstLoadedSeq &&
        pagination.hasMore &&
        restoreOlderFetchAttemptsRef.current < 2
      ) {
        restoreOlderFetchAttemptsRef.current += 1;
        loadOlderForRestoreRef.current?.().catch(() => undefined);
        return;
      }
    }

    if (saved.scrollOffset > 0) {
      const deadlinePassed =
        restoreDeadlineAtRef.current > 0 &&
        Date.now() >= restoreDeadlineAtRef.current;
      if (
        !deadlinePassed &&
        contentHeightRef.current > 0 &&
        contentHeightRef.current < saved.scrollOffset
      ) {
        return;
      }
      const targetOffset =
        contentHeightRef.current > 0
          ? Math.min(saved.scrollOffset, Math.max(0, contentHeightRef.current - 120))
          : saved.scrollOffset;
      pendingRestorePosRef.current = null;
      restoreDoneRef.current = true;
      isNearBottomRef.current = false;
      programmaticRestoreUntilRef.current = Date.now() + 260;
      try {
        flatListRef.current?.scrollToOffset({
          offset: Math.max(0, targetOffset),
          animated: false,
        });
      } catch {
        // Guard non-measured layout in tests
      }
      return;
    }

    pendingRestorePosRef.current = null;
    restoreDoneRef.current = true;
  }, [messages, pagination.hasMore, timelineItems]);

  const measureKeyboardOverlap = useCallback(
    (screenY: number | null | undefined) => {
      if (
        Platform.OS !== 'android' ||
        typeof screenY !== 'number' ||
        !Number.isFinite(screenY) ||
        screenY <= 0
      ) {
        return;
      }
      const node = keyboardContainerRef.current as
        | (React.ComponentRef<typeof View> & {
            measureInWindow?: (
              cb: (x: number, y: number, w: number, h: number) => void
            ) => void;
          })
        | null;
      if (!node || typeof node.measureInWindow !== 'function') {
        return;
      }
      node.measureInWindow((_x, y, _w, h) => {
        if (
          typeof y !== 'number' ||
          typeof h !== 'number' ||
          !Number.isFinite(y) ||
          !Number.isFinite(h) ||
          h <= 0
        ) {
          return;
        }
        const overlap = Math.max(0, Math.round(y + h - screenY));
        setMeasuredKeyboardOverlap(overlap);
      });
    },
    []
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      const nextHeight = e?.endCoordinates?.height;
      const nextScreenY = e?.endCoordinates?.screenY;
      if (typeof nextHeight === 'number' && Number.isFinite(nextHeight) && nextHeight > 0) {
        setKeyboardHeight(nextHeight);
      }
      if (typeof nextScreenY === 'number' && Number.isFinite(nextScreenY) && nextScreenY > 0) {
        keyboardScreenYRef.current = nextScreenY;
        measureKeyboardOverlap(nextScreenY);
      } else {
        keyboardScreenYRef.current = null;
        setMeasuredKeyboardOverlap(null);
      }
      if (isNearBottomRef.current) {
        scrollToLatest(true);
        setTimeout(() => {
          if (isNearBottomRef.current) {
            scrollToLatest(false);
          }
        }, 120);
      }
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardScreenYRef.current = null;
      setMeasuredKeyboardOverlap(null);
      setKeyboardHeight(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [measureKeyboardOverlap, scrollToLatest]);

  useEffect(() => {
    maxUnobscuredHeightRef.current = 0;
    if (keyboardScreenYRef.current != null && keyboardHeight > 0) {
      measureKeyboardOverlap(keyboardScreenYRef.current);
    }
  }, [keyboardHeight, measureKeyboardOverlap, windowHeight, windowWidth]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) return;
    const syncWebViewportInset = () => {
      const overlap = Math.max(
        0,
        Math.round(window.innerHeight - vv.height - vv.offsetTop)
      );
      setWebKeyboardInset(overlap > 40 ? overlap : 0);
      if (overlap > 40 && isNearBottomRef.current) {
        scrollToLatest(true);
      }
    };
    syncWebViewportInset();
    vv.addEventListener('resize', syncWebViewportInset);
    vv.addEventListener('scroll', syncWebViewportInset);
    return () => {
      vv.removeEventListener('resize', syncWebViewportInset);
      vv.removeEventListener('scroll', syncWebViewportInset);
    };
  }, [scrollToLatest]);

  useEffect(() => {
    if (pendingRestorePosRef.current && !restoreDoneRef.current && timelineItems.length > 0) {
      const frame = requestAnimationFrame(() => {
        restoreSavedReadingOffset();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [readingPositionByRoomId, restoreSavedReadingOffset, timelineItems.length]);

  useEffect(() => {
    const prevCount = previousMsgCountRef.current;
    const prevTailId = previousTailMessageIdRef.current;
    const prevTailSeq = previousTailSeqRef.current;
    const curCount = messages.length;
    const latest = curCount > 0 ? messages[curCount - 1] : null;
    previousMsgCountRef.current = curCount;
    previousTailMessageIdRef.current = latest?.id ?? null;
    previousTailSeqRef.current =
      latest && latest.messageSeq > 0 ? latest.messageSeq : prevTailSeq;

    if (curCount === 0) return;

    if (pendingRestorePosRef.current && !restoreDoneRef.current) {
      initialScrollDoneRef.current = true;
      const frame = requestAnimationFrame(() => {
        restoreSavedReadingOffset();
      });
      return () => cancelAnimationFrame(frame);
    }

    if (!initialScrollDoneRef.current) {
      initialScrollDoneRef.current = true;
      if (isInitialBottomPinningRef.current) {
        initialPinExpireAtRef.current = Date.now() + 900;
        if (latest) {
          lastVisibleAnchorRef.current = {
            messageId: latest.id,
            messageSeq: latest.messageSeq > 0 ? latest.messageSeq : null,
          };
        }
        scrollToLatest(false);
      }
      return;
    }

    const appendedAtTail = Boolean(
      curCount > prevCount &&
        latest &&
        latest.id !== prevTailId &&
        (!isPrependingRef.current || latest.messageSeq > prevTailSeq)
    );

    if (appendedAtTail && latest) {
      const addedAtTail =
        latest.senderId === activeUser.id || isNearBottomRef.current;
      if (addedAtTail) {
        lastVisibleAnchorRef.current = {
          messageId: latest.id,
          messageSeq: latest.messageSeq > 0 ? latest.messageSeq : null,
        };
        scrollToLatest(true);
      } else {
        setShowScrollToBottom(true);
      }
    }
    return undefined;
  }, [activeUser.id, messages, restoreSavedReadingOffset, scrollToLatest]);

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
      topAutoLoadCooldownUntilRef.current = Date.now() + 1200;
      setTimeout(() => {
        isPrependingRef.current = false;
        prePrependHeightRef.current = null;
        topRefreshLockRef.current = false;
      }, 300);
    }
  }, [isLoadingMore, loadOlderMessages, pagination.hasMore, roomId]);

  loadOlderForRestoreRef.current = handleLoadOlder;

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

  const handleContentSizeChange = useCallback(
    (_w: number, nextHeight: number) => {
      const prevPrepend = prePrependHeightRef.current;
      const grew = nextHeight > contentHeightRef.current;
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
        return;
      }

      if (pendingRestorePosRef.current && !restoreDoneRef.current) {
        restoreSavedReadingOffset();
        return;
      }

      if (
        isInitialBottomPinningRef.current &&
        grew &&
        !isPrependingRef.current &&
        Date.now() <= initialPinExpireAtRef.current
      ) {
        try {
          flatListRef.current?.scrollToEnd({ animated: false });
        } catch {
          // Guard non-measured layout in tests
        }
      }
    },
    [restoreSavedReadingOffset]
  );

  const handleScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      if (
        (pendingRestorePosRef.current &&
          !restoreDoneRef.current &&
          contentOffset.y === 0) ||
        Date.now() <= programmaticRestoreUntilRef.current ||
        contentSize.height <= 0 ||
        layoutMeasurement.height <= 0
      ) {
        return;
      }
      hasUserInteractedScrollRef.current = true;
      scrollOffsetRef.current = contentOffset.y;
      const distanceFromBottom =
        contentSize.height - (contentOffset.y + layoutMeasurement.height);
      const nearBottom = distanceFromBottom <= 90;
      if (!nearBottom) {
        isInitialBottomPinningRef.current = false;
      }
      isNearBottomRef.current = nearBottom;
      if (nearBottom && showScrollToBottom) {
        setShowScrollToBottom(false);
      }
      schedulePersistReadingPosition();

      if (
        hasUserInteractedScrollRef.current &&
        contentOffset.y <= 36 &&
        pagination.hasMore &&
        !isLoadingMore &&
        messages.length > 0 &&
        !topRefreshLockRef.current &&
        Date.now() > topAutoLoadCooldownUntilRef.current
      ) {
        handleLoadOlder().catch(() => undefined);
      }
    },
    [
      handleLoadOlder,
      isLoadingMore,
      messages.length,
      pagination.hasMore,
      schedulePersistReadingPosition,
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

  const handleSendText = useCallback(
    (rawText: string): boolean => {
      const text = rawText.trim();
      if (!text || !activeUser.id || typeof sendRoomMessage !== 'function') {
        inputRef.current?.focus();
        return false;
      }

      const replyTarget = replyingToMessage;
      if (replyTarget) {
        setReplyingToMessage(null);
      }
      hasUserInteractedScrollRef.current = true;
      isNearBottomRef.current = true;
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });

      try {
        sendRoomMessage(
          roomId,
          text,
          replyTarget
            ? {
                replyToMessageId: replyTarget.id,
                replyTo: {
                  messageId: replyTarget.id,
                  senderId: replyTarget.senderId,
                  senderName: replyTarget.senderName,
                  messageType: replyTarget.messageType,
                  preview: buildMessageReplyPreview(replyTarget),
                },
              }
            : undefined
        )
          .then(() => {
            scrollToLatest(true);
          })
          .catch(() => undefined);
        return true;
      } catch (err) {
        showToast(
          'Message Not Sent',
          err instanceof Error ? err.message : 'Unable to send message right now.',
          'error'
        );
        return false;
      }
    },
    [activeUser.id, replyingToMessage, roomId, scrollToLatest, sendRoomMessage, showToast]
  );

  const handleOpenPhotoModal = useCallback(() => setPhotoModalOpen(true), []);
  const handleOpenPinModal = useCallback(() => setPinModalOpen(true), []);
  const handleCancelReply = useCallback(() => setReplyingToMessage(null), []);
  const handleComposerContentGrow = useCallback(() => {
    if (isNearBottomRef.current) {
      scrollToLatest(false);
    }
  }, [scrollToLatest]);

  const handleUploadedPhotoSend = useCallback(
    async (uploadedMediaUrl: string, caption: string) => {
      const replyTarget = replyingToMessage;
      setReplyingToMessage(null);
      hasUserInteractedScrollRef.current = true;
      isNearBottomRef.current = true;
      await sendRoomMessage(roomId, caption || 'Shared a photo', {
        messageType: 'IMAGE',
        mediaUrl: uploadedMediaUrl,
        ...(replyTarget
          ? {
              replyToMessageId: replyTarget.id,
              replyTo: {
                messageId: replyTarget.id,
                senderId: replyTarget.senderId,
                senderName: replyTarget.senderName,
                messageType: replyTarget.messageType,
                preview: buildMessageReplyPreview(replyTarget),
              },
            }
          : {}),
      });
      scrollToLatest(true);
    },
    [replyingToMessage, roomId, scrollToLatest, sendRoomMessage]
  );

  const handleUploadedMediaSend = useCallback(
    async (uploaded: UploadedMediaResponse, caption: string) => {
      const replyTarget = replyingToMessage;
      setReplyingToMessage(null);
      hasUserInteractedScrollRef.current = true;
      isNearBottomRef.current = true;
      await sendRoomMessage(roomId, caption || 'Shared a photo', {
        messageType: 'IMAGE',
        mediaUrl: uploaded.url,
        thumbnailUrl: uploaded.thumbnailUrl ?? undefined,
        mediaWidth: uploaded.width ?? undefined,
        mediaHeight: uploaded.height ?? undefined,
        mediaSizeBytes: uploaded.sizeBytes ?? undefined,
        ...(replyTarget
          ? {
              replyToMessageId: replyTarget.id,
              replyTo: {
                messageId: replyTarget.id,
                senderId: replyTarget.senderId,
                senderName: replyTarget.senderName,
                messageType: replyTarget.messageType,
                preview: buildMessageReplyPreview(replyTarget),
              },
            }
          : {}),
      });
      scrollToLatest(true);
    },
    [replyingToMessage, roomId, scrollToLatest, sendRoomMessage]
  );

  const handleConfirmDestination = async (place: ResolvedDestinationPlace) => {
    const replyTarget = replyingToMessage;
    setReplyingToMessage(null);
    hasUserInteractedScrollRef.current = true;
    isNearBottomRef.current = true;
    const sent = await sendRoomMessage(roomId, place.address || place.name, {
      messageType: 'DESTINATION',
      latitude: place.latitude,
      longitude: place.longitude,
      placeLabel: place.name,
      ...(replyTarget
        ? {
            replyToMessageId: replyTarget.id,
            replyTo: {
              messageId: replyTarget.id,
              senderId: replyTarget.senderId,
              senderName: replyTarget.senderName,
              messageType: replyTarget.messageType,
              preview: buildMessageReplyPreview(replyTarget),
            },
          }
        : {}),
    });
    setRoomDestination(roomId, {
      roomId,
      sharedByUserId: activeUser.id,
      sharedByName: activeUser.fullName,
      placeId: place.placeId,
      name: place.name,
      address: place.address,
      latitude: place.latitude,
      longitude: place.longitude,
      messageId: sent?.id ?? null,
      updatedAt: sent?.createdAt ?? new Date().toISOString(),
    });
    scrollToLatest(true);
    showToast('Destination Shared', `Route target set to "${place.name}".`, 'success');
  };

  const handleSendCurrentGpsPin = (label: string, note: string) => {
    const devLoc = locationCtx?.currentLocation;
    const lat = devLoc?.latitude ?? DEFAULT_MAP_CENTER.latitude;
    const lng = devLoc?.longitude ?? DEFAULT_MAP_CENTER.longitude;
    const acc = devLoc?.accuracy ?? 8;
    const resolvedLabel = label.trim() || 'Meetup Trailhead';
    const messageBody = note.trim() || `Dropped pin at ${resolvedLabel}`;

    setPinModalOpen(false);
    hasUserInteractedScrollRef.current = true;
    isNearBottomRef.current = true;
    sendRoomMessage(roomId, messageBody, {
      messageType: 'LOCATION_PIN',
      latitude: lat,
      longitude: lng,
      locationAccuracy: acc,
      placeLabel: resolvedLabel,
    })
      .then(() => {
        scrollToLatest(true);
      })
      .catch(() => undefined);
  };

  const openMembersScreen = useCallback(() => {
    navigation.navigate('RoomMembers', { roomId });
  }, [navigation, roomId]);

  const openRoomMap = useCallback(
    (msg?: RoomChatMessage, targetAction: 'view' | 'directions' = 'directions') => {
      const hasCoordinates =
        typeof msg?.latitude === 'number' &&
        Number.isFinite(msg.latitude) &&
        typeof msg?.longitude === 'number' &&
        Number.isFinite(msg.longitude);
      navigation.navigate('MainTabs', {
        screen: 'MapTab',
        params: {
          roomId,
          ...(hasCoordinates && msg
            ? {
                targetMessageId: msg.id,
                targetMessageType:
                  msg.messageType === 'DESTINATION'
                    ? ('DESTINATION' as const)
                    : ('LOCATION_PIN' as const),
                targetLatitude: msg.latitude!,
                targetLongitude: msg.longitude!,
                targetLabel:
                  msg.placeLabel ??
                  (msg.messageType === 'DESTINATION'
                    ? 'Meetup Destination'
                    : msg.content),
                targetAddress:
                  msg.messageType === 'DESTINATION' ? msg.content : null,
                targetSharedByName: msg.senderName ?? null,
                targetCreatedAt: msg.createdAt,
                targetSelectionNonce: Date.now(),
                targetAction,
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

  const handleSelectMessage = useCallback((msg: RoomChatMessage) => {
    if (msg.messageType === 'SYSTEM') return;
    setOverflowMenuOpen(false);
    setDeleteDialogOpen(false);
    setSelectedMessageId(msg.id);
  }, []);

  const handlePressMessage = useCallback(
    (msg: RoomChatMessage, isFailed: boolean) => {
      if (selectedMessageId) {
        setSelectedMessageId((prev) => (prev === msg.id ? null : msg.id));
        return;
      }
      if (isFailed) {
        retryFailedMessage(roomId, msg.clientMessageId || msg.id).catch(
          () => undefined
        );
      }
    },
    [retryFailedMessage, roomId, selectedMessageId]
  );

  const canInspectSelectedInfo = Boolean(
    selectedMessage &&
      selectedMessage.senderId === activeUser.id &&
      selectedMessage.messageSeq > 0 &&
      selectedMessage.deliveryStatus !== 'SENDING' &&
      selectedMessage.deliveryStatus !== 'FAILED'
  );

  const canDeleteSelectedForEveryone = Boolean(
    selectedMessage &&
      selectedMessage.senderId === activeUser.id &&
      !selectedMessage.deletedForEveryone &&
      selectedMessage.messageSeq > 0
  );

  const handleOpenMessageInfo = useCallback(() => {
    if (!selectedMessage || !canInspectSelectedInfo) return;
    const targetId = selectedMessage.id;
    setOverflowMenuOpen(false);
    setSelectedMessageId(null);
    navigation.navigate('MessageInfo', { roomId, messageId: targetId });
  }, [canInspectSelectedInfo, navigation, roomId, selectedMessage]);

  const handleStartReply = useCallback(
    (msg: RoomChatMessage) => {
      if (msg.messageType === 'SYSTEM' || msg.deletedForEveryone) return;
      setOverflowMenuOpen(false);
      setDeleteDialogOpen(false);
      setSelectedMessageId(null);
      setReplyingToMessage(msg);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    },
    []
  );

  const handleCopySelectedMessage = useCallback(async () => {
    if (!selectedMessage || selectedMessage.deletedForEveryone) return;
    const textToCopy =
      selectedMessage.content || selectedMessage.placeLabel || '';
    if (!textToCopy) return;
    await Clipboard.setStringAsync(textToCopy).catch(() => undefined);
    setOverflowMenuOpen(false);
    setSelectedMessageId(null);
    showToast('Copied', 'Message copied to clipboard.', 'info');
  }, [selectedMessage, showToast]);

  const scrollToMessageById = useCallback(
    async (targetMessageId: string) => {
      const findIndexInTimeline = (items: ChatTimelineItem[]) =>
        items.findIndex(
          (entry) =>
            entry.kind === 'message' && entry.message.id === targetMessageId
        );

      let targetIndex = findIndexInTimeline(timelineItems);
      if (targetIndex < 0 && pagination.hasMore) {
        await loadOlderMessages(roomId).catch(() => false);
      }
      targetIndex = findIndexInTimeline(timelineItems);

      if (targetIndex < 0) {
        showToast(
          'Original Message Unavailable',
          'That message is outside loaded history or has been deleted.',
          'info'
        );
        return;
      }

      isInitialBottomPinningRef.current = false;
      isNearBottomRef.current = false;
      try {
        flatListRef.current?.scrollToIndex({
          index: targetIndex,
          animated: true,
          viewPosition: 0.45,
        });
      } catch {
        // Fallback when list layout is unmeasured
      }

      setHighlightedMessageId(targetMessageId);
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = setTimeout(() => {
        setHighlightedMessageId(null);
      }, 1800);
    },
    [loadOlderMessages, pagination.hasMore, roomId, showToast, timelineItems]
  );

  const handleConfirmClearChat = useCallback(async () => {
    if (isClearingChat) return;
    setIsClearingChat(true);
    try {
      await clearRoomChat(roomId);
      setClearChatModalOpen(false);
      setSelectedMessageId(null);
      setReplyingToMessage(null);
      showToast(
        'Chat Deleted',
        `Cleared messages in "${roomName}" for your account.`,
        'info'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to delete chat right now.';
      showToast('Clear Failed', msg, 'error');
    } finally {
      setIsClearingChat(false);
    }
  }, [clearRoomChat, isClearingChat, roomId, roomName, showToast]);

  const handleOpenDeleteDialog = useCallback(() => {
    if (!selectedMessage) return;
    setOverflowMenuOpen(false);
    setDeleteDialogOpen(true);
  }, [selectedMessage]);

  const handleConfirmDelete = useCallback(
    async (scope: 'ME' | 'EVERYONE') => {
      if (!selectedMessage || isDeletingMessage) return;
      if (selectedMessage.messageSeq <= 0) {
        setDeleteDialogOpen(false);
        setSelectedMessageId(null);
        showToast(
          'Pending Message',
          'Only sent messages can be deleted.',
          'info'
        );
        return;
      }

      setIsDeletingMessage(true);
      try {
        await deleteRoomMessage(roomId, selectedMessage.id, scope);
        setDeleteDialogOpen(false);
        setSelectedMessageId(null);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to delete this message right now.';
        showToast('Delete Failed', msg, 'error');
      } finally {
        setIsDeletingMessage(false);
      }
    },
    [deleteRoomMessage, isDeletingMessage, roomId, selectedMessage, showToast]
  );

  const savedAnchorIndex = useMemo(() => {
    const saved = pendingRestorePosRef.current;
    if (!saved) return -1;
    return timelineItems.findIndex(
      (item) =>
        item.kind === 'message' &&
        (item.message.id === saved.lastVisibleMessageId ||
          (saved.lastVisibleMessageSeq != null &&
            item.message.messageSeq === saved.lastVisibleMessageSeq))
    );
  }, [timelineItems]);

  const renderRichContent = (
    msg: RoomChatMessage,
    isOwn: boolean,
    timelineIndex: number
  ) => {
    if (msg.deletedForEveryone) {
      return (
        <View style={styles.deletedMessageRow}>
          <Ionicons
            name="ban-outline"
            size={14}
            color={
              isOwn ? theme.colors.chatOutgoingMeta : theme.colors.textMuted
            }
          />
          <Text
            style={[
              isOwn ? styles.outgoingText : styles.incomingText,
              styles.deletedMessageText,
              isOwn ? styles.deletedOutgoingText : styles.deletedIncomingText,
            ]}
          >
            This message was deleted
          </Text>
        </View>
      );
    }

    const resolvedPhotoUri =
      msg.messageType === 'IMAGE' && msg.mediaUrl
        ? resolveMediaUrl(msg.mediaUrl) ?? msg.mediaUrl
        : null;
    const resolvedThumbnailUri =
      msg.messageType === 'IMAGE' && msg.thumbnailUrl
        ? resolveMediaUrl(msg.thumbnailUrl) ?? msg.thumbnailUrl
        : resolvedPhotoUri;

    const totalRows = timelineItems.length;
    const isNearViewport = visibleRange
      ? timelineIndex >= visibleRange.min - 4 &&
        timelineIndex <= visibleRange.max + 4
      : savedAnchorIndex >= 0
      ? Math.abs(timelineIndex - savedAnchorIndex) <= 10
      : timelineIndex >= Math.max(0, totalRows - 16);

    if (msg.messageType === 'IMAGE' && resolvedPhotoUri) {
      return (
        <View style={styles.mediaContentWrap}>
          <ChatAttachmentImage
            uri={resolvedThumbnailUri ?? resolvedPhotoUri}
            fallbackUri={resolvedPhotoUri}
            initialWidth={msg.mediaWidth}
            initialHeight={msg.mediaHeight}
            shouldLoadMedia={mediaGateReady && isNearViewport}
            testID={`chat-msg-image-${msg.id}`}
            touchTestID={`chat-msg-image-touch-${msg.id}`}
            onLongPress={() => handleSelectMessage(msg)}
            onPress={() => {
              if (selectedMessageId) {
                setSelectedMessageId((prev) => (prev === msg.id ? null : msg.id));
                return;
              }
              setViewerImage({
                uri: resolvedPhotoUri,
                previewUri: resolvedThumbnailUri,
                senderName: isOwn ? 'You' : msg.senderName,
                senderInitials: msg.senderAvatarInitials,
                senderAvatarColor: msg.senderAvatarColor,
                senderProfileImageUrl: msg.senderProfileImageUrl,
                caption:
                  msg.content && msg.content !== 'Shared a photo'
                    ? msg.content
                    : null,
                timestampLabel: formatShortTime(msg.createdAt),
              });
            }}
          />
          {msg.content && msg.content !== 'Shared a photo' ? (
            <Text
              style={[
                isOwn ? styles.outgoingText : styles.incomingText,
                styles.mediaCaptionText,
              ]}
            >
              {msg.content}
            </Text>
          ) : null}
        </View>
      );
    }

    if (msg.messageType === 'LOCATION_PIN' || msg.messageType === 'DESTINATION') {
      const handleCardMapOpen = (action: 'view' | 'directions') => {
        if (selectedMessageId) {
          setSelectedMessageId((prev) => (prev === msg.id ? null : msg.id));
          return;
        }
        openRoomMap(msg, action);
      };
      return (
        <ChatLocationCard
          message={msg}
          isOwn={isOwn}
          cardWidth={locationCardWidth}
          shouldLoadPreview={mediaGateReady && isNearViewport}
          onPressCard={() => handleCardMapOpen('directions')}
          onViewLocation={() => handleCardMapOpen('view')}
          onGetDirections={() => handleCardMapOpen('directions')}
          onLongPress={() => handleSelectMessage(msg)}
        />
      );
    }

    return (
      <Text style={isOwn ? styles.outgoingText : styles.incomingText}>
        {msg.content}
      </Text>
    );
  };

  const renderReplyQuote = (msg: RoomChatMessage, isOwn: boolean) => {
    if (!msg.replyTo || msg.deletedForEveryone) return null;
    return (
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => {
          if (selectedMessageId) {
            setSelectedMessageId((prev) => (prev === msg.id ? null : msg.id));
            return;
          }
          scrollToMessageById(msg.replyTo!.messageId).catch(() => undefined);
        }}
        style={[
          styles.replyQuoteBox,
          isOwn ? styles.replyQuoteOutgoing : styles.replyQuoteIncoming,
        ]}
        accessibilityRole="button"
        accessibilityLabel={`Jump to replied message from ${msg.replyTo.senderName || 'member'}`}
        testID={`chat-reply-quote-${msg.id}`}
      >
        <View style={styles.replyQuoteStripe} />
        <View style={styles.replyQuoteBody}>
          <Text
            style={[
              styles.replyQuoteSender,
              isOwn && styles.replyQuoteSenderOutgoing,
            ]}
            numberOfLines={1}
          >
            {msg.replyTo.senderName || 'Crew Member'}
          </Text>
          <Text
            style={[
              styles.replyQuotePreview,
              isOwn && styles.replyQuotePreviewOutgoing,
            ]}
            numberOfLines={2}
          >
            {msg.replyTo.preview}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  const renderTimelineItem = ({
    item,
    index,
  }: {
    item: ChatTimelineItem;
    index: number;
  }) => {
    if (item.kind === 'date') {
      return (
        <View style={styles.dateRow}>
          <View style={styles.datePill}>
            <Text style={styles.datePillText}>{item.label}</Text>
          </View>
        </View>
      );
    }

    const { message: msg, showSenderHeader, showAvatar, isLastInRun } = item;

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
    const isSelected = selectedMessageId === msg.id;
    const isJumpHighlighted = highlightedMessageId === msg.id;
    const swipeEnabled = !msg.deletedForEveryone;
    const isMediaBubble =
      (msg.messageType === 'IMAGE' ||
        msg.messageType === 'LOCATION_PIN' ||
        msg.messageType === 'DESTINATION') &&
      !msg.deletedForEveryone;

    if (isOwn) {
      return (
        <SwipeToReplyWrapper
          enabled={swipeEnabled}
          onSwipeReply={() => handleStartReply(msg)}
          testID={`chat-swipe-${msg.id}`}
        >
          <View
            style={[
              styles.outgoingRow,
              !isLastInRun && styles.groupedRowTight,
              (isSelected || isJumpHighlighted) && styles.selectedRowHighlight,
            ]}
            testID={`chat-msg-${msg.id}`}
          >
            <TouchableOpacity
              activeOpacity={0.85}
              delayLongPress={260}
              onLongPress={() => handleSelectMessage(msg)}
              onPress={() => handlePressMessage(msg, isFailed)}
              testID={`chat-msg-touch-${msg.id}`}
              style={[
                styles.bubble,
                theme.shadows.card,
                styles.outgoingBubble,
                !isLastInRun && styles.outgoingGroupedBubble,
                isMediaBubble && styles.mediaBubble,
                isFailed && styles.failedBubble,
                (isSelected || isJumpHighlighted) && styles.selectedBubble,
              ]}
            >
              {renderReplyQuote(msg, true)}
              {renderRichContent(msg, true, index)}
              <View
                style={[styles.metaRow, isMediaBubble && styles.mediaMetaRow]}
              >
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
        </SwipeToReplyWrapper>
      );
    }

    return (
      <SwipeToReplyWrapper
        enabled={swipeEnabled}
        onSwipeReply={() => handleStartReply(msg)}
        testID={`chat-swipe-${msg.id}`}
      >
        <View
          style={[
            styles.incomingRow,
            !isLastInRun && styles.groupedRowTight,
            (isSelected || isJumpHighlighted) && styles.selectedRowHighlight,
          ]}
          testID={`chat-msg-${msg.id}`}
        >
          <View style={styles.avatarSlot}>
            {showAvatar ? (
              <Avatar
                initials={msg.senderAvatarInitials}
                color={msg.senderAvatarColor || theme.colors.accentPrimary}
                imageUrl={msg.senderProfileImageUrl}
                isOnline={(() => {
                  const synced = presenceMap[msg.senderId];
                  if (synced) return synced.isOnline;
                  const member = members.find((m) => m.userId === msg.senderId);
                  return Boolean(member?.online);
                })()}
                size={28}
              />
            ) : null}
          </View>

          <TouchableOpacity
            activeOpacity={0.88}
            delayLongPress={260}
            onLongPress={() => handleSelectMessage(msg)}
            onPress={() => handlePressMessage(msg, false)}
            testID={`chat-msg-touch-${msg.id}`}
            style={[
              styles.bubble,
              theme.shadows.card,
              styles.incomingBubble,
              !isLastInRun && styles.incomingGroupedBubble,
              isMediaBubble && styles.mediaBubble,
              (isSelected || isJumpHighlighted) && styles.selectedBubble,
            ]}
          >
            {showSenderHeader ? (
              <Text
                style={[styles.senderName, isMediaBubble && styles.mediaSenderName]}
                numberOfLines={1}
              >
                {msg.senderName}
              </Text>
            ) : null}
            {renderReplyQuote(msg, false)}
            {renderRichContent(msg, false, index)}
            <View
              style={[styles.metaRow, isMediaBubble && styles.mediaMetaRow]}
            >
              <Text style={styles.incomingTime}>
                {formatShortTime(msg.createdAt)}
              </Text>
            </View>
          </TouchableOpacity>
        </View>
      </SwipeToReplyWrapper>
    );
  };

  const shrinkDelta =
    maxUnobscuredHeightRef.current > 0 && containerLayoutHeight > 0
      ? Math.max(0, maxUnobscuredHeightRef.current - containerLayoutHeight)
      : 0;
  const keyboardAvoidingBottomPadding =
    Platform.OS === 'web'
      ? webKeyboardInset
      : Platform.OS === 'ios'
      ? 0
      : keyboardHeight > 0
      ? measuredKeyboardOverlap !== null
        ? Math.max(0, measuredKeyboardOverlap)
        : Math.max(0, keyboardHeight - shrinkDelta)
      : insets.bottom;

  const handleKeyboardContainerLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const nextH = e.nativeEvent?.layout?.height;
      if (typeof nextH !== 'number' || !Number.isFinite(nextH) || nextH <= 0) {
        return;
      }
      setContainerLayoutHeight(nextH);
      if (keyboardHeight === 0 && nextH > maxUnobscuredHeightRef.current) {
        maxUnobscuredHeightRef.current = nextH;
      }
      if (keyboardHeight > 0 && keyboardScreenYRef.current != null) {
        measureKeyboardOverlap(keyboardScreenYRef.current);
        if (isNearBottomRef.current) {
          scrollToLatest(false);
        }
      }
    },
    [keyboardHeight, measureKeyboardOverlap, scrollToLatest]
  );

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={styles.safeRoot}
    >
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View ref={keyboardContainerRef} style={styles.flex} collapsable={false}>
        <KeyboardAvoidingView
          style={[
            styles.flex,
            { paddingBottom: keyboardAvoidingBottomPadding },
          ]}
          onLayout={handleKeyboardContainerLayout}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
          testID="chat-keyboard-avoiding-view"
        >
        {/* Top Fixed Conversation Header OR Contextual Selection Action Toolbar */}
        {selectedMessage ? (
          <View
            style={[styles.toolbar, styles.selectionToolbar]}
            testID="chat-selection-toolbar"
          >
            <TouchableOpacity
              onPress={() => {
                setOverflowMenuOpen(false);
                setSelectedMessageId(null);
              }}
              style={styles.backBtn}
              accessibilityRole="button"
              accessibilityLabel="Clear message selection"
              testID="chat-selection-clear-btn"
            >
              <Ionicons
                name="arrow-back"
                size={20}
                color={theme.colors.textPrimary}
              />
            </TouchableOpacity>

            <View style={styles.roomTitleWrap}>
              <Text style={styles.selectionCountText}>1 selected</Text>
            </View>

            {!selectedMessage.deletedForEveryone ? (
              <>
                <TouchableOpacity
                  onPress={() => handleStartReply(selectedMessage)}
                  style={styles.toolbarInfoBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Reply to message"
                  testID="chat-selection-reply-btn"
                >
                  <Ionicons
                    name="arrow-undo-outline"
                    size={18}
                    color={theme.colors.textPrimary}
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    handleCopySelectedMessage().catch(() => undefined);
                  }}
                  style={styles.toolbarInfoBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Copy message"
                  testID="chat-selection-copy-btn"
                >
                  <Ionicons
                    name="copy-outline"
                    size={18}
                    color={theme.colors.textPrimary}
                  />
                </TouchableOpacity>
              </>
            ) : null}

            <TouchableOpacity
              onPress={handleOpenDeleteDialog}
              style={styles.toolbarDangerBtn}
              accessibilityRole="button"
              accessibilityLabel="Delete selected message"
              testID="chat-selection-delete-btn"
            >
              <Ionicons
                name="trash-outline"
                size={18}
                color={theme.colors.danger}
              />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setOverflowMenuOpen(true)}
              style={styles.toolbarInfoBtn}
              accessibilityRole="button"
              accessibilityLabel="Message actions menu"
              testID="chat-selection-menu-btn"
            >
              <Ionicons
                name="ellipsis-vertical"
                size={18}
                color={theme.colors.textPrimary}
              />
            </TouchableOpacity>
          </View>
        ) : (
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
              onPress={() => setClearChatModalOpen(true)}
              style={styles.toolbarDangerBtn}
              accessibilityRole="button"
              accessibilityLabel="Delete chat"
              testID="chat-clear-chat-btn"
            >
              <Ionicons
                name="trash-outline"
                size={18}
                color={theme.colors.danger}
              />
            </TouchableOpacity>
          </View>
        )}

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
              <ChatMessagesSkeleton />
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
              onScrollBeginDrag={() => {
                hasUserInteractedScrollRef.current = true;
                isInitialBottomPinningRef.current = false;
                initialPinExpireAtRef.current = 0;
                programmaticRestoreUntilRef.current = 0;
                pendingRestorePosRef.current = null;
                restoreDoneRef.current = true;
              }}
              onContentSizeChange={handleContentSizeChange}
              onViewableItemsChanged={onViewableItemsChanged}
              onScrollToIndexFailed={(info) => {
                flatListRef.current?.scrollToOffset({
                  offset: Math.max(0, info.averageItemLength * info.index),
                  animated: !pendingRestoreRetryIndexRef.current,
                });
                if (pendingRestoreRetryIndexRef.current === info.index) {
                  setTimeout(() => {
                    if (hasUserInteractedScrollRef.current) return;
                    try {
                      flatListRef.current?.scrollToIndex({
                        index: info.index,
                        animated: false,
                        viewPosition: 0,
                      });
                    } catch {
                      // Layout still settling
                    } finally {
                      pendingRestoreRetryIndexRef.current = null;
                    }
                  }, 60);
                }
              }}
              viewabilityConfig={viewabilityConfigRef.current}
              initialNumToRender={40}
              maxToRenderPerBatch={16}
              windowSize={11}
              scrollEventThrottle={120}
              testID="chat-messages-list"
              keyboardShouldPersistTaps="always"
              maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
              refreshControl={
                <RefreshControl
                  refreshing={topRefreshing}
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
                hasUserInteractedScrollRef.current = true;
                isInitialBottomPinningRef.current = false;
                isNearBottomRef.current = true;
                restoreDoneRef.current = true;
                pendingRestorePosRef.current = null;
                setShowScrollToBottom(false);
                const latestMsg =
                  messages.length > 0 ? messages[messages.length - 1] : null;
                if (latestMsg) {
                  lastVisibleAnchorRef.current = {
                    messageId: latestMsg.id,
                    messageSeq:
                      latestMsg.messageSeq > 0 ? latestMsg.messageSeq : null,
                  };
                }
                flushSaveReadingPosition();
                scrollToLatest(true);
              }}
              style={[styles.scrollBottomBtn, theme.shadows.floating]}
              accessibilityLabel="Scroll to latest message"
              testID="chat-scroll-bottom-btn"
            >
              <Ionicons
                name="chevron-down"
                size={20}
                color={theme.colors.accentPrimary}
              />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Isolated Memoized Composer & Reply Bar */}
        <ChatComposerBar
          roomName={roomName}
          isCompactHeight={isCompactHeight}
          bottomInsetWhenClosed={insets.bottom}
          isKeyboardOpen={keyboardHeight > 0 || webKeyboardInset > 0}
          replyingToMessage={replyingToMessage}
          onCancelReply={handleCancelReply}
          onOpenPhotoModal={handleOpenPhotoModal}
          onOpenPinModal={handleOpenPinModal}
          onSendMessageText={handleSendText}
          onContentHeightGrow={handleComposerContentGrow}
          composerInputRef={inputRef}
          theme={theme}
          styles={styles}
        />
        </KeyboardAvoidingView>
      </View>

      {/* Contextual Three-Dot Overflow Menu (Info / Reply / Copy — Delete stays outside) */}
      <Modal
        transparent
        visible={overflowMenuOpen && Boolean(selectedMessage)}
        animationType="fade"
        onRequestClose={() => setOverflowMenuOpen(false)}
      >
        <TouchableWithoutFeedback onPress={() => setOverflowMenuOpen(false)}>
          <View style={styles.overflowBackdrop} testID="chat-overflow-menu">
            <TouchableWithoutFeedback>
              <View style={[styles.overflowCard, theme.shadows.floating]}>
                {canInspectSelectedInfo ? (
                  <TouchableOpacity
                    activeOpacity={0.78}
                    onPress={handleOpenMessageInfo}
                    style={styles.overflowItem}
                    accessibilityRole="button"
                    accessibilityLabel="Message info"
                    testID="chat-menu-info-btn"
                  >
                    <Ionicons
                      name="information-circle-outline"
                      size={18}
                      color={theme.colors.textPrimary}
                    />
                    <Text style={styles.overflowItemText}>Info</Text>
                  </TouchableOpacity>
                ) : null}
                {canInspectSelectedInfo &&
                selectedMessage &&
                !selectedMessage.deletedForEveryone ? (
                  <View style={styles.overflowDivider} />
                ) : null}
                {selectedMessage && !selectedMessage.deletedForEveryone ? (
                  <>
                    <TouchableOpacity
                      activeOpacity={0.78}
                      onPress={() => handleStartReply(selectedMessage)}
                      style={styles.overflowItem}
                      accessibilityRole="button"
                      accessibilityLabel="Reply"
                      testID="chat-menu-reply-btn"
                    >
                      <Ionicons
                        name="arrow-undo-outline"
                        size={18}
                        color={theme.colors.textPrimary}
                      />
                      <Text style={styles.overflowItemText}>Reply</Text>
                    </TouchableOpacity>
                    <View style={styles.overflowDivider} />
                    <TouchableOpacity
                      activeOpacity={0.78}
                      onPress={() => {
                        handleCopySelectedMessage().catch(() => undefined);
                      }}
                      style={styles.overflowItem}
                      accessibilityRole="button"
                      accessibilityLabel="Copy"
                      testID="chat-menu-copy-btn"
                    >
                      <Ionicons
                        name="copy-outline"
                        size={18}
                        color={theme.colors.textPrimary}
                      />
                      <Text style={styles.overflowItemText}>Copy</Text>
                    </TouchableOpacity>
                  </>
                ) : null}
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* WhatsApp-Style Delete Confirmation Dialog */}
      <Modal
        transparent
        visible={deleteDialogOpen && Boolean(selectedMessage)}
        animationType="fade"
        onRequestClose={() => {
          if (!isDeletingMessage) setDeleteDialogOpen(false);
        }}
      >
        <TouchableWithoutFeedback
          onPress={() => {
            if (!isDeletingMessage) setDeleteDialogOpen(false);
          }}
        >
          <View style={styles.modalBackdrop} testID="chat-delete-dialog">
            <TouchableWithoutFeedback>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Delete message?</Text>
                <Text style={styles.modalSub}>
                  {canDeleteSelectedForEveryone
                    ? 'You can delete this message just for yourself or remove it for everyone in this room.'
                    : 'This message will be hidden only on your device.'}
                </Text>

                <View style={styles.deleteOptionStack}>
                  {canDeleteSelectedForEveryone ? (
                    <TouchableOpacity
                      activeOpacity={0.8}
                      disabled={isDeletingMessage}
                      onPress={() => {
                        handleConfirmDelete('EVERYONE').catch(() => undefined);
                      }}
                      style={styles.deleteDialogOption}
                      accessibilityRole="button"
                      testID="chat-delete-everyone-btn"
                    >
                      <Text style={styles.deleteDialogDangerText}>
                        Delete for everyone
                      </Text>
                    </TouchableOpacity>
                  ) : null}

                  <TouchableOpacity
                    activeOpacity={0.8}
                    disabled={isDeletingMessage}
                    onPress={() => {
                      handleConfirmDelete('ME').catch(() => undefined);
                    }}
                    style={styles.deleteDialogOption}
                    accessibilityRole="button"
                    testID="chat-delete-me-btn"
                  >
                    <Text style={styles.deleteDialogDangerText}>
                      Delete for me
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    activeOpacity={0.8}
                    disabled={isDeletingMessage}
                    onPress={() => setDeleteDialogOpen(false)}
                    style={[
                      styles.deleteDialogOption,
                      styles.deleteDialogCancelOption,
                    ]}
                    accessibilityRole="button"
                    testID="chat-delete-cancel-btn"
                  >
                    <Text style={styles.deleteDialogCancelText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      {/* Camera & Gallery Upload Modal */}
      <ChatMediaPickerModal
        visible={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        onUploadedAndSend={handleUploadedPhotoSend}
        onUploadedMediaAndSend={handleUploadedMediaSend}
      />

      {/* Visible Delete / Clear Chat Confirmation Modal */}
      <ConfirmModal
        visible={clearChatModalOpen}
        title="Delete chat history?"
        message={`All current messages in "${roomName}" will be removed from your device. Other members in this room will still keep their conversation.`}
        confirmLabel={isClearingChat ? 'Deleting...' : 'Delete for me'}
        cancelLabel="Cancel"
        destructive
        onCancel={() => {
          if (!isClearingChat) setClearChatModalOpen(false);
        }}
        onConfirm={() => {
          handleConfirmClearChat().catch(() => undefined);
        }}
      />

      {/* Destination Search / Autocomplete & Location Pin Picker Modal */}
      <DestinationPickerModal
        visible={pinModalOpen}
        roomId={roomId}
        currentUserMember={
          members.find((m) => m.userId === activeUser.id) ?? null
        }
        currentCoordinates={
          locationCtx?.currentLocation
            ? {
                latitude: locationCtx.currentLocation.latitude,
                longitude: locationCtx.currentLocation.longitude,
              }
            : null
        }
        currentAccuracyMeters={locationCtx?.currentLocation?.accuracy ?? null}
        onClose={() => setPinModalOpen(false)}
        onConfirmDestination={handleConfirmDestination}
        onConfirmCurrentGpsPin={handleSendCurrentGpsPin}
      />

      <ChatImageViewerModal
        visible={Boolean(viewerImage)}
        image={viewerImage}
        onClose={() => setViewerImage(null)}
      />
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
    selectionToolbar: {
      backgroundColor: theme.colors.backgroundCard,
      borderBottomColor: theme.colors.accentOrange,
    },
    selectionCountText: {
      ...theme.typography.h3,
      color: theme.colors.textPrimary,
      fontWeight: '700',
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
    toolbarDangerBtn: {
      width: 36,
      height: 36,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.danger + '44',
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
      marginBottom: 10,
    },
    incomingRow: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: spacing.sm,
      marginBottom: 10,
    },
    groupedRowTight: {
      marginBottom: 3,
    },
    selectedRowHighlight: {
      backgroundColor: theme.colors.accentSoft,
      borderRadius: radius.md,
      marginHorizontal: -spacing.xs,
      paddingHorizontal: spacing.xs,
      paddingVertical: 2,
    },
    avatarSlot: {
      width: 28,
      alignItems: 'center',
    },
    bubble: {
      maxWidth: '82%',
      borderRadius: radius.lg + 2,
      borderWidth: 1,
      paddingHorizontal: 13,
      paddingVertical: 8,
      flexShrink: 1,
    },
    mediaBubble: {
      paddingHorizontal: 5,
      paddingTop: 5,
      paddingBottom: 6,
    },
    selectedBubble: {
      borderColor: theme.colors.accentOrange,
      borderWidth: 1.5,
    },
    outgoingBubble: {
      backgroundColor: theme.colors.chatOutgoingBg,
      borderColor: theme.colors.chatOutgoingBorder,
      borderBottomRightRadius: 4,
    },
    outgoingGroupedBubble: {
      borderBottomRightRadius: radius.lg + 2,
    },
    failedBubble: {
      borderColor: theme.colors.danger,
    },
    incomingBubble: {
      backgroundColor: theme.colors.chatIncomingBg,
      borderColor: theme.colors.chatIncomingBorder,
      borderBottomLeftRadius: 4,
    },
    incomingGroupedBubble: {
      borderBottomLeftRadius: radius.lg + 2,
    },
    senderName: {
      ...theme.typography.overline,
      color: theme.colors.accentPrimary,
      marginBottom: 3,
    },
    mediaSenderName: {
      paddingHorizontal: 6,
      paddingTop: 2,
    },
    outgoingText: {
      color: theme.colors.chatOutgoingText,
      fontSize: 15,
      lineHeight: 21,
      flexShrink: 1,
    },
    incomingText: {
      color: theme.colors.chatIncomingText,
      fontSize: 15,
      lineHeight: 21,
      flexShrink: 1,
    },
    deletedMessageRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    deletedMessageText: {
      fontStyle: 'italic',
      flexShrink: 1,
    },
    deletedOutgoingText: {
      color: theme.colors.chatOutgoingMeta,
    },
    deletedIncomingText: {
      color: theme.colors.textMuted,
    },
    mediaContentWrap: {
      gap: 6,
    },
    mediaCaptionText: {
      paddingHorizontal: 7,
      paddingTop: 2,
    },
    metaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 4,
      marginTop: 4,
    },
    mediaMetaRow: {
      paddingHorizontal: 7,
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
      alignItems: 'flex-end',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.sm,
      backgroundColor: theme.colors.backgroundSecondary,
      borderTopWidth: 1,
      borderTopColor: theme.colors.borderSubtle,
      width: '100%',
    },
    replyQuoteBox: {
      flexDirection: 'row',
      alignItems: 'stretch',
      borderRadius: radius.sm + 2,
      overflow: 'hidden',
      marginBottom: 6,
      paddingVertical: 6,
      paddingRight: 10,
    },
    replyQuoteOutgoing: {
      backgroundColor: theme.isDark
        ? 'rgba(24, 25, 27, 0.08)'
        : 'rgba(255, 255, 255, 0.14)',
    },
    replyQuoteIncoming: {
      backgroundColor: theme.colors.backgroundElevated,
    },
    replyQuoteStripe: {
      width: 3.5,
      borderRadius: 2,
      backgroundColor: theme.colors.accentOrange,
      marginRight: 8,
    },
    replyQuoteBody: {
      flexShrink: 1,
      gap: 2,
    },
    replyQuoteSender: {
      ...theme.typography.caption,
      fontWeight: '700',
      color: theme.colors.accentPrimary,
    },
    replyQuoteSenderOutgoing: {
      color: theme.colors.onPrimary,
    },
    replyQuotePreview: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    replyQuotePreviewOutgoing: {
      color: theme.colors.chatOutgoingMeta,
    },
    replyComposerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: theme.colors.backgroundCard,
      borderTopWidth: 1,
      borderTopColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: spacing.xs + 2,
      gap: spacing.sm,
    },
    replyComposerStripe: {
      width: 3.5,
      alignSelf: 'stretch',
      borderRadius: 2,
      backgroundColor: theme.colors.accentPrimary,
    },
    replyComposerBody: {
      flex: 1,
      gap: 2,
    },
    replyComposerSender: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
    replyComposerPreview: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    replyCancelBtn: {
      padding: 6,
      borderRadius: radius.full,
    },
    attachBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    inputShell: {
      flex: 1,
      minWidth: 0,
      flexShrink: 1,
      backgroundColor: theme.colors.chatInputBg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      borderRadius: radius.xl,
      paddingHorizontal: spacing.gutterMd,
      paddingVertical: Platform.OS === 'ios' ? 8 : 7,
      minHeight: 42,
      maxHeight: 132,
      justifyContent: 'center',
      overflow: 'hidden',
    },
    inputShellCompact: {
      maxHeight: 88,
      paddingVertical: 5,
    },
    composerInput: {
      width: '100%',
      color: theme.colors.textPrimary,
      fontSize: 15,
      lineHeight: 20,
      paddingTop: Platform.OS === 'ios' ? 3 : 2,
      paddingBottom: Platform.OS === 'ios' ? 3 : 2,
      paddingHorizontal: 0,
      margin: 0,
      minHeight: 24,
      maxHeight: 112,
      textAlignVertical: 'top',
      includeFontPadding: false,
    },
    composerInputCompact: {
      maxHeight: 72,
    },
    sendBtn: {
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentPrimary,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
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
    overflowBackdrop: {
      flex: 1,
      backgroundColor: 'transparent',
      alignItems: 'flex-end',
      paddingTop: 58,
      paddingRight: spacing.gutterMd,
    },
    overflowCard: {
      minWidth: 168,
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      overflow: 'hidden',
    },
    overflowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: 13,
    },
    overflowDivider: {
      height: 1,
      backgroundColor: theme.colors.borderSubtle,
    },
    overflowItemText: {
      ...theme.typography.body,
      color: theme.colors.textPrimary,
      fontWeight: '600',
    },
    overflowDeleteText: {
      ...theme.typography.body,
      color: theme.colors.danger,
      fontWeight: '600',
    },
    deleteOptionStack: {
      gap: 4,
      marginTop: spacing.xs,
    },
    deleteDialogOption: {
      paddingVertical: 12,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
      alignItems: 'flex-end',
    },
    deleteDialogCancelOption: {
      marginTop: 2,
    },
    deleteDialogDangerText: {
      ...theme.typography.body,
      color: theme.colors.danger,
      fontWeight: '700',
    },
    deleteDialogCancelText: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      fontWeight: '600',
    },
  });
