/**
 * FindMyCrew Design System Color Tokens
 * Warm, natural, light-themed palette: off-white canvas, crisp white cards,
 * natural charcoal typography, muted sage green primary, and warm terracotta/beige accents.
 */
export const colors = {
  // Core Canvas & Surfaces
  backgroundPrimary: '#F8F7F2',
  backgroundSecondary: '#FFFFFF',
  backgroundElevated: '#F1EFE8',
  backgroundGlass: 'rgba(255, 255, 255, 0.94)',
  backgroundOverlay: 'rgba(41, 43, 40, 0.42)',
  white: '#FFFFFF',

  // Brand Accents
  accentPrimary: '#789579',
  onPrimary: '#1A1D19',
  /** Deep forest sage for high-contrast links, active icons, and labels on light surfaces */
  accentSecondary: '#2D402E',
  accentSoft: '#E9EFE9',
  onPrimarySoft: '#2D402E',
  cyanSoft: '#E9EFE9',

  // Warm Secondary & Highlights
  terracotta: '#E5A18A',
  onSecondary: '#291A15',
  secondarySoft: '#FBECE6',
  onSecondarySoft: '#5E3224',
  highlight: '#F1D9B8',
  onHighlight: '#382B19',
  lavenderSoft: '#ECE9F5',
  onLavenderSoft: '#3D3654',

  // Text & Neutrals
  textPrimary: '#292B28',
  textSecondary: '#666861',
  textMuted: '#85877F',

  // Semantic Status
  success: '#4F8460',
  successSoft: '#E7F1EA',
  onSuccessSoft: '#21422C',
  warning: '#C78A3B',
  warningSoft: '#FAF1E2',
  onWarningSoft: '#573910',
  danger: '#C95D5D',
  dangerSoft: '#FAEAEA',
  onDangerSoft: '#6E2323',

  // Borders & Dividers
  borderSubtle: '#ECEBE5',
  borderStrong: '#D8D6CE',
  divider: '#ECEBE5',

  // Subtle Natural Surface Tones (preserving existing gradient API keys)
  gradients: {
    brand: ['#789579', '#6B886C'] as const,
    card: ['#FFFFFF', '#FFFFFF'] as const,
    splash: ['#F8F7F2', '#F8F7F2', '#F1EFE8'] as const,
    hero: ['#FFFFFF', '#F8F7F2'] as const,
  },

  // Harmonious Earth-Toned Marker & Avatar Palette
  crewPalette: [
    '#789579',
    '#4F8460',
    '#C78A3B',
    '#C95D5D',
    '#7A6F9B',
    '#B87356',
    '#58828B',
    '#8E7C5D',
  ] as const,
} as const;
