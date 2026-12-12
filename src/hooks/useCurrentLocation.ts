import { useContext, useEffect, useState } from 'react';
import { NavigationContext } from '@react-navigation/native';
import { useLocationContext } from '../context';
import { LOCATION_PERMISSION_RATIONALE } from '../services/location';

interface UseCurrentLocationOptions {
  watchWhenFocused?: boolean;
  highAccuracy?: boolean;
  isFocused?: boolean;
}

/**
 * Reusable Phase 4 hook exposing foreground device GPS state, permission helpers,
 * refresh deduplication, and focus-scoped foreground location updates.
 */
export function useCurrentLocation(options: UseCurrentLocationOptions = {}) {
  const {
    watchWhenFocused = false,
    highAccuracy = true,
    isFocused: explicitFocused,
  } = options;

  const navigation = useContext(NavigationContext);
  const locationCtx = useLocationContext();
  const { acquireForegroundWatch } = locationCtx;

  const [navFocused, setNavFocused] = useState<boolean>(() => {
    if (typeof explicitFocused === 'boolean') return explicitFocused;
    return typeof navigation?.isFocused === 'function'
      ? navigation.isFocused()
      : true;
  });

  useEffect(() => {
    if (typeof explicitFocused === 'boolean') {
      setNavFocused(explicitFocused);
      return;
    }
    if (!navigation || typeof navigation.addListener !== 'function') {
      setNavFocused(true);
      return;
    }

    setNavFocused(navigation.isFocused());
    const unsubFocus = navigation.addListener('focus', () => setNavFocused(true));
    const unsubBlur = navigation.addListener('blur', () => setNavFocused(false));
    return () => {
      unsubFocus();
      unsubBlur();
    };
  }, [explicitFocused, navigation]);

  const effectiveFocused =
    typeof explicitFocused === 'boolean' ? explicitFocused : navFocused;

  useEffect(() => {
    if (!watchWhenFocused || !effectiveFocused) {
      return;
    }
    return acquireForegroundWatch({ highAccuracy });
  }, [acquireForegroundWatch, effectiveFocused, highAccuracy, watchWhenFocused]);

  return {
    ...locationCtx,
    isFocused: effectiveFocused,
    rationaleMessage: LOCATION_PERMISSION_RATIONALE,
  };
}
