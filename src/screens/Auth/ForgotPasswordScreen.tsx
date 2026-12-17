import React, { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppTextInput,
  BrandLogo,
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
import { ApiRequestError } from '../../services';
import {
  validateConfirmPassword,
  validateEmail,
  validatePassword,
} from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'ForgotPassword'>;

export const ForgotPasswordScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { requestPasswordReset, resetPassword, isLoading } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState(route.params?.initialEmail ?? '');
  const [linkSent, setLinkSent] = useState(false);
  const [hasDevToken, setHasDevToken] = useState(false);
  const [confirmationMessage, setConfirmationMessage] = useState(
    'Check your inbox for the 8-character password reset code. It expires in 30 minutes.'
  );
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCompleteForm, setShowCompleteForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [errorTitle, setErrorTitle] = useState('Reset Error');
  const submitGuardRef = useRef(false);

  const mapForgotError = (err: unknown): { title: string; message: string } => {
    if (err instanceof ApiRequestError) {
      if (err.errorType === 'EMAIL_DELIVERY_FAILED') {
        return {
          title: 'Email Delivery Failed',
          message: "We couldn't send the reset email. Please try again later.",
        };
      }
      if (
        err.errorType === 'BACKEND_UNAVAILABLE' ||
        err.errorType === 'TUNNEL_UNAVAILABLE' ||
        err.errorType === 'TIMEOUT' ||
        err.isNetworkError
      ) {
        return {
          title: 'Connection Error',
          message: 'Unable to connect to the server. Please try again.',
        };
      }
      if (err.errorType === 'RATE_LIMIT_EXCEEDED') {
        return {
          title: 'Too Many Requests',
          message: 'Too many reset requests. Please wait a minute before trying again.',
        };
      }
      if (err.errorType === 'ACCOUNT_NOT_FOUND') {
        return {
          title: 'Account Not Found',
          message:
            err.message ||
            'No account exists with this email address. Please check your email or create an account.',
        };
      }
      if (err.errorType === 'VALIDATION_ERROR' || err.errorType === 'INVALID_REQUEST') {
        return {
          title: 'Invalid Email',
          message: err.message || 'Email address is invalid.',
        };
      }
      return {
        title: 'Reset Error',
        message: err.message || "We couldn't send the reset email. Please try again later.",
      };
    }

    if (err instanceof Error && err.message) {
      const lower = err.message.toLowerCase();
      if (
        lower.includes('network') ||
        lower.includes('failed to fetch') ||
        lower.includes('timed out') ||
        lower.includes('reach the findmycrew backend')
      ) {
        return {
          title: 'Connection Error',
          message: 'Unable to connect to the server. Please try again.',
        };
      }
      return {
        title: 'Reset Error',
        message: err.message,
      };
    }

    return {
      title: 'Reset Error',
      message: "We couldn't send the reset email. Please try again later.",
    };
  };

  const handleSendResetLink = async () => {
    if (submitGuardRef.current || isSubmitting || isLoading) {
      return;
    }

    const res = validateEmail(email);
    if (!res.isValid) {
      setErrorTitle('Invalid Email');
      setError(res.error);
      return;
    }

    setError(undefined);
    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const result = await requestPasswordReset(email.trim());
      if (result.devResetToken) {
        setResetToken(result.devResetToken);
        setShowCompleteForm(true);
        setHasDevToken(true);
      } else {
        setHasDevToken(false);
      }
      setConfirmationMessage(
        result.message ||
          'If an account exists for that email address, we have sent a password reset code.'
      );
      setLinkSent(true);
      showToast(
        result.devResetToken ? 'Reset Link Sent' : 'Reset Code Sent',
        result.message,
        'success'
      );
    } catch (err) {
      const mapped = mapForgotError(err);
      setErrorTitle(mapped.title);
      setError(mapped.message);
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleCompleteReset = async () => {
    if (submitGuardRef.current || isSubmitting || isLoading) {
      return;
    }

    if (!resetToken.trim()) {
      setErrorTitle('Invalid Reset Code');
      setError('Enter the 8-character reset code from your email.');
      return;
    }
    const passCheck = validatePassword(newPassword);
    if (!passCheck.isValid) {
      setErrorTitle('Invalid Password');
      setError(passCheck.error);
      return;
    }

    const matchCheck = validateConfirmPassword(newPassword, confirmNewPassword);
    if (!matchCheck.isValid) {
      setErrorTitle('Password Mismatch');
      setError(matchCheck.error);
      return;
    }

    setError(undefined);
    submitGuardRef.current = true;
    setIsSubmitting(true);
    try {
      const msg = await resetPassword(resetToken.trim(), newPassword);
      showToast('Password Updated', msg, 'success');
      navigation.navigate('Login');
    } catch (err) {
      const mapped = mapForgotError(err);
      setErrorTitle(mapped.title);
      setError(
        err instanceof Error && err.message
          ? err.message
          : mapped.message
      );
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const busy = isSubmitting || isLoading;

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
          <BrandLogo
            size="sm"
            layout="inline"
            showText
            testID="forgot-brand-logo"
          />
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>Reset your password</Text>
          <Text style={styles.subtitle}>
            Enter the email tied to your FindMyCrew account and we'll send an
            8-character reset code.
          </Text>
        </View>

        {error ? (
          <MockBanner
            title={errorTitle}
            tone="warning"
            message={error}
            style={styles.banner}
          />
        ) : null}

        {!linkSent ? (
          <View style={styles.form}>
            <AppTextInput
              label="Email address"
              placeholder="Enter your email address"
              leftIcon="mail-outline"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              value={email}
              onChangeText={(t) => {
                setEmail(t);
                if (error) setError(undefined);
              }}
              testID="forgot-email-input"
            />

            <PrimaryButton
              title="Send Reset Token"
              loading={busy}
              disabled={busy}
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
                <Text style={styles.confirmTitle}>
                  {hasDevToken ? 'Reset link sent' : 'Reset code sent'}
                </Text>
              </View>
              <Text style={styles.confirmBody}>{confirmationMessage}</Text>
            </View>

            <SecondaryButton
              title="Enter Reset Code"
              icon="key-outline"
              onPress={() => navigation.navigate('ResetPassword')}
              testID="forgot-open-reset-screen-btn"
            />

            <TouchableOpacity
              onPress={() => setShowCompleteForm((p) => !p)}
              style={styles.toggleCodeBtn}
              testID="forgot-toggle-code-btn"
            >
              <Text style={styles.toggleCodeText}>
                {showCompleteForm
                  ? 'Hide reset code form'
                  : 'Have your reset code? Enter it inline'}
              </Text>
            </TouchableOpacity>

            {showCompleteForm ? (
              <View style={styles.codeFormCard}>
                <AppTextInput
                  label="Reset code"
                  placeholder="Enter 8-character code (e.g., ZCLHKDS6)"
                  leftIcon="key-outline"
                  autoCapitalize="characters"
                  value={resetToken}
                  onChangeText={(t) => setResetToken(t.toUpperCase())}
                />
                <AppTextInput
                  label="New password"
                  placeholder="At least 6 characters"
                  leftIcon="lock-closed-outline"
                  isPassword
                  value={newPassword}
                  onChangeText={setNewPassword}
                />
                <AppTextInput
                  label="Confirm new password"
                  placeholder="Re-enter your new password"
                  leftIcon="shield-checkmark-outline"
                  isPassword
                  value={confirmNewPassword}
                  onChangeText={setConfirmNewPassword}
                  testID="forgot-confirm-password-input"
                />
                <PrimaryButton
                  title="Update password"
                  loading={busy}
                  disabled={busy}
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
      justifyContent: 'space-between',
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
