import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import {
  resolveAndroidInstallUrl as resolveAndroidApkUrlFromService,
  triggerAndroidApkDownload,
} from '../../services/app/androidDownload';

/**
 * Legacy localStorage key from earlier builds.
 * Dismissal must NEVER be persisted here; we only clear stale entries on web mount.
 */
export const WEB_INSTALL_DISMISSED_KEY = 'findmycrew_web_install_banner_dismissed';

// Resets to false automatically on every full browser page reload while remaining
// true across normal React re-renders / SPA navigation within the same page session.
let dismissedInCurrentPageSession = false;

export function resetWebInstallBannerSession(): void {
  dismissedInCurrentPageSession = false;
}

export function resolveAndroidInstallUrl(): string | null {
  return resolveAndroidApkUrlFromService();
}

function clearLegacyPersistentDismissal(): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    window.localStorage?.removeItem?.(WEB_INSTALL_DISMISSED_KEY);
  } catch {
    // Ignore storage access errors in private browsing modes
  }
}

export const WebAppInstallBanner: React.FC = () => {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const isCompactWidth = width < 480;
  const styles = useMemo(() => createStyles(theme, isCompactWidth), [theme, isCompactWidth]);

  const [sessionDismissed, setSessionDismissed] = useState<boolean>(
    () => dismissedInCurrentPageSession
  );
  const [isCheckingDownload, setIsCheckingDownload] = useState(false);
  const [downloadFeedback, setDownloadFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') {
      clearLegacyPersistentDismissal();
    }
  }, []);

  if (Platform.OS !== 'web' || sessionDismissed) {
    return null;
  }

  const handleDismissForSession = () => {
    dismissedInCurrentPageSession = true;
    setSessionDismissed(true);
    setDownloadFeedback(null);
  };

  const handleDownloadAndroidApp = async () => {
    if (isCheckingDownload) return;
    setIsCheckingDownload(true);
    setDownloadFeedback(null);
    try {
      const result = await triggerAndroidApkDownload();
      if (!result.started) {
        setDownloadFeedback(
          result.reason ||
            'Android APK download is not available right now. Check the About page or try again later.'
        );
      }
    } finally {
      setIsCheckingDownload(false);
    }
  };

  return (
    <View
      style={styles.banner}
      testID="web-android-install-banner"
      accessibilityRole="alert"
    >
      <View style={styles.topRow}>
        <View style={styles.iconBadge}>
          <Ionicons
            name="logo-android"
            size={20}
            color={theme.colors.accentPrimary}
          />
        </View>
        <View style={styles.textBlock}>
          <Text style={styles.title}>Install FindMyCrew</Text>
          <Text style={styles.subtitle}>
            Get a better experience with live crew tracking, location sharing and group chat.
          </Text>
        </View>
        <TouchableOpacity
          onPress={handleDismissForSession}
          hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
          style={styles.closeBtn}
          accessibilityLabel="Close installation banner"
          accessibilityRole="button"
          testID="web-install-close-btn"
        >
          <Ionicons name="close" size={18} color={theme.colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {downloadFeedback ? (
        <View style={styles.unavailableNotice} testID="web-install-unavailable-note">
          <Ionicons
            name="alert-circle-outline"
            size={15}
            color={theme.colors.warning}
          />
          <Text style={styles.unavailableText}>{downloadFeedback}</Text>
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        <TouchableOpacity
          onPress={handleDismissForSession}
          style={styles.secondaryBtn}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel="Maybe Later"
          testID="web-install-later-btn"
        >
          <Text style={styles.secondaryBtnText}>Maybe Later</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDownloadAndroidApp}
          disabled={isCheckingDownload}
          style={[styles.primaryBtn, isCheckingDownload && styles.primaryBtnDisabled]}
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityLabel="Download Android App"
          testID="web-install-cta-btn"
        >
          {isCheckingDownload ? (
            <ActivityIndicator size="small" color={theme.colors.onPrimary} />
          ) : (
            <Ionicons
              name="download-outline"
              size={15}
              color={theme.colors.onPrimary}
            />
          )}
          <Text style={styles.primaryBtnText}>
            {isCheckingDownload ? 'Preparing APK...' : 'Download Android App'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme, isCompactWidth: boolean) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: spacing.md,
      marginTop: spacing.sm,
      marginBottom: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 4,
      borderRadius: radius.lg,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      gap: spacing.sm,
      ...theme.shadows.card,
    },
    topRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm,
    },
    iconBadge: {
      width: 36,
      height: 36,
      borderRadius: 18,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 2,
    },
    textBlock: {
      flex: 1,
      gap: 3,
    },
    title: {
      ...theme.typography.labelLg,
      color: theme.colors.textPrimary,
      fontWeight: '700',
    },
    subtitle: {
      ...theme.typography.bodySm,
      color: theme.colors.textSecondary,
      lineHeight: 18,
    },
    closeBtn: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    unavailableNotice: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.warningSoft,
      borderWidth: 1,
      borderColor: theme.colors.warning + '44',
    },
    unavailableText: {
      ...theme.typography.caption,
      color: theme.colors.textPrimary,
      flex: 1,
      lineHeight: 17,
    },
    actionsRow: {
      flexDirection: isCompactWidth ? 'column-reverse' : 'row',
      alignItems: isCompactWidth ? 'stretch' : 'center',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: 2,
    },
    secondaryBtn: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 4,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
      backgroundColor: theme.colors.secondarySurface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryBtnText: {
      ...theme.typography.label,
      color: theme.colors.textSecondary,
    },
    primaryBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 4,
      borderRadius: radius.md,
      backgroundColor: theme.colors.accentPrimary,
    },
    primaryBtnDisabled: {
      opacity: 0.72,
    },
    primaryBtnText: {
      ...theme.typography.label,
      color: theme.colors.onPrimary,
      fontWeight: '700',
    },
  });
