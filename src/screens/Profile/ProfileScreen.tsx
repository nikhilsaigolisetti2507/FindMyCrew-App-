import React, { useMemo, useState } from 'react';
import {
  LayoutAnimation,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  UIManager,
  View,
} from 'react-native';
import {
  CompositeNavigationProp,
  useNavigation,
} from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  AppTextInput,
  Avatar,
  ConfirmModal,
  MockBanner,
  PrimaryButton,
  ProfileSkeleton,
  ScreenContainer,
  SecondaryButton,
  SquareAvatarCropModal,
  StatusBadge,
} from '../../components';
import { AppTheme, ThemePreference, radius, spacing } from '../../theme';
import {
  EMPTY_USER_PROFILE,
  MainTabParamList,
  RootStackParamList,
} from '../../types';
import {
  useAuth,
  useCrew,
  useCurrentLocation,
  useLiveSync,
  useTheme,
  useToast,
} from '../../hooks';
import { ApiRequestError } from '../../services';
import {
  formatAccuracyMeters,
  formatRelativeTime,
  validateEmail,
  validateFullName,
  validateUsername,
} from '../../utils';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type ProfileNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'ProfileTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export type ProfileAccordionSection =
  | 'locationPermission'
  | 'sharingPreferences'
  | 'privacySettings'
  | 'accountSettings'
  | 'notificationSettings'
  | 'themeSettings';

type EditModalView = 'profile' | 'changeEmailRequest' | 'changeEmailVerify';

