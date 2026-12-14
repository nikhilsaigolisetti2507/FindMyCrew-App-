import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChatHomeScreen,
  HomeScreen,
  LiveMapScreen,
  ProfileScreen,
  RoomsListScreen,
} from '../screens';
import { MainTabParamList } from '../types';
import { useChat, useTheme } from '../hooks';
import { radius } from '../theme';

const Tab = createBottomTabNavigator<MainTabParamList>();

export const MainTabsNavigator: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { theme, isDark } = useTheme();
  const { totalUnreadCount } = useChat();
  const colors = theme.colors;
  const tabBottomPadding = Math.max(insets.bottom, 12);

  return (
    <Tab.Navigator
      initialRouteName="HomeTab"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarHideOnKeyboard: true,
        animation: 'shift',
        tabBarActiveTintColor: colors.accentPrimary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.backgroundSecondary,
          borderTopColor: colors.borderSubtle,
          borderTopWidth: 1,
          height: 64 + tabBottomPadding,
          paddingTop: 8,
          paddingBottom: tabBottomPadding,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          lineHeight: 14,
          fontWeight: '700',
          marginTop: 2,
          letterSpacing: 0.3,
        },
        tabBarIcon: ({ focused, color }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home-outline';
          if (route.name === 'HomeTab') {
            iconName = focused ? 'home' : 'home-outline';
          } else if (route.name === 'RoomsTab') {
            iconName = focused ? 'people' : 'people-outline';
          } else if (route.name === 'ChatTab') {
            iconName = focused ? 'chatbubble' : 'chatbubble-outline';
          } else if (route.name === 'MapTab') {
            iconName = focused ? 'map' : 'map-outline';
          } else if (route.name === 'ProfileTab') {
            iconName = focused ? 'person' : 'person-outline';
          }

          if (route.name === 'ChatTab') {
            return (
              <View style={styles.chatTabIconWrap} testID="bottom-nav-chat-icon">
                <Ionicons name={iconName} size={22} color={color} />
                {totalUnreadCount > 0 ? (
                  <View
                    testID="bottom-nav-chat-badge"
                    style={[
                      styles.badgePill,
                      {
                        backgroundColor: colors.accentPrimary,
                        borderColor: colors.backgroundSecondary,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.badgeText,
                        { color: colors.onPrimary },
                      ]}
                    >
                      {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          }

          return <Ionicons name={iconName} size={22} color={color} />;
        },
        sceneStyle: {
          backgroundColor: isDark ? colors.backgroundPrimary : colors.backgroundPrimary,
        },
      })}
    >
      <Tab.Screen
        name="HomeTab"
        component={HomeScreen}
        options={{
          title: 'Home',
          tabBarButtonTestID: 'tab-btn-home',
        }}
      />
      <Tab.Screen
        name="RoomsTab"
        component={RoomsListScreen}
        options={{
          title: 'Rooms',
          tabBarButtonTestID: 'tab-btn-rooms',
        }}
      />
      <Tab.Screen
        name="ChatTab"
        component={ChatHomeScreen}
        options={{
          title: 'Chat',
          tabBarButtonTestID: 'tab-btn-chat',
        }}
      />
      <Tab.Screen
        name="MapTab"
        component={LiveMapScreen}
        options={{
          title: 'Map',
          tabBarButtonTestID: 'tab-btn-map',
        }}
      />
      <Tab.Screen
        name="ProfileTab"
        component={ProfileScreen}
        options={{
          title: 'Profile',
          tabBarButtonTestID: 'tab-btn-profile',
        }}
      />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  chatTabIconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 36,
    height: 28,
  },
  badgePill: {
    position: 'absolute',
    top: -3,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: radius.full,
    paddingHorizontal: 5,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
