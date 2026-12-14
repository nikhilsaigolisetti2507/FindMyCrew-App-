import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ChatConnectionNotice } from '../../context/ChatContext';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../hooks';

interface ChatConnectionBannerProps {
  notice: ChatConnectionNotice;
  retryAttempt?: number;
  maxRetries?: number;
  onRetry?: () => void;
  compact?: boolean;
}

export const ChatConnectionBanner: React.FC<ChatConnectionBannerProps> = ({
  notice,
  retryAttempt = 0,
  maxRetries = 6,
  onRetry,
  compact = false,
}) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  if (!notice) {
    return null;
  }

  if (notice === 'CONNECTED') {
    return (
      <View
        style={[styles.bannerOnline, compact && styles.compactBanner]}
        testID="chat-conn-banner-connected"
      >
        <Ionicons
          name="checkmark-circle"
          size={15}
          color={theme.colors.onSuccessSoft}
        />
        <Text style={styles.bannerOnlineText}>Connected</Text>
      </View>
    );
  }

  if (notice === 'OFFLINE') {
    return (
      <View
        style={[styles.bannerWarning, compact && styles.compactBanner]}
        testID="chat-conn-banner-offline"
      >
        <Ionicons
          name="cloud-offline-outline"
          size={15}
          color={theme.colors.onWarningSoft}
        />
        <Text style={styles.bannerWarningText}>
          You&apos;re offline. Check your internet connection.
        </Text>
      </View>
    );
  }

  if (notice === 'CONNECTING') {
    return (
      <View
        style={[styles.bannerInfo, compact && styles.compactBanner]}
        testID="chat-conn-banner-connecting"
      >
        <ActivityIndicator size="small" color={theme.colors.onPrimarySoft} />
        <Text style={styles.bannerInfoText}>Connecting to live chat...</Text>
      </View>
    );
  }

  if (notice === 'RECONNECTING') {
    const attemptSuffix =
      retryAttempt > 0 ? ` (Attempt ${retryAttempt}/${maxRetries})` : '';
    return (
      <View
        style={[styles.bannerWarning, compact && styles.compactBanner]}
        testID="chat-conn-banner-reconnecting"
      >
        <ActivityIndicator size="small" color={theme.colors.onWarningSoft} />
        <Text style={styles.bannerWarningText}>
          {`Reconnecting to live chat...${attemptSuffix}`}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.bannerError, compact && styles.compactBanner]}
      testID="chat-conn-banner-failed"
    >
      <Ionicons
        name="alert-circle-outline"
        size={15}
        color={theme.colors.danger}
      />
      <Text style={styles.bannerErrorText}>
        Connection Failed • Live updates paused
      </Text>
      {onRetry ? (
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={onRetry}
          style={styles.retryPill}
          accessibilityRole="button"
          accessibilityLabel="Retry live chat connection"
          testID="chat-ws-retry-btn"
        >
          <Ionicons name="refresh" size={13} color={theme.colors.danger} />
          <Text style={styles.retryPillText}>Retry</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    compactBanner: {
      borderRadius: 0,
      borderLeftWidth: 0,
      borderRightWidth: 0,
      borderTopWidth: 0,
      marginBottom: 0,
    },
    bannerInfo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.colors.accentSoft,
      borderWidth: 1,
      borderColor: theme.colors.accentBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 8,
      marginBottom: spacing.sm + 2,
    },
    bannerInfoText: {
      color: theme.colors.onPrimarySoft,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    bannerWarning: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.colors.warningSoft,
      borderWidth: 1,
      borderColor: theme.colors.warningBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 8,
      marginBottom: spacing.sm + 2,
    },
    bannerWarningText: {
      color: theme.colors.onWarningSoft,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    bannerOnline: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.colors.successSoft,
      borderWidth: 1,
      borderColor: theme.colors.successBorder,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 8,
      marginBottom: spacing.sm + 2,
    },
    bannerOnlineText: {
      color: theme.colors.onSuccessSoft,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    bannerError: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: theme.colors.dangerSoft,
      borderWidth: 1,
      borderColor: theme.colors.danger,
      borderRadius: radius.md,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 8,
      marginBottom: spacing.sm + 2,
    },
    bannerErrorText: {
      color: theme.colors.danger,
      fontSize: 12,
      fontWeight: '600',
      flex: 1,
    },
    retryPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.danger,
      borderRadius: radius.full,
      paddingHorizontal: 10,
      paddingVertical: 4,
    },
    retryPillText: {
      color: theme.colors.danger,
      fontSize: 11,
      fontWeight: '700',
    },
  });
