import React, { useEffect, useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  DarkTheme,
  DefaultTheme,
  NavigationContainer,
  Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  CreateJoinRoomScreen,
  CreateRoomScreen,
  ForgotPasswordScreen,
  InviteFriendsScreen,
  JoinRoomScreen,
  LoginScreen,
  MemberDetailsScreen,
  NotificationsScreen,
  OnboardingScreen,
  RegisterScreen,
  RoomChatScreen,
  RoomDetailsScreen,
  RoomMembersScreen,
  SettingsScreen,
  SplashScreen,
} from '../screens';
import { RootStackParamList } from '../types';
import { useTheme } from '../hooks';
import { MainTabsNavigator } from './MainTabsNavigator';

const Stack = createNativeStackNavigator<RootStackParamList>();

export const RootNavigator: React.FC = () => {
  const { theme } = useTheme();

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

  const navigatorContent = (
    <NavigationContainer theme={navTheme}>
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
        <Stack.Screen name="RoomMembers" component={RoomMembersScreen} />
        <Stack.Screen name="InviteFriends" component={InviteFriendsScreen} />
        <Stack.Screen name="Notifications" component={NotificationsScreen} />
        <Stack.Screen name="MemberDetails" component={MemberDetailsScreen} />
        <Stack.Screen name="Settings" component={SettingsScreen} />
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
          {navigatorContent}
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
});
