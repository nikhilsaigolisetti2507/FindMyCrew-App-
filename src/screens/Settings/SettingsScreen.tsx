import React, { useMemo, useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  ConfirmModal,
  IconButton,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { APP_INFO } from '../../constants';
import { AppTheme, ThemePreference, radius, spacing } from '../../theme';
import { RootStackParamList, SharingPrecision } from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
  useTheme,
  useToast,
} from '../../hooks';
import { MOCK_CURRENT_USER } from '../../mock';
import {
  classifyGpsAccuracy,
  getAccuracyDescription,
} from '../../services/location';
import { formatAccuracyMeters, formatRelativeTime } from '../../utils';

function getPermissionDisplay(state: string) {
  switch (state) {
    case 'BACKGROUND_GRANTED':
      return { label: 'Granted (Always)', tone: 'success' as const };
    case 'FOREGROUND_GRANTED':
      return { label: 'While Using App', tone: 'success' as const };
    case 'SERVICES_DISABLED':
      return { label: 'GPS Disabled', tone: 'warning' as const };
    case 'PERMANENTLY_DENIED':
      return { label: 'Blocked in Settings', tone: 'danger' as const };
    case 'DENIED':
      return { label: 'Denied', tone: 'warning' as const };
    case 'UNSUPPORTED':
      return { label: 'Unsupported', tone: 'danger' as const };
    default:
      return { label: 'Not Requested', tone: 'neutral' as const };
  }
}

