import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { BrandLogo } from '../../components';
import { AppTheme, radius, spacing } from '../../theme';
import { useTheme } from '../../context/ThemeContext';
import { RootStackParamList } from '../../types';
import { useAuth } from '../../hooks';
import {
  consumePendingNotificationTarget,
  getPendingInviteCodeSync,
  setPendingInviteCode,
} from '../../services/app/deepLinkState';

type Props = NativeStackScreenProps<RootStackParamList, 'Splash'>;

export const SplashScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const styles = useMemo(() => createStyles(theme), [theme]);
  const { isAuthenticated, isRestoringSession, hasCompletedOnboarding } = useAuth();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.92)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 450,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 8,
        tension: 65,
        useNativeDriver: true,
      }),
      Animated.timing(progressAnim, {
        toValue: 1,
        duration: 1450,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: false,
      }),
    ]).start();
  }, [fadeAnim, progressAnim, scaleAnim]);

  useEffect(() => {
    if (isRestoringSession) return;

    const timer = setTimeout(() => {
      const navState = navigation.getState?.();
      const topRouteName = navState?.routes?.[navState.index ?? 0]?.name;
      if (topRouteName && topRouteName !== 'Splash') {
        return;
      }

      if (isAuthenticated) {
        const pendingInvite = getPendingInviteCodeSync();
        if (pendingInvite) {
          void setPendingInviteCode(null);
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
      } else if (hasCompletedOnboarding) {
        navigation.replace('Login');
      } else {
        navigation.replace('Onboarding');
      }
    }, 1600);

    return () => clearTimeout(timer);
  }, [
    hasCompletedOnboarding,
    isAuthenticated,
    isRestoringSession,
    navigation,
  ]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['16%', '100%'],
  });

  return (
    <View style={styles.container}>
      <View style={styles.spacer} />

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
        <Text style={styles.loadingText}>Syncing your crew rooms</Text>
      </View>
    </View>
  );
};

const createStyles = (theme: AppTheme) =>
  StyleSheet.create({
    container: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: theme.colors.backgroundPrimary,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.xl + 12,
    },
    spacer: {
      height: 24,
    },
    centerContent: {
      alignItems: 'center',
      justifyContent: 'center',
    },
    footer: {
      width: '100%',
      maxWidth: 220,
      alignItems: 'center',
    },
    progressTrack: {
      width: '100%',
      height: 6,
      backgroundColor: theme.colors.backgroundElevated,
      borderRadius: radius.full,
      overflow: 'hidden',
      marginBottom: spacing.gutterMd,
    },
    progressFill: {
      height: '100%',
      backgroundColor: theme.colors.accentPrimary,
      borderRadius: radius.full,
    },
    loadingText: {
      ...theme.typography.caption,
      color: theme.colors.textSecondary,
    },
  });
