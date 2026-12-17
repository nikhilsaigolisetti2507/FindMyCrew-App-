import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import {
  BrandLogo,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth } from '../../hooks';

type Props = NativeStackScreenProps<RootStackParamList, 'Onboarding'>;

interface WelcomeFeature {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
}

const WELCOME_FEATURES: WelcomeFeature[] = [
  {
    icon: 'lock-closed-outline',
    title: 'Private by room',
    description: 'Only members inside your invite-code room can see your pin.',
  },
  {
    icon: 'locate-outline',
    title: 'Pause anytime',
    description: 'Location sharing stays paused until you choose to go live.',
  },
  {
    icon: 'chatbubble-outline',
    title: 'Built-in crew chat',
    description: 'Drop meetup pins, photos, and quick updates in one thread.',
  },
];

export const OnboardingScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { completeOnboarding } = useAuth();

  const handleCreateAccount = () => {
    completeOnboarding();
    navigation.replace('Register');
  };

  const handleSignIn = () => {
    completeOnboarding();
    navigation.replace('Login');
  };

  return (
    <ScreenContainer scrollable contentContainerStyle={styles.scrollContent}>
      <View style={styles.mainContent}>
        <View style={styles.brandRow}>
          <BrandLogo
            size="sm"
            layout="inline"
            showText
            testID="onboarding-brand-logo"
          />
        </View>

        <View style={styles.heroBlock}>
          <Text style={styles.title}>
            Stay close to the people you travel with.
          </Text>
          <Text style={styles.subtitle}>
            Create private crew rooms, check live locations when needed, and
            coordinate cleanly in group chat.
          </Text>
        </View>

        <View style={styles.featuresList}>
          {WELCOME_FEATURES.map((item, idx) => (
            <React.Fragment key={item.title}>
              {idx > 0 ? <View style={styles.divider} /> : null}
              <View style={styles.featureRow}>
                <View style={styles.featureIconCircle}>
                  <Ionicons
                    name={item.icon}
                    size={20}
                    color={theme.colors.accentPrimary}
                  />
                </View>
                <View style={styles.featureTextWrap}>
                  <Text style={styles.featureTitle}>{item.title}</Text>
                  <Text style={styles.featureDesc}>{item.description}</Text>
                </View>
              </View>
            </React.Fragment>
          ))}
        </View>
      </View>

      <View style={styles.footer}>
        <PrimaryButton
          title="Create an account"
          onPress={handleCreateAccount}
          testID="onboarding-create-account-btn"
        />
        <SecondaryButton
          title="Sign in to existing account"
          variant="outline"
          onPress={handleSignIn}
          testID="onboarding-skip-btn"
        />
        <TouchableOpacity
          style={styles.aboutLinkWrap}
          onPress={() => navigation.navigate('About')}
          accessibilityRole="button"
          accessibilityLabel="About FindMyCrew and Android App"
          testID="onboarding-about-link"
        >
          <Text style={styles.aboutLinkText}>About FindMyCrew & Download Android App</Text>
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
      paddingTop: spacing.gutterMd,
      paddingBottom: spacing.lg,
    },
    mainContent: {
      gap: spacing.xl,
    },
    brandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    heroBlock: {
      gap: spacing.gutterMd,
    },
    title: {
      ...theme.typography.heroTitle,
      fontSize: 28,
      lineHeight: 34,
    },
    subtitle: {
      ...theme.typography.bodyLg,
      color: theme.colors.textSecondary,
    },
    featuresList: {
      borderTopWidth: 1,
      borderBottomWidth: 1,
      borderColor: theme.colors.divider,
    },
    divider: {
      height: 1,
      backgroundColor: theme.colors.divider,
    },
    featureRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.md,
      paddingVertical: spacing.md,
    },
    featureIconCircle: {
      width: 40,
      height: 40,
      borderRadius: radius.full,
      backgroundColor: theme.colors.secondarySurface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    featureTextWrap: {
      flex: 1,
      gap: 2,
    },
    featureTitle: {
      ...theme.typography.h3,
    },
    featureDesc: {
      ...theme.typography.body,
      color: theme.colors.textSecondary,
    },
    footer: {
      gap: spacing.gutterMd,
      paddingTop: spacing.lg,
    },
    aboutLinkWrap: {
      alignItems: 'center',
      paddingTop: spacing.xs,
    },
    aboutLinkText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
      textDecorationLine: 'underline',
    },
  });
