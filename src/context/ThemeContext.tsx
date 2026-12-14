import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useColorScheme } from 'react-native';
import {
  AppTheme,
  DARK_THEME,
  LIGHT_THEME,
  ResolvedThemeMode,
  ThemePreference,
} from '../theme';
import { themeStorage } from '../services/storage/themeStorage';

interface ThemeContextValue {
  themePreference: ThemePreference;
  resolvedMode: ResolvedThemeMode;
  isDark: boolean;
  isThemeLoaded: boolean;
  theme: AppTheme;
  colors: AppTheme['colors'];
  typography: AppTheme['typography'];
  shadows: AppTheme['shadows'];
  setThemePreference: (pref: ThemePreference) => Promise<void>;
}

const DEFAULT_THEME_VALUE: ThemeContextValue = {
  themePreference: 'light',
  resolvedMode: 'light',
  isDark: false,
  isThemeLoaded: true,
  theme: LIGHT_THEME,
  colors: LIGHT_THEME.colors,
  typography: LIGHT_THEME.typography,
  shadows: LIGHT_THEME.shadows,
  setThemePreference: async () => undefined,
};

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export const ThemeProvider: React.FC<{
  children: React.ReactNode;
  initialPreference?: ThemePreference;
}> = ({ children, initialPreference }) => {
  const systemScheme = useColorScheme();
  const [themePreference, setPreferenceState] = useState<ThemePreference>(
    initialPreference ?? 'system'
  );
  const [isThemeLoaded, setIsThemeLoaded] = useState<boolean>(
    Boolean(initialPreference)
  );

  useEffect(() => {
    let active = true;
    if (initialPreference) {
      return;
    }
    themeStorage
      .getThemePreference()
      .then((saved) => {
        if (active) {
          setPreferenceState(saved);
        }
      })
      .finally(() => {
        if (active) {
          setIsThemeLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [initialPreference]);

  const setThemePreference = useCallback(async (pref: ThemePreference) => {
    setPreferenceState(pref);
    await themeStorage.saveThemePreference(pref);
  }, []);

  const resolvedMode: ResolvedThemeMode = useMemo(() => {
    if (themePreference === 'dark') return 'dark';
    if (themePreference === 'light') return 'light';
    return systemScheme === 'dark' ? 'dark' : 'light';
  }, [systemScheme, themePreference]);

  const theme = resolvedMode === 'dark' ? DARK_THEME : LIGHT_THEME;

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePreference,
      resolvedMode,
      isDark: resolvedMode === 'dark',
      isThemeLoaded,
      theme,
      colors: theme.colors,
      typography: theme.typography,
      shadows: theme.shadows,
      setThemePreference,
    }),
    [isThemeLoaded, resolvedMode, setThemePreference, theme, themePreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  return ctx ?? DEFAULT_THEME_VALUE;
}
