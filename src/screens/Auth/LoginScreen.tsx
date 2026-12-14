import React, { useEffect, useMemo, useState } from 'react';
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
import { getApiErrorBannerTitle, restAuthApiService } from '../../services';
import { validateEmail, validatePassword } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const {
    login,
    demoLogin,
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
      showToast('Welcome back!', `Signed in as ${loggedIn.fullName}.`, 'success');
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
      showToast('Welcome back!', `Signed in as ${loggedIn.fullName}.`, 'success');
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
                navigation.replace('Onboarding');
              }
            }}
            accessibilityLabel="Back to welcome"
            size={40}
          />
          <Text style={styles.topBrand}>FindMyCrew</Text>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>
            Sign in to rejoin your rooms and crew chats.
          </Text>
        </View>

        {authError || sessionNotice ? (
          <MockBanner
            title={authError ? authErrorTitle : 'Session Expired'}
            tone="warning"
            message={authError ?? sessionNotice ?? ''}
            style={styles.banner}
          />
        ) : null}

        <View style={styles.formSection}>
          <AppTextInput
            label="Email address"
            placeholder="alex@findmycrew.app"
            leftIcon="mail-outline"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            value={email}
            onChangeText={(text) => {
              setEmail(text);
              if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
              if (authError) setAuthError(undefined);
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
              if (authError) setAuthError(undefined);
            }}
            error={errors.password}
          />

          <View style={styles.utilityRow}>
            <TouchableOpacity
              onPress={() => setRememberMe((prev) => !prev)}
              style={styles.rememberRow}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: rememberMe }}
            >
              <View style={[styles.checkbox, rememberMe && styles.checkboxChecked]}>
                {rememberMe ? (
                  <Ionicons name="checkmark" size={12} color={theme.colors.onPrimary} />
                ) : null}
              </View>
              <Text style={styles.rememberText}>Remember session</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() =>
                navigation.navigate('ForgotPassword', { initialEmail: email })
              }
              accessibilityRole="button"
              testID="login-forgot-password-btn"
            >
              <Text style={styles.forgotText}>Forgot password?</Text>
            </TouchableOpacity>
          </View>

          <PrimaryButton
            title="Sign in"
            loading={isLoading}
            onPress={handleLogin}
            testID="login-submit-btn"
          />

          {demoEnabled ? (
            <SecondaryButton
              title="Use Demo Account"
              variant="outline"
              icon="flash-outline"
              onPress={handleDemoLogin}
              testID="demo-login-btn"
              style={styles.demoBtn}
            />
          ) : null}
        </View>
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerPrompt}>New to FindMyCrew?</Text>
        <TouchableOpacity
          onPress={() => navigation.navigate('Register')}
          testID="login-create-account-link"
        >
          <Text style={styles.footerLink}> Create account</Text>
        </TouchableOpacity>
      </View>
    </ScreenContainer>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'space-between',
      paddingTop: spacing.xs,
      paddingBottom: spacing.lg,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: spacing.lg,
    },
    topBrand: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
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
    formSection: {
      gap: spacing.xs,
    },
    utilityRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.gutterMd,
    },
    rememberRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    checkbox: {
      width: 18,
      height: 18,
      borderRadius: radius.xs - 2,
      borderWidth: 1.5,
      borderColor: theme.colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: theme.colors.backgroundCard,
    },
    checkboxChecked: {
      backgroundColor: theme.colors.accentPrimary,
      borderColor: theme.colors.accentPrimary,
    },
    rememberText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    forgotText: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
    },
    demoBtn: {
      marginTop: spacing.xs,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: spacing.lg,
      borderTopWidth: 1,
      borderTopColor: theme.colors.divider,
    },
    footerPrompt: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    footerLink: {
      ...theme.typography.labelLg,
      color: theme.colors.accentPrimary,
    },
  });
