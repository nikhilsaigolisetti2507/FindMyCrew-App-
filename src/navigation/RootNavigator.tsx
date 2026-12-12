import React from 'react';
import { DefaultTheme, NavigationContainer, Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  CreateRoomScreen,
  InviteFriendsScreen,
  JoinRoomScreen,
  LoginScreen,
  MemberDetailsScreen,
  OnboardingScreen,
  RegisterScreen,
  RoomDetailsScreen,
  SettingsScreen,
  SplashScreen,
} from '../screens';
import { RootStackParamList } from '../types';
import { colors } from '../theme';
import { MainTabsNavigator } from './MainTabsNavigator';

const Stack = createNativeStackNavigator<RootStackParamList>();

const FINDMYCREW_NAV_THEME: Theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: colors.accentPrimary,
    background: colors.backgroundPrimary,
    card: colors.backgroundSecondary,
    text: colors.textPrimary,
    border: colors.borderSubtle,
    notification: colors.accentSecondary,
  },
};

export const RootNavigator: React.FC = () => {
  return (
    <NavigationContainer theme={FINDMYCREW_NAV_THEME}>
      <Stack.Navigator
        initialRouteName="Splash"
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: colors.backgroundPrimary },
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
        <Stack.Screen
          name="MainTabs"
          component={MainTabsNavigator}
          options={{ animation: 'fade' }}
        />
        <Stack.Screen name="CreateRoom" component={CreateRoomScreen} />
        <Stack.Screen name="JoinRoom" component={JoinRoomScreen} />
        <Stack.Screen name="RoomDetails" component={RoomDetailsScreen} />
        <Stack.Screen name="InviteFriends" component={InviteFriendsScreen} />
        <Stack.Screen name="MemberDetails" component={MemberDetailsScreen} />
        <Stack.Screen name="Settings" component={SettingsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};
