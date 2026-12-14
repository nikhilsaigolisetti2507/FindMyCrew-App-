/**
 * FindMyCrew Design System Color Tokens (Stitch Redesign)
 * - Light theme: Warm White canvas (#FAF9F6), Crisp White surface (#FFFFFF),
 *   Charcoal ink (#2B2D2F), Stone tonal layer (#EAE8E3), Orange live accent (#E05A2B).
 * - Dark theme: Deep Charcoal canvas (#161719), Elevated surface (#202225),
 *   Cool Gray primary (#E5E7EB), Elevated container (#2A2D31), Warm Orange accent (#F0784B).
 */
export const LIGHT_COLORS = {
  // Core Canvas & Surfaces
  backgroundPrimary: '#FAF9F6',
  backgroundSecondary: '#FFFFFF',
  backgroundCard: '#FFFFFF',
  backgroundElevated: '#F2F0EC',
  secondarySurface: '#EAE8E3',
  backgroundGlass: 'rgba(255, 255, 255, 0.96)',
  backgroundOverlay: 'rgba(28, 29, 31, 0.45)',
  white: '#FFFFFF',

  // Brand Accents
  accentPrimary: '#2B2D2F',
  onPrimary: '#FFFFFF',
  accentSecondary: '#2B2D2F',
  accentOrange: '#E05A2B',
  onAccent: '#1C1D1F',
  accentSoft: '#EAE8E3',
  accentBorder: '#E4E1DA',
  onPrimarySoft: '#1C1D1F',
  cyanSoft: '#F2F0EC',

  // Warm Secondary & Highlights
  terracotta: '#E05A2B',
  onSecondary: '#1C1D1F',
  secondarySoft: '#FBECE6',
  onSecondarySoft: '#8C3315',
  highlight: '#F1D9B8',
  onHighlight: '#382B19',
  lavenderSoft: '#ECE9F5',
  onLavenderSoft: '#3D3654',

  // Text & Neutrals
  textPrimary: '#1C1D1F',
  textSecondary: '#63666A',
  textMuted: '#63666A',

  // Semantic Status
  success: '#2E7D4F',
  successSoft: '#E8F3EC',
  successBorder: '#C3DFCE',
  onSuccessSoft: '#1B4D30',
  warning: '#C78A3B',
  warningSoft: '#FAF1E2',
  warningBorder: '#EAD2AD',
  onWarningSoft: '#573910',
  danger: '#C65B52',
  dangerSoft: '#FAE9E7',
  dangerBorder: '#E9C1BD',
  onDangerSoft: '#6E241E',

  // Borders & Dividers
  borderSubtle: '#E4E1DA',
  borderStrong: '#CFCBC2',
  divider: '#E4E1DA',

  // Chat Tokens
  chatOutgoingBg: '#2B2D2F',
  chatOutgoingBorder: '#2B2D2F',
  chatOutgoingText: '#FFFFFF',
  chatOutgoingMeta: 'rgba(255, 255, 255, 0.80)',
  chatIncomingBg: '#FFFFFF',
  chatIncomingBorder: '#E4E1DA',
  chatIncomingText: '#1C1D1F',
  chatIncomingMeta: '#63666A',
  chatInputBg: '#F2F0EC',
  chatDatePillBg: '#F2F0EC',
  chatReadTick: '#E05A2B',

  gradients: {
    brand: ['#2B2D2F', '#2B2D2F'] as readonly [string, string],
    card: ['#FFFFFF', '#FFFFFF'] as readonly [string, string],
    splash: ['#FAF9F6', '#FAF9F6', '#FAF9F6'] as readonly [string, string, string],
    hero: ['#FFFFFF', '#FAF9F6'] as readonly [string, string],
  },

  crewPalette: [
    '#2B2D2F',
    '#E05A2B',
    '#2E7D4F',
    '#58828B',
    '#7A6F9B',
    '#B87356',
    '#C78A3B',
    '#C65B52',
  ] as const,
};

