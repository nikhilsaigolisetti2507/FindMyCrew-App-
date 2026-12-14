import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme, radius, spacing } from '../../theme';
import { NotificationPreference } from '../../types';
import { useAuth, useTheme, useToast } from '../../hooks';
import {
  notificationApiService,
  smartNotificationService,
} from '../../services';
import { StatusBadge } from '../common/StatusBadge';

export const NotificationPreferenceRows: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const { theme, colors } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);

  const [prefs, setPrefs] = useState<NotificationPreference>({
    notificationsEnabled: true,
    roomMembershipAlerts: true,
    locationSharingAlerts: true,
    offlineSyncAlerts: true,
    extendedOfflineAlerts: true,
  });
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [pushState, setPushState] = useState<
    'IDLE' | 'REGISTERED' | 'PERMISSION_DENIED' | 'PROVIDER_NOT_CONFIGURED' | 'WEB_UNSUPPORTED'
  >('IDLE');

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    setLoading(true);
    notificationApiService
      .getPreferences()
      .then((res) => {
        if (active && res) {
          setPrefs(res);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleTogglePref = async (
    field: keyof Omit<NotificationPreference, 'updatedAt'>,
    nextValue: boolean,
    label: string
  ) => {
    const previous = prefs;
    setPrefs((prev) => ({ ...prev, [field]: nextValue }));
    setSavingKey(field);

    try {
      const updated = await notificationApiService.updatePreferences({
        [field]: nextValue,
      });
      setPrefs(updated);
      showToast(
        `${label} ${nextValue ? 'Enabled' : 'Paused'}`,
        nextValue
          ? `Privacy-safe ${label.toLowerCase()} are active without exposing GPS coordinates.`
          : `${label} notifications are muted.`,
        'info'
      );
    } catch {
      setPrefs(previous);
      showToast(
        'Preference Not Saved',
        'Could not update notification preference on the server.',
        'warning'
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleRegisterPush = async () => {
    const outcome = await smartNotificationService.registerDevicePushTokenIfPermitted({
      promptIfNeeded: true,
    });
    if (outcome.reason) {
      setPushState(outcome.reason);
    }
    if (outcome.registered) {
      showToast(
        'Device Push Ready',
        'Device push token registered with FindMyCrew backend.',
        'success'
      );
    } else if (outcome.reason === 'PERMISSION_DENIED') {
      showToast(
        'Permission Needed',
        'Allow notification permissions in system settings to receive alerts.',
        'warning'
      );
    } else if (outcome.reason === 'PROVIDER_NOT_CONFIGURED') {
      showToast(
        'In-App Alerts Active',
        'Remote push requires FCM/APNs credentials in release builds. In-app alerts remain active.',
        'info'
      );
    } else {
      showToast(
        'Browser Notification Mode',
        'Browser previews use in-app notification inbox instead of native push.',
        'info'
      );
    }
  };

  const toggleItems: Array<{
    key: keyof Omit<NotificationPreference, 'updatedAt'>;
    title: string;
    desc: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
  }> = [
    {
      key: 'roomMembershipAlerts',
      title: 'Room & Member Alerts',
      desc: 'Friend joined, left, invited, or removed notifications.',
      icon: 'people-outline',
    },
    {
      key: 'locationSharingAlerts',
      title: 'Sharing Activity Alerts',
      desc: 'Notify when a crew member starts or stops live sharing (no coordinates shown).',
      icon: 'radio-outline',
    },
    {
      key: 'offlineSyncAlerts',
      title: 'Offline Recovery Alerts',
      desc: 'Alert when a friend reconnects after offline GPS synchronization.',
      icon: 'cloud-done-outline',
    },
    {
      key: 'extendedOfflineAlerts',
      title: 'Extended Offline Alerts',
      desc: 'Alert when an active member stays offline beyond normal threshold.',
      icon: 'moon-outline',
    },
  ];

  return (
    <View style={styles.wrapper}>
      <View style={styles.headerRow}>
        <Text style={styles.headerLabel}>SMART NOTIFICATION CATEGORIES</Text>
        {loading ? (
          <ActivityIndicator size="small" color={colors.accentSecondary} />
        ) : (
          <StatusBadge
            label={
              pushState === 'REGISTERED'
                ? 'Push Registered'
                : Platform.OS === 'web'
                ? 'In-App Inbox'
                : 'Privacy-Safe'
            }
            tone={pushState === 'REGISTERED' ? 'success' : 'neutral'}
          />
        )}
      </View>

      {toggleItems.map((item) => (
        <View key={item.key}>
          <View style={styles.divider} />
          <View style={styles.row}>
            <View style={[styles.iconWrap, { backgroundColor: colors.backgroundPrimary }]}>
              <Ionicons name={item.icon} size={18} color={colors.accentSecondary} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{item.title}</Text>
              <Text style={styles.rowDesc}>{item.desc}</Text>
            </View>
            <Switch
              value={prefs[item.key]}
              disabled={!isAuthenticated || savingKey === item.key}
              onValueChange={(val) => handleTogglePref(item.key, val, item.title)}
              trackColor={{ false: colors.borderStrong, true: colors.accentPrimary }}
              thumbColor={colors.white}
              accessibilityLabel={`Toggle ${item.title}`}
            />
          </View>
        </View>
      ))}

      {Platform.OS !== 'web' ? (
        <>
          <View style={styles.divider} />
          <View style={styles.pushFooter}>
            <Text style={styles.pushHint}>
              Device push uses FCM/APNs once native credentials are configured.
            </Text>
            <TouchableOpacity
              onPress={handleRegisterPush}
              style={styles.pushBtn}
              accessibilityRole="button"
              accessibilityLabel="Configure device push alerts"
            >
              <Text style={styles.pushBtnText}>Sync Push Token</Text>
            </TouchableOpacity>
          </View>
        </>
      ) : null}
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    wrapper: {
      marginTop: spacing.xs,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
    },
    headerLabel: {
      color: theme.colors.textMuted,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.7,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm + 4,
      paddingVertical: spacing.sm + 2,
    },
    iconWrap: {
      width: 36,
      height: 36,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: {
      flex: 1,
    },
    rowTitle: {
      color: theme.colors.textPrimary,
      fontSize: 13,
      fontWeight: '700',
    },
    rowDesc: {
      color: theme.colors.textSecondary,
      fontSize: 11.5,
      lineHeight: 16,
      marginTop: 2,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    pushFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingTop: spacing.sm + 2,
    },
    pushHint: {
      flex: 1,
      color: theme.colors.textMuted,
      fontSize: 11,
      lineHeight: 15,
    },
    pushBtn: {
      backgroundColor: theme.colors.accentSoft,
      borderWidth: 1,
      borderColor: theme.colors.accentPrimary,
      borderRadius: radius.full,
      paddingHorizontal: spacing.sm + 4,
      paddingVertical: 6,
    },
    pushBtnText: {
      color: theme.colors.accentSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
  });
