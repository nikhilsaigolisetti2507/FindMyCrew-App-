import React, { useMemo, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { useCurrentLocation, useLiveSync, useTheme, useToast } from '../../hooks';
import {
  backgroundLocationCoordinator,
  BROWSER_BACKGROUND_LIMITATION_NOTICE,
  locationPermissionService,
  resolveBackgroundWarningState,
} from '../../services';
import { StatusBadge } from '../common/StatusBadge';

export const BackgroundOfflineStatusRows: React.FC = () => {
  const { showToast } = useToast();
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const {
    permissionDetails,
    isNetworkConnected,
    checkPermissionStatus,
  } = useCurrentLocation();
  const {
    isSharingEnabled,
    pendingOfflineCount,
    isFlushingOfflineQueue,
    backgroundTrackingEnabled = false,
    setBackgroundTrackingEnabled,
    retryBackgroundService,
    backgroundTrackingStatus,
    flushOfflineQueueNow,
    refreshBackgroundSyncStatus,
  } = useLiveSync();

  const [requestingBg, setRequestingBg] = useState(false);

  const handleToggleBackgroundTracking = async (nextEnabled: boolean) => {
    setRequestingBg(true);
    try {
      const granted = (await setBackgroundTrackingEnabled?.(nextEnabled)) ?? false;
      if (!nextEnabled) {
        showToast(
          'Background Tracking Disabled',
          'Live sharing will stay active only while FindMyCrew is open in the foreground.',
          'info'
        );
      } else if (granted) {
        showToast(
          'Background Tracking Enabled',
          'Consented live GPS can continue in the background when minimized.',
          'success'
        );
      } else {
        showToast(
          'Always Location Recommended',
          'Grant "Allow all the time" in system Settings if you want background tracking when FindMyCrew is closed.',
          'warning'
        );
      }
    } finally {
      setRequestingBg(false);
    }
  };

  const handleRequestBackgroundAccess = async () => {
    setRequestingBg(true);
    try {
      const updated = await locationPermissionService.requestBackgroundPermission();
      await checkPermissionStatus();
      await refreshBackgroundSyncStatus();
      if (updated.backgroundGranted) {
        showToast(
          'Background Location Enabled',
          'FindMyCrew can keep tracking consented live GPS when minimized.',
          'success'
        );
      } else {
        showToast(
          'Always Access Recommended',
          'Enable "Allow all the time" in system Settings for reliable killed-app tracking.',
          'warning'
        );
      }
    } finally {
      setRequestingBg(false);
    }
  };

  const handleManualSync = async () => {
    const res = await flushOfflineQueueNow();
    if (res.error) {
      showToast('Sync Interrupted', res.error, 'error');
    } else if (res.syncedCount > 0) {
      showToast(
        'Offline Fixes Synced',
        `Uploaded ${res.syncedCount} queued GPS fix(es) to your crew.`,
        'success'
      );
    } else {
      showToast('Queue Up to Date', 'All buffered GPS fixes are already synced.', 'info');
    }
  };

  const isWeb = Platform.OS === 'web';
  const isAndroid = Platform.OS === 'android';

  const bgEval = resolveBackgroundWarningState({
    platform: Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web',
    backgroundTrackingEnabled,
    isSharingEnabled,
    foregroundGranted: permissionDetails.granted,
    preciseLocationEnabled: true,
    backgroundGranted: permissionDetails.backgroundGranted,
    networkConnected: isNetworkConnected,
    status: backgroundTrackingStatus,
  });

  const hardBatteryRestricted = Boolean(
    backgroundTrackingStatus?.backgroundRestricted ||
      (typeof backgroundTrackingStatus?.appStandbyBucket === 'number' &&
        backgroundTrackingStatus.appStandbyBucket >= 45) ||
      backgroundTrackingStatus?.batteryMode === 'RESTRICTED'
  );

  const bgTone: 'success' | 'warning' | 'neutral' = isWeb
    ? 'warning'
    : !backgroundTrackingEnabled
    ? 'neutral'
    : !permissionDetails.backgroundGranted ||
      hardBatteryRestricted ||
      (isSharingEnabled && backgroundTrackingStatus?.supported && !backgroundTrackingStatus.serviceRunning)
    ? 'warning'
    : 'success';

  const bgBadgeLabel = isWeb
    ? 'Foreground Only'
    : !backgroundTrackingEnabled
    ? 'DISABLED'
    : !permissionDetails.backgroundGranted
    ? 'While In Use'
    : hardBatteryRestricted
    ? 'Restricted'
    : isSharingEnabled && backgroundTrackingStatus?.serviceRunning
    ? 'ENABLED • Active'
    : 'ENABLED • Ready';

  const oemLabel =
    backgroundTrackingStatus?.oemAggressiveBatteryManagement &&
    backgroundTrackingStatus?.manufacturer
      ? ` (${backgroundTrackingStatus.manufacturer})`
      : '';

  const bgDescription = isWeb
    ? BROWSER_BACKGROUND_LIMITATION_NOTICE
    : !backgroundTrackingEnabled
    ? 'Disabled by your preference. Live location sharing runs only while FindMyCrew is open in the foreground.'
    : isAndroid
    ? !permissionDetails.backgroundGranted
      ? 'Enabled — grant "Allow all the time" background location so Android can continue sharing if minimized or removed from Recents.'
      : hardBatteryRestricted
      ? 'Android "Allow background usage" is turned off or restricted for FindMyCrew. Enable "Allow background usage" in App Battery settings.'
      : isSharingEnabled && !backgroundTrackingStatus?.serviceRunning
      ? 'Foreground tracking service is paused or stopped by the OS. Tap Retry Service or check App Battery settings.'
      : backgroundTrackingStatus?.batteryOptimizationIgnored
      ? 'Allow background usage: Unrestricted • Android Foreground Service active for screen lock and Recents.'
      : backgroundTrackingStatus?.powerSaveMode
      ? 'Allow background usage: ON (Optimized) while Battery Saver is active. GPS cadence may tighten when screen is off.'
      : `Allow background usage: ON (Optimized)${oemLabel} • Android Foreground Service is permitted (force-stop or OEM deep sleep still applies).`
    : isSharingEnabled && backgroundTrackingStatus?.taskManagerActive
    ? 'Enabled — iOS Core Location background updates active while sharing is ON.'
    : permissionDetails.backgroundGranted
    ? 'Enabled — iOS Always location authorization granted.'
    : 'Enabled — grant "Always" location permission in iOS Settings for background updates.';

  return (
    <>
      <View style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: colors.accentSoft }]}>
          <Ionicons
            name={isWeb ? 'globe-outline' : 'navigate-circle-outline'}
            size={20}
            color={colors.accentSecondary}
          />
        </View>
        <View style={styles.rowText}>
          <View style={styles.labelLine}>
            <Text style={styles.rowTitle}>Background Tracking</Text>
            <StatusBadge label={bgBadgeLabel} tone={bgTone} />
          </View>
          <Text style={styles.rowDesc}>{bgDescription}</Text>

          {!isWeb && backgroundTrackingEnabled ? (
            <View style={styles.actionChips}>
              {!permissionDetails.backgroundGranted ? (
                <TouchableOpacity
                  onPress={handleRequestBackgroundAccess}
                  disabled={requestingBg}
                  style={styles.actionChip}
                >
                  <Text style={styles.actionChipText}>
                    {requestingBg ? 'Requesting...' : 'Allow Background ("Always")'}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {isAndroid &&
              bgEval.kind === 'SERVICE_PAUSED' &&
              retryBackgroundService ? (
                <TouchableOpacity
                  onPress={() => {
                    retryBackgroundService().catch(() => undefined);
                  }}
                  style={styles.actionChip}
                >
                  <Text style={styles.actionChipText}>Retry Service</Text>
                </TouchableOpacity>
              ) : null}
              {isAndroid && backgroundTrackingStatus?.supported ? (
                <TouchableOpacity
                  onPress={() =>
                    backgroundLocationCoordinator.openBatteryOptimizationSettings()
                  }
                  style={styles.actionChip}
                >
                  <Text style={styles.actionChipText}>
                    {hardBatteryRestricted
                      ? 'Enable Allow Background Usage'
                      : 'App Battery Settings'}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
        {!isWeb ? (
          <Switch
            value={backgroundTrackingEnabled}
            disabled={requestingBg}
            onValueChange={handleToggleBackgroundTracking}
            trackColor={{ false: colors.borderStrong, true: colors.accentPrimary }}
            thumbColor={colors.white}
            accessibilityLabel="Toggle background live tracking"
            testID="background-tracking-toggle-switch"
          />
        ) : null}
      </View>

      <View style={styles.divider} />

      <View style={styles.row}>
        <View style={[styles.iconWrap, { backgroundColor: colors.secondarySoft }]}>
          <Ionicons
            name={isNetworkConnected ? 'cloud-done-outline' : 'cloud-offline-outline'}
            size={20}
            color={colors.onSecondarySoft}
          />
        </View>
        <View style={styles.rowText}>
          <View style={styles.labelLine}>
            <Text style={styles.rowTitle}>Offline GPS Queue</Text>
            <StatusBadge
              label={
                !isNetworkConnected
                  ? `Offline • ${pendingOfflineCount} Queued`
                  : pendingOfflineCount > 0
                  ? `${pendingOfflineCount} Pending`
                  : 'Online • Synced'
              }
              tone={
                !isNetworkConnected || pendingOfflineCount > 0
                  ? 'warning'
                  : 'success'
              }
            />
          </View>
          <Text style={styles.rowDesc}>
            {!isNetworkConnected
              ? `No internet connection. GPS fixes while sharing ON are stored securely on-device (up to 24h) and sync automatically on reconnect.`
              : pendingOfflineCount > 0
              ? `${pendingOfflineCount} buffered GPS fix(es) waiting to synchronize chronologically with the backend.`
              : 'Device is online. GPS updates sync live; any future offline fixes buffer up to 24 hours automatically.'}
          </Text>

          {pendingOfflineCount > 0 && isNetworkConnected && isSharingEnabled ? (
            <View style={styles.actionChips}>
              <TouchableOpacity
                onPress={handleManualSync}
                disabled={isFlushingOfflineQueue}
                style={styles.actionChip}
              >
                <Text style={styles.actionChipText}>
                  {isFlushingOfflineQueue ? 'Syncing Queue...' : 'Sync Queued Fixes'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </View>
    </>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    row: {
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
    actionChips: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs + 2,
      marginTop: spacing.xs + 2,
    },
    actionChip: {
      backgroundColor: theme.colors.accentSoft,
      borderWidth: 1,
      borderColor: theme.colors.accentPrimary,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: 5,
    },
    actionChipText: {
      color: theme.colors.accentSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
  });
