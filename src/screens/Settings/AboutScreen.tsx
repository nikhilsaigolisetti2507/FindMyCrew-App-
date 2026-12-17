import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppHeader, BrandLogo, PrimaryButton, ScreenContainer } from '../../components';
import { APP_INFO } from '../../constants/app';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../hooks';
import {
  AndroidApkAvailability,
  checkAndroidApkAvailability,
  triggerAndroidApkDownload,
} from '../../services/app/androidDownload';
import { AppTheme, radius, spacing } from '../../theme';
import { RootStackParamList } from '../../types';

type Props = NativeStackScreenProps<RootStackParamList, 'About'>;

const INSTALL_STEPS = [
  {
    step: '1',
    title: 'Download FindMyCrew.apk',
    description: 'Tap Download Android App above to save the verified FindMyCrew release package.',
  },
  {
    step: '2',
    title: 'Open the APK file',
    description: 'Tap FindMyCrew.apk from your browser Downloads list or Android notification shade.',
  },
  {
    step: '3',
    title: 'Allow installation & launch',
    description: 'If prompted by Android, allow installing from this browser, confirm Install, and sign in.',
  },
];

function formatBytesToMb(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(1)} MB`;
}

export const AboutScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const { isAuthenticated } = useAuth();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [availability, setAvailability] = useState<AndroidApkAvailability | null>(null);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'info' | 'warning' | 'success';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setIsLoadingMeta(true);
      const info = await checkAndroidApkAvailability();
      if (!active) return;
      setAvailability(info);
      setIsLoadingMeta(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleBackPress = useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
    } else {
      navigation.navigate(isAuthenticated ? 'MainTabs' : 'Login');
    }
  }, [isAuthenticated, navigation]);

  const handleDownload = useCallback(async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    setStatusMessage(null);
    try {
      const result = await triggerAndroidApkDownload();
      if (result.started) {
        setStatusMessage({
          type: 'success',
          text: `Downloading ${result.filename}... Check your browser Downloads to install.`,
        });
      } else {
        setStatusMessage({
          type: 'warning',
          text:
            result.reason ||
            'Android APK download is currently unavailable. Please try again later.',
        });
      }
    } finally {
      setIsDownloading(false);
    }
  }, [isDownloading]);

  const formattedSize = formatBytesToMb(availability?.sizeBytes);
  const displayVersion = availability?.version || APP_INFO.version;

  return (
    <ScreenContainer scrollable>
      <AppHeader
        title="About FindMyCrew"
        subtitle={`Version ${displayVersion}`}
        onBackPress={handleBackPress}
      />

      <View style={styles.heroCard} testID="about-hero-card">
        <BrandLogo size="md" showText />
        <View style={styles.versionRow}>
          <View style={styles.versionBadge}>
            <Ionicons
              name="shield-checkmark-outline"
              size={14}
              color={theme.colors.accentPrimary}
            />
            <Text style={styles.versionBadgeText} testID="about-app-version">
              Version v{displayVersion}
            </Text>
          </View>
          <View style={styles.platformBadge}>
            <Text style={styles.platformBadgeText}>
              {Platform.OS === 'web' ? 'Web & Android' : 'Android Native'}
            </Text>
          </View>
        </View>
        <Text style={styles.heroDescription}>{APP_INFO.tagline}</Text>
      </View>

      <Text style={styles.sectionHeading}>Download Android App</Text>
      <View style={styles.card} testID="about-download-card">
        <View style={styles.downloadHeader}>
          <View style={styles.androidIconWrap}>
            <Ionicons name="logo-android" size={24} color={theme.colors.accentPrimary} />
          </View>
          <View style={styles.downloadHeaderText}>
            <Text style={styles.cardTitle}>FindMyCrew Android Release</Text>
            <Text style={styles.cardSubtitle}>
              {isLoadingMeta
                ? 'Checking package availability...'
                : availability?.available
                ? `${availability.filename} • v${displayVersion}${
                    formattedSize ? ` • ${formattedSize}` : ''
                  }`
                : 'Release APK currently unavailable on this server'}
            </Text>
          </View>
        </View>

        <Text style={styles.bodyText}>
          Install the native Android app for background crew location sharing, offline GPS sync,
          and instant push updates even when the screen is locked.
        </Text>

        {!isLoadingMeta && availability && !availability.available ? (
          <View style={styles.warningBox} testID="about-download-status">
            <Ionicons
              name="alert-circle-outline"
              size={17}
              color={theme.colors.warning}
            />
            <Text style={styles.warningText}>{availability.message}</Text>
          </View>
        ) : null}

        {statusMessage ? (
          <View
            style={
              statusMessage.type === 'success' ? styles.successBox : styles.warningBox
            }
            testID="about-download-status"
          >
            <Ionicons
              name={
                statusMessage.type === 'success'
                  ? 'checkmark-circle-outline'
                  : 'alert-circle-outline'
              }
              size={17}
              color={
                statusMessage.type === 'success'
                  ? theme.colors.success
                  : theme.colors.warning
              }
            />
            <Text style={styles.warningText}>{statusMessage.text}</Text>
          </View>
        ) : null}

        <PrimaryButton
          title="Download Android App"
          icon="download-outline"
          loading={isDownloading}
          onPress={handleDownload}
          testID="about-download-android-btn"
        />
      </View>

      <Text style={styles.sectionHeading}>Android Installation Instructions</Text>
      <View style={styles.card} testID="about-install-instructions">
        {INSTALL_STEPS.map((item, index) => (
          <View
            key={item.step}
            style={[
              styles.stepRow,
              index < INSTALL_STEPS.length - 1 && styles.stepRowBorder,
            ]}
          >
            <View style={styles.stepNumberCircle}>
              <Text style={styles.stepNumberText}>{item.step}</Text>
            </View>
            <View style={styles.stepTextBlock}>
              <Text style={styles.stepTitle}>{item.title}</Text>
              <Text style={styles.stepDescription}>{item.description}</Text>
            </View>
          </View>
        ))}
      </View>
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    heroCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      alignItems: 'center',
      gap: spacing.sm + 2,
      marginBottom: spacing.md,
    },
    versionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      marginTop: spacing.xs,
    },
    versionBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: 5,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentSoft,
    },
    versionBadgeText: {
      ...theme.typography.caption,
      color: theme.colors.accentPrimary,
      fontWeight: '700',
    },
    platformBadge: {
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: 5,
      borderRadius: radius.full,
      backgroundColor: theme.colors.secondarySurface,
    },
    platformBadgeText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontWeight: '600',
    },
    heroDescription: {
      ...theme.typography.bodySm,
      color: theme.colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
    },
    sectionHeading: {
      ...theme.typography.labelLg,
      color: theme.colors.textPrimary,
      marginTop: spacing.sm,
      marginBottom: spacing.sm,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      gap: spacing.md,
      marginBottom: spacing.md,
    },
    downloadHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
    },
    androidIconWrap: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: theme.colors.accentSoft,
      alignItems: 'center',
      justifyContent: 'center',
    },
    downloadHeaderText: {
      flex: 1,
      gap: 2,
    },
    cardTitle: {
      ...theme.typography.labelLg,
      color: theme.colors.textPrimary,
      fontWeight: '700',
    },
    cardSubtitle: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    bodyText: {
      ...theme.typography.bodySm,
      color: theme.colors.textSecondary,
      lineHeight: 20,
    },
    warningBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs + 2,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.warningSoft,
      borderWidth: 1,
      borderColor: theme.colors.warning + '44',
    },
    successBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs + 2,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.accentSoft,
      borderWidth: 1,
      borderColor: theme.colors.accentPrimary + '44',
    },
    warningText: {
      ...theme.typography.caption,
      color: theme.colors.textPrimary,
      flex: 1,
      lineHeight: 18,
    },
    stepRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.sm + 4,
      paddingBottom: spacing.sm + 2,
    },
    stepRowBorder: {
      borderBottomWidth: 1,
      borderBottomColor: theme.colors.borderSubtle,
    },
    stepNumberCircle: {
      width: 26,
      height: 26,
      borderRadius: 13,
      backgroundColor: theme.colors.accentPrimary,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: 2,
    },
    stepNumberText: {
      ...theme.typography.caption,
      color: theme.colors.onPrimary,
      fontWeight: '700',
    },
    stepTextBlock: {
      flex: 1,
      gap: 3,
    },
    stepTitle: {
      ...theme.typography.label,
      color: theme.colors.textPrimary,
      fontWeight: '700',
    },
    stepDescription: {
      ...theme.typography.bodySm,
      color: theme.colors.textSecondary,
      lineHeight: 19,
    },
  });
