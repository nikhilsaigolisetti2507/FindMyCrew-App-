import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppTextInput,
  BrandLogo,
  IconButton,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { getApiErrorBannerTitle, restAuthApiService } from '../../services';
import {
  consumePendingInviteCode,
  consumePendingNotificationTarget,
} from '../../services/app/deepLinkState';
import { validateEmail, validatePassword } from '../../utils';

type Props = NativeStackScreenProps<RootStackParamList, 'Login'>;

export const LoginScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const {
    login,
    isLoading,
    sessionNotice,
    clearSessionNotice,
  } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [authError, setAuthError] = useState<string | undefined>();
  const [authErrorTitle, setAuthErrorTitle] = useState<string>('Authentication Error');
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const isMountedRef = useRef(true);
  const authErrorRef = useRef<{ error?: string; title: string }>({
    error: undefined,
    title: 'Authentication Error',
  });
  authErrorRef.current = { error: authError, title: authErrorTitle };

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const isConnectivityBannerTitle = (title: string) =>
    title === 'Backend Server Unreachable' ||
    title === 'Network Timeout' ||
    title === 'Development Tunnel Unavailable' ||
    title === 'Database Unavailable' ||
    title === 'CORS / Connection Blocked';

  const runHealthCheck = useCallback(
    async (clearOnSuccess = false) => {
      if (!restAuthApiService.checkHealth) {
        return;
      }
      setIsCheckingHealth(true);
      try {
        const health = await restAuthApiService.checkHealth();
        if (!isMountedRef.current) {
          return;
        }
        if (!health.reachable) {
          if (
            health.errorType === 'UNAUTHORIZED' ||
            health.errorType === 'INVALID_TOKEN' ||
            health.errorType === 'TOKEN_EXPIRED'
          ) {
            return;
          }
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
        } else {
          if (clearOnSuccess || isConnectivityBannerTitle(authErrorRef.current.title)) {
            setAuthError(undefined);
          }
          if (clearOnSuccess) {
            showToast('Server Connected', 'Backend API is reachable.', 'success');
          }
        }
      } finally {
        if (isMountedRef.current) {
          setIsCheckingHealth(false);
        }
      }
    },
    [showToast]
  );

  useEffect(() => {
    void runHealthCheck(false);
  }, [runHealthCheck]);

  useEffect(() => {
    if (typeof AppState?.addEventListener !== 'function') {
      return;
    }
    let lastState: string = AppState.currentState ?? 'active';
    const subscription = AppState.addEventListener('change', (nextState) => {
      const wasBackground = lastState !== 'active';
      lastState = nextState;
      if (
        wasBackground &&
        nextState === 'active' &&
        authErrorRef.current.error &&
        isConnectivityBannerTitle(authErrorRef.current.title)
      ) {
        void runHealthCheck(false);
      }
    });
    return () => {
      subscription?.remove?.();
    };
  }, [runHealthCheck]);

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
      const pendingInvite = await consumePendingInviteCode();
      if (pendingInvite) {
        navigation.reset({
          index: 1,
          routes: [
            { name: 'MainTabs' },
            { name: 'JoinRoom', params: { prefilledCode: pendingInvite } },
          ],
        });
        return;
      }
      const pendingNotif = consumePendingNotificationTarget();
      if (pendingNotif?.roomId) {
        navigation.reset({
          index: 1,
          routes: [
            { name: 'MainTabs' },
            { name: 'RoomChat', params: { roomId: pendingNotif.roomId } },
          ],
        });
        return;
      }
      if (pendingNotif?.screen === 'Notifications') {
        navigation.reset({
          index: 1,
          routes: [{ name: 'MainTabs' }, { name: 'Notifications' }],
        });
        return;
      }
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
          <BrandLogo
            size="sm"
            layout="inline"
            showText
            testID="login-brand-logo"
          />
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>Welcome back</Text>
          <Text style={styles.subtitle}>
            Sign in to rejoin your rooms and crew chats.
          </Text>
        </View>

        {authError || sessionNotice ? (
          <View style={styles.banner}>
            <MockBanner
              title={
                authError
                  ? authErrorTitle
                  : sessionNotice?.toLowerCase().includes('another device')
                  ? 'Signed Out'
                  : 'Session Expired'
              }
              tone="warning"
              message={authError ?? sessionNotice ?? ''}
            />
            {authError &&
            (authErrorTitle === 'Backend Server Unreachable' ||
              authErrorTitle === 'Network Timeout' ||
              authErrorTitle === 'Development Tunnel Unavailable' ||
              authErrorTitle === 'Database Unavailable') ? (
              <TouchableOpacity
                onPress={() => {
                  void runHealthCheck(true);
                }}
                disabled={isCheckingHealth}
                testID="login-retry-health-btn"
                style={styles.retryServerBtn}
              >
                {isCheckingHealth ? (
                  <ActivityIndicator size="small" color={theme.colors.accentPrimary} />
                ) : (
                  <Ionicons
                    name="refresh-outline"
                    size={14}
                    color={theme.colors.accentPrimary}
                  />
                )}
                <Text style={styles.retryServerText}>
                  {isCheckingHealth ? 'Checking server...' : 'Retry Server Connection'}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <View style={styles.formSection}>
          <AppTextInput
            label="Email address"
            placeholder="Enter your email address"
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

      <TouchableOpacity
        style={styles.aboutLinkWrap}
        onPress={() => navigation.navigate('About')}
        accessibilityRole="button"
        accessibilityLabel="About FindMyCrew and Android App"
        testID="login-about-link"
      >
        <Text style={styles.aboutLinkText}>About FindMyCrew & Download Android App</Text>
      </TouchableOpacity>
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
      gap: spacing.xs + 2,
    },
    retryServerBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      alignSelf: 'flex-start',
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: radius.sm,
      backgroundColor: theme.colors.backgroundCard,
      borderWidth: 1,
      borderColor: theme.colors.borderStrong,
    },
    retryServerText: {
      ...theme.typography.labelMd,
      color: theme.colors.accentPrimary,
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
    aboutLinkWrap: {
      alignItems: 'center',
      paddingTop: spacing.sm,
    },
    aboutLinkText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      textDecorationLine: 'underline',
    },
  });