export const SettingsScreen: React.FC = () => {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, updateProfile } = useAuth();
  const { rooms, settings, updateSettings } = useCrew();
  const { theme, colors, isDark, themePreference, resolvedMode, setThemePreference } =
    useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const {
    isSharingEnabled,
    isTogglingSharing,
    wsConnectionState,
    syncError,
    lastSyncedAt,
    startLocationSharing,
    stopLocationSharing,
  } = useLiveSync();
  const {
    permissionDetails,
    currentLocation,
    isLoadingLocation,
    isCheckingPermission,
    locationError,
    openConsentPrompt,
    refreshLocation,
    openDeviceSettings,
  } = useCurrentLocation();
  const { showToast } = useToast();

  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [privacyInfoExpanded, setPrivacyInfoExpanded] = useState(true);
  const [updatingPrecision, setUpdatingPrecision] = useState(false);

  const activeUser = user ?? MOCK_CURRENT_USER;
  const currentPrecision: SharingPrecision =
    activeUser.sharingPrecision === 'APPROXIMATE' ? 'APPROXIMATE' : 'PRECISE';

  const handlePrecisionChange = async (nextPrecision: SharingPrecision) => {
    if (updatingPrecision || currentPrecision === nextPrecision) return;
    setUpdatingPrecision(true);
    try {
      await updateProfile({
        fullName: activeUser.fullName,
        username: activeUser.username,
        bio: activeUser.bio,
        avatarColor: activeUser.avatarColor,
        profileImageUrl: activeUser.profileImageUrl ?? null,
        sharingPrecision: nextPrecision,
      });
      showToast(
        'Precision Updated',
        nextPrecision === 'PRECISE'
          ? 'Sharing exact GPS coordinates with your rooms.'
          : 'Sharing approximate (~1 km) area with your rooms.',
        'success'
      );
    } catch (err) {
      showToast(
        'Update Failed',
        err instanceof Error ? err.message : 'Unable to save precision mode.',
        'error'
      );
    } finally {
      setUpdatingPrecision(false);
    }
  };
  const permBadge = getPermissionDisplay(permissionDetails.state);

  const handleLocationSwitch = async (nextValue: boolean) => {
    if (isTogglingSharing) return;
    if (nextValue) {
      if (!permissionDetails.granted) {
        openConsentPrompt();
        return;
      }
      if (rooms.length === 0) {
        showToast(
          'Join or Create a Room First',
          'You need at least one active crew room before enabling live location sharing.',
          'info'
        );
        return;
      }
      setConsentModalVisible(true);
    } else {
      await stopLocationSharing();
      showToast(
        'Location Sharing Off',
        'Live coordinates are cleared and private to your device.',
        'info'
      );
    }
  };

  const confirmEnableLiveSharing = async () => {
    setConsentModalVisible(false);
    const started = await startLocationSharing();
    if (started) {
      showToast(
        'Live Location Sharing Active',
        'Authorized crew room members can now see your real-time GPS location while using the app.',
        'success'
      );
    }
  };

  const handlePermissionAction = async () => {
    if (
      permissionDetails.state === 'PERMANENTLY_DENIED' ||
      permissionDetails.state === 'SERVICES_DISABLED'
    ) {
      const result = await openDeviceSettings(
        permissionDetails.state === 'SERVICES_DISABLED'
      );
      if (!result.opened && result.instruction) {
        showToast('Device / Browser Settings', result.instruction, 'info');
      }
      return;
    }

    if (permissionDetails.granted && permissionDetails.servicesEnabled) {
      const fresh = await refreshLocation({
        highAccuracy: true,
        refinePoorAccuracy: true,
        mayPromptAndroidAccuracyDialog: true,
      });
      if (fresh) {
        showToast(
          'High-Accuracy GPS Verified',
          `Location Accuracy: ${formatAccuracyMeters(fresh.accuracy)}`,
          'success'
        );
      }
      return;
    }

    openConsentPrompt();
  };

  return (
    <ScreenContainer scrollable>
      {/* Stitch Circular Back Button + Settings Title */}
      <View style={styles.header}>
        <IconButton
          icon="arrow-back"
          onPress={() => navigation.goBack()}
          accessibilityLabel="Back"
          size={40}
        />
        <Text style={styles.headerTitle}>Settings</Text>
      </View>

      {/* Group 1: ACCOUNT & SECURITY */}
      <Text style={styles.sectionLabel}>ACCOUNT &amp; SECURITY</Text>
      <View style={styles.card}>
        <View style={styles.infoRow}>
          <View style={styles.rowLeft}>
            <Ionicons name="person-outline" size={18} color={colors.textSecondary} />
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Account Details</Text>
              <Text style={styles.rowDesc} numberOfLines={1}>
                {activeUser.fullName} · {activeUser.email}
              </Text>
            </View>
          </View>
          <Text style={styles.rightMutedValue}>@{activeUser.username}</Text>
        </View>
        <View style={styles.divider} />
        <TouchableOpacity
          onPress={() =>
            navigation.navigate('ForgotPassword', {
              initialEmail: activeUser.email,
            })
          }
          style={styles.infoRow}
        >
          <View style={styles.linkRight}>
            <Ionicons name="key-outline" size={18} color={colors.textSecondary} />
            <Text style={styles.infoLabel}>Reset / Change Password</Text>
          </View>
          <View style={styles.linkRight}>
            <Text style={styles.linkText}>Reset</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </View>
        </TouchableOpacity>
      </View>

      {/* Group 2: LOCATION */}
      <Text style={styles.sectionLabel}>LOCATION</Text>
      <View style={styles.card}>
        <View style={styles.gpsSummaryBlock}>
          <View style={styles.toggleRowCompact}>
            <View style={[styles.iconWrap, { backgroundColor: colors.secondarySurface }]}>
              <Ionicons name="navigate-outline" size={18} color={colors.accentPrimary} />
            </View>
            <View style={styles.rowText}>
              <View style={styles.labelLine}>
                <Text style={styles.rowTitle}>Device GPS &amp; Permissions</Text>
                <StatusBadge label={permBadge.label} tone={permBadge.tone} />
              </View>
              <Text style={styles.rowDesc}>
                {currentLocation
                  ? `Accuracy ${formatAccuracyMeters(
                      currentLocation.accuracy
                    )} (${getAccuracyDescription(
                      classifyGpsAccuracy(currentLocation.accuracy)
                    )}) · Updated ${formatRelativeTime(
                      new Date(currentLocation.timestamp).toISOString()
                    )}`
                  : locationError?.code === 'SERVICES_DISABLED'
                  ? 'Device GPS services are currently disabled.'
                  : !permissionDetails.supported
                  ? 'Location services unavailable on this browser.'
                  : 'Allow GPS so your own pin appears accurately on the crew map.'}
              </Text>
            </View>
          </View>
          <SecondaryButton
            title={
              permissionDetails.state === 'PERMANENTLY_DENIED'
                ? 'Open App Settings'
                : permissionDetails.state === 'SERVICES_DISABLED'
                ? 'Open GPS Settings'
                : permissionDetails.granted
                ? isLoadingLocation
                  ? 'Checking GPS...'
                  : 'Refresh GPS Location'
                : 'Grant Location Permission'
            }
            icon={
              permissionDetails.state === 'PERMANENTLY_DENIED' ||
              permissionDetails.state === 'SERVICES_DISABLED'
                ? 'settings-outline'
                : permissionDetails.granted
                ? 'refresh-outline'
                : 'navigate-outline'
            }
            variant="outline"
            loading={isLoadingLocation || isCheckingPermission}
            onPress={handlePermissionAction}
            style={styles.gpsActionBtn}
          />
        </View>

        <View style={styles.divider} />

        <View style={styles.toggleRow}>
          <View style={[styles.iconWrap, { backgroundColor: colors.secondarySurface }]}>
            <Ionicons
              name="radio-outline"
              size={18}
              color={isSharingEnabled ? colors.success : colors.accentPrimary}
            />
          </View>
          <View style={styles.rowText}>
            <View style={styles.labelLine}>
              <Text style={styles.rowTitle}>Live location sharing</Text>
              <StatusBadge
                label={isSharingEnabled ? 'LIVE' : 'OFF'}
                tone={isSharingEnabled ? 'success' : 'neutral'}
              />
            </View>
            <Text style={styles.rowDesc}>
              {syncError
                ? syncError
                : isSharingEnabled
                ? `Live sync (${wsConnectionState.toLowerCase()})${
                    lastSyncedAt ? ` · ${formatRelativeTime(lastSyncedAt)}` : ''
                  }`
                : 'Off by default until you explicitly start sharing with active rooms.'}
            </Text>
          </View>
          <Switch
            value={isSharingEnabled}
            disabled={isTogglingSharing}
            onValueChange={handleLocationSwitch}
            trackColor={{ false: colors.borderStrong, true: colors.accentPrimary }}
            thumbColor={colors.white}
            accessibilityLabel="Toggle live location sharing"
          />
        </View>

        <View style={styles.divider} />

        {React.createElement(
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          require('../../components/settings/BackgroundOfflineStatusRows')
            .BackgroundOfflineStatusRows
        )}

        <View style={styles.divider} />

        <View style={styles.themeBlock}>
          <View style={styles.themeHeaderRow}>
            <View style={[styles.iconWrap, { backgroundColor: colors.secondarySurface }]}>
              <Ionicons name="locate-outline" size={18} color={colors.accentPrimary} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>Location Sharing Precision</Text>
              <Text style={styles.rowDesc}>
                Choose exact GPS or an approximate ~1 km area in rooms.
              </Text>
            </View>
          </View>
          <View style={styles.themeSegmentRow} accessibilityRole="radiogroup">
            {(
              [
                { key: 'PRECISE', label: 'Precise GPS', icon: 'navigate-outline' },
                { key: 'APPROXIMATE', label: 'Approximate (~1 km)', icon: 'radio-button-on-outline' },
              ] as Array<{
                key: SharingPrecision;
                label: string;
                icon: keyof typeof Ionicons.glyphMap;
              }>
            ).map((opt) => {
              const selected = currentPrecision === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  disabled={updatingPrecision}
                  onPress={() => handlePrecisionChange(opt.key)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  testID={`precision-option-${opt.key.toLowerCase()}`}
                  style={[
                    styles.themeOptionBtn,
                    selected && styles.themeOptionBtnActive,
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={15}
                    color={selected ? colors.onPrimary : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.themeOptionLabel,
                      selected && styles.themeOptionLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      {/* Group 3: PREFERENCES */}
      <Text style={styles.sectionLabel}>PREFERENCES</Text>
      <View style={styles.card}>
        <View style={styles.toggleRow}>
          <View style={[styles.iconWrap, { backgroundColor: colors.secondarySurface }]}>
            <Ionicons name="notifications-outline" size={18} color={colors.accentPrimary} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Notifications</Text>
            <Text style={styles.rowDesc}>
              Smart alerts for crew invitations, check-ins &amp; offline sync.
            </Text>
          </View>
          <Switch
            value={settings.notificationsEnabled}
            onValueChange={(val) => {
              updateSettings({ notificationsEnabled: val });
              const { notificationApiService } = require('../../services');
              notificationApiService
                ?.updatePreferences?.({ notificationsEnabled: val })
                ?.catch(() => undefined);
              showToast(
                val ? 'Notifications Enabled' : 'Notifications Muted',
                val
                  ? 'Smart room and sharing notifications are enabled.'
                  : 'All crew notifications are muted.',
                'info'
              );
            }}
            trackColor={{ false: colors.borderStrong, true: colors.accentPrimary }}
            thumbColor={colors.white}
            accessibilityLabel="Toggle notifications"
          />
        </View>

        {React.createElement(
          require('../../components/settings/NotificationPreferenceRows')
            .NotificationPreferenceRows
        )}

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Notifications')}
          style={styles.infoRow}
        >
          <View style={styles.linkRight}>
            <Ionicons
              name="notifications-circle-outline"
              size={18}
              color={colors.textSecondary}
            />
            <Text style={styles.infoLabel}>Notification &amp; Request Center</Text>
          </View>
          <View style={styles.linkRight}>
            <Text style={styles.linkText}>Open</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </View>
        </TouchableOpacity>

        <View style={styles.divider} />

        <View style={styles.themeBlock}>
          <View style={styles.toggleRowZeroPad}>
            <View style={[styles.iconWrap, { backgroundColor: colors.secondarySurface }]}>
              <Ionicons
                name={isDark ? 'moon-outline' : 'sunny-outline'}
                size={18}
                color={colors.accentPrimary}
              />
            </View>
            <View style={styles.rowText}>
              <View style={styles.labelLine}>
                <Text style={styles.rowTitle}>Dark Mode</Text>
                <StatusBadge
                  label={
                    themePreference === 'system'
                      ? `System (${resolvedMode === 'dark' ? 'Dark' : 'Light'})`
                      : themePreference === 'dark'
                      ? 'Dark Mode'
                      : 'Light Mode'
                  }
                  tone="accent"
                />
              </View>
              <Text style={styles.rowDesc}>
                Applies immediately across every screen.
              </Text>
            </View>
            <Switch
              value={isDark}
              onValueChange={async (enabled) => {
                const nextMode: ThemePreference = enabled ? 'dark' : 'light';
                await setThemePreference(nextMode);
                updateSettings({ darkThemeEnabled: enabled });
              }}
              trackColor={{ false: colors.borderStrong, true: colors.accentPrimary }}
              thumbColor={colors.white}
              accessibilityLabel="Toggle dark mode"
            />
          </View>

          <View style={styles.themeSegmentRow} accessibilityRole="radiogroup">
            {(
              [
                { key: 'light', label: 'Light', icon: 'sunny-outline' },
                { key: 'dark', label: 'Dark', icon: 'moon-outline' },
                { key: 'system', label: 'System', icon: 'phone-portrait-outline' },
              ] as Array<{
                key: ThemePreference;
                label: string;
                icon: keyof typeof Ionicons.glyphMap;
              }>
            ).map((opt) => {
              const selected = themePreference === opt.key;
              return (
                <TouchableOpacity
                  key={opt.key}
                  onPress={async () => {
                    await setThemePreference(opt.key);
                    updateSettings({
                      darkThemeEnabled:
                        opt.key === 'dark' ||
                        (opt.key === 'system' && resolvedMode === 'dark'),
                    });
                    showToast(
                      `${opt.label} Active`,
                      opt.key === 'light'
                        ? 'Warm White & Charcoal theme applied.'
                        : opt.key === 'dark'
                        ? 'FindMyCrew Dark Mode applied across the app.'
                        : 'Following your device appearance automatically.',
                      'info'
                    );
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={opt.label}
                  testID={`theme-option-${opt.key}`}
                  style={[
                    styles.themeOptionBtn,
                    selected && styles.themeOptionBtnActive,
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={15}
                    color={selected ? colors.onPrimary : colors.textSecondary}
                  />
                  <Text
                    style={[
                      styles.themeOptionLabel,
                      selected && styles.themeOptionLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      {/* Group 4: SUPPORT */}
      <Text style={styles.sectionLabel}>SUPPORT</Text>
      <View style={styles.card}>
        <TouchableOpacity
          onPress={() => setPrivacyInfoExpanded((p) => !p)}
          style={styles.privacyHeader}
        >
          <View style={styles.privacyTitleRow}>
            <Ionicons name="help-circle-outline" size={18} color={colors.textSecondary} />
            <Text style={styles.infoLabel}>Help &amp; support · Privacy promises</Text>
          </View>
          <Ionicons
            name={privacyInfoExpanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={colors.textSecondary}
          />
        </TouchableOpacity>

        {privacyInfoExpanded ? (
          <View style={styles.privacyBullets}>
            <Text style={styles.bullet}>
              • Device GPS access only shows your own position until sharing is turned on.
            </Text>
            <Text style={styles.bullet}>
              • Crew location sharing is always OFF by default and requires explicit consent.
            </Text>
            <Text style={styles.bullet}>
              • Only authenticated members in your rooms can receive your shared stream.
            </Text>
            <Text style={styles.bullet}>
              • Offline fixes buffer cleanly for up to 24 hours until internet returns.
            </Text>
          </View>
        ) : null}

        <View style={styles.divider} />

        <View style={styles.infoRow}>
          <View style={styles.linkRight}>
            <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} />
            <Text style={styles.infoLabel}>About FindMyCrew</Text>
          </View>
          <Text style={styles.rightMutedValue}>
            v{APP_INFO.version}
          </Text>
        </View>
      </View>

      <ConfirmModal
        visible={consentModalVisible}
        title="Start Live Location Sharing?"
        message="You are explicitly consenting to share your real-time GPS location, speed, and accuracy with authorized members of your active rooms while using FindMyCrew. You can stop sharing at any time."
        confirmLabel="Start Sharing"
        icon="shield-checkmark-outline"
        onConfirm={confirmEnableLiveSharing}
        onCancel={() => setConsentModalVisible(false)}
      />
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingTop: spacing.xs,
      paddingBottom: spacing.lg,
    },
    headerTitle: {
      ...theme.typography.h1,
    },
    sectionLabel: {
      ...theme.typography.overline,
      color: theme.colors.textSecondary,
      marginBottom: spacing.sm,
      marginTop: spacing.xs,
      marginLeft: 2,
    },
    card: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.md,
      marginBottom: spacing.lg,
    },
    rowLeft: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    rightMutedValue: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    gpsSummaryBlock: {
      paddingVertical: spacing.md,
      gap: spacing.sm + 2,
    },
    toggleRowCompact: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.gutterMd,
    },
    gpsActionBtn: {
      width: '100%',
    },
    toggleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingVertical: spacing.md,
    },
    toggleRowZeroPad: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    themeBlock: {
      paddingVertical: spacing.md,
      gap: spacing.sm + 4,
    },
    themeHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
    },
    themeSegmentRow: {
      flexDirection: 'row',
      gap: spacing.xs + 2,
    },
    themeOptionBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 10,
      paddingHorizontal: 6,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundPrimary,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    themeOptionBtnActive: {
      backgroundColor: theme.colors.accentPrimary,
      borderColor: theme.colors.accentPrimary,
    },
    themeOptionLabel: {
      ...theme.typography.labelMd,
      color: theme.colors.textSecondary,
      textAlign: 'center',
    },
    themeOptionLabelActive: {
      color: theme.colors.onPrimary,
    },
    iconWrap: {
      width: 36,
      height: 36,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
    },
    labelLine: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      flexWrap: 'wrap',
    },
    rowTitle: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
    },
    rowDesc: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 3,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    infoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.md,
      gap: spacing.md,
    },
    infoLabel: {
      color: theme.colors.textSecondary,
      fontSize: 14,
      fontWeight: '500',
    },
    infoValue: {
      color: theme.colors.textPrimary,
      fontSize: 14,
      fontWeight: '700',
      flexShrink: 1,
      textAlign: 'right',
    },
    linkRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    linkText: {
      color: theme.colors.accentSecondary,
      fontSize: 13,
      fontWeight: '700',
    },
    privacyHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.md,
    },
    privacyTitleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    privacyBullets: {
      paddingBottom: spacing.md,
      gap: 6,
    },
    bullet: {
      color: theme.colors.textSecondary,
      fontSize: 13,
      lineHeight: 19,
    },
  });
