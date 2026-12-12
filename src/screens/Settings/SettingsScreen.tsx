import React, { useState } from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AppHeader,
  ConfirmModal,
  MockBanner,
  ScreenContainer,
  SecondaryButton,
  StatusBadge,
} from '../../components';
import { APP_INFO } from '../../constants';
import { colors, radius, spacing, typography } from '../../theme';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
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
  const { user } = useAuth();
  const { rooms, settings, updateSettings } = useCrew();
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

  const activeUser = user ?? MOCK_CURRENT_USER;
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
      <AppHeader
        title="Settings & Privacy"
        subtitle="Control device GPS permissions & sharing rules"
      />

      <MockBanner
        tone="info"
        title={
          isSharingEnabled
            ? 'Live Crew Sharing Active (Foreground)'
            : 'Device GPS Ready • Crew Sharing Is Off'
        }
        message={
          isSharingEnabled
            ? 'Your real-time GPS location is being shared securely with members of your active rooms. Turn off sharing anytime.'
            : 'Granting device GPS permission lets only you see your map position. Crew sharing stays OFF by default until you explicitly enable it.'
        }
        style={styles.banner}
      />

      {/* Device GPS & Location Permissions */}
      <Text style={styles.sectionTitle}>Device GPS & Permissions</Text>
      <View style={styles.card}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Location Permission</Text>
          <StatusBadge label={permBadge.label} tone={permBadge.tone} />
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Device GPS Services</Text>
          <StatusBadge
            label={
              !permissionDetails.supported
                ? 'Unavailable'
                : permissionDetails.servicesEnabled
                ? 'Enabled'
                : 'Disabled'
            }
            tone={
              !permissionDetails.supported
                ? 'danger'
                : permissionDetails.servicesEnabled
                ? 'success'
                : 'warning'
            }
          />
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Current Device Location</Text>
          <Text style={styles.infoValue}>
            {currentLocation
              ? `Detected (${formatAccuracyMeters(
                  currentLocation.accuracy
                )} • ${getAccuracyDescription(
                  classifyGpsAccuracy(currentLocation.accuracy)
                )})`
              : locationError?.code === 'SERVICES_DISABLED'
              ? 'GPS Disabled'
              : 'Not Detected'}
          </Text>
        </View>
        {permissionDetails.granted ? (
          <>
            <View style={styles.divider} />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Precision Mode</Text>
              <StatusBadge
                label={
                  permissionDetails.precisionLevel === 'PRECISE'
                    ? 'Precise GPS'
                    : permissionDetails.precisionLevel === 'APPROXIMATE'
                    ? 'Approximate Only'
                    : 'Standard Web/OS'
                }
                tone={
                  permissionDetails.precisionLevel === 'APPROXIMATE'
                    ? 'warning'
                    : 'success'
                }
              />
            </View>
          </>
        ) : null}
        {currentLocation ? (
          <>
            <View style={styles.divider} />
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Last GPS Update</Text>
              <Text style={styles.infoValue}>
                {formatRelativeTime(
                  new Date(currentLocation.timestamp).toISOString()
                )}
              </Text>
            </View>
          </>
        ) : null}

        <View style={styles.gpsActionRow}>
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
      </View>

      {/* Privacy & Location Section */}
      <Text style={styles.sectionTitle}>Location & Privacy Controls</Text>
      <View style={styles.card}>
        <View style={styles.toggleRow}>
          <View style={[styles.iconWrap, { backgroundColor: colors.warningSoft }]}>
            <Ionicons name="radio-outline" size={20} color={colors.warning} />
          </View>
          <View style={styles.rowText}>
            <View style={styles.labelLine}>
              <Text style={styles.rowTitle}>Crew Location Sharing</Text>
              <StatusBadge
                label={isSharingEnabled ? 'Sharing Live' : 'OFF (Default)'}
                tone={isSharingEnabled ? 'success' : 'neutral'}
              />
            </View>
            <Text style={styles.rowDesc}>
              {syncError
                ? syncError
                : isSharingEnabled
                ? `Real-time WebSocket sync (${wsConnectionState.toLowerCase()})${
                    lastSyncedAt ? ` • Last synced ${formatRelativeTime(lastSyncedAt)}` : ''
                  }`
                : 'Always OFF by default. Explicitly turn on to broadcast GPS to your authorized crew rooms.'}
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

        <View style={styles.toggleRow}>
          <View style={[styles.iconWrap, { backgroundColor: colors.accentSoft }]}>
            <Ionicons
              name="notifications-outline"
              size={20}
              color={colors.accentSecondary}
            />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Notifications</Text>
            <Text style={styles.rowDesc}>
              Smart alerts for crew rooms, sharing activity, and offline recovery.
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

        <View style={styles.toggleRow}>
          <View style={[styles.iconWrap, { backgroundColor: colors.secondarySoft }]}>
            <Ionicons name="sunny-outline" size={20} color={colors.onSecondarySoft} />
          </View>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>Dark Theme Preference</Text>
            <Text style={styles.rowDesc}>
              Warm Natural Light is the active default theme.
            </Text>
          </View>
          <Switch
            value={settings.darkThemeEnabled}
            onValueChange={(val) => {
              updateSettings({ darkThemeEnabled: val });
              showToast(
                'Warm Light Theme Active',
                'Customized warm light colors are preserved.',
                'info'
              );
            }}
            trackColor={{ false: colors.borderStrong, true: colors.accentPrimary }}
            thumbColor={colors.white}
            accessibilityLabel="Toggle dark theme preference"
          />
        </View>
      </View>

      {/* Account Settings */}
      <Text style={styles.sectionTitle}>Account Settings</Text>
      <View style={styles.card}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Account Email</Text>
          <Text style={styles.infoValue}>{activeUser.email}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Unique User ID</Text>
          <Text style={styles.infoValue}>{activeUser.id}</Text>
        </View>
        <View style={styles.divider} />
        <TouchableOpacity
          onPress={() =>
            showToast(
              'Account Profile Ready',
              'Edit your profile details from the Profile tab.',
              'info'
            )
          }
          style={styles.infoRow}
        >
          <Text style={styles.infoLabel}>Change Password</Text>
          <View style={styles.linkRight}>
            <Text style={styles.linkText}>Security</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </View>
        </TouchableOpacity>
      </View>

      {/* Privacy Information */}
      <Text style={styles.sectionTitle}>Privacy Commitments</Text>
      <View style={styles.card}>
        <TouchableOpacity
          onPress={() => setPrivacyInfoExpanded((p) => !p)}
          style={styles.privacyHeader}
        >
          <View style={styles.privacyTitleRow}>
            <Ionicons name="shield-checkmark" size={18} color={colors.success} />
            <Text style={styles.rowTitle}>How FindMyCrew Protects You</Text>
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
              • Device GPS access only lets you see your own location unless sharing is explicitly turned on.
            </Text>
            <Text style={styles.bullet}>
              • Crew location sharing is always OFF by default and requires explicit consent.
            </Text>
            <Text style={styles.bullet}>
              • Only authenticated members inside your active rooms can receive your shared location stream.
            </Text>
            <Text style={styles.bullet}>
              • Background tracking operates only while sharing is explicitly ON, shows an active notification on Android, and buffers offline fixes up to 24 hours until internet returns.
            </Text>
          </View>
        ) : null}
      </View>

      {/* About */}
      <Text style={styles.sectionTitle}>About FindMyCrew</Text>
      <View style={styles.card}>
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Application</Text>
          <Text style={styles.infoValue}>{APP_INFO.name}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Version</Text>
          <Text style={styles.infoValue}>{APP_INFO.version}</Text>
        </View>
        <View style={styles.divider} />
        <View style={styles.infoRow}>
          <Text style={styles.infoLabel}>Build Stage</Text>
          <Text style={[styles.infoValue, { color: colors.accentSecondary }]}>
            {APP_INFO.phaseLabel}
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

const styles = StyleSheet.create({
  banner: {
    marginBottom: spacing.md + 4,
  },
  sectionTitle: {
    ...typography.h3,
    fontSize: 15,
    marginBottom: spacing.sm + 2,
    marginTop: spacing.xs,
  },
  card: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginBottom: spacing.lg,
  },
  gpsActionRow: {
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm + 4,
  },
  gpsActionBtn: {
    width: '100%',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
    paddingVertical: spacing.md,
  },
  iconWrap: {
    width: 40,
    height: 40,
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
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
  rowDesc: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  infoLabel: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  infoValue: {
    color: colors.textPrimary,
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
    color: colors.accentSecondary,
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
    color: colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
});
