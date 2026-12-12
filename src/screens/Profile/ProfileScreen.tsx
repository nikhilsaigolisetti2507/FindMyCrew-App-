import React, { useState } from 'react';
import {
  Modal,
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
  StatusBadge,
} from '../../components';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { MainTabParamList, RootStackParamList } from '../../types';
import { useAuth, useCrew, useToast } from '../../hooks';
import { MOCK_CURRENT_USER } from '../../mock';
import { validateFullName, validateUsername } from '../../utils';

type ProfileNavProp = CompositeNavigationProp<
  BottomTabNavigationProp<MainTabParamList, 'ProfileTab'>,
  NativeStackNavigationProp<RootStackParamList>
>;

export const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<ProfileNavProp>();
  const { user, updateProfile, logout, isLoading } = useAuth();
  const { rooms, settings } = useCrew();
  const { showToast } = useToast();

  const activeUser = user ?? MOCK_CURRENT_USER;

  const [editVisible, setEditVisible] = useState(false);
  const [logoutModalVisible, setLogoutModalVisible] = useState(false);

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

  const openEditModal = () => {
    setFullName(activeUser.fullName);
    setUsername(activeUser.username);
    setBio(activeUser.bio ?? '');
    setProfileImageUrl(activeUser.profileImageUrl ?? '');
    setAvatarColor(activeUser.avatarColor);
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
    <ScreenContainer scrollable>
      <View style={styles.header}>
        <Text style={styles.screenTitle}>Profile</Text>
        <StatusBadge label={`ID: ${activeUser.id}`} tone="neutral" />
      </View>

      {/* Profile Hero Card */}
      <View style={[styles.profileCard, shadows.card]}>
        <Avatar
          initials={activeUser.avatarInitials}
          color={activeUser.avatarColor}
          imageUrl={activeUser.profileImageUrl}
          size={84}
          presenceStatus={
            settings.isLocationSharingEnabled ? 'ONLINE' : 'SHARING_DISABLED'
          }
          ringColor={colors.accentPrimary}
        />

        <Text style={styles.fullName}>{activeUser.fullName}</Text>
        <Text style={styles.username}>@{activeUser.username}</Text>
        <Text style={styles.email}>{activeUser.email}</Text>

        {activeUser.bio ? (
          <Text style={styles.bio}>{activeUser.bio}</Text>
        ) : null}

        <SecondaryButton
          title="Edit Profile"
          icon="create-outline"
          variant="outline"
          onPress={openEditModal}
          style={styles.editBtn}
        />
      </View>

      {/* Privacy Status Summary */}
      <View style={styles.visibilityCard}>
        <View style={styles.visHeader}>
          <Ionicons
            name={
              settings.isLocationSharingEnabled
                ? 'radio-outline'
                : 'shield-checkmark-outline'
            }
            size={20}
            color={
              settings.isLocationSharingEnabled
                ? colors.success
                : colors.accentSecondary
            }
          />
          <Text style={styles.visTitle}>Who Can See Your Location</Text>
        </View>
        <Text style={styles.visText}>
          {settings.isLocationSharingEnabled
            ? `UI preview enabled: ${rooms.length} joined rooms are listed. Real GPS sharing starts in Phase 4.`
            : 'Location sharing is OFF by default. Zero rooms can track your coordinates.'}
        </Text>
      </View>

      {/* Menu List */}
      <View style={styles.menuCard}>
        <TouchableOpacity
          onPress={() => navigation.navigate('RoomsTab')}
          style={styles.menuRow}
        >
          <View style={[styles.menuIconWrap, { backgroundColor: colors.accentSoft }]}>
            <Ionicons name="albums-outline" size={20} color={colors.accentPrimary} />
          </View>
          <View style={styles.menuTextWrap}>
            <Text style={styles.menuTitle}>My Rooms</Text>
            <Text style={styles.menuSub}>{rooms.length} active crew rooms</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
          style={styles.menuRow}
        >
          <View style={[styles.menuIconWrap, { backgroundColor: colors.secondarySoft }]}>
            <Ionicons
              name="person-circle-outline"
              size={20}
              color={colors.onSecondarySoft}
            />
          </View>
          <View style={styles.menuTextWrap}>
            <Text style={styles.menuTitle}>Account Settings</Text>
            <Text style={styles.menuSub}>Credentials, notifications & alerts</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity
          onPress={() => navigation.navigate('Settings')}
          style={styles.menuRow}
        >
          <View style={[styles.menuIconWrap, { backgroundColor: colors.successSoft }]}>
            <Ionicons
              name="lock-closed-outline"
              size={20}
              color={colors.success}
            />
          </View>
          <View style={styles.menuTextWrap}>
            <Text style={styles.menuTitle}>Privacy Settings</Text>
            <Text style={styles.menuSub}>
              Location sharing toggle & consent rules
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      </View>

      <SecondaryButton
        title="Log Out"
        icon="log-out-outline"
        variant="danger"
        onPress={() => setLogoutModalVisible(true)}
        testID="profile-logout-btn"
      />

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
              <View style={[styles.modalCard, shadows.floating]}>
                <Text style={styles.modalTitle}>Edit Profile</Text>

                <View style={styles.paletteRow}>
                  {colors.crewPalette.slice(0, 6).map((c) => (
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

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  screenTitle: {
    ...typography.h1,
  },
  profileCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  fullName: {
    ...typography.h1,
    fontSize: 22,
    marginTop: spacing.md,
  },
  username: {
    color: colors.accentSecondary,
    fontSize: 14,
    fontWeight: '600',
    marginTop: 2,
  },
  email: {
    ...typography.caption,
    marginTop: 4,
  },
  bio: {
    ...typography.body,
    fontSize: 13,
    textAlign: 'center',
    marginTop: spacing.sm + 2,
    maxWidth: 320,
  },
  editBtn: {
    marginTop: spacing.md + 2,
    minWidth: 160,
    minHeight: 42,
  },
  visibilityCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  visHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: 4,
  },
  visTitle: {
    ...typography.h3,
    fontSize: 15,
  },
  visText: {
    ...typography.caption,
    lineHeight: 18,
  },
  menuCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.lg,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  menuIconWrap: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTextWrap: {
    flex: 1,
  },
  menuTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '700',
  },
  menuSub: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.divider,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.backgroundOverlay,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
  },
  modalTitle: {
    ...typography.h2,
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
    borderColor: colors.textPrimary,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm + 4,
    marginTop: spacing.xs,
  },
});
