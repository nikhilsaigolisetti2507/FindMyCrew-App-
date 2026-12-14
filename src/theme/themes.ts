import { Platform, TextStyle, ViewStyle } from 'react-native';
import { AppColorPalette, DARK_COLORS, LIGHT_COLORS } from './colors';
import { radius, spacing } from './spacing';

export type ThemePreference = 'light' | 'dark' | 'system';
export type ResolvedThemeMode = 'light' | 'dark';

export interface AppTheme {
  mode: ResolvedThemeMode;
  isDark: boolean;
  colors: AppColorPalette;
  typography: Record<string, TextStyle>;
  shadows: Record<'card' | 'floating' | 'glow', ViewStyle>;
  spacing: typeof spacing;
  radius: typeof radius;
}

export function createTypography(palette: AppColorPalette): Record<string, TextStyle> {
  const displayFont = Platform.select({
    web: '"Red Hat Text", system-ui, -apple-system, sans-serif',
    default: undefined,
  });
  const bodyFont = Platform.select({
    web: '"Lato", system-ui, -apple-system, sans-serif',
    default: undefined,
  });
  const monoFont = Platform.select({
    ios: 'Menlo',
    android: 'monospace',
    web: '"Source Code Pro", monospace',
    default: 'monospace',
  });

  return {
    heroTitle: {
      fontFamily: displayFont,
      fontSize: 28,
      fontWeight: '700',
      lineHeight: 34,
      letterSpacing: -0.4,
      color: palette.textPrimary,
    },
    h1: {
      fontFamily: displayFont,
      fontSize: 24,
      fontWeight: '600',
      lineHeight: 30,
      letterSpacing: -0.25,
      color: palette.textPrimary,
    },
    h2: {
      fontFamily: displayFont,
      fontSize: 20,
      fontWeight: '600',
      lineHeight: 26,
      letterSpacing: -0.15,
      color: palette.textPrimary,
    },
    h3: {
      fontFamily: displayFont,
      fontSize: 16,
      fontWeight: '600',
      lineHeight: 22,
      letterSpacing: 0,
      color: palette.textPrimary,
    },
    body: {
      fontFamily: bodyFont,
      fontSize: 14,
      fontWeight: '400',
      lineHeight: 20,
      color: palette.textSecondary,
    },
    bodyLg: {
      fontFamily: bodyFont,
      fontSize: 16,
      fontWeight: '400',
      lineHeight: 24,
      color: palette.textPrimary,
    },
    bodyMedium: {
      fontFamily: bodyFont,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 20,
      color: palette.textPrimary,
    },
    caption: {
      fontFamily: bodyFont,
      fontSize: 12,
      fontWeight: '400',
      lineHeight: 16,
      letterSpacing: 0.1,
      color: palette.textSecondary,
    },
    labelLg: {
      fontFamily: bodyFont,
      fontSize: 14,
      fontWeight: '700',
      lineHeight: 20,
      letterSpacing: 0.1,
      color: palette.textPrimary,
    },
    labelMd: {
      fontFamily: bodyFont,
      fontSize: 12,
      fontWeight: '700',
      lineHeight: 16,
      letterSpacing: 0.2,
      color: palette.textSecondary,
    },
    overline: {
      fontFamily: bodyFont,
      fontSize: 11,
      fontWeight: '700',
      lineHeight: 14,
      letterSpacing: 0.3,
      color: palette.textSecondary,
    },
    mono: {
      fontFamily: monoFont,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 20,
      letterSpacing: 0.5,
      fontVariant: ['tabular-nums'],
      color: palette.textPrimary,
    },
    button: {
      fontFamily: bodyFont,
      fontSize: 14,
      fontWeight: '700',
      lineHeight: 20,
      letterSpacing: 0.1,
      color: palette.textPrimary,
    },
  };
}

export function createShadows(
  isDark: boolean
): Record<'card' | 'floating' | 'glow', ViewStyle> {
  const shadowColor = isDark ? '#000000' : '#1C1D1F';
  return {
    card:
      Platform.select<ViewStyle>({
        ios: {
          shadowColor,
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: isDark ? 0.2 : 0.04,
          shadowRadius: 8,
        },
        android: {
          elevation: isDark ? 2 : 1,
        },
        default: {
          boxShadow: isDark
            ? '0px 2px 10px rgba(0, 0, 0, 0.25)'
            : '0px 2px 8px rgba(28, 29, 31, 0.04)',
        },
      }) ?? {},
    floating:
      Platform.select<ViewStyle>({
        ios: {
          shadowColor,
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: isDark ? 0.38 : 0.12,
          shadowRadius: 16,
        },
        android: {
          elevation: isDark ? 6 : 4,
        },
        default: {
          boxShadow: isDark
            ? '0px 8px 24px rgba(0, 0, 0, 0.44)'
            : '0px 6px 20px rgba(28, 29, 31, 0.10)',
        },
      }) ?? {},
    glow:
      Platform.select<ViewStyle>({
        ios: {
          shadowColor,
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: isDark ? 0.24 : 0.08,
          shadowRadius: 10,
        },
        android: {
          elevation: 3,
        },
        default: {
          boxShadow: isDark
            ? '0px 4px 14px rgba(0, 0, 0, 0.36)'
            : '0px 4px 14px rgba(28, 29, 31, 0.07)',
        },
      }) ?? {},
  };
}

export const LIGHT_THEME: AppTheme = {
  mode: 'light',
  isDark: false,
  colors: LIGHT_COLORS,
  typography: createTypography(LIGHT_COLORS),
  shadows: createShadows(false),
  spacing,
  radius,
};

export const DARK_THEME: AppTheme = {
  mode: 'dark',
  isDark: true,
  colors: DARK_COLORS,
  typography: createTypography(DARK_COLORS),
  shadows: createShadows(true),
  spacing,
  radius,
};
