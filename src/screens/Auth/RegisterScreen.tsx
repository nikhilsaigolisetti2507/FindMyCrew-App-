import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  AppTextInput,
  Avatar,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
} from '../../components';
import { colors, radius, spacing, typography } from '../../theme';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import {
  getInitials,
  validateConfirmPassword,
  validateEmail,
  validateFullName,
  validatePassword,
  validateUsername,
} from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'Register'>;

interface FormErrors {
  fullName?: string;
  username?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export const RegisterScreen: React.FC<Props> = ({ navigation }) => {
  const { register, isLoading } = useAuth();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState<string>(colors.crewPalette[0]);
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [submitErrorTitle, setSubmitErrorTitle] = useState<string>('Registration Error');
  const [errors, setErrors] = useState<FormErrors>({});

  const previewInitials = getInitials(fullName || 'New Crew');

  const handleRegister = async () => {
    const nameRes = validateFullName(fullName);
    const userRes = validateUsername(username);
    const emailRes = validateEmail(email);
    const passRes = validatePassword(password);
    const confirmRes = validateConfirmPassword(password, confirmPassword);

    if (
      !nameRes.isValid ||
      !userRes.isValid ||
      !emailRes.isValid ||
      !passRes.isValid ||
      !confirmRes.isValid
    ) {
      setErrors({
        fullName: nameRes.error,
        username: userRes.error,
        email: emailRes.error,
        password: passRes.error,
        confirmPassword: confirmRes.error,
      });
      return;
    }

    setErrors({});
    setSubmitError(undefined);
    try {
      await register({
        fullName,
        username,
        email,
        password,
        avatarColor,
      });
      showToast(
        'Account Created',
        'Welcome to FindMyCrew! Location sharing is OFF by default.',
        'success'
      );
      navigation.replace('MainTabs');
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Registration Error');
      const message =
        err instanceof Error ? err.message : 'Unable to create account.';
      setSubmitErrorTitle(title);
      setSubmitError(message);
      showToast(title, message, 'error');
    }
  };

  return (
    <ScreenContainer scrollable>
      <AppHeader title="Create Account" subtitle="Join your private crew map" />

      <MockBanner
        title={submitError ? submitErrorTitle : 'Secure Account Registration'}
        tone={submitError ? 'warning' : 'info'}
        message={
          submitError ??
          'Creates your FindMyCrew account with BCrypt password hashing and JWT authentication.'
        }
        style={styles.banner}
      />

      {/* Profile picture placeholder & color picker */}
      <View style={styles.avatarSection}>
        <View style={styles.avatarPickerBox}>
          <Avatar
            initials={previewInitials}
            color={avatarColor}
            size={74}
            ringColor={colors.accentPrimary}
          />
          <View style={styles.cameraPill}>
            <Ionicons name="camera-outline" size={14} color={colors.onPrimary} />
          </View>
        </View>
        <Text style={styles.avatarHint}>Profile Avatar Placeholder</Text>
        <View style={styles.paletteRow}>
          {colors.crewPalette.slice(0, 6).map((swatch) => (
            <TouchableOpacity
              key={swatch}
              onPress={() => setAvatarColor(swatch)}
              style={[
                styles.swatch,
                { backgroundColor: swatch },
                avatarColor === swatch && styles.swatchActive,
              ]}
              accessibilityLabel={`Select avatar color ${swatch}`}
            />
          ))}
        </View>
      </View>

      <View style={styles.formCard}>
        <AppTextInput
          label="Full Name"
          placeholder="Jordan Vance"
          leftIcon="person-outline"
          value={fullName}
          onChangeText={(t) => {
            setFullName(t);
            if (errors.fullName) setErrors((p) => ({ ...p, fullName: undefined }));
          }}
          error={errors.fullName}
        />

        <AppTextInput
          label="Username"
          placeholder="jordan.v"
          leftIcon="at-outline"
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={(t) => {
            setUsername(t);
            if (errors.username) setErrors((p) => ({ ...p, username: undefined }));
          }}
          error={errors.username}
        />

        <AppTextInput
          label="Email Address"
          placeholder="jordan@example.com"
          leftIcon="mail-outline"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          value={email}
          onChangeText={(t) => {
            setEmail(t);
            if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
          }}
          error={errors.email}
        />

        <AppTextInput
          label="Password"
          placeholder="Minimum 6 characters"
          leftIcon="lock-closed-outline"
          isPassword
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
          }}
          error={errors.password}
        />

        <AppTextInput
          label="Confirm Password"
          placeholder="Re-enter your password"
          leftIcon="shield-checkmark-outline"
          isPassword
          value={confirmPassword}
          onChangeText={(t) => {
            setConfirmPassword(t);
            if (errors.confirmPassword) {
              setErrors((p) => ({ ...p, confirmPassword: undefined }));
            }
          }}
          error={errors.confirmPassword}
        />

        <PrimaryButton
          title="Create Account"
          icon="person-add-outline"
          loading={isLoading}
          onPress={handleRegister}
          testID="register-submit-btn"
        />
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerText}>Already have an account?</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Login')}>
          <Text style={styles.footerLink}>Sign In</Text>
        </TouchableOpacity>
      </View>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  banner: {
    marginBottom: spacing.md,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: spacing.md + 4,
  },
  avatarPickerBox: {
    position: 'relative',
  },
  cameraPill: {
    position: 'absolute',
    bottom: 0,
    right: -2,
    width: 26,
    height: 26,
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
    borderWidth: 2,
    borderColor: colors.backgroundPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarHint: {
    ...typography.caption,
    fontSize: 12,
    marginTop: spacing.xs + 4,
  },
  paletteRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  swatch: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchActive: {
    borderColor: colors.textPrimary,
    transform: [{ scale: 1.12 }],
  },
  formCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.lg,
  },
  footerText: {
    color: colors.textSecondary,
    fontSize: 14,
  },
  footerLink: {
    color: colors.accentSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
});
