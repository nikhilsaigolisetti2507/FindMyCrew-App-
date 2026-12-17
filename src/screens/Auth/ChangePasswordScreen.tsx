import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppHeader,
  AppTextInput,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { ApiRequestError } from '../../services';
import { validateConfirmPassword, validatePassword } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'ChangePassword'>;

export const ChangePasswordScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { changePassword, isLoading } = useAuth();
  const { showToast } = useToast();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [errorTitle, setErrorTitle] = useState('Password Update Error');
  const [error, setError] = useState<string | undefined>();
  const submitGuardRef = useRef(false);

  const handleSubmit = async () => {
    if (submitGuardRef.current || isSubmitting || isLoading) {
      return;
    }

    if (!currentPassword.trim()) {
      setErrorTitle('Current Password Required');
      setError('Enter your current password to verify your identity.');
      return;
    }

    const strength = validatePassword(newPassword);
    if (!strength.isValid) {
      setErrorTitle('Weak Password');
      setError(strength.error);
      return;
    }

    if (!/[0-9!@#$%^&*(),.?":{}|<>_-]/.test(newPassword)) {
      setErrorTitle('Weak Password');
      setError('Include at least one number or symbol in your new password.');
      return;
    }

    if (newPassword === currentPassword) {
      setErrorTitle('Password Already Used');
      setError('New password must be different from your current password.');
      return;
    }

    const match = validateConfirmPassword(newPassword, confirmNewPassword);
    if (!match.isValid) {
      setErrorTitle('Password Mismatch');
      setError(match.error);
      return;
    }

    setError(undefined);
    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const msg = await changePassword(currentPassword, newPassword);
      setSuccessMessage(msg || 'Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast('Password Changed', msg || 'Your password was updated.', 'success');
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.errorType === 'INVALID_CURRENT_PASSWORD') {
          setErrorTitle('Incorrect Current Password');
          setError(err.message || 'Current password is incorrect.');
        } else if (err.errorType === 'PASSWORD_REUSED') {
          setErrorTitle('Password Already Used');
          setError(
            err.message ||
              'You have already used this password. Choose a different password.'
          );
        } else if (err.isNetworkError || err.errorType === 'BACKEND_UNAVAILABLE') {
          setErrorTitle('Connection Error');
          setError('Unable to reach server. Please try again.');
        } else {
          setErrorTitle('Password Update Error');
          setError(err.message || 'Unable to change password right now.');
        }
      } else {
        setErrorTitle('Password Update Error');
        setError(err instanceof Error ? err.message : 'Unable to change password.');
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || isLoading;

  return (
    <ScreenContainer scrollable contentContainerStyle={styles.scrollContent}>
      <AppHeader
        title="Change Password"
        subtitle="Update your password immediately in-app"
      />

      {error ? (
        <MockBanner
          title={errorTitle}
          tone="warning"
          message={error}
          style={styles.banner}
        />
      ) : null}

      {successMessage ? (
        <View style={styles.successCard} testID="change-password-success-card">
          <View style={styles.successRow}>
            <Ionicons
              name="checkmark-circle"
              size={22}
              color={theme.colors.accentPrimary}
            />
            <Text style={styles.successTitle}>Password Changed</Text>
          </View>
          <Text style={styles.successText}>{successMessage}</Text>
          <PrimaryButton
            title="Done"
            onPress={() => navigation.goBack()}
            testID="change-password-done-btn"
          />
        </View>
      ) : (
        <View style={styles.form}>
          <AppTextInput
            label="Current password"
            placeholder="Enter your current password"
            leftIcon="lock-closed-outline"
            isPassword
            value={currentPassword}
            onChangeText={(t) => {
              setCurrentPassword(t);
              if (error) setError(undefined);
            }}
            testID="change-pw-current-input"
          />

          <AppTextInput
            label="New password"
            placeholder="At least 6 characters with a number or symbol"
            leftIcon="key-outline"
            isPassword
            helperText="Cannot match your current or recently used passwords"
            value={newPassword}
            onChangeText={(t) => {
              setNewPassword(t);
              if (error) setError(undefined);
            }}
            testID="change-pw-new-input"
          />

          <AppTextInput
            label="Confirm new password"
            placeholder="Re-enter your new password"
            leftIcon="shield-checkmark-outline"
            isPassword
            value={confirmNewPassword}
            onChangeText={(t) => {
              setConfirmNewPassword(t);
              if (error) setError(undefined);
            }}
            testID="change-pw-confirm-input"
          />

          <PrimaryButton
            title="Update Password"
            loading={busy}
            disabled={busy}
            onPress={handleSubmit}
            testID="change-pw-submit-btn"
          />

          <SecondaryButton
            title="Cancel"
            variant="outline"
            onPress={() => navigation.goBack()}
          />
        </View>
      )}
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    scrollContent: {
      flexGrow: 1,
      paddingBottom: spacing.xl,
    },
    banner: {
      marginBottom: spacing.md,
    },
    form: {
      gap: spacing.sm,
      marginTop: spacing.xs,
    },
    successCard: {
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: theme.colors.accentBorder,
      backgroundColor: theme.colors.backgroundCard,
      gap: spacing.md,
      marginTop: spacing.sm,
    },
    successRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    successTitle: {
      ...theme.typography.h3,
      color: theme.colors.accentPrimary,
    },
    successText: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
  });
