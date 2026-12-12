import { Linking, Platform } from 'react-native';
import * as ExpoLocation from 'expo-location';
import {
  LOCATION_PERMISSION_RATIONALE,
  LocationPermissionDetails,
  LocationPermissionState,
  PrecisionLevel,
} from './locationTypes';

export interface OpenSettingsResult {
  opened: boolean;
  instruction?: string;
}

function isWebGeolocationSupported(): boolean {
  if (Platform.OS !== 'web') {
    return true;
  }
  const hasNavigator = typeof navigator !== 'undefined' && 'geolocation' in navigator;
  if (!hasNavigator) {
    return false;
  }
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return false;
  }
  return true;
}

function isUnavailabilityError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const maybe = error as { name?: string; code?: string; message?: string };
  return (
    maybe.name === 'UnavailabilityError' ||
    maybe.code === 'ERR_UNAVAILABLE' ||
    (typeof maybe.message === 'string' &&
      maybe.message.toLowerCase().includes('not available'))
  );
}

function extractPrecisionLevel(
  fgPerm: ExpoLocation.LocationPermissionResponse
): PrecisionLevel {
  if (Platform.OS === 'android') {
    const acc = fgPerm.android?.accuracy;
    if (acc === 'fine') return 'PRECISE';
    if (acc === 'coarse') return 'APPROXIMATE';
    return 'UNKNOWN';
  }
  if (Platform.OS === 'ios') {
    const acc = fgPerm.ios?.accuracy;
    if (acc === 'full') return 'PRECISE';
    if (acc === 'reduced') return 'APPROXIMATE';
    return 'UNKNOWN';
  }
  return 'UNKNOWN';
}

