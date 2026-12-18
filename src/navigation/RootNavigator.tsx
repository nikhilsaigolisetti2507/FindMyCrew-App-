import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  createNavigationContainerRef,
  DarkTheme,
  DefaultTheme,
  LinkingOptions,
  NavigationContainer,
  Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  ChangePasswordScreen,
  CreateJoinRoomScreen,
  CreateRoomScreen,
  ForgotPasswordScreen,
  InviteFriendsScreen,
  JoinRoomScreen,
  LoginScreen,
  MemberDetailsScreen,
  MessageInfoScreen,
  NotificationsScreen,
  OnboardingScreen,
  RegisterScreen,
  ResetPasswordScreen,
  RoomChatScreen,
  RoomDetailsScreen,
  RoomMembersScreen,
  SettingsScreen,
  AboutScreen,
  SplashScreen,
} from '../screens';
import { RootStackParamList } from '../types';
import { useAuth, useTheme } from '../hooks';
import {
  consumePendingNotificationTarget,
  notificationApiService,
  PendingNotificationTarget,
  setPendingNotificationTarget,
  smartNotificationService,
} from '../services';
import { extractInviteCodeFromQrPayload } from '../utils';
import { MainTabsNavigator } from './MainTabsNavigator';
import { WebAppInstallBanner } from '../components/common/WebAppInstallBanner';

const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

