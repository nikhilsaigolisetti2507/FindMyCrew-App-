import React, { useEffect, useState } from 'react';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppTextInput,
  BrandLogo,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { colors, radius, shadows, spacing, typography } from '../../theme';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { getApiErrorBannerTitle, restAuthApiService } from '../../services';
import { validateEmail, validatePassword } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const {
    login,
    demoLogin,
    requestPasswordReset,
    resetPassword,
    isLoading,
    sessionNotice,
    clearSessionNotice,
  } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [demoEnabled, setDemoEnabled] = useState(true);
  const [authError, setAuthError] = useState<string | undefined>();
  const [authErrorTitle, setAuthErrorTitle] = useState<string>('Authentication Error');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  useEffect(() => {
    let active = true;
    if (!restAuthApiService.checkHealth) {
      return;
    }
    restAuthApiService.checkHealth().then((health) => {
      if (!active) return;
      if (typeof health.demoEnabled === 'boolean') {
        setDemoEnabled(health.demoEnabled);
      }
      if (!health.reachable) {
        setAuthErrorTitle(
          health.errorType === 'TIMEOUT'
            ? 'Network Timeout'
            : health.errorType === 'TUNNEL_UNAVAILABLE'
            ? 'Development Tunnel Unavailable'
            : health.errorType === 'DATABASE_UNAVAILABLE'
            ? 'Database Unavailable'
            : health.errorType === 'CORS_ERROR'
            ? 'CORS / Connection Blocked'
            : 'Backend Server Unreachable'
        );
        setAuthError(health.message);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Forgot password 2-step modal state
  const [forgotVisible, setForgotVisible] = useState(false);
  const [resetStep, setResetStep] = useState<'REQUEST' | 'CONFIRM'>('REQUEST');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | undefined>();

  const handleLogin = async () => {
    const emailRes = validateEmail(email);
    const passRes = validatePassword(password);

    if (!emailRes.isValid || !passRes.isValid) {
      setErrors({
        email: emailRes.error,
        password: passRes.error,
      });
      return;
    }

    setErrors({});
    setAuthError(undefined);
    clearSessionNotice();
    try {
      const loggedIn = await login({ email, password, rememberMe });
      showToast(
        'Welcome back!',
        `Signed in as ${loggedIn.fullName}.`,
        'success'
      );
      navigation.replace('MainTabs');
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Sign In Failed');
      const message =
        err instanceof Error ? err.message : 'Unable to sign in.';
      setAuthErrorTitle(title);
      setAuthError(message);
      showToast(title, message, 'error');
    }
  };

  const handleDemoLogin = async () => {
    if (!demoEnabled) {
      const msg = 'Demo login is disabled in production environments.';
      setAuthErrorTitle('Demo Account Unavailable');
      setAuthError(msg);
      showToast('Demo Account Unavailable', msg, 'info');
      return;
    }

    setErrors({});
    setAuthError(undefined);
    clearSessionNotice();
    try {
      const loggedIn = await demoLogin(rememberMe);
      showToast(
        'Welcome back!',
        `Signed in as ${loggedIn.fullName}.`,
        'success'
      );
      navigation.replace('MainTabs');
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Demo Sign In Failed');
      const message =
        err instanceof Error ? err.message : 'Unable to sign in with demo account.';
      setAuthErrorTitle(title);
      setAuthError(message);
      showToast(title, message, 'error');
    }
  };

  const openForgotModal = () => {
    setResetEmail(email);
    setResetToken('');
    setNewPassword('');
    setResetError(undefined);
    setResetStep('REQUEST');
    setForgotVisible(true);
  };

  const handleForgotSubmit = async () => {
    if (resetStep === 'REQUEST') {
      const res = validateEmail(resetEmail);
      if (!res.isValid) {
        setResetError(res.error);
        return;
      }
      setResetError(undefined);
      try {
        const result = await requestPasswordReset(resetEmail);
        if (result.devResetToken) {
          setResetToken(result.devResetToken);
        }
        setResetStep('CONFIRM');
        showToast('Reset Code Issued', result.message, 'info');
      } catch (err) {
        setResetError(
          err instanceof Error ? err.message : 'Unable to request reset.'
        );
      }
      return;
    }

    if (!resetToken.trim()) {
      setResetError('Enter the reset code.');
      return;
    }
    const passCheck = validatePassword(newPassword);
    if (!passCheck.isValid) {
      setResetError(passCheck.error);
      return;
    }
    setResetError(undefined);
    try {
      const message = await resetPassword(resetToken.trim(), newPassword);
      setForgotVisible(false);
      showToast('Password Updated', message, 'success');
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    }
  };

  return (
    <ScreenContainer scrollable>
      <View style={styles.headerSection}>
        <BrandLogo size="md" showText />
        <Text style={styles.title}>Welcome Back</Text>
        <Text style={styles.subtitle}>
          Sign in to check your private crew rooms and shared maps.
        </Text>
      </View>

      <MockBanner
        title={
          authError
            ? authErrorTitle
            : sessionNotice
            ? 'Session Expired'
            : 'JWT Authentication Active'
        }
        tone={authError || sessionNotice ? 'warning' : 'info'}
        message={
          authError ??
          sessionNotice ??
          'Sign in with a registered account or tap Use Demo Account (seeded in dev backend).'
        }
        style={styles.banner}
      />

      <View style={styles.formCard}>
        <AppTextInput
          label="Email Address"
          placeholder="alex@findmycrew.app"
          leftIcon="mail-outline"
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          value={email}
          onChangeText={(text) => {
            setEmail(text);
            if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
          }}
          error={errors.email}
        />

        <AppTextInput
          label="Password"
          placeholder="Enter your password"
          leftIcon="lock-closed-outline"
          isPassword
          value={password}
          onChangeText={(text) => {
            setPassword(text);
            if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
          }}
          error={errors.password}
        />

        <View style={styles.optionsRow}>
          <TouchableOpacity
            onPress={() => setRememberMe((prev) => !prev)}
            style={styles.rememberWrap}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: rememberMe }}
          >
            <View
              style={[
                styles.checkbox,
                rememberMe && styles.checkboxChecked,
              ]}
            >
              {rememberMe ? (
                <Ionicons name="checkmark" size={13} color={colors.onPrimary} />
              ) : null}
            </View>
            <Text style={styles.rememberText}>Remember me</Text>
          </TouchableOpacity>

          <TouchableOpacity onPress={openForgotModal}>
            <Text style={styles.forgotText}>Forgot password?</Text>
          </TouchableOpacity>
        </View>

        <PrimaryButton
          title="Sign In"
          icon="log-in-outline"
          loading={isLoading}
          onPress={handleLogin}
          testID="login-submit-btn"
        />

        <SecondaryButton
          title={demoEnabled ? 'Use Demo Account' : 'Demo Disabled in Production'}
          icon="sparkles-outline"
          variant="outline"
          disabled={isLoading || !demoEnabled}
          onPress={handleDemoLogin}
          style={styles.demoBtn}
          testID="demo-login-btn"
        />
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerText}>New to FindMyCrew?</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Register')}>
          <Text style={styles.footerLink}>Create Account</Text>
        </TouchableOpacity>
      </View>

      {/* Forgot Password Modal */}
      <Modal
        transparent
        visible={forgotVisible}
        animationType="fade"
        onRequestClose={() => setForgotVisible(false)}
      >
        <TouchableWithoutFeedback onPress={() => setForgotVisible(false)}>
          <View style={styles.modalBackdrop}>
            <TouchableWithoutFeedback>
              <View style={[styles.modalCard, shadows.floating]}>
                <Text style={styles.modalTitle}>Reset Password</Text>
                <Text style={styles.modalDesc}>
                  {resetStep === 'REQUEST'
                    ? 'Enter your account email to receive a password reset code.'
                    : 'Enter the reset code and choose a new password.'}
                </Text>

                {resetStep === 'REQUEST' ? (
                  <AppTextInput
                    label="Email Address"
                    placeholder="you@example.com"
                    leftIcon="mail-outline"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    value={resetEmail}
                    onChangeText={(t) => {
                      setResetEmail(t);
                      if (resetError) setResetError(undefined);
                    }}
                    error={resetError}
                  />
                ) : (
                  <>
                    <AppTextInput
                      label="Reset Code"
                      placeholder="8-character code"
                      leftIcon="key-outline"
                      autoCapitalize="characters"
                      value={resetToken}
                      onChangeText={(t) => {
                        setResetToken(t);
                        if (resetError) setResetError(undefined);
                      }}
                    />
                    <AppTextInput
                      label="New Password"
                      placeholder="Minimum 6 characters"
                      leftIcon="lock-closed-outline"
                      isPassword
                      value={newPassword}
                      onChangeText={(t) => {
                        setNewPassword(t);
                        if (resetError) setResetError(undefined);
                      }}
                      error={resetError}
                    />
                  </>
                )}

                <View style={styles.modalActions}>
                  <SecondaryButton
                    title="Cancel"
                    onPress={() => setForgotVisible(false)}
                    style={{ flex: 1 }}
                  />
                  <PrimaryButton
                    title={resetStep === 'REQUEST' ? 'Send Code' : 'Update'}
                    loading={isLoading}
                    onPress={handleForgotSubmit}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  headerSection: {
    alignItems: 'center',
    paddingTop: spacing.lg,
    marginBottom: spacing.md + 4,
  },
  title: {
    ...typography.h1,
    marginTop: spacing.md,
  },
  subtitle: {
    ...typography.body,
    textAlign: 'center',
    marginTop: 6,
    maxWidth: 320,
  },
  banner: {
    marginBottom: spacing.md,
  },
  formCard: {
    backgroundColor: colors.backgroundSecondary,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
  },
  optionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  rememberWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxChecked: {
    backgroundColor: colors.accentPrimary,
    borderColor: colors.accentPrimary,
  },
  rememberText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500',
  },
  forgotText: {
    color: colors.accentSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  demoBtn: {
    marginTop: spacing.sm + 4,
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
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    padding: spacing.lg,
  },
  modalTitle: {
    ...typography.h2,
    marginBottom: 6,
  },
  modalDesc: {
    ...typography.caption,
    marginBottom: spacing.md,
    lineHeight: 19,
  },
  modalActions: {
    flexDirection: 'row',
    gap: spacing.sm + 4,
    marginTop: spacing.xs,
  },
});
