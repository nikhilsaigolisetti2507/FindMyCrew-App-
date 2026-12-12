import { Platform, ViewStyle } from 'react-native';

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 44,
} as const;

export const radius = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  full: 9999,
} as const;

export const shadows: Record<'card' | 'floating' | 'glow', ViewStyle> = {
  card: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#292B28',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.06,
      shadowRadius: 12,
    },
    android: {
      elevation: 2,
    },
    default: {
      boxShadow: '0px 4px 16px rgba(41, 43, 40, 0.05)',
    },
  }) ?? {},
  floating: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#292B28',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.1,
      shadowRadius: 16,
    },
    android: {
      elevation: 4,
    },
    default: {
      boxShadow: '0px 6px 20px rgba(41, 43, 40, 0.08)',
    },
  }) ?? {},
  glow: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#292B28',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 10,
    },
    android: {
      elevation: 3,
    },
    default: {
      boxShadow: '0px 4px 14px rgba(41, 43, 40, 0.07)',
    },
  }) ?? {},
};
