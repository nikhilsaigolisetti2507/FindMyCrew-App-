import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

interface NavigationUiContextValue {
  isFullScreenNavigation: boolean;
  setFullScreenNavigation: (active: boolean) => void;
}

const DEFAULT_NAVIGATION_UI_VALUE: NavigationUiContextValue = {
  isFullScreenNavigation: false,
  setFullScreenNavigation: () => undefined,
};

const NavigationUiContext = createContext<NavigationUiContextValue | undefined>(
  undefined
);

export const NavigationUiProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [isFullScreenNavigation, setIsFullScreenNavigation] = useState(false);

  const setFullScreenNavigation = useCallback((active: boolean) => {
    setIsFullScreenNavigation(Boolean(active));
  }, []);

  const value = useMemo<NavigationUiContextValue>(
    () => ({
      isFullScreenNavigation,
      setFullScreenNavigation,
    }),
    [isFullScreenNavigation, setFullScreenNavigation]
  );

  return (
    <NavigationUiContext.Provider value={value}>
      {children}
    </NavigationUiContext.Provider>
  );
};

export function useNavigationUi(): NavigationUiContextValue {
  return useContext(NavigationUiContext) ?? DEFAULT_NAVIGATION_UI_VALUE;
}
