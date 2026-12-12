import React, { useMemo } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  HomeScreen,
  LiveMapScreen,
  ProfileScreen,
  RoomsListScreen,
} from '../screens';
import { MainTabParamList } from '../types';
import { colors } from '../theme';
import { useCrew } from '../hooks';

const Tab = createBottomTabNavigator<MainTabParamList>();

export const MainTabsNavigator: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { invitations } = useCrew();

  const pendingInviteCount = useMemo(
    () => invitations.filter((i) => i.status === 'ACTIVE').length,
    [invitations]
  );

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: colors.accentSecondary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: [
          styles.tabBar,
          {
            height: 62 + Math.max(insets.bottom, Platform.OS === 'ios' ? 16 : 6),
            paddingBottom: Math.max(insets.bottom, 8),
          },
        ],
        tabBarLabelStyle: styles.tabLabel,
        tabBarIcon: ({ focused, color, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home';
          if (route.name === 'HomeTab') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'MapTab') {
            iconName = focused ? 'map' : 'map-outline';
          } else if (route.name === 'RoomsTab') {
            iconName = focused ? 'albums' : 'albums-outline';
          } else if (route.name === 'ProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          }
          return <Ionicons name={iconName} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{ title: 'Home' }}
      />
      <Tab.Screen
        name="MapTab"
        component={LiveMapScreen}
        options={{ title: 'Map' }}
      />
      <Tab.Screen
        name="RoomsTab"
        component={RoomsListScreen}
        options={{
          title: 'Rooms',
          tabBarBadge: pendingInviteCount > 0 ? pendingInviteCount : undefined,
          tabBarBadgeStyle: styles.badge,
        }}
      />
      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{ title: 'Profile' }}
      />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  tabBar: {
    backgroundColor: colors.backgroundSecondary,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle,
    paddingTop: 8,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  badge: {
    backgroundColor: colors.accentPrimary,
    color: colors.onPrimary,
    fontSize: 10,
    fontWeight: '800',
  },
});
