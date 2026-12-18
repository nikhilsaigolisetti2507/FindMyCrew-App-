import React, { useMemo, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  AppTextInput,
  Avatar,
  BrandLogo,
  IconButton,
  MockBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
  SquareAvatarCropModal,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth, useToast } from '../../hooks';
import { getApiErrorBannerTitle, mediaApiService } from '../../services';
import {
  consumePendingInviteCode,
  consumePendingNotificationTarget,
} from '../../services/app/deepLinkState';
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
  const { register, updateProfile, isLoading } = useAuth();
  const { showToast } = useToast();

  const [step, setStep] = useState<1 | 2>(1);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [usernameEdited, setUsernameEdited] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [bio, setBio] = useState('');
  const [croppedAvatar, setCroppedAvatar] = useState<{
    uri: string;
    fileName: string;
    mimeType: string;
  } | null>(null);
  const [cropModalVisible, setCropModalVisible] = useState(false);
  const [isCompletingSignup, setIsCompletingSignup] = useState(false);
  const [submitError, setSubmitError] = useState<string | undefined>();
  const [submitErrorTitle, setSubmitErrorTitle] = useState<string>('Registration Error');
  const [errors, setErrors] = useState<FormErrors>({});

  const deriveInitials = (rawName: string) => {
    const parts = rawName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'FM';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  };

  const deriveUsername = (rawName: string) =>
    rawName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 24);

  const handleContinueToProfileStep = () => {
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
    setStep(2);
  };

  const finishPostRegisterNavigation = async () => {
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
    navigation.replace('MainTabs');
  };

  const handleCompleteRegistration = async (skipOptionalFields: boolean) => {
    if (isCompletingSignup || isLoading) return;
    const resolvedUsername = username.trim() || deriveUsername(fullName);
    const trimmedBio = skipOptionalFields ? '' : bio.trim();

    setSubmitError(undefined);
    setIsCompletingSignup(true);
    try {
      const createdUser = await register({
        fullName,
        username: resolvedUsername,
        email,
        password,
        avatarColor: theme.colors.crewPalette[0],
        bio: trimmedBio || undefined,
        termsAccepted: true,
      });

      if (!skipOptionalFields && croppedAvatar) {
        try {
          const uploaded = await mediaApiService.uploadImage(
            {
              uri: croppedAvatar.uri,
              fileName: croppedAvatar.fileName,
              mimeType: croppedAvatar.mimeType,
            },
            'AVATAR'
          );
          await updateProfile({
            fullName: createdUser.fullName,
            username: createdUser.username,
            bio: trimmedBio || createdUser.bio,
            avatarColor: createdUser.avatarColor,
            profileImageUrl: uploaded.url,
            sharingPrecision: createdUser.sharingPrecision,
          });
        } catch {
          showToast(
            'Account Created',
            'Your account is ready. Profile photo upload failed — you can retry from Profile.',
            'info'
          );
          await finishPostRegisterNavigation();
          return;
        }
      }

      showToast(
        'Account Created',
        'Welcome to FindMyCrew! Location sharing stays paused until you enable it.',
        'success'
      );
      await finishPostRegisterNavigation();
    } catch (err) {
      const title = getApiErrorBannerTitle(err, 'Registration Error');
      const message =
        err instanceof Error ? err.message : 'Unable to create account.';
      setSubmitErrorTitle(title);
      setSubmitError(message);
      showToast(title, message, 'error');
    } finally {
      setIsCompletingSignup(false);
    }
  };

  const busy = isLoading || isCompletingSignup;
  const userInitials = deriveInitials(fullName);
  const avatarColor = theme.colors.crewPalette[0];

  return (
    <ScreenContainer scrollable contentContainerStyle={styles.scrollContent}>
      <View>
        <View style={styles.topBar}>
          <IconButton
            icon="arrow-back"
            onPress={() => {
              if (step === 2) {
                setSubmitError(undefined);
                setStep(1);
                return;
              }
              if (navigation.canGoBack()) {
                navigation.goBack();
              } else {
                navigation.replace('Onboarding');
              }
            }}
            accessibilityLabel={step === 2 ? 'Back to account details' : 'Back'}
            size={40}
          />
          <View style={styles.topRightBrand}>
            <BrandLogo
              size="sm"
              layout="inline"
              showText={false}
              testID="register-brand-logo"
            />
            <Text style={styles.stepLabel} testID="register-step-label">
              Step {step} of 2
            </Text>
          </View>
        </View>

        <View style={styles.headingBlock}>
          <Text style={styles.title}>
            {step === 1 ? 'Create your account' : 'Set up your profile'}
          </Text>
          <Text style={styles.subtitle}>
            {step === 1
              ? 'Use your real name so friends recognize you on the map.'
              : 'Add a profile photo and short bio so friends recognize you, or skip for now.'}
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

        {step === 1 ? (
          <>
            <AppTextInput
              label="Full name"
              placeholder="Enter your full name"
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
              placeholder="Enter a username"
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
              placeholder="Enter your email address"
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
              title="Continue"
              icon="arrow-forward"
              onPress={handleContinueToProfileStep}
              testID="register-submit-btn"
              style={styles.submitBtn}
            />
          </>
        ) : (
          <View style={styles.profileStepCard} testID="register-profile-step">
            <View style={styles.avatarSetupRow}>
              <View style={styles.avatarPreviewWrap}>
                {croppedAvatar ? (
                  <Image
                    source={{ uri: croppedAvatar.uri }}
                    style={styles.croppedSquareThumb}
                    testID="register-avatar-preview"
                  />
                ) : (
                  <Avatar
                    initials={userInitials}
                    color={avatarColor}
                    size={84}
                    ringColor={theme.colors.accentPrimary}
                  />
                )}
              </View>

              <View style={styles.avatarMetaCol}>
                <Text style={styles.avatarCardTitle}>Profile Picture (Optional)</Text>
                <Text style={styles.avatarCardHint}>
                  Take a camera photo or pick from gallery with a 1:1 square crop.
                </Text>
                <View style={styles.avatarBtnRow}>
                  <SecondaryButton
                    title={croppedAvatar ? 'Change Photo' : 'Set Profile Photo'}
                    icon="camera-outline"
                    variant="outline"
                    disabled={busy}
                    onPress={() => setCropModalVisible(true)}
                    testID="register-photo-pick-btn"
                  />
                  {croppedAvatar ? (
                    <TouchableOpacity
                      onPress={() => setCroppedAvatar(null)}
                      disabled={busy}
                      style={styles.removeAvatarBtn}
                      accessibilityRole="button"
                      accessibilityLabel="Remove selected profile photo"
                      testID="register-photo-remove-btn"
                    >
                      <Ionicons
                        name="trash-outline"
                        size={16}
                        color={theme.colors.danger}
                      />
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            </View>

            <AppTextInput
              label="Bio (Optional)"
              placeholder="Tell friends what you're up to or your crew role..."
              multiline
              maxLength={240}
              value={bio}
              onChangeText={setBio}
              helperText={`${bio.length}/240 characters`}
              testID="register-bio-input"
            />

            <View style={styles.step2Actions}>
              <PrimaryButton
                title={busy ? 'Creating Account...' : 'Create Account'}
                icon="checkmark-circle-outline"
                loading={busy}
                onPress={() => {
                  handleCompleteRegistration(false).catch(() => undefined);
                }}
                testID="register-complete-btn"
              />

              <SecondaryButton
                title="Skip for now"
                variant="outline"
                disabled={busy}
                onPress={() => {
                  handleCompleteRegistration(true).catch(() => undefined);
                }}
                testID="register-skip-btn"
              />
            </View>
          </View>
        )}
      </View>

      <View style={styles.footerRow}>
        <Text style={styles.footerPrompt}>Already have an account?</Text>
        <TouchableOpacity onPress={() => navigation.navigate('Login')}>
          <Text style={styles.footerLink}> Sign in</Text>
        </TouchableOpacity>
      </View>

      <SquareAvatarCropModal
        visible={cropModalVisible}
        userInitials={userInitials}
        userAvatarColor={avatarColor}
        deferredLocalMode
        onClose={() => setCropModalVisible(false)}
        onConfirmLocalCropped={(cropped) => {
          setCroppedAvatar({
            uri: cropped.uri,
            fileName: cropped.fileName,
            mimeType: cropped.mimeType,
          });
        }}
      />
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
    topRightBrand: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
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
    profileStepCard: {
      backgroundColor: theme.colors.backgroundCard,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: theme.colors.borderSubtle,
      padding: spacing.lg,
      gap: spacing.md,
      marginBottom: spacing.lg,
    },
    avatarSetupRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    avatarPreviewWrap: {
      width: 84,
      height: 84,
      alignItems: 'center',
      justifyContent: 'center',
    },
    croppedSquareThumb: {
      width: 84,
      height: 84,
      borderRadius: radius.full,
      borderWidth: 2,
      borderColor: theme.colors.accentPrimary,
    },
    avatarMetaCol: {
      flex: 1,
      gap: spacing.xs,
    },
    avatarCardTitle: {
      ...theme.typography.labelLg,
      color: theme.colors.textPrimary,
    },
    avatarCardHint: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
    avatarBtnRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      marginTop: spacing.xs,
    },
    removeAvatarBtn: {
      width: 38,
      height: 38,
      borderRadius: radius.full,
      backgroundColor: theme.colors.dangerSoft,
      borderWidth: 1,
      borderColor: theme.colors.dangerBorder,
      alignItems: 'center',
      justifyContent: 'center',
    },
    step2Actions: {
      gap: spacing.sm,
      marginTop: spacing.xs,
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
