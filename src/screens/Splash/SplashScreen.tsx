import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BrandLogo } from '../../components';
import { colors, radius, spacing } from '../../theme';
import { RootStackParamList } from '../../types';
import { useAuth } from '../../hooks';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

export const SplashScreen: React.FC<Props> = ({ navigation }) => {
  const { isAuthenticated, isRestoringSession, hasCompletedOnboarding } = useAuth();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.86)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 7,
        tension: 60,
        useNativeDriver: true,
      }),
      Animated.timing(progressAnim, {
        toValue: 1,
        duration: 1500,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: false,
      }),
    ]).start();
  }, [fadeAnim, progressAnim, scaleAnim]);

  useEffect(() => {
    if (isRestoringSession) return;

    const timer = setTimeout(() => {
      if (isAuthenticated) {
        navigation.replace('MainTabs');
      } else if (hasCompletedOnboarding) {
        navigation.replace('Login');
      } else {
        navigation.replace('Onboarding');
      }
    }, 1650);

    return () => clearTimeout(timer);
  }, [
    hasCompletedOnboarding,
    isAuthenticated,
    isRestoringSession,
    navigation,
  ]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['12%', '100%'],
  });

  return (
    <LinearGradient colors={colors.gradients.splash} style={styles.container}>
      <View style={styles.glowTop} />
      <View style={styles.glowBottom} />

      <Animated.View
        style={[
          styles.centerContent,
          { opacity: fadeAnim, transform: [{ scale: scaleAnim }] },
        ]}
      >
        <BrandLogo size="lg" showText showTagline />
      </Animated.View>

      <View style={styles.footer}>
        <View style={styles.progressTrack}>
          <Animated.View
            style={[styles.progressFill, { width: progressWidth }]}
          />
        </View>
        <Text style={styles.loadingText}>Initializing private crew map...</Text>
      </View>
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  glowTop: {
    position: 'absolute',
    top: -90,
    right: -70,
    width: 280,
    height: 280,
    borderRadius: 999,
    backgroundColor: 'rgba(120, 149, 121, 0.14)',
  },
  glowBottom: {
    position: 'absolute',
    bottom: -110,
    left: -90,
    width: 300,
    height: 300,
    borderRadius: 999,
    backgroundColor: 'rgba(229, 161, 138, 0.16)',
  },
  centerContent: {
    alignItems: 'center',
  },
  footer: {
    position: 'absolute',
    bottom: 54,
    width: '72%',
    maxWidth: 260,
    alignItems: 'center',
  },
  progressTrack: {
    width: '100%',
    height: 4,
    borderRadius: radius.full,
    backgroundColor: colors.borderSubtle,
    overflow: 'hidden',
    marginBottom: spacing.sm + 2,
  },
  progressFill: {
    height: '100%',
    borderRadius: radius.full,
    backgroundColor: colors.accentPrimary,
  },
  loadingText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
});
