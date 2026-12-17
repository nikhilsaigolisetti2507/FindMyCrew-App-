import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  BottomTabBarProps,
  createBottomTabNavigator,
} from '@react-navigation/bottom-tabs';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '../components/common/Avatar';
import {
  ChatHomeScreen,
  HomeScreen,
  LiveMapScreen,
  ProfileScreen,
  RoomsListScreen,
} from '../screens';
import { MainTabParamList } from '../types';
import { useAuth, useChat, useNavigationUi, useTheme } from '../hooks';
import { radius } from '../theme';

const Tab = createBottomTabNavigator<MainTabParamList>();

const FloatingPillTabBar: React.FC<BottomTabBarProps> = ({
  state,
  descriptors,
  navigation,
}) => {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { theme, isDark } = useTheme();
  const { user } = useAuth();
  const { totalUnreadCount } = useChat();
  const { isFullScreenNavigation } = useNavigationUi();
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web' || typeof Keyboard?.addListener !== 'function') {
      return;
    }
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () =>
      setIsKeyboardVisible(true)
    );
    const hideSub = Keyboard.addListener(hideEvent, () =>
      setIsKeyboardVisible(false)
    );
    return () => {
      showSub?.remove?.();
      hideSub?.remove?.();
    };
  }, []);

  if (isFullScreenNavigation || isKeyboardVisible) {
    return null;
  }

  const colors = theme.colors;
  const bottomOffset = Math.max(insets.bottom, 12);
  const pillWidth = Math.min(344, Math.max(264, windowWidth - 32));
  const pillBackground = colors.backgroundGlass;
  const pillBorder = isDark ? colors.borderStrong : colors.borderSubtle;
  const activeTileBackground = isDark
    ? colors.backgroundElevated
    : colors.accentSoft;

  const renderTabIcon = (
    routeName: keyof MainTabParamList,
    focused: boolean,
    color: string
  ) => {
    if (routeName === 'ProfileTab') {
      return (
        <View style={styles.profileTabIconWrap}>
          <Avatar
            testID="profile-tab-avatar"
            size={26}
            initials={user?.avatarInitials || 'ME'}
            color={user?.avatarColor || colors.accentPrimary}
            imageUrl={user?.profileImageUrl}
            ringColor={focused ? colors.accentPrimary : colors.borderStrong}
          />
        </View>
      );
    }

    if (routeName === 'RoomsTab') {
      return (
        <MaterialCommunityIcons
          name={focused ? 'account-group' : 'account-group-outline'}
          size={23}
          color={color}
        />
      );
    }

    if (routeName === 'ChatTab') {
      return (
        <View style={styles.chatTabIconWrap} testID="bottom-nav-chat-icon">
          <Ionicons
            name={focused ? 'chatbubble' : 'chatbubble-outline'}
            size={21}
            color={color}
          />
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
              <Text style={[styles.badgeText, { color: colors.onPrimary }]}>
                {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
              </Text>
            </View>
          ) : null}
        </View>
      );
    }

    const iconName: keyof typeof Ionicons.glyphMap =
      routeName === 'HomeTab'
        ? focused
          ? 'home'
          : 'home-outline'
        : focused
          ? 'map'
          : 'map-outline';

    return <Ionicons name={iconName} size={22} color={color} />;
  };

  return (
    <View
      testID="floating-tab-bar-container"
      pointerEvents="box-none"
      style={[
        styles.floatingOverlay,
        {
          paddingBottom: bottomOffset,
        },
      ]}
    >
      <View
        testID="floating-tab-pill"
        accessibilityRole="tablist"
        style={[
          styles.floatingPill,
          {
            width: pillWidth,
            backgroundColor: pillBackground,
            borderColor: pillBorder,
            shadowColor: '#000000',
            shadowOpacity: isDark ? 0.42 : 0.14,
          },
        ]}
      >
        {state.routes.map((route, index) => {
          const { options } = descriptors[route.key];
          const title = options.title ?? route.name;
          const isFocused = state.index === index;
          const iconColor = isFocused
            ? colors.accentPrimary
            : colors.textSecondary;

          const onPress = () => {
            const event = navigation.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigation.navigate(route.name, route.params);
            }
          };

          const onLongPress = () => {
            navigation.emit({
              type: 'tabLongPress',
              target: route.key,
            });
          };

          return (
            <Pressable
              key={route.key}
              testID={options.tabBarButtonTestID}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={`${title}, tab, ${index + 1} of ${state.routes.length}`}
              hitSlop={6}
              onPress={onPress}
              onLongPress={onLongPress}
              style={({ pressed }) => [
                styles.tabButton,
                isFocused && {
                  backgroundColor: activeTileBackground,
                },
                pressed && styles.tabButtonPressed,
              ]}
            >
              {renderTabIcon(
                route.name as keyof MainTabParamList,
                isFocused,
                iconColor
              )}
              {isFocused ? (
                <View
                  testID={`tab-active-dot-${route.name}`}
                  style={[
                    styles.activeDot,
                    { backgroundColor: colors.accentOrange },
                  ]}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
};

export const MainTabsNavigator: React.FC = () => {
  const { theme } = useTheme();
  const colors = theme.colors;

  return (
    <Tab.Navigator
      initialRouteName="HomeTab"
      tabBar={(props) => <FloatingPillTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        animation: 'shift',
        sceneStyle: {
          backgroundColor: colors.backgroundPrimary,
        },
      }}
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
  floatingOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    paddingHorizontal: 16,
    zIndex: 40,
  },
  floatingPill: {
    height: 60,
    borderRadius: radius.full,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 10,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 20,
    elevation: 14,
  },
  tabButton: {
    width: 52,
    height: 44,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabButtonPressed: {
    opacity: 0.78,
    transform: [{ scale: 0.94 }],
  },
  activeDot: {
    position: 'absolute',
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: radius.full,
  },
  profileTabIconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