export type AppColorPalette = {
  backgroundPrimary: string;
  backgroundSecondary: string;
  backgroundCard: string;
  backgroundElevated: string;
  secondarySurface: string;
  backgroundGlass: string;
  backgroundOverlay: string;
  white: string;
  accentPrimary: string;
  onPrimary: string;
  accentSecondary: string;
  accentOrange: string;
  onAccent: string;
  accentSoft: string;
  accentBorder: string;
  onPrimarySoft: string;
  cyanSoft: string;
  terracotta: string;
  onSecondary: string;
  secondarySoft: string;
  onSecondarySoft: string;
  highlight: string;
  onHighlight: string;
  lavenderSoft: string;
  onLavenderSoft: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  success: string;
  successSoft: string;
  successBorder: string;
  onSuccessSoft: string;
  warning: string;
  warningSoft: string;
  warningBorder: string;
  onWarningSoft: string;
  danger: string;
  dangerSoft: string;
  dangerBorder: string;
  onDangerSoft: string;
  borderSubtle: string;
  borderStrong: string;
  divider: string;
  chatOutgoingBg: string;
  chatOutgoingBorder: string;
  chatOutgoingText: string;
  chatOutgoingMeta: string;
  chatIncomingBg: string;
  chatIncomingBorder: string;
  chatIncomingText: string;
  chatIncomingMeta: string;
  chatInputBg: string;
  chatDatePillBg: string;
  chatReadTick: string;
  gradients: {
    brand: readonly [string, string];
    card: readonly [string, string];
    splash: readonly [string, string, string];
    hero: readonly [string, string];
  };
  crewPalette: readonly string[];
};

export const DARK_COLORS: AppColorPalette = {
  // Core Canvas & Surfaces
  backgroundPrimary: '#161719',
  backgroundSecondary: '#202225',
  backgroundCard: '#202225',
  backgroundElevated: '#2A2D31',
  secondarySurface: '#2B2D30',
  backgroundGlass: 'rgba(32, 34, 37, 0.94)',
  backgroundOverlay: 'rgba(10, 11, 13, 0.72)',
  white: '#FFFFFF',

  // Brand Accents
  accentPrimary: '#E5E7EB',
  onPrimary: '#18191B',
  accentSecondary: '#E5E7EB',
  accentOrange: '#F0784B',
  onAccent: '#161719',
  accentSoft: '#2B2D30',
  accentBorder: '#32353A',
  onPrimarySoft: '#E5E7EB',
  cyanSoft: '#2A2D31',

  // Warm Secondary & Highlights
  terracotta: '#F0784B',
  onSecondary: '#E5E7EB',
  secondarySoft: 'rgba(240, 120, 75, 0.16)',
  onSecondarySoft: '#F9B397',
  highlight: '#D9B179',
  onHighlight: '#21180D',
  lavenderSoft: 'rgba(165, 153, 204, 0.18)',
  onLavenderSoft: '#D1C7EE',

  // Text & Neutrals
  textPrimary: '#F5F4F0',
  textSecondary: '#A3A7AD',
  textMuted: '#A3A7AD',

  // Semantic Status
  success: '#6FC289',
  successSoft: 'rgba(111, 194, 137, 0.16)',
  successBorder: 'rgba(111, 194, 137, 0.36)',
  onSuccessSoft: '#B6E8C5',
  warning: '#E5AE62',
  warningSoft: 'rgba(229, 174, 98, 0.16)',
  warningBorder: 'rgba(229, 174, 98, 0.36)',
  onWarningSoft: '#F7D8A8',
  danger: '#E07A70',
  dangerSoft: 'rgba(224, 122, 112, 0.16)',
  dangerBorder: 'rgba(224, 122, 112, 0.38)',
  onDangerSoft: '#F9B0B5',

  // Borders & Dividers
  borderSubtle: '#32353A',
  borderStrong: '#44484F',
  divider: '#32353A',

  // Chat Tokens
  chatOutgoingBg: '#E5E7EB',
  chatOutgoingBorder: '#E5E7EB',
  chatOutgoingText: '#18191B',
  chatOutgoingMeta: 'rgba(24, 25, 27, 0.72)',
  chatIncomingBg: '#202225',
  chatIncomingBorder: '#32353A',
  chatIncomingText: '#F5F4F0',
  chatIncomingMeta: '#A3A7AD',
  chatInputBg: '#2A2D31',
  chatDatePillBg: '#2A2D31',
  chatReadTick: '#F0784B',

  gradients: {
    brand: ['#E5E7EB', '#E5E7EB'] as readonly [string, string],
    card: ['#202225', '#202225'] as readonly [string, string],
    splash: ['#161719', '#161719', '#161719'] as readonly [string, string, string],
    hero: ['#202225', '#161719'] as readonly [string, string],
  },

  crewPalette: [
    '#E5E7EB',
    '#F0784B',
    '#6FC289',
    '#74A3AD',
    '#9F92C4',
    '#D28B6D',
    '#E5AE62',
    '#E07A70',
  ] as const,
};

/** Default light color export preserved for backwards compatibility */
export const colors = LIGHT_COLORS;
