import { Platform, ViewStyle } from 'react-native';

export const spacing = {
  xs: 4,
  sm: 8,
  gutterMd: 12,
  md: 16,
  pageMargin: 20,
  lg: 24,
  xl: 32,
  xxl: 44,
} as const;

export const radius = {
  xs: 6,
  sm: 10,
  md: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

export const shadows: Record<'card' | 'floating' | 'glow', ViewStyle> = {
  card: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#1C1D1F',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.04,
      shadowRadius: 8,
    },
    android: {
      elevation: 1,
    },
    default: {
      boxShadow: '0px 2px 10px rgba(28, 29, 31, 0.04)',
    },
  }) ?? {},
  floating: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#1C1D1F',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.12,
      shadowRadius: 16,
    },
    android: {
      elevation: 4,
    },
    default: {
      boxShadow: '0px 6px 20px rgba(28, 29, 31, 0.08)',
    },
  }) ?? {},
  glow: Platform.select<ViewStyle>({
    ios: {
      shadowColor: '#1C1D1F',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 10,
    },
    android: {
      elevation: 2,
    },
    default: {
      boxShadow: '0px 4px 14px rgba(28, 29, 31, 0.07)',
    },
  }) ?? {},
};