export const RootNavigator: React.FC = () => {
  const { theme } = useTheme();
  const { isAuthenticated, isRestoringSession } = useAuth();
  const wasAuthenticatedRef = useRef(isAuthenticated);
  const authReadyRef = useRef(false);
  authReadyRef.current = isAuthenticated && !isRestoringSession;

  const navigateToNotificationTarget = useCallback(
    (target: PendingNotificationTarget) => {
      if (!navigationRef.isReady()) {
        setPendingNotificationTarget(target);
        return;
      }
      if (target.notificationId) {
        notificationApiService.markRead(target.notificationId).catch(() => undefined);
      }
      if (target.roomId) {
        navigationRef.navigate('RoomChat', { roomId: target.roomId });
        return;
      }
      navigationRef.navigate('Notifications');
    },
    []
  );

  useEffect(() => {
    const unsubscribe = smartNotificationService?.subscribeNotificationTaps?.((target) => {
      if (authReadyRef.current && navigationRef.isReady()) {
        const currentRoute = navigationRef.getCurrentRoute()?.name;
        if (currentRoute && currentRoute !== 'Splash') {
          navigateToNotificationTarget(target);
          return;
        }
      }
      setPendingNotificationTarget(target);
    });
    return () => {
      unsubscribe?.();
    };
  }, [navigateToNotificationTarget]);

  useEffect(() => {
    if (!isAuthenticated || isRestoringSession || !navigationRef.isReady()) {
      return;
    }
    const currentRoute = navigationRef.getCurrentRoute()?.name;
    if (currentRoute === 'Splash' || currentRoute === 'Login' || currentRoute === 'Register') {
      return;
    }
    const pending = consumePendingNotificationTarget();
    if (pending) {
      navigateToNotificationTarget(pending);
    }
  }, [isAuthenticated, isRestoringSession, navigateToNotificationTarget]);

  useEffect(() => {
    if (isAuthenticated) {
      wasAuthenticatedRef.current = true;
      return;
    }
    if (!isRestoringSession && wasAuthenticatedRef.current) {
      wasAuthenticatedRef.current = false;
      if (navigationRef.isReady()) {
        const currentRoute = navigationRef.getCurrentRoute()?.name;
        if (currentRoute !== 'Login') {
          navigationRef.reset({
            index: 0,
            routes: [{ name: 'Login' }],
          });
        }
      }
    }
  }, [isAuthenticated, isRestoringSession]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const fontHref =
      'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&family=Red+Hat+Text:wght@600;700&family=Source+Code+Pro:wght@600&display=swap';
    if (!document.querySelector('link[data-findmycrew-fonts="1"]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = fontHref;
      link.setAttribute('data-findmycrew-fonts', '1');
      document.head.appendChild(link);
    }
  }, []);

  const navTheme = useMemo<Theme>(() => {
    const base = theme.isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: theme.isDark,
      colors: {
        ...base.colors,
        primary: theme.colors.accentPrimary,
        background: theme.colors.backgroundPrimary,
        card: theme.colors.backgroundSecondary,
        text: theme.colors.textPrimary,
        border: theme.colors.borderSubtle,
        notification: theme.colors.accentSecondary,
      },
    };
  }, [theme]);

  const linking = useMemo<LinkingOptions<RootStackParamList>>(() => {
    const prefixes = new Set<string>([
      'findmycrew://',
      'https://findmycrew.app',
      'http://localhost:8081',
    ]);
    const configuredFrontendUrl =
      process.env.EXPO_PUBLIC_FRONTEND_URL?.trim();
    if (configuredFrontendUrl) {
      prefixes.add(configuredFrontendUrl.replace(/\/+$/, ''));
    }
    if (
      Platform.OS === 'web' &&
      typeof window !== 'undefined' &&
      window.location?.origin &&
      window.location.origin !== 'null'
    ) {
      prefixes.add(window.location.origin);
    }

    return {
      prefixes: Array.from(prefixes),
      config: {
        screens: {
          Login: 'login',
          Register: 'register',
          ForgotPassword: 'forgot-password',
          ResetPassword: 'reset-password',
          JoinRoom: {
            path: 'join/:prefilledCode?',
            parse: {
              prefilledCode: (rawCode: string) => {
                try {
                  return extractInviteCodeFromQrPayload(decodeURIComponent(rawCode));
                } catch {
                  return extractInviteCodeFromQrPayload(rawCode);
                }
              },
            },
          },
          RoomChat: 'rooms/:roomId/chat',
          About: 'about',
        },
      },
    };
  }, []);

  const navigatorContent = (
    <NavigationContainer ref={navigationRef} linking={linking} theme={navTheme}>
      <Stack.Navigator
        initialRouteName="Splash"
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: theme.colors.backgroundPrimary },
        }}
      >
        <Stack.Screen
          name="Splash"
          component={SplashScreen}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen
          name="Onboarding"
          component={OnboardingScreen}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen
          name="Login"
          component={LoginScreen}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen name="Register" component={RegisterScreen} />
        <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
        <Stack.Screen name="ChangePassword" component={ChangePasswordScreen} />
        <Stack.Screen
          name="MainTabs"
          component={MainTabsNavigator}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen name="CreateJoinRoom" component={CreateJoinRoomScreen} />
        <Stack.Screen name="CreateRoom" component={CreateRoomScreen} />
        <Stack.Screen name="JoinRoom" component={JoinRoomScreen} />
        <Stack.Screen name="RoomDetails" component={RoomDetailsScreen} />
        <Stack.Screen name="RoomChat" component={RoomChatScreen} />
        <Stack.Screen name="MessageInfo" component={MessageInfoScreen} />
        <Stack.Screen name="RoomMembers" component={RoomMembersScreen} />
        <Stack.Screen name="InviteFriends" component={InviteFriendsScreen} />
        <Stack.Screen name="Notifications" component={NotificationsScreen} />
        <Stack.Screen name="MemberDetails" component={MemberDetailsScreen} />
        <Stack.Screen name="Settings" component={SettingsScreen} />
        <Stack.Screen name="About" component={AboutScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );

  if (Platform.OS === 'web') {
    return (
      <View
        style={[
          styles.webBackdrop,
          { backgroundColor: theme.colors.backgroundElevated },
        ]}
      >
        <View
          style={[
            styles.webPhoneShell,
            {
              backgroundColor: theme.colors.backgroundPrimary,
              borderColor: theme.colors.borderSubtle,
            },
          ]}
        >
          <WebAppInstallBanner />
          <View style={styles.webNavigatorBody}>{navigatorContent}</View>
        </View>
      </View>
    );
  }

  return navigatorContent;
};

const styles = StyleSheet.create({
  webBackdrop: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
  },
  webPhoneShell: {
    flex: 1,
    width: '100%',
    maxWidth: 390,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    overflow: 'hidden',
  },
  webNavigatorBody: {
    flex: 1,
  },
});
