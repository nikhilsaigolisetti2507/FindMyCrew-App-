import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppTextInput,
  IconButton,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { validateEmail, validatePassword } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'ForgotPassword'>;

export const ForgotPasswordScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { requestPasswordReset, resetPassword, isLoading } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState(route.params?.initialEmail ?? '');
  const [linkSent, setLinkSent] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCompleteForm, setShowCompleteForm] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const handleSendResetLink = async () => {
    const res = validateEmail(email);
    if (!res.isValid) {
      setError(res.error);
      return;
    }
    setError(undefined);
    try {
      const result = await requestPasswordReset(email);
      if (result.devResetToken) {
        setResetToken(result.devResetToken);
        setShowCompleteForm(true);
      }
      setLinkSent(true);
      showToast('Reset Link Sent', result.message, 'success');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset.');
    }
  };

  const handleCompleteReset = async () => {
    if (!resetToken.trim()) {
      setError('Enter the reset code from your email.');
      return;
    }
    const passCheck = validatePassword(newPassword);
    if (!passCheck.isValid) {
      setError(passCheck.error);
      return;
    }
    setError(undefined);
    try {
      const msg = await resetPassword(resetToken.trim(), newPassword);
      showToast('Password Updated', msg, 'success');
      navigation.navigate('Login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    }
  };

  return (
    <ScreenContainer scrollable contentContainerStyle={styles.scrollContent}>
      <View>
        <View style={styles.topBar}>
          <IconButton
            icon="arrow-back"
            onPress={() => {
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.replace('Login');
              }
            }}
            accessibilityLabel="Back to sign in"
            size={40}
          />
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>Reset your password</Text>
          <Text style={styles.subtitle}>
            Enter the email tied to your FindMyCrew account and we'll send a reset
            link.
          </Text>
        </View>

        {error ? (
          <MockBanner
            title="Reset Error"
            tone="warning"
            message={error}
            style={styles.banner}
          />
        ) : null}

        {!linkSent ? (
          <View style={styles.form}>
            <AppTextInput
              label="Email address"
              placeholder="maya.chen@findmycrew.app"
              leftIcon="mail-outline"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                if (error) setError(undefined);
              }}
            />

            <PrimaryButton
              title="Send reset link"
              loading={isLoading}
              onPress={handleSendResetLink}
              testID="forgot-send-link-btn"
            />
          </View>
        ) : (
          <View style={styles.sentStack}>
            <View style={styles.confirmationCard}>
              <View style={styles.confirmRow}>
                <Ionicons
                  name="checkmark-circle"
                  size={20}
                  color={theme.colors.accentPrimary}
                />
                <Text style={styles.confirmTitle}>Reset link sent</Text>
              </View>
              <Text style={styles.confirmBody}>
                Check your inbox for a link valid for 15 minutes.
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => setShowCompleteForm((p) => !p)}
              style={styles.toggleCodeBtn}
            >
              <Text style={styles.toggleCodeText}>
                {showCompleteForm
                  ? 'Hide reset code form'
                  : 'Have a reset code? Enter new password'}
              </Text>
            </TouchableOpacity>

            {showCompleteForm ? (
              <View style={styles.codeFormCard}>
                <AppTextInput
                  label="Reset code"
                  placeholder="Paste reset code"
                  leftIcon="key-outline"
                  value={resetToken}
                  onChangeText={setResetToken}
                />
                <AppTextInput
                  label="New password"
                  placeholder="At least 6 characters"
                  leftIcon="lock-closed-outline"
                  isPassword
                  value={newPassword}
                  onChangeText={setNewPassword}
                />
                <PrimaryButton
                  title="Update password"
                  loading={isLoading}
                  onPress={handleCompleteReset}
                  testID="forgot-complete-reset-btn"
                />
              </View>
            ) : null}

            <SecondaryButton
              title="Return to sign in"
              variant="outline"
              onPress={() => navigation.navigate('Login')}
              testID="forgot-return-login-btn"
            />
          </View>
        )}
      </View>
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    scrollContent: {
      flexGrow: 1,
      paddingTop: spacing.xs,
      paddingBottom: spacing.xl,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingBottom: spacing.lg,
    },
    headingBlock: {
      gap: spacing.xs + 2,
      marginBottom: spacing.lg,
    },
    title: {
      ...theme.typography.heroTitle,
      fontSize: 28,
      lineHeight: 34,
    },
    subtitle: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    banner: {
      marginBottom: spacing.md,
    },
    form: {
      gap: spacing.sm,
    },
    sentStack: {
      gap: spacing.md,
    },
    confirmationCard: {
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      gap: spacing.xs,
    },
    confirmRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    confirmTitle: {
      ...theme.typography.h3,
    },
    confirmBody: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    toggleCodeBtn: {
      alignSelf: 'flex-start',
      paddingVertical: spacing.xs,
    },
    toggleCodeText: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
    codeFormCard: {
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
    },
  });