export const ProfileScreen: React.FC = () => {
  const {
    theme,
    isDark,
    themePreference,
    resolvedMode,
    setThemePreference,
  } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation = useNavigation<ProfileNavProp>();
  const {
    user,
    isRestoringSession,
    updateProfile,
    requestEmailChange,
    confirmEmailChange,
    logout,
    isLoading,
  } = useAuth();
  const {
    rooms,
    settings,
    updateSettings,
    refreshRooms,
    isLoadingRooms,
  } = useCrew();
  const {
    isSharingEnabled,
    isTogglingSharing,
    wsConnectionState,
    lastSyncedAt,
    startLocationSharing,
    stopLocationSharing,
  } = useLiveSync();
  const {
    permissionDetails,
    currentLocation,
    isPreciseLocationEnabled,
    isLoadingLocation,
    openConsentPrompt,
    refreshLocation,
    openDeviceSettings,
  } = useCurrentLocation();
  const { showToast } = useToast();

  const activeUser = user ?? EMPTY_USER_PROFILE;

  // Single-open accordion state: only one settings section expands at a time
  const [expandedSection, setExpandedSection] =
    useState<ProfileAccordionSection | null>(null);

  const [editVisible, setEditVisible] = useState(false);
  const [editView, setEditView] = useState<EditModalView>('profile');
  const [cropModalVisible, setCropModalVisible] = useState(false);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const [consentModalVisible, setConsentModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [fullName, setFullName] = useState(activeUser.fullName);
  const [username, setUsername] = useState(activeUser.username);
  const [bio, setBio] = useState(activeUser.bio ?? '');
  const [profileImageUrl, setProfileImageUrl] = useState(
    activeUser.profileImageUrl ?? ''
  );
  const [avatarColor, setAvatarColor] = useState(activeUser.avatarColor);
  const [editErrors, setEditErrors] = useState<{
    fullName?: string;
    username?: string;
    api?: string;
  }>({});

  // Change Email state inside Edit Profile modal
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailVerificationCode, setEmailVerificationCode] = useState('');
  const [emailChangeError, setEmailChangeError] = useState<string | undefined>();
  const [emailChangeLoading, setEmailChangeLoading] = useState(false);

  const toggleAccordionSection = (section: ProfileAccordionSection) => {
    if (Platform.OS !== 'web') {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    }
    setExpandedSection((prev) => (prev === section ? null : section));
  };

  const openEditModal = () => {
    setFullName(activeUser.fullName);
    setUsername(activeUser.username);
    setBio(activeUser.bio ?? '');
    setProfileImageUrl(activeUser.profileImageUrl ?? '');
    setAvatarColor(activeUser.avatarColor);
    setEditErrors({});
    setEditView('profile');
    setEmailCurrentPassword('');
    setNewEmailInput('');
    setEmailVerificationCode('');
    setEmailChangeError(undefined);
    setEditVisible(true);
  };

  const handleSaveProfile = async () => {
    const nameRes = validateFullName(fullName);
    const userRes = validateUsername(username);
    if (!nameRes.isValid || !userRes.isValid) {
      setEditErrors({
        fullName: nameRes.error,
        username: userRes.error,
      });
      return;
    }
    try {
      await updateProfile({
        fullName,
        username,
        bio,
        avatarColor,
        profileImageUrl: profileImageUrl.trim() || null,
        sharingPrecision: 'PRECISE',
      });
      refreshRooms().catch(() => undefined);
      setEditVisible(false);
      showToast('Profile Updated', 'Saved changes to your account.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to save profile changes.';
      setEditErrors({ api: msg });
      showToast('Update Failed', msg, 'error');
    }
  };

  const handleRequestEmailChange = async () => {
    if (emailChangeLoading) return;
    if (!emailCurrentPassword.trim()) {
      setEmailChangeError('Current password is required.');
      return;
    }
    const emailRes = validateEmail(newEmailInput);
    if (!emailRes.isValid) {
      setEmailChangeError(emailRes.error);
      return;
    }
    if (
      newEmailInput.trim().toLowerCase() ===
      activeUser.email.trim().toLowerCase()
    ) {
      setEmailChangeError('Enter a different email address from your current email.');
      return;
    }

    setEmailChangeError(undefined);
    setEmailChangeLoading(true);
    try {
      const res = await requestEmailChange(
        emailCurrentPassword,
        newEmailInput.trim().toLowerCase()
      );
      if (res.devResetToken) {
        setEmailVerificationCode(res.devResetToken);
      } else {
        setEmailVerificationCode('');
      }
      setEditView('changeEmailVerify');
      showToast(
        'Verification Code Sent',
        res.message || `Check ${newEmailInput.trim().toLowerCase()} for your code.`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Unable to start email change.';
      setEmailChangeError(msg);
    } finally {
      setEmailChangeLoading(false);
    }
  };

  const handleConfirmEmailChange = async () => {
    if (emailChangeLoading) return;
    if (!emailVerificationCode.trim()) {
      setEmailChangeError('Enter the verification code sent to your new email.');
      return;
    }
    setEmailChangeError(undefined);
    setEmailChangeLoading(true);
    try {
      const updatedUser = await confirmEmailChange(emailVerificationCode.trim());
      refreshRooms().catch(() => undefined);
      setEditVisible(false);
      setEditView('profile');
      setEmailCurrentPassword('');
      setEmailVerificationCode('');
      showToast(
        'Email Address Updated',
        `Your account email is now ${updatedUser.email}.`,
        'success'
      );
    } catch (err) {
      const msg =
        err instanceof ApiRequestError
          ? err.message
          : err instanceof Error
          ? err.message
          : 'Invalid or expired verification code.';
      setEmailChangeError(msg);
    } finally {
      setEmailChangeLoading(false);
    }
  };

  const handleCroppedPhotoUploaded = async (uploadedUrl: string) => {
    setProfileImageUrl(uploadedUrl);
    await updateProfile({
      fullName: editVisible ? fullName : activeUser.fullName,
      username: editVisible ? username : activeUser.username,
      bio: editVisible ? bio : activeUser.bio,
      avatarColor: editVisible ? avatarColor : activeUser.avatarColor,
      profileImageUrl: uploadedUrl,
      sharingPrecision: 'PRECISE',
    });
    refreshRooms().catch(() => undefined);
    showToast(
      'Profile Picture Updated',
      'Your cropped 1:1 photo now syncs across chats, rooms, and maps.',
      'success'
    );
  };

  const handleRefreshProfile = async () => {
    setRefreshing(true);
    try {
      await refreshRooms();
    } finally {
      setRefreshing(false);
    }
  };

  const handleConfirmLogout = async () => {
    setLogoutModalVisible(false);
    await logout();
    showToast('Signed Out', 'You have been logged out.', 'info');
    const rootNav =
      navigation.getParent<NativeStackNavigationProp<RootStackParamList>>();
    if (rootNav) {
      rootNav.reset({
        index: 0,
        routes: [{ name: 'Login' }],
      });
    } else {
      navigation.navigate('Login');
    }
  };

  const handleProfileLiveSwitch = async (next: boolean) => {
    if (isTogglingSharing) return;
    if (next) {
      if (!permissionDetails.granted) {
        openConsentPrompt();
        return;
      }
      if (rooms.length === 0) {
        showToast(
          'Join or Create a Room',
          'Join or create a room before turning on live sharing.',
          'info'
        );
        return;
      }
      setConsentModalVisible(true);
    } else {
      await stopLocationSharing();
      showToast('Location Sharing Off', 'Your coordinates are private.', 'info');
    }
  };

  const confirmStartSharingFromProfile = async () => {
    setConsentModalVisible(false);
    const started = await startLocationSharing();
    if (started) {
      showToast(
        'Live Location Sharing Active',
        'Authorized crew members can now see your live GPS position.',
        'success'
      );
    }
  };

  const permissionSummary =
    permissionDetails.granted && !isPreciseLocationEnabled
      ? 'Approximate'
      : permissionDetails.state === 'BACKGROUND_GRANTED'
      ? 'Always'
      : permissionDetails.state === 'FOREGROUND_GRANTED'
      ? 'While using'
      : permissionDetails.state === 'PERMANENTLY_DENIED'
      ? 'Blocked'
      : permissionDetails.state === 'SERVICES_DISABLED'
      ? 'GPS Off'
      : 'Needs access';

  if ((isLoading || isRestoringSession) && !user) {
    return (
      <ScreenContainer scrollable>
        <ProfileSkeleton />
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={refreshing || isLoadingRooms}
          onRefresh={handleRefreshProfile}
          tintColor={theme.colors.accentPrimary}
        />
      }
    >
      <View style={styles.header}>
        <Text style={styles.screenTitle}>Profile</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
          accessibilityRole="button"
          accessibilityLabel="Open app settings"
          style={styles.headerSettingsBtn}
        >
          <Ionicons
            name="settings-outline"
            size={20}
            color={theme.colors.textPrimary}
          />
        </TouchableOpacity>
      </View>

      {/* Identity Block */}
      <View style={styles.identityBlock}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => setCropModalVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Upload or change profile picture"
          testID="profile-change-photo-btn"
          style={styles.avatarTouchWrap}
        >
          <Avatar
            initials={activeUser.avatarInitials}
            color={activeUser.avatarColor}
            imageUrl={activeUser.profileImageUrl}
            size={64}
            presenceStatus={isSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED'}
            ringColor={theme.colors.accentPrimary}
          />
          <View style={styles.cameraBadge}>
            <Ionicons name="camera" size={12} color={theme.colors.onPrimary} />
          </View>
        </TouchableOpacity>

        <View style={styles.identityMeta}>
          <Text style={styles.fullName} numberOfLines={1}>
            {activeUser.fullName}
          </Text>
          <Text style={styles.email} numberOfLines={1}>
            {activeUser.email}
          </Text>
          <View style={styles.identityStatusRow}>
            <View
              style={[
                styles.liveDot,
                {
                  backgroundColor: isSharingEnabled
                    ? theme.colors.success
                    : theme.colors.textMuted,
                },
              ]}
            />
            <Text style={styles.liveRoomPillText} numberOfLines={1}>
              {isSharingEnabled
                ? `Live in ${rooms.length} room${rooms.length === 1 ? '' : 's'}`
                : 'Location sharing paused'}
            </Text>
            <TouchableOpacity
              onPress={openEditModal}
              accessibilityRole="button"
              style={styles.inlineEditChip}
            >
              <Text style={styles.inlineEditChipText}>Edit Profile</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {activeUser.bio ? <Text style={styles.bio}>{activeUser.bio}</Text> : null}

      {/* Group 1: Location & Privacy (Single-Expand Accordion) */}
      <Text style={styles.groupLabel}>Location &amp; Privacy</Text>
      <View style={styles.menuCard}>
        {/* 1. Location Permission */}
        <TouchableOpacity
          onPress={() => toggleAccordionSection('locationPermission')}
          testID="profile-accordion-locationPermission"
          accessibilityRole="button"
          accessibilityState={{
            expanded: expandedSection === 'locationPermission',
          }}
          style={styles.menuRow}
        >
          <Ionicons
            name="locate-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Location permissions</Text>
          <Text style={styles.menuRightValue}>{permissionSummary}</Text>
          <Ionicons
            name={
              expandedSection === 'locationPermission'
                ? 'chevron-up'
                : 'chevron-down'
            }
            size={18}
            color={theme.colors.textMuted}
          />
        </TouchableOpacity>
        {expandedSection === 'locationPermission' ? (
          <View
            style={styles.accordionBody}
            testID="profile-accordion-body-locationPermission"
          >
            <View style={styles.accordionBadgeRow}>
              <StatusBadge
                label={
                  permissionDetails.granted && !isPreciseLocationEnabled
                    ? 'Approximate Only'
                    : permissionDetails.backgroundGranted
                    ? 'Precise · Always'
                    : permissionDetails.granted
                    ? 'Precise GPS'
                    : 'Permission Needed'
                }
                tone={
                  permissionDetails.granted && isPreciseLocationEnabled
                    ? 'success'
                    : 'warning'
                }
              />
              {currentLocation ? (
                <Text style={styles.accordionMutedText}>
                  Accuracy {formatAccuracyMeters(currentLocation.accuracy)}
                </Text>
              ) : null}
            </View>
            <Text style={styles.accordionDesc}>
              {permissionDetails.granted && !isPreciseLocationEnabled
                ? 'OS granted Approximate access only. Enable Precise Location in system Settings so your crew sees your exact pin.'
                : permissionDetails.granted
                ? 'Precise location permission is active for live GPS coordinates.'
                : 'Allow Precise Location permission so FindMyCrew can locate your device on the map.'}
            </Text>
            <SecondaryButton
              title={
                permissionDetails.state === 'PERMANENTLY_DENIED' ||
                permissionDetails.state === 'SERVICES_DISABLED' ||
                (permissionDetails.granted && !isPreciseLocationEnabled)
                  ? 'Open Device Settings'
                  : permissionDetails.granted
                  ? isLoadingLocation
                    ? 'Refreshing GPS...'
                    : 'Verify Precise GPS'
                  : 'Grant Location Permission'
              }
              icon={
                permissionDetails.state === 'PERMANENTLY_DENIED' ||
                permissionDetails.state === 'SERVICES_DISABLED' ||
                (permissionDetails.granted && !isPreciseLocationEnabled)
                  ? 'settings-outline'
                  : 'navigate-outline'
              }
              variant="outline"
              onPress={async () => {
                if (
                  permissionDetails.state === 'PERMANENTLY_DENIED' ||
                  permissionDetails.state === 'SERVICES_DISABLED' ||
                  (permissionDetails.granted && !isPreciseLocationEnabled)
                ) {
                  const res = await openDeviceSettings(
                    permissionDetails.state === 'SERVICES_DISABLED'
                  );
                  if (!res.opened && res.instruction) {
                    showToast('Device Settings', res.instruction, 'info');
                  }
                } else if (permissionDetails.granted) {
                  await refreshLocation({
                    highAccuracy: true,
                    refinePoorAccuracy: true,
                    mayPromptAndroidAccuracyDialog: true,
                  });
                } else {
                  openConsentPrompt();
                }
              }}
            />
          </View>
        ) : null}

        <View style={styles.divider} />

        {/* 2. Sharing Preferences */}
        <TouchableOpacity
          onPress={() => toggleAccordionSection('sharingPreferences')}
          testID="profile-accordion-sharingPreferences"
          accessibilityRole="button"
          accessibilityState={{
            expanded: expandedSection === 'sharingPreferences',
          }}
          style={styles.menuRow}
        >
          <Ionicons
            name="radio-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Sharing preferences</Text>
          <Text style={styles.menuRightValue}>
            {isSharingEnabled ? 'LIVE' : 'Paused'}
          </Text>
          <Ionicons
            name={
              expandedSection === 'sharingPreferences'
                ? 'chevron-up'
                : 'chevron-down'
            }
            size={18}
            color={theme.colors.textMuted}
          />
        </TouchableOpacity>
        {expandedSection === 'sharingPreferences' ? (
          <View
            style={styles.accordionBody}
            testID="profile-accordion-body-sharingPreferences"
          >
            <View style={styles.accordionSwitchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.accordionSubTitle}>Live location sharing</Text>
                <Text style={styles.accordionDesc}>
                  {isSharingEnabled
                    ? `Live sync (${wsConnectionState.toLowerCase()})${
                        lastSyncedAt ? ` · ${formatRelativeTime(lastSyncedAt)}` : ''
                      }`
                    : 'Paused until you explicitly turn live sharing on.'}
                </Text>
              </View>
              <Switch
                value={isSharingEnabled}
                disabled={isTogglingSharing}
                onValueChange={handleProfileLiveSwitch}
                trackColor={{
                  false: theme.colors.borderStrong,
                  true: theme.colors.accentPrimary,
                }}
                thumbColor={theme.colors.white}
                accessibilityLabel="Toggle live location sharing from profile"
              />
            </View>
            {React.createElement(
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              require('../../components/settings/BackgroundOfflineStatusRows')
                .BackgroundOfflineStatusRows
            )}
          </View>
        ) : null}

        <View style={styles.divider} />

        {/* 3. Privacy Settings */}
        <TouchableOpacity
          onPress={() => toggleAccordionSection('privacySettings')}
          testID="profile-accordion-privacySettings"
          accessibilityRole="button"
          accessibilityState={{
            expanded: expandedSection === 'privacySettings',
          }}
          style={styles.menuRow}
        >
          <Ionicons
            name="shield-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Privacy settings</Text>
          <Ionicons
            name={
              expandedSection === 'privacySettings'
                ? 'chevron-up'
                : 'chevron-down'
            }
            size={18}
            color={theme.colors.textMuted}
          />
        </TouchableOpacity>
        {expandedSection === 'privacySettings' ? (
          <View
            style={styles.accordionBody}
            testID="profile-accordion-body-privacySettings"
          >
            <Text style={styles.accordionDesc}>
              Your location is shared only inside verified rooms when sharing is ON, and background tracking displays a persistent notification.
            </Text>
            <View style={styles.accordionBtnRow}>
              <SecondaryButton
                title="Change Password"
                icon="key-outline"
                variant="outline"
                onPress={() => navigation.navigate('ChangePassword')}
                style={{ flex: 1 }}
              />
              <SecondaryButton
                title="All Settings"
                icon="options-outline"
                variant="outline"
                onPress={() => navigation.navigate('Settings')}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : null}
      </View>

      {/* Group 2: Account & App (Same Single-Expand Accordion State) */}
      <Text style={styles.groupLabel}>Account &amp; App</Text>
      <View style={styles.menuCard}>
        {/* 4. Account Settings */}
        <TouchableOpacity
          onPress={() => toggleAccordionSection('accountSettings')}
          testID="profile-accordion-accountSettings"
          accessibilityRole="button"
          accessibilityState={{
            expanded: expandedSection === 'accountSettings',
          }}
          style={styles.menuRow}
        >
          <Ionicons
            name="person-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Account settings</Text>
          <Text style={styles.menuRightValue}>@{activeUser.username}</Text>
          <Ionicons
            name={
              expandedSection === 'accountSettings'
                ? 'chevron-up'
                : 'chevron-down'
            }
            size={18}
            color={theme.colors.textMuted}
          />
        </TouchableOpacity>
        {expandedSection === 'accountSettings' ? (
          <View
            style={styles.accordionBody}
            testID="profile-accordion-body-accountSettings"
          >
            <Text style={styles.accordionDesc}>
              Signed in as {activeUser.fullName} ({activeUser.email})
            </Text>
            <View style={styles.accordionBtnRow}>
              <SecondaryButton
                title="Edit Profile & Email"
                icon="create-outline"
                variant="outline"
                onPress={openEditModal}
                testID="profile-account-edit-btn"
                style={{ flex: 1 }}
              />
              <SecondaryButton
                title="Change Password"
                icon="key-outline"
                variant="outline"
                onPress={() => navigation.navigate('ChangePassword')}
                testID="profile-account-change-pw-btn"
                style={{ flex: 1 }}
              />
            </View>
          </View>
        ) : null}

        <View style={styles.divider} />

        {/* 5. Notification Settings */}
        <TouchableOpacity
          onPress={() => toggleAccordionSection('notificationSettings')}
          testID="profile-accordion-notificationSettings"
          accessibilityRole="button"
          accessibilityState={{
            expanded: expandedSection === 'notificationSettings',
          }}
          style={styles.menuRow}
        >
          <Ionicons
            name="notifications-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Notification settings</Text>
          <Text style={styles.menuRightValue}>
            {settings.notificationsEnabled ? 'On' : 'Muted'}
          </Text>
          <Ionicons
            name={
              expandedSection === 'notificationSettings'
                ? 'chevron-up'
                : 'chevron-down'
            }
            size={18}
            color={theme.colors.textMuted}
          />
        </TouchableOpacity>
        {expandedSection === 'notificationSettings' ? (
          <View
            style={styles.accordionBody}
            testID="profile-accordion-body-notificationSettings"
          >
            <View style={styles.accordionSwitchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.accordionSubTitle}>Crew notifications</Text>
                <Text style={styles.accordionDesc}>
                  Invitations, room joins, and live sharing alerts.
                </Text>
              </View>
              <Switch
                value={settings.notificationsEnabled}
                onValueChange={(val) => {
                  updateSettings({ notificationsEnabled: val });
                  showToast(
                    val ? 'Notifications Enabled' : 'Notifications Muted',
                    val
                      ? 'Crew alerts are enabled.'
                      : 'All crew notifications are muted.',
                    'info'
                  );
                }}
                trackColor={{
                  false: theme.colors.borderStrong,
                  true: theme.colors.accentPrimary,
                }}
                thumbColor={theme.colors.white}
                accessibilityLabel="Toggle profile notifications"
              />
            </View>
            {React.createElement(
              // eslint-disable-next-line @typescript-eslint/no-require-imports
              require('../../components/settings/NotificationPreferenceRows')
                .NotificationPreferenceRows
            )}
            <SecondaryButton
              title="Open Notification Center"
              icon="notifications-circle-outline"
              variant="outline"
              onPress={() => navigation.navigate('Notifications')}
            />
          </View>
        ) : null}

        <View style={styles.divider} />

        {/* 6. Theme Settings */}
        <TouchableOpacity
          onPress={() => toggleAccordionSection('themeSettings')}
          testID="profile-accordion-themeSettings"
          accessibilityRole="button"
          accessibilityState={{
            expanded: expandedSection === 'themeSettings',
          }}
          style={styles.menuRow}
        >
          <Ionicons
            name="color-palette-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Theme settings</Text>
          <Text style={styles.menuRightValue}>
            {themePreference === 'system'
              ? 'System'
              : isDark
              ? 'Dark'
              : 'Warm Light'}
          </Text>
          <Ionicons
            name={
              expandedSection === 'themeSettings'
                ? 'chevron-up'
                : 'chevron-down'
            }
            size={18}
            color={theme.colors.textMuted}
          />
        </TouchableOpacity>
        {expandedSection === 'themeSettings' ? (
          <View
            style={styles.accordionBody}
            testID="profile-accordion-body-themeSettings"
          >
            <Text style={styles.accordionDesc}>
              Switch between Warm Light, Dark, or follow your device setting.
            </Text>
            <View style={styles.themeRow} accessibilityRole="radiogroup">
              {(
                [
                  { key: 'light', label: 'Light', icon: 'sunny-outline' },
                  { key: 'dark', label: 'Dark', icon: 'moon-outline' },
                  {
                    key: 'system',
                    label: 'System',
                    icon: 'phone-portrait-outline',
                  },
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
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    style={[
                      styles.themeChip,
                      selected && styles.themeChipActive,
                    ]}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={14}
                      color={
                        selected
                          ? theme.colors.onPrimary
                          : theme.colors.textSecondary
                      }
                    />
                    <Text
                      style={[
                        styles.themeChipText,
                        selected && styles.themeChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>

      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => setLogoutModalVisible(true)}
        testID="profile-logout-btn"
        accessibilityRole="button"
        style={styles.logoutBtn}
      >
        <Ionicons
          name="log-out-outline"
          size={18}
          color={theme.colors.danger}
        />
        <Text style={styles.logoutBtnText}>Log Out</Text>
      </TouchableOpacity>

      {/* Edit Profile & Verified Email Change Modal */}
      <Modal
        transparent
        visible={editVisible}
        animationType="fade"
        onRequestClose={() => setEditVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setEditVisible(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={[styles.modalCard, theme.shadows.floating]}>
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  {editView === 'profile' ? (
                    <>
                      <Text style={styles.modalTitle}>Edit Profile</Text>

                      <View style={styles.paletteRow}>
                        {theme.colors.crewPalette.slice(0, 6).map((c) => (
                          <TouchableOpacity
                            key={c}
                            onPress={() => setAvatarColor(c)}
                            style={[
                              styles.swatch,
                              { backgroundColor: c },
                              avatarColor === c && styles.swatchActive,
                            ]}
                          />
                        ))}
                      </View>

                      <AppTextInput
                        label="Full Name"
                        value={fullName}
                        onChangeText={(t) => {
                          setFullName(t);
                          if (editErrors.fullName) {
                            setEditErrors((p) => ({
                              ...p,
                              fullName: undefined,
                            }));
                          }
                        }}
                        error={editErrors.fullName}
                      />

                      <AppTextInput
                        label="Username"
                        autoCapitalize="none"
                        value={username}
                        onChangeText={(t) => {
                          setUsername(t);
                          if (editErrors.username) {
                            setEditErrors((p) => ({
                              ...p,
                              username: undefined,
                            }));
                          }
                        }}
                        error={editErrors.username}
                      />

                      <AppTextInput
                        label="Bio"
                        placeholder="Optional crew bio..."
                        value={bio}
                        onChangeText={setBio}
                        maxLength={100}
                      />

                      {/* Email Display & Change Email Address Trigger (Req 2) */}
                      <View style={styles.emailSectionBox}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.emailSectionLabel}>
                            Email Address
                          </Text>
                          <Text
                            style={styles.emailSectionValue}
                            numberOfLines={1}
                          >
                            {activeUser.email}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => {
                            setEmailChangeError(undefined);
                            setEmailCurrentPassword('');
                            setNewEmailInput('');
                            setEditView('changeEmailRequest');
                          }}
                          testID="profile-open-change-email-btn"
                          style={styles.changeEmailBtn}
                        >
                          <Text style={styles.changeEmailBtnText}>
                            Change Email
                          </Text>
                        </TouchableOpacity>
                      </View>

                      {/* Gallery Photo + 1:1 Crop (Req 4: raw URL input removed cleanly) */}
                      <View style={styles.editPhotoRow}>
                        <Avatar
                          initials={activeUser.avatarInitials}
                          color={avatarColor}
                          imageUrl={profileImageUrl.trim() || null}
                          size={54}
                          ringColor={theme.colors.accentPrimary}
                        />
                        <View style={styles.editPhotoActions}>
                          <SecondaryButton
                            title="Upload Photo (1:1 Crop)"
                            icon="crop-outline"
                            variant="outline"
                            onPress={() => {
                              setEditVisible(false);
                              setCropModalVisible(true);
                            }}
                            style={styles.uploadPhotoBtn}
                            testID="profile-upload-photo-btn"
                          />
                          {profileImageUrl.trim() ? (
                            <TouchableOpacity
                              onPress={() => setProfileImageUrl('')}
                              accessibilityRole="button"
                              testID="profile-remove-photo-btn"
                            >
                              <Text style={styles.removePhotoText}>
                                Remove Photo
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>

                      {editErrors.api ? (
                        <MockBanner
                          tone="warning"
                          title="Save Error"
                          message={editErrors.api}
                          style={{ marginBottom: spacing.sm }}
                        />
                      ) : null}

                      <View style={styles.modalActions}>
                        <SecondaryButton
                          title="Cancel"
                          onPress={() => setEditVisible(false)}
                          style={{ flex: 1 }}
                        />
                        <PrimaryButton
                          title="Save"
                          loading={isLoading}
                          onPress={handleSaveProfile}
                          style={{ flex: 1 }}
                        />
                      </View>
                    </>
                  ) : editView === 'changeEmailRequest' ? (
                    <>
                      <Text style={styles.modalTitle}>
                        Change Email Address
                      </Text>
                      <Text style={styles.accordionDesc}>
                        Enter your current password and the new email address. We will send a verification code to the new address before updating your account.
                      </Text>

                      {emailChangeError ? (
                        <MockBanner
                          tone="warning"
                          title="Verification Error"
                          message={emailChangeError}
                          style={{ marginVertical: spacing.sm }}
                        />
                      ) : null}

                      <AppTextInput
                        label="Current Password"
                        placeholder="Verify your current password"
                        leftIcon="lock-closed-outline"
                        isPassword
                        value={emailCurrentPassword}
                        onChangeText={(t) => {
                          setEmailCurrentPassword(t);
                          if (emailChangeError) setEmailChangeError(undefined);
                        }}
                        testID="profile-email-current-password"
                      />

                      <AppTextInput
                        label="New Email Address"
                        placeholder="Enter your new email address"
                        leftIcon="mail-outline"
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                        value={newEmailInput}
                        onChangeText={(t) => {
                          setNewEmailInput(t);
                          if (emailChangeError) setEmailChangeError(undefined);
                        }}
                        testID="profile-email-new-input"
                      />

                      <View style={styles.modalActions}>
                        <SecondaryButton
                          title="Back"
                          onPress={() => setEditView('profile')}
                          style={{ flex: 1 }}
                        />
                        <PrimaryButton
                          title="Send Code"
                          loading={emailChangeLoading}
                          disabled={emailChangeLoading}
                          onPress={handleRequestEmailChange}
                          testID="profile-email-send-code-btn"
                          style={{ flex: 1 }}
                        />
                      </View>
                    </>
                  ) : (
                    <>
                      <Text style={styles.modalTitle}>Verify New Email</Text>
                      <Text style={styles.accordionDesc}>
                        Enter the 8-character verification code sent to{' '}
                        {newEmailInput.trim().toLowerCase()}.
                      </Text>

                      {emailChangeError ? (
                        <MockBanner
                          tone="warning"
                          title="Verification Error"
                          message={emailChangeError}
                          style={{ marginVertical: spacing.sm }}
                        />
                      ) : null}

                      <AppTextInput
                        label="Verification Code"
                        placeholder="Enter 8-character code"
                        leftIcon="key-outline"
                        autoCapitalize="characters"
                        value={emailVerificationCode}
                        onChangeText={(t) => {
                          setEmailVerificationCode(t.toUpperCase());
                          if (emailChangeError) setEmailChangeError(undefined);
                        }}
                        testID="profile-email-code-input"
                      />

                      <View style={styles.modalActions}>
                        <SecondaryButton
                          title="Back"
                          onPress={() => setEditView('changeEmailRequest')}
                          style={{ flex: 1 }}
                        />
                        <PrimaryButton
                          title="Verify & Update"
                          loading={emailChangeLoading}
                          disabled={emailChangeLoading}
                          onPress={handleConfirmEmailChange}
                          testID="profile-email-confirm-btn"
                          style={{ flex: 1 }}
                        />
                      </View>
                    </>
                  )}
                </ScrollView>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <ConfirmModal
        visible={logoutModalVisible}
        title="Sign Out?"
        message="You can sign back in anytime using your FindMyCrew account credentials."
        confirmLabel="Log Out"
        destructive
        icon="log-out-outline"
        onConfirm={handleConfirmLogout}
        onCancel={() => setLogoutModalVisible(false)}
      />

      <ConfirmModal
        visible={consentModalVisible}
        title="Start Live Location Sharing?"
        message="You are explicitly consenting to share your real-time GPS location, speed, and accuracy with authorized members of your active rooms."
        confirmLabel="Start Sharing"
        icon="shield-checkmark-outline"
        onConfirm={confirmStartSharingFromProfile}
        onCancel={() => setConsentModalVisible(false)}
      />

      <SquareAvatarCropModal
        visible={cropModalVisible}
        userInitials={activeUser.avatarInitials}
        userAvatarColor={activeUser.avatarColor}
        onClose={() => setCropModalVisible(false)}
        onConfirmUploaded={handleCroppedPhotoUploaded}
      />
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: spacing.md,
    },
    headerSettingsBtn: {
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      alignItems: 'center',
      justifyContent: 'center',
    },
    screenTitle: {
      ...theme.typography.h1,
    },
    identityBlock: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.xs,
      paddingBottom: spacing.md,
    },
    identityMeta: {
      flex: 1,
      gap: 2,
    },
    fullName: {
      ...theme.typography.h2,
      fontSize: 20,
    },
    email: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    identityStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 4,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: radius.full,
    },
    liveRoomPillText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontWeight: '600',
    },
    inlineEditChip: {
      marginLeft: 'auto',
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: 4,
      borderRadius: radius.full,
      backgroundColor: theme.colors.secondarySurface,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    inlineEditChipText: {
      ...theme.typography.labelMd,
      color: theme.colors.textPrimary,
    },
    bio: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      marginBottom: spacing.md,
    },
    groupLabel: {
      ...theme.typography.labelLg,
      color: theme.colors.textSecondary,
      marginTop: spacing.sm,
      marginBottom: spacing.sm,
      marginLeft: 2,
    },
    menuCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      paddingHorizontal: spacing.md,
      marginBottom: spacing.lg,
    },
    menuRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.gutterMd,
      paddingVertical: spacing.md,
    },
    menuTitle: {
      ...theme.typography.h3,
      flex: 1,
    },
    menuRightValue: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      fontVariant: ['tabular-nums'],
    },
    accordionBody: {
      paddingBottom: spacing.md,
      gap: spacing.sm,
    },
    accordionBadgeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      flexWrap: 'wrap',
    },
    accordionSwitchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    accordionSubTitle: {
      ...theme.typography.labelMd,
      color: theme.colors.textPrimary,
    },
    accordionDesc: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      lineHeight: 18,
    },
    accordionMutedText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    accordionBtnRow: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    themeRow: {
      flexDirection: 'row',
      gap: spacing.xs + 2,
    },
    themeChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: 9,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      backgroundColor: theme.colors.backgroundSecondary,
    },
    themeChipActive: {
      backgroundColor: theme.colors.accentPrimary,
      borderColor: theme.colors.accentPrimary,
    },
    themeChipText: {
      ...theme.typography.labelMd,
      color: theme.colors.textSecondary,
    },
    themeChipTextActive: {
      color: theme.colors.onPrimary,
    },
    logoutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
      height: 48,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      marginTop: spacing.xs,
    },
    logoutBtnText: {
      ...theme.typography.labelLg,
      color: theme.colors.danger,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: theme.colors.backgroundOverlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.lg,
    },
    modalCard: {
      width: '100%',
      maxWidth: 420,
      maxHeight: '88%',
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
    },
    modalTitle: {
      ...theme.typography.h2,
      marginBottom: spacing.md,
    },
    paletteRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    swatch: {
      width: 26,
      height: 26,
      borderRadius: radius.full,
      borderWidth: 2,
      borderColor: 'transparent',
    },
    swatchActive: {
      borderColor: theme.colors.textPrimary,
    },
    emailSectionBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      marginBottom: spacing.md,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    emailSectionLabel: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      fontWeight: '700',
    },
    emailSectionValue: {
      ...theme.typography.body,
      color: theme.colors.textPrimary,
      marginTop: 2,
    },
    changeEmailBtn: {
      paddingHorizontal: 11,
      paddingVertical: 7,
      borderRadius: radius.sm,
      backgroundColor: theme.colors.accentSoft,
      borderWidth: 1,
      borderColor: theme.colors.accentBorder,
    },
    changeEmailBtnText: {
      ...theme.typography.caption,
      color: theme.colors.accentSecondary,
      fontWeight: '700',
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.sm + 4,
      marginTop: spacing.xs,
    },
    avatarTouchWrap: {
      position: 'relative',
    },
    cameraBadge: {
      position: 'absolute',
      right: -2,
      bottom: -2,
      width: 24,
      height: 24,
      borderRadius: radius.full,
      backgroundColor: theme.colors.accentPrimary,
      borderWidth: 2,
      borderColor: theme.colors.backgroundPrimary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    editPhotoRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      marginBottom: spacing.md,
      padding: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
    editPhotoActions: {
      flex: 1,
      gap: spacing.xs,
    },
    uploadPhotoBtn: {
      minHeight: 38,
      paddingVertical: 6,
    },
    removePhotoText: {
      ...theme.typography.caption,
      color: theme.colors.danger,
      fontWeight: '700',
      marginTop: 2,
    },
  });
