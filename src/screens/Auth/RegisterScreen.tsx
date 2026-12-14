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
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { getApiErrorBannerTitle } from '../../services';
import {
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
  terms?: string;
}

export const RegisterScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { register, isLoading } = useAuth();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [submitErrorTitle, setSubmitErrorTitle] = useState<string>('Registration Error');
  const [errors, setErrors] = useState<FormErrors>({});

  const deriveUsername = (rawName: string) =>
    rawName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 24);

  const handleRegister = async () => {
    const resolvedUsername = username.trim() || deriveUsername(fullName);
    const nameRes = validateFullName(fullName);
    const userRes = validateUsername(resolvedUsername);
    const emailRes = validateEmail(email);
    const passRes = validatePassword(password);
    const confirmRes = confirmPassword
      ? validateConfirmPassword(password, confirmPassword)
      : { isValid: true, error: undefined };
    const termsErr = termsAccepted
      ? undefined
      : 'Please agree to the Terms of Service and Privacy Policy.';

    if (
      !nameRes.isValid ||
      !userRes.isValid ||
      !emailRes.isValid ||
      !passRes.isValid ||
      !confirmRes.isValid ||
      Boolean(termsErr)
    ) {
      setErrors({
        fullName: nameRes.error,
        username: userRes.error,
        email: emailRes.error,
        password: passRes.error,
        confirmPassword: confirmRes.error,
        terms: termsErr,
      });
      return;
    }

    setErrors({});
    setSubmitError(undefined);
    try {
      await register({
        fullName,
        username: resolvedUsername,
        email,
        password,
        avatarColor: theme.colors.crewPalette[0],
        termsAccepted: true,
      });
      showToast(
        'Account Created',
        'Welcome to FindMyCrew! Location sharing stays paused until you enable it.',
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
            accessibilityLabel="Back"
            size={40}
          />
          <Text style={styles.stepLabel}>Step 1 of 1</Text>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>Create your account</Text>
          <Text style={styles.subtitle}>
            Use your real name so friends recognize you on the map.
          </Text>
        </View>

        {submitError ? (
          <MockBanner
            title={submitErrorTitle}
            tone="warning"
            message={submitError}
            style={styles.banner}
          />
        ) : null}

        <AppTextInput
          label="Full name"
          placeholder="Maya Chen"
          autoCapitalize="words"
          value={fullName}
          onChangeText={(t) => {
            setFullName(t);
            if (!usernameEdited) {
              setUsername(deriveUsername(t));
            }
            if (errors.fullName) setErrors((p) => ({ ...p, fullName: undefined }));
          }}
          error={errors.fullName}
        />

        <AppTextInput
          label="Handle"
          placeholder="maya.chen"
          leftIcon="at"
          autoCapitalize="none"
          autoCorrect={false}
          value={username}
          onChangeText={(t) => {
            setUsernameEdited(true);
            setUsername(t.toLowerCase());
            if (errors.username) setErrors((p) => ({ ...p, username: undefined }));
          }}
          error={errors.username}
        />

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
            if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
          }}
          error={errors.email}
        />

        <AppTextInput
          label="Password"
          placeholder="At least 6 characters"
          leftIcon="lock-closed-outline"
          isPassword
          helperText="Include a number or symbol for account safety"
          value={password}
          onChangeText={(t) => {
            setPassword(t);
            if (errors.password) setErrors((p) => ({ ...p, password: undefined }));
          }}
          error={errors.password}
        />

        <AppTextInput
          label="Confirm password"
          placeholder="Re-enter password"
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

        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            setTermsAccepted((prev) => !prev);
            if (errors.terms) setErrors((p) => ({ ...p, terms: undefined }));
          }}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: termsAccepted }}
          testID="register-terms-checkbox"
          style={styles.termsRow}
        >
          <View style={[styles.checkbox, termsAccepted && styles.checkboxChecked]}>
            {termsAccepted ? (
              <Ionicons name="checkmark" size={13} color={theme.colors.onPrimary} />
            ) : null}
          </View>
          <Text style={styles.termsText}>
            I agree to the{' '}
            <Text style={styles.termsBold}>Terms of Service</Text> and{' '}
            <Text style={styles.termsBold}>Privacy Policy</Text>. My location is
            only shared with rooms I join.
          </Text>
        </TouchableOpacity>
        {errors.terms ? (
          <Text style={styles.termsError}>{errors.terms}</Text>
        ) : null}

        <PrimaryButton
          title="Create account"
          loading={isLoading}
          onPress={handleRegister}
          testID="register-submit-btn"
          style={styles.submitBtn}
        />
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerPrompt}>Already have an account?</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Login')}>
          <Text style={styles.footerLink}> Sign in</Text>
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
      paddingBottom: spacing.xl,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingBottom: spacing.gutterMd,
    },
    stepLabel: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    headingBlock: {
      marginBottom: spacing.md,
    },
    title: {
      ...theme.typography.heroTitle,
      fontSize: 28,
      lineHeight: 34,
    },
    subtitle: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
      marginTop: spacing.xs,
    },
    banner: {
      marginBottom: spacing.md,
    },
    termsRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.gutterMd,
      marginTop: spacing.xs,
      marginBottom: spacing.xs,
    },
    checkbox: {
      width: 20,
      height: 20,
      marginTop: 2,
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
    termsText: {
      flex: 1,
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      lineHeight: 18,
    },
    termsBold: {
      fontWeight: '700',
      color: theme.colors.textPrimary,
    },
    termsError: {
      ...theme.typography.caption,
      color: theme.colors.danger,
      marginBottom: spacing.sm,
    },
    submitBtn: {
      marginTop: spacing.sm,
    },
    footerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingTop: spacing.md,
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
