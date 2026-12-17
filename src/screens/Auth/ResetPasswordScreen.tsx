import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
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
import { validateConfirmPassword, validatePassword } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'ResetPassword'>;

function extractWebQueryToken(): string {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return '';
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('token')?.trim() ?? '';
  } catch {
    return '';
  }
}

export const ResetPasswordScreen: React.FC<Props> = ({ navigation, route }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { validateResetToken, resetPassword, isLoading } = useAuth();
  const { showToast } = useToast();

  const initialToken = useMemo(() => {
    const paramToken = route.params?.token?.trim() ?? '';
    return paramToken || extractWebQueryToken();
  }, [route.params?.token]);

  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isValidatingLink, setIsValidatingLink] = useState(Boolean(initialToken));
  const [linkInvalidReason, setLinkInvalidReason] = useState<string | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resetSuccessMessage, setResetSuccessMessage] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [errorTitle, setErrorTitle] = useState('Reset Error');

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (initialToken) {
      setToken(initialToken);
    }
  }, [initialToken]);

  useEffect(() => {
    const candidate = initialToken.trim();
    if (!candidate) {
      setIsValidatingLink(false);
      setLinkInvalidReason(undefined);
      return;
    }

    let cancelled = false;
    setIsValidatingLink(true);
    setLinkInvalidReason(undefined);
    setError(undefined);

    validateResetToken(candidate)
      .then(() => {
        if (cancelled || !isMountedRef.current) return;
        setIsValidatingLink(false);
      })
      .catch((err) => {
        if (cancelled || !isMountedRef.current) return;
        setIsValidatingLink(false);
        if (err instanceof ApiRequestError) {
          if (err.errorType === 'RESET_TOKEN_EXPIRED') {
            setLinkInvalidReason('This reset code has expired. Request a new code.');
            return;
          }
          if (
            err.errorType === 'RESET_TOKEN_INVALID' ||
            err.errorType === 'RESET_TOKEN_USED'
          ) {
            setLinkInvalidReason('This reset code is invalid or has already been used.');
            return;
          }
          if (
            err.errorType === 'BACKEND_UNAVAILABLE' ||
            err.errorType === 'TIMEOUT' ||
            err.isNetworkError
          ) {
            setErrorTitle('Connection Error');
            setError('Unable to connect to the server. Please try again.');
            return;
          }
        }
        setLinkInvalidReason(
          err instanceof Error && err.message
            ? err.message
            : 'This reset code is invalid or has already been used.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [initialToken, validateResetToken]);

  const mapResetError = (err: unknown): { title: string; message: string } => {
    if (err instanceof ApiRequestError) {
      if (err.errorType === 'PASSWORD_REUSED') {
        return {
          title: 'Password Already Used',
          message:
            err.message ||
            'You have already used this password. Choose a different password.',
        };
      }
      if (err.errorType === 'RESET_TOKEN_EXPIRED') {
        return {
          title: 'Reset Code Expired',
          message: 'This reset code has expired. Request a new code.',
        };
      }
      if (
        err.errorType === 'RESET_TOKEN_INVALID' ||
        err.errorType === 'RESET_TOKEN_USED'
      ) {
        return {
          title: 'Invalid Reset Code',
          message: 'This reset code is invalid or has already been used.',
        };
      }
      if (
        err.errorType === 'BACKEND_UNAVAILABLE' ||
        err.errorType === 'TIMEOUT' ||
        err.errorType === 'TUNNEL_UNAVAILABLE' ||
        err.isNetworkError
      ) {
        return {
          title: 'Connection Error',
          message: 'Unable to connect to the server. Please try again.',
        };
      }
      if (err.errorType === 'VALIDATION_ERROR' || err.errorType === 'INVALID_REQUEST') {
        return {
          title: 'Invalid Password',
          message: err.message || 'Password must be at least 6 characters long.',
        };
      }
      return {
        title: 'Reset Error',
        message: err.message || 'Unable to reset password. Please try again.',
      };
    }
    return {
      title: 'Reset Error',
      message:
        err instanceof Error && err.message
          ? err.message
          : 'Unable to reset password. Please try again.',
    };
  };

  const handleSubmit = async () => {
    if (isSubmitting || isLoading) return;

    const trimmedToken = token.trim().toUpperCase();
    if (!trimmedToken) {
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

    const confirmCheck = validateConfirmPassword(newPassword, confirmPassword);
    if (!confirmCheck.isValid) {
      setErrorTitle('Password Mismatch');
      setError(confirmCheck.error);
      return;
    }

    setError(undefined);
    setIsSubmitting(true);
    try {
      await resetPassword(trimmedToken, newPassword);
      if (!isMountedRef.current) return;
      const successMsg = 'Password reset successfully.';
      setResetSuccessMessage(successMsg);
      showToast('Password Updated', successMsg, 'success');
      navigation.replace('Login');
    } catch (err) {
      if (!isMountedRef.current) return;
      const mapped = mapResetError(err);
      setErrorTitle(mapped.title);
      setError(mapped.message);
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const submitting = isSubmitting || isLoading;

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
            testID="reset-brand-logo"
          />
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>Create a new password</Text>
          <Text style={styles.subtitle}>
            Enter the 8-character reset code sent to your email along with a new
            password you haven't used recently.
          </Text>
        </View>

        {isValidatingLink ? (
          <View style={styles.statusCard} testID="reset-validating-card">
            <ActivityIndicator color={theme.colors.accentPrimary} />
            <Text style={styles.statusBody}>Verifying your reset code…</Text>
          </View>
        ) : null}

        {linkInvalidReason ? (
          <View style={styles.invalidStack}>
            <MockBanner
              title="Reset Code Unavailable"
              tone="warning"
              message={linkInvalidReason}
              style={styles.banner}
            />
            <PrimaryButton
              title="Request a new code"
              onPress={() => navigation.replace('ForgotPassword')}
              testID="reset-request-new-link-btn"
            />
            <SecondaryButton
              title="Return to sign in"
              variant="outline"
              onPress={() => navigation.replace('Login')}
              testID="reset-return-login-btn"
            />
          </View>
        ) : resetSuccessMessage ? (
          <View style={styles.statusCard}>
            <View style={styles.confirmRow}>
              <Ionicons
                name="checkmark-circle"
                size={20}
                color={theme.colors.accentPrimary}
              />
              <Text style={styles.confirmTitle}>Password reset successfully.</Text>
            </View>
            <Text style={styles.statusBody}>
              You can now sign in with your new password.
            </Text>
            <PrimaryButton
              title="Go to sign in"
              onPress={() => navigation.replace('Login')}
              testID="reset-go-login-btn"
            />
          </View>
        ) : !isValidatingLink ? (
          <View style={styles.form}>
            {error ? (
              <MockBanner
                title={errorTitle}
                tone="warning"
                message={error}
                style={styles.banner}
              />
            ) : null}

            {initialToken ? (
              <View style={styles.verifiedBadge}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={18}
                  color={theme.colors.accentPrimary}
                />
                <Text style={styles.verifiedText}>
                  Reset code verified · Enter your new password below
                </Text>
              </View>
            ) : (
              <AppTextInput
                label="Reset code"
                placeholder="Enter 8-character code (e.g., ZCLHKDS6)"
                leftIcon="key-outline"
                autoCapitalize="characters"
                autoCorrect={false}
                value={token}
                onChangeText={(text) => {
                  setToken(text.toUpperCase());
                  if (error) setError(undefined);
                }}
                testID="reset-token-input"
              />
            )}

            <AppTextInput
              label="New Password"
              placeholder="At least 6 characters"
              leftIcon="lock-closed-outline"
              isPassword
              value={newPassword}
              onChangeText={(text) => {
                setNewPassword(text);
                if (error) setError(undefined);
              }}
              testID="reset-new-password-input"
            />

            <AppTextInput
              label="Confirm New Password"
              placeholder="Re-enter your new password"
              leftIcon="lock-closed-outline"
              isPassword
              value={confirmPassword}
              onChangeText={(text) => {
                setConfirmPassword(text);
                if (error) setError(undefined);
              }}
              testID="reset-confirm-password-input"
            />

            <Text style={styles.policyHint}>
              Minimum 6 characters. Cannot reuse your current or last 5 passwords.
            </Text>

            <PrimaryButton
              title="Reset Password"
              loading={submitting}
              disabled={submitting}
              onPress={handleSubmit}
              testID="reset-password-submit-btn"
            />

            <TouchableOpacity
              onPress={() => navigation.navigate('ForgotPassword')}
              style={styles.requestAgainBtn}
              testID="reset-request-another-link"
            >
              <Text style={styles.requestAgainText}>Need a new reset code?</Text>
            </TouchableOpacity>
          </View>
        ) : null}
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
    verifiedBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundElevated,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      marginBottom: spacing.xs,
    },
    verifiedText: {
      ...theme.typography.labelMd,
      color: theme.colors.textPrimary,
      flex: 1,
    },
    policyHint: {
      ...theme.typography.caption,
      color: theme.colors.textMuted,
      marginBottom: spacing.xs,
    },
    statusCard: {
      padding: spacing.md,
      borderRadius: radius.md,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      gap: spacing.sm,
      alignItems: 'flex-start',
    },
    confirmRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    confirmTitle: {
      ...theme.typography.h3,
    },
    statusBody: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    invalidStack: {
      gap: spacing.sm,
    },
    requestAgainBtn: {
      alignSelf: 'center',
      paddingVertical: spacing.sm,
    },
    requestAgainText: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
  });
