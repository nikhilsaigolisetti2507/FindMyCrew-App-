import React, { useMemo, useState } from 'react';
import {
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { CompositeNavigationProp, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import {
  AppTextInput,
  Avatar,
  ConfirmModal,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { MainTabParamList, RootStackParamList, SharingPrecision } from '../../types';
import { useAuth, useCrew, useToast } from '../../hooks';
import { MOCK_CURRENT_USER } from '../../mock';
import { validateFullName, validateUsername } from '../../utils';

type ProfileNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'ProfileTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export const ProfileScreen: React.FC = () => {
  const { theme, isDark, themePreference } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const navigation = useNavigation<ProfileNavProp>();
  const { user, updateProfile, logout, isLoading } = useAuth();
  const { rooms, settings, refreshRooms, isLoadingRooms } = useCrew();
  const { showToast } = useToast();

  const activeUser = user ?? MOCK_CURRENT_USER;

  const [editVisible, setEditVisible] = useState(false);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [fullName, setFullName] = useState(activeUser.fullName);
  const [username, setUsername] = useState(activeUser.username);
  const [bio, setBio] = useState(activeUser.bio ?? '');
  const [profileImageUrl, setProfileImageUrl] = useState(
    activeUser.profileImageUrl ?? ''
  );
  const [avatarColor, setAvatarColor] = useState(activeUser.avatarColor);
  const [sharingPrecision, setSharingPrecision] = useState<SharingPrecision>(
    activeUser.sharingPrecision === 'APPROXIMATE' ? 'APPROXIMATE' : 'PRECISE'
  );
  const [editErrors, setEditErrors] = useState<{
    fullName?: string;
    username?: string;
    api?: string;
  }>({});

  const openEditModal = () => {
    setFullName(activeUser.fullName);
    setUsername(activeUser.username);
    setBio(activeUser.bio ?? '');
    setProfileImageUrl(activeUser.profileImageUrl ?? '');
    setAvatarColor(activeUser.avatarColor);
    setSharingPrecision(
      activeUser.sharingPrecision === 'APPROXIMATE' ? 'APPROXIMATE' : 'PRECISE'
    );
    setEditErrors({});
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
        sharingPrecision,
      });
      setEditVisible(false);
      showToast('Profile Updated', 'Saved changes to your account.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to save profile changes.';
      setEditErrors({ api: msg });
      showToast('Update Failed', msg, 'error');
    }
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
          <Ionicons name="settings-outline" size={20} color={theme.colors.textPrimary} />
        </TouchableOpacity>
      </View>

      {/* Stitch Identity Block (Flat on canvas, horizontal 64px avatar + info) */}
      <View style={styles.identityBlock}>
        <Avatar
          initials={activeUser.avatarInitials}
          color={activeUser.avatarColor}
          imageUrl={activeUser.profileImageUrl}
          size={64}
          presenceStatus={
            settings.isLocationSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED'
          }
          ringColor={theme.colors.accentPrimary}
        />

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
                  backgroundColor: settings.isLocationSharingEnabled
                    ? theme.colors.success
                    : theme.colors.textMuted,
                },
              ]}
            />
            <Text style={styles.liveRoomPillText} numberOfLines={1}>
              {settings.isLocationSharingEnabled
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

      {activeUser.bio ? (
        <Text style={styles.bio}>{activeUser.bio}</Text>
      ) : null}

      {/* Group 1: Location & Privacy */}
      <Text style={styles.groupLabel}>Location & Privacy</Text>
      <View style={styles.menuCard}>
        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
          style={styles.menuRow}
        >
          <Ionicons
            name="locate-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Location permissions</Text>
          <Text style={styles.menuRightValue}>
            {settings.isLocationSharingEnabled ? 'Live active' : 'While using'}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
          style={styles.menuRow}
        >
          <Ionicons
            name="radio-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Sharing preferences</Text>
          <Text style={styles.menuRightValue}>
            {activeUser.sharingPrecision === 'APPROXIMATE' ? 'Approximate' : 'Precise'}
          </Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
          style={styles.menuRow}
        >
          <Ionicons
            name="shield-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Privacy settings</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </TouchableOpacity>
      </View>

      {/* Group 2: Account & App */}
      <Text style={styles.groupLabel}>Account & App</Text>
      <View style={styles.menuCard}>
        <TouchableOpacity
          onPress={openEditModal}
          style={styles.menuRow}
        >
          <Ionicons
            name="person-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Account settings</Text>
          <Text style={styles.menuRightValue}>@{activeUser.username}</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Notifications')}
          style={styles.menuRow}
        >
          <Ionicons
            name="notifications-outline"
            size={20}
            color={theme.colors.textSecondary}
          />
          <Text style={styles.menuTitle}>Notification settings</Text>
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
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
          <Ionicons name="chevron-forward" size={18} color={theme.colors.textMuted} />
        </TouchableOpacity>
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

      {/* Edit Profile Modal */}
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
                      setEditErrors((p) => ({ ...p, fullName: undefined }));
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
                      setEditErrors((p) => ({ ...p, username: undefined }));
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

                <AppTextInput
                  label="Profile Picture URL (Optional)"
                  placeholder="https://..."
                  autoCapitalize="none"
                  autoCorrect={false}
                  value={profileImageUrl}
                  onChangeText={setProfileImageUrl}
                  error={editErrors.api}
                />

                <Text style={styles.precisionLabel}>Location Sharing Precision</Text>
                <View style={styles.precisionRow}>
                  {(['PRECISE', 'APPROXIMATE'] as SharingPrecision[]).map((mode) => {
                    const selected = sharingPrecision === mode;
                    return (
                      <TouchableOpacity
                        key={mode}
                        onPress={() => setSharingPrecision(mode)}
                        style={[
                          styles.precisionChip,
                          selected && styles.precisionChipActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.precisionChipText,
                            selected && styles.precisionChipTextActive,
                          ]}
                        >
                          {mode === 'PRECISE' ? 'Precise GPS' : 'Approximate (~1 km)'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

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
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>

      <ConfirmModal
        visible={logoutModalVisible}
        title="Sign Out?"
        message="You can sign back in anytime using your FindMyCrew account or demo credentials."
        confirmLabel="Log Out"
        destructive
        icon="log-out-outline"
        onConfirm={handleConfirmLogout}
        onCancel={() => setLogoutModalVisible(false)}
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
    precisionLabel: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '700',
      marginBottom: spacing.xs,
    },
    precisionRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginBottom: spacing.md,
    },
    precisionChip: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 10,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      backgroundColor: theme.colors.backgroundSecondary,
    },
    precisionChipActive: {
      borderColor: theme.colors.accentPrimary,
      backgroundColor: theme.colors.accentPrimary,
    },
    precisionChipText: {
      color: theme.colors.textSecondary,
      fontSize: 12,
      fontWeight: '700',
    },
    precisionChipTextActive: {
      color: theme.colors.onPrimary,
    },
    modalActions: {
      flexDirection: 'row',
      gap: spacing.sm + 4,
      marginTop: spacing.xs,
    },
  });
