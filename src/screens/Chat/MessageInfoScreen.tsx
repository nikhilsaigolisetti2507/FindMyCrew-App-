import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  AppHeader,
  Avatar,
  EmptyState,
  MemberRowsSkeleton,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import {
  MessageReceiptRecipient,
  RoomMessageInfo,
  RootStackParamList,
} from '../../types';
import { useChat, useCrew, useTheme } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import { formatShortTime } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'MessageInfo'>;

function formatReceiptTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';

  const now = new Date();
  const isToday =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    parsed.getFullYear() === yesterday.getFullYear() &&
    parsed.getMonth() === yesterday.getMonth() &&
    parsed.getDate() === yesterday.getDate();

  const time = formatShortTime(iso);
  if (isToday) {
    return `Today, ${time}`;
  }
  if (isYesterday) {
    return `Yesterday, ${time}`;
  }
  const datePart = parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
  return `${datePart}, ${time}`;
}

export const MessageInfoScreen: React.FC<Props> = ({ route }) => {
  const { roomId, messageId } = route.params;
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { getRoomById } = useCrew();
  const {
    messagesByRoomId,
    getRoomMessageInfo,
    subscribeRoomChatEvents,
  } = useChat();

  const cachedMessage = useMemo(
    () => (messagesByRoomId[roomId] ?? []).find((m) => m.id === messageId) ?? null,
    [messageId, messagesByRoomId, roomId]
  );

  const [info, setInfo] = useState<RoomMessageInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const fetchInfo = useCallback(
    async (options: { refresh?: boolean; silent?: boolean } = {}) => {
      if (options.refresh) {
        setIsRefreshing(true);
      } else if (!options.silent) {
        setIsLoading(true);
      }
      if (!options.silent) {
        setLoadError(null);
      }
      try {
        const result = await getRoomMessageInfo(roomId, messageId);
        if (!isMountedRef.current) return;
        setInfo(result);
        setLoadError(null);
      } catch (err) {
        if (!isMountedRef.current) return;
        if (!options.silent) {
          setLoadError(
            err instanceof Error
              ? err
              : new Error('Unable to load message info.')
          );
        }
      } finally {
        if (isMountedRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [getRoomMessageInfo, messageId, roomId]
  );

  useEffect(() => {
    fetchInfo().catch(() => undefined);
  }, [fetchInfo]);

  useEffect(() => {
    const unsubscribe = subscribeRoomChatEvents(roomId, (event) => {
      if (
        event.eventType === 'READ_RECEIPT' ||
        event.eventType === 'DELIVERY_RECEIPT' ||
        (event.eventType === 'MESSAGE_DELETED' &&
          event.messageDeleted?.messageId === messageId)
      ) {
        fetchInfo({ silent: true }).catch(() => undefined);
      }
    });
    return unsubscribe;
  }, [fetchInfo, messageId, roomId, subscribeRoomChatEvents]);

  const room = getRoomById(roomId);

  const displayContent = info
    ? info.deletedForEveryone
      ? 'This message was deleted'
      : info.content
    : cachedMessage?.deletedForEveryone
    ? 'This message was deleted'
    : cachedMessage?.content ?? '';

  const isDeleted =
    info?.deletedForEveryone ?? Boolean(cachedMessage?.deletedForEveryone);
  const sentAt = info?.sentAt ?? cachedMessage?.createdAt ?? '';
  const deliveryStatus =
    info?.deliveryStatus ?? cachedMessage?.deliveryStatus ?? 'SENT';

  const renderRecipientRow = (
    recipient: MessageReceiptRecipient,
    kind: 'READ' | 'DELIVERED',
    isLast: boolean
  ) => {
    const timestampIso =
      kind === 'READ' ? recipient.readAt : recipient.deliveredAt;
    return (
      <View
        key={recipient.userId}
        style={[styles.recipientRow, isLast && styles.recipientRowLast]}
        testID={`message-info-${kind.toLowerCase()}-${recipient.userId}`}
      >
        <Avatar
          initials={recipient.avatarInitials}
          color={recipient.avatarColor}
          imageUrl={recipient.profileImageUrl}
          size={40}
        />
        <View style={styles.recipientMain}>
          <Text style={styles.recipientName} numberOfLines={1}>
            {recipient.fullName}
          </Text>
          <Text style={styles.recipientSub} numberOfLines={1}>
            @{recipient.username}
          </Text>
        </View>
        <View style={styles.recipientTimeBlock}>
          <Text style={styles.recipientTimeLabel}>
            {kind === 'READ' ? 'Seen' : 'Delivered'}
          </Text>
          <Text style={styles.recipientTimeValue}>
            {formatReceiptTimestamp(timestampIso)}
          </Text>
        </View>
      </View>
    );
  };

  return (
    <ScreenContainer
      scrollable
      padded={false}
      edges={['top', 'bottom', 'left', 'right']}
      refreshControl={
        <RefreshControl
          refreshing={isRefreshing}
          onRefresh={() => {
            fetchInfo({ refresh: true }).catch(() => undefined);
          }}
          tintColor={theme.colors.accentOrange}
        />
      }
    >
      <View style={styles.headerContainer}>
        <AppHeader
          title="Message info"
          subtitle={room?.name}
          showBack
        />
      </View>

      {/* Original Message Preview + Sent Timestamp */}
      <View style={styles.previewBand}>
        <View style={styles.outgoingPreviewBubble}>
          {!isDeleted && info?.messageType === 'IMAGE' ? (
            <View style={styles.attachmentTag}>
              <Ionicons
                name="image-outline"
                size={13}
                color={theme.colors.chatOutgoingText}
              />
              <Text style={styles.attachmentTagText}>Photo</Text>
            </View>
          ) : null}

          {!isDeleted && info?.messageType === 'LOCATION_PIN' ? (
            <View style={styles.attachmentTag}>
              <Ionicons
                name="location-outline"
                size={13}
                color={theme.colors.chatOutgoingText}
              />
              <Text style={styles.attachmentTagText}>
                {info.placeLabel || 'Meetup Pin'}
              </Text>
            </View>
          ) : null}

          <View style={styles.previewMessageRow}>
            {isDeleted ? (
              <Ionicons
                name="ban-outline"
                size={15}
                color={theme.colors.chatOutgoingMeta}
                style={styles.deletedPreviewIcon}
              />
            ) : null}
            <Text
              style={[
                styles.previewContentText,
                isDeleted && styles.previewDeletedText,
              ]}
            >
              {displayContent}
            </Text>
          </View>

          <View style={styles.previewMetaRow}>
            <Text style={styles.previewTimeText}>
              {sentAt ? formatReceiptTimestamp(sentAt) : '—'}
            </Text>
            <Ionicons
              name={deliveryStatus === 'SENT' ? 'checkmark' : 'checkmark-done'}
              size={15}
              color={
                deliveryStatus === 'READ'
                  ? theme.colors.chatReadTick
                  : theme.colors.chatOutgoingMeta
              }
            />
          </View>
        </View>
      </View>

      {isLoading && !info ? (
        <MemberRowsSkeleton count={3} testID="message-info-skeleton" />
      ) : loadError && !info ? (
        <View style={styles.errorStateWrap}>
          <EmptyState
            icon="alert-circle-outline"
            title={getApiErrorBannerTitle(loadError)}
            description={loadError.message}
          />
          <SecondaryButton
            title="Try Again"
            onPress={() => {
              fetchInfo().catch(() => undefined);
            }}
          />
        </View>
      ) : info ? (
        <View style={styles.sectionsWrap}>
          {/* Read by */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleRow}>
                <Ionicons
                  name="checkmark-done"
                  size={17}
                  color={theme.colors.chatReadTick}
                />
                <Text style={styles.sectionTitle}>Read by</Text>
              </View>
              <Text style={styles.sectionCount}>{info.readBy.length}</Text>
            </View>

            <View style={styles.sectionList}>
              {info.readBy.length === 0 ? (
                <Text
                  style={styles.emptySectionText}
                  testID="message-info-read-empty"
                >
                  No one has read this message yet
                </Text>
              ) : (
                info.readBy.map((item, index) =>
                  renderRecipientRow(
                    item,
                    'READ',
                    index === info.readBy.length - 1
                  )
                )
              )}
            </View>
          </View>

          {/* Delivered to */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleRow}>
                <Ionicons
                  name="checkmark-done"
                  size={17}
                  color={theme.colors.textMuted}
                />
                <Text style={styles.sectionTitle}>Delivered to</Text>
              </View>
              <Text style={styles.sectionCount}>{info.deliveredTo.length}</Text>
            </View>

            <View style={styles.sectionList}>
              {info.deliveredTo.length === 0 ? (
                <Text
                  style={styles.emptySectionText}
                  testID="message-info-delivered-empty"
                >
                  {info.totalRecipients === 0
                    ? 'No other members in this room yet'
                    : info.readBy.length >= info.totalRecipients
                    ? 'All recipients have read this message'
                    : 'Not yet delivered to remaining members'}
                </Text>
              ) : (
                info.deliveredTo.map((item, index) =>
                  renderRecipientRow(
                    item,
                    'DELIVERED',
                    index === info.deliveredTo.length - 1
                  )
                )
              )}
            </View>
          </View>
        </View>
      ) : null}
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    headerContainer: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
    },
    previewBand: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      backgroundColor: theme.colors.backgroundSecondary,
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'flex-end',
    },
    outgoingPreviewBubble: {
      maxWidth: '88%',
      backgroundColor: theme.colors.chatOutgoingBg,
      borderRadius: radius.lg,
      borderBottomRightRadius: 4,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      gap: 6,
    },
    attachmentTag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    attachmentTagText: {
      ...theme.typography.caption,
      color: theme.colors.chatOutgoingMeta,
      fontWeight: '600',
    },
    previewMessageRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    deletedPreviewIcon: {
      marginTop: 1,
    },
    previewContentText: {
      ...theme.typography.body,
      color: theme.colors.chatOutgoingText,
      lineHeight: 21,
      flexShrink: 1,
    },
    previewDeletedText: {
      fontStyle: 'italic',
      color: theme.colors.chatOutgoingMeta,
    },
    previewMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 5,
    },
    previewTimeText: {
      ...theme.typography.caption,
      color: theme.colors.chatOutgoingMeta,
      fontSize: 11,
    },
    centerState: {
      paddingVertical: spacing.xl,
      alignItems: 'center',
      gap: spacing.sm,
    },
    stateLabel: {
      ...theme.typography.bodySmall,
      color: theme.colors.textSecondary,
    },
    errorStateWrap: {
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.lg,
      gap: spacing.md,
    },
    sectionsWrap: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.lg,
    },
    section: {
      gap: spacing.xs,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 2,
      paddingVertical: 4,
    },
    sectionTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    sectionTitle: {
      ...theme.typography.body,
      color: theme.colors.textPrimary,
      fontWeight: '700',
    },
    sectionCount: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontWeight: '700',
    },
    sectionList: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      overflow: 'hidden',
    },
    emptySectionText: {
      ...theme.typography.bodySmall,
      color: theme.colors.textMuted,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
    },
    recipientRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 4,
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.borderSubtle,
    },
    recipientRowLast: {
      borderBottomWidth: 0,
    },
    recipientMain: {
      flex: 1,
      minWidth: 0,
      gap: 2,
    },
    recipientName: {
      ...theme.typography.body,
      color: theme.colors.textPrimary,
      fontWeight: '600',
    },
    recipientSub: {
      ...theme.typography.caption,
      color: theme.colors.textMuted,
    },
    recipientTimeBlock: {
      alignItems: 'flex-end',
      gap: 2,
    },
    recipientTimeLabel: {
      ...theme.typography.caption,
      color: theme.colors.textMuted,
      fontSize: 10,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    recipientTimeValue: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontWeight: '600',
    },
  });