export const locationPermissionService = {
  rationaleMessage: LOCATION_PERMISSION_RATIONALE,

  async getPermissionDetails(): Promise<LocationPermissionDetails> {
    if (!isWebGeolocationSupported()) {
      return {
        state: 'UNSUPPORTED',
        granted: false,
        canAskAgain: false,
        servicesEnabled: false,
        backgroundGranted: false,
        supported: false,
        precisionLevel: 'UNKNOWN',
        gpsHardwareAvailable: false,
      };
    }

    let servicesEnabled = true;
    let gpsHardwareAvailable = true;
    try {
      servicesEnabled = await ExpoLocation.hasServicesEnabledAsync();
      if (servicesEnabled && typeof ExpoLocation.getProviderStatusAsync === 'function') {
        const providerStatus = await ExpoLocation.getProviderStatusAsync();
        servicesEnabled =
          servicesEnabled && Boolean(providerStatus.locationServicesEnabled);
        gpsHardwareAvailable =
          typeof providerStatus.gpsAvailable === 'boolean'
            ? providerStatus.gpsAvailable
            : servicesEnabled;
      } else if (!servicesEnabled) {
        gpsHardwareAvailable = false;
      }
    } catch (err) {
      if (isUnavailabilityError(err)) {
        return {
          state: 'UNSUPPORTED',
          granted: false,
          canAskAgain: false,
          servicesEnabled: false,
          backgroundGranted: false,
          supported: false,
          precisionLevel: 'UNKNOWN',
          gpsHardwareAvailable: false,
        };
      }
    }

    let fgPerm: ExpoLocation.LocationPermissionResponse;
    try {
      fgPerm = await ExpoLocation.getForegroundPermissionsAsync();
    } catch (err) {
      if (Platform.OS === 'web' && isUnavailabilityError(err)) {
        return {
          state: servicesEnabled ? 'UNDETERMINED' : 'SERVICES_DISABLED',
          granted: false,
          canAskAgain: true,
          servicesEnabled,
          backgroundGranted: false,
          supported: true,
          precisionLevel: 'UNKNOWN',
          gpsHardwareAvailable: servicesEnabled,
        };
      }
      return {
        state: 'UNSUPPORTED',
        granted: false,
        canAskAgain: false,
        servicesEnabled: false,
        backgroundGranted: false,
        supported: false,
        precisionLevel: 'UNKNOWN',
        gpsHardwareAvailable: false,
      };
    }

    let backgroundGranted = false;
    if (fgPerm.granted && Platform.OS !== 'web') {
      try {
        const bgPerm = await ExpoLocation.getBackgroundPermissionsAsync();
        backgroundGranted = Boolean(bgPerm.granted);
      } catch {
        backgroundGranted = false;
      }
    }

    const canAskAgain =
      Platform.OS === 'web' && fgPerm.status === ExpoLocation.PermissionStatus.DENIED
        ? false
        : Boolean(fgPerm.canAskAgain);

    let state: LocationPermissionState;
    if (!fgPerm.granted) {
      if (fgPerm.status === ExpoLocation.PermissionStatus.DENIED) {
        state = canAskAgain ? 'DENIED' : 'PERMANENTLY_DENIED';
      } else {
        state = 'UNDETERMINED';
      }
    } else if (!servicesEnabled) {
      state = 'SERVICES_DISABLED';
    } else if (backgroundGranted) {
      state = 'BACKGROUND_GRANTED';
    } else {
      state = 'FOREGROUND_GRANTED';
    }

    const precisionLevel = fgPerm.granted
      ? extractPrecisionLevel(fgPerm)
      : 'UNKNOWN';

    return {
      state,
      granted: Boolean(fgPerm.granted),
      canAskAgain,
      servicesEnabled,
      backgroundGranted,
      supported: true,
      precisionLevel,
      gpsHardwareAvailable,
    };
  },

  async requestForegroundPermission(): Promise<LocationPermissionDetails> {
    if (!isWebGeolocationSupported()) {
      return {
        state: 'UNSUPPORTED',
        granted: false,
        canAskAgain: false,
        servicesEnabled: false,
        backgroundGranted: false,
        supported: false,
        precisionLevel: 'UNKNOWN',
        gpsHardwareAvailable: false,
      };
    }

    try {
      const response = await ExpoLocation.requestForegroundPermissionsAsync();
      const details = await this.getPermissionDetails();

      if (details.state === 'UNDETERMINED' && response.granted) {
        return {
          ...details,
          state: details.servicesEnabled
            ? 'FOREGROUND_GRANTED'
            : 'SERVICES_DISABLED',
          granted: true,
          precisionLevel: extractPrecisionLevel(response),
        };
      }
      return details;
    } catch {
      return this.getPermissionDetails();
    }
  },

  async openLocationSettings(): Promise<OpenSettingsResult> {
    if (Platform.OS === 'web') {
      return {
        opened: false,
        instruction:
          'Open your browser site settings (click the tune/lock icon near the URL bar), set Location access to Allow, then return and tap Refresh Check.',
      };
    }

    try {
      await Linking.openSettings();
      return { opened: true };
    } catch {
      return {
        opened: false,
        instruction:
          'Please open your device Settings app, select FindMyCrew, and allow Precise Location access while using the app.',
      };
    }
  },

  async openDeviceGpsSettings(): Promise<OpenSettingsResult> {
    if (Platform.OS === 'android') {
      try {
        await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS');
        return { opened: true };
      } catch {
        return this.openLocationSettings();
      }
    }
    return this.openLocationSettings();
  },

  async ensureNotificationPermission(): Promise<boolean> {
    if (Platform.OS !== 'android') {
      return true;
    }
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Notifications = require('expo-notifications') as {
        getPermissionsAsync?: () => Promise<{ granted?: boolean; canAskAgain?: boolean }>;
        requestPermissionsAsync?: () => Promise<{ granted?: boolean }>;
      };
      if (typeof Notifications.getPermissionsAsync !== 'function') {
        return true;
      }
      const current = await Notifications.getPermissionsAsync();
      if (current?.granted) {
        return true;
      }
      if (typeof Notifications.requestPermissionsAsync === 'function') {
        const requested = await Notifications.requestPermissionsAsync();
        return Boolean(requested?.granted);
      }
      return false;
    } catch {
      return true;
    }
  },

  async requestBackgroundPermission(): Promise<LocationPermissionDetails> {
    if (Platform.OS === 'web') {
      return this.getPermissionDetails();
    }

    const current = await this.getPermissionDetails();
    if (!current.granted) {
      const fg = await this.requestForegroundPermission();
      if (!fg.granted) {
        return fg;
      }
    }

    // Request Android 13+ notification permission so the live foreground service bar is visible
    await this.ensureNotificationPermission();

    try {
      await ExpoLocation.requestBackgroundPermissionsAsync();
    } catch {
      // Fallback to getPermissionDetails even if OEM dialog fails
    }

    return this.getPermissionDetails();
  },
};
