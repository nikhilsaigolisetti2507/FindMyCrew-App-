import { NativeEventEmitter, NativeModules, Platform } from 'react-native';
import * as ExpoLocation from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import NetInfo from '@react-native-community/netinfo';
import {
  AndroidBackgroundBatteryMode,
  BatchSyncFlushResult,
  DeviceLocation,
  NativeBackgroundSyncStatus,
} from '../../types/location';

export type BackgroundWarningKind =
  | 'NONE'
  | 'UNAVAILABLE'
  | 'PERMISSION_NEEDED'
  | 'BATTERY_RESTRICTED'
  | 'BATTERY_ADVISORY'
  | 'SERVICE_PAUSED';

export interface BackgroundWarningEvaluation {
  kind: BackgroundWarningKind;
  title?: string;
  message?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  actionType?: 'LOCATION_SETTINGS' | 'BATTERY_SETTINGS' | 'RETRY_SERVICE';
  isBlockingWarning: boolean;
}

/**
 * Classifies whether a device genuinely restricts background tracking or allows it
 * (e.g., Android Settings -> App battery usage -> Allow background usage = ON / Optimized).
 * Never labels Optimized mode as "Restricted" solely because isIgnoringBatteryOptimizations() is false.
 */
export function resolveBackgroundWarningState(params: {
  platform: 'android' | 'ios' | 'web';
  backgroundTrackingEnabled: boolean;
  isSharingEnabled: boolean;
  foregroundGranted: boolean;
  preciseLocationEnabled: boolean;
  backgroundGranted: boolean;
  networkConnected: boolean;
  status: NativeBackgroundSyncStatus | null;
}): BackgroundWarningEvaluation {
  const {
    platform,
    backgroundTrackingEnabled,
    isSharingEnabled,
    foregroundGranted,
    preciseLocationEnabled,
    backgroundGranted,
    networkConnected,
    status,
  } = params;

  if (!backgroundTrackingEnabled) {
    return { kind: 'NONE', isBlockingWarning: false };
  }

  if (!isSharingEnabled || !foregroundGranted || !preciseLocationEnabled || !networkConnected || !status) {
    return { kind: 'NONE', isBlockingWarning: false };
  }

  if (status.supported === false) {
    return {
      kind: 'UNAVAILABLE',
      title: 'Background Tracking Unavailable',
      message:
        status.browserLimitationNotice ||
        'Background location tracking is not supported in this runtime environment.',
      isBlockingWarning: true,
    };
  }

  if (!backgroundGranted) {
    return {
      kind: 'PERMISSION_NEEDED',
      title: 'Allow Background Location',
      message:
        'Grant "Allow all the time" location access so live GPS updates continue when FindMyCrew is minimized or removed from Recents.',
      primaryLabel: 'Open Location Settings',
      actionType: 'LOCATION_SETTINGS',
      isBlockingWarning: true,
    };
  }

  if (platform === 'android') {
    const standbyRestricted =
      typeof status.appStandbyBucket === 'number' && status.appStandbyBucket >= 45;
    const hardRestricted =
      status.backgroundRestricted === true ||
      standbyRestricted ||
      status.batteryMode === 'RESTRICTED';

    if (hardRestricted) {
      return {
        kind: 'BATTERY_RESTRICTED',
        title: 'Background Usage Restricted',
        message:
          'Android "Allow background usage" appears turned off or restricted for FindMyCrew, which can pause live tracking when the screen is off. Enable "Allow background usage" in App Battery settings.',
        primaryLabel: 'Open App Battery Settings',
        actionType: 'BATTERY_SETTINGS',
        isBlockingWarning: true,
      };
    }

    if (!status.serviceRunning) {
      return {
        kind: 'SERVICE_PAUSED',
        title: 'Background Service Paused',
        message:
          'FindMyCrew background tracking service is not running right now. Retry starting the service or inspect App Battery usage settings.',
        primaryLabel: 'Retry Service',
        secondaryLabel: 'App Settings',
        actionType: 'RETRY_SERVICE',
        isBlockingWarning: true,
      };
    }

    if (status.powerSaveMode === true && !status.batteryOptimizationIgnored) {
      return {
        kind: 'BATTERY_ADVISORY',
        title: 'Battery Saver Advisory',
        message:
          'Device Battery Saver is ON. FindMyCrew foreground tracking remains active, though Android may reduce background GPS frequency when the screen is off.',
        primaryLabel: 'App Battery Settings',
        secondaryLabel: 'Dismiss',
        actionType: 'BATTERY_SETTINGS',
        isBlockingWarning: false,
      };
    }
  }

  // State A: Background permission enabled, Allow background usage = ON (Optimized or Unrestricted),
  // and ForegroundService running cleanly -> no false restriction warning!
  return { kind: 'NONE', isBlockingWarning: false };
}
import { tokenStorage } from '../storage/tokenStorage';
import { locationApiService } from '../api/locationApi';
import { BROWSER_BACKGROUND_LIMITATION_NOTICE } from './locationTypes';
import { offlineLocationQueue } from './offlineLocationQueue';

export const BACKGROUND_LOCATION_TASK_NAME =
  'FINDMYCREW_BACKGROUND_LOCATION_TASK';
const CONSENT_STORAGE_KEY = 'findmycrew_bg_sharing_consent_v1';

interface AndroidNativeLocationModuleShape {
  startBackgroundTracking: (
    apiBaseUrl: string,
    authToken: string,
    distanceMeters: number,
    intervalMs: number
  ) => Promise<{
    started: boolean;
    serviceRunning: boolean;
    pendingQueueCount: number;
  }>;
  stopBackgroundTracking: () => Promise<boolean>;
  updateAuthConfig: (apiBaseUrl: string, authToken: string) => Promise<boolean>;
  getNativeSyncStatus: () => Promise<{
    supported: boolean;
    sharingEnabled: boolean;
    serviceRunning: boolean;
    online: boolean;
    pendingQueueCount: number;
    lastFixAt: number;
    lastSyncAt: number;
    batteryOptimizationIgnored: boolean;
    backgroundRestricted?: boolean;
    powerSaveMode?: boolean;
    appStandbyBucket?: number;
    batteryMode?: AndroidBackgroundBatteryMode;
    oemAggressiveBatteryManagement?: boolean;
    manufacturer?: string;
  }>;
  flushOfflineQueueNow: () => Promise<{
    syncedCount: number;
    remainingCount: number;
    online: boolean;
    authRejected: boolean;
  }>;
  clearOfflineQueue: () => Promise<boolean>;
  openBatteryOptimizationSettings: () => Promise<boolean>;
}

const nativeAndroidModule: AndroidNativeLocationModuleShape | undefined =
  Platform.OS === 'android'
    ? (NativeModules?.FindMyCrewLocationModule as
        | AndroidNativeLocationModuleShape
        | undefined)
    : undefined;

let inMemoryConsent = false;

async function setPersistedSharingConsent(enabled: boolean): Promise<void> {
  inMemoryConsent = enabled;
  if (Platform.OS === 'web') {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      try {
        globalThis.localStorage.setItem(
          CONSENT_STORAGE_KEY,
          enabled ? '1' : '0'
        );
      } catch {
        // ignore storage errors
      }
    }
    return;
  }

  try {
    await SecureStore.setItemAsync(CONSENT_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // fallback silently to in-memory flag
  }
}

export async function isBackgroundSharingConsented(): Promise<boolean> {
  if (inMemoryConsent) {
    return true;
  }
  if (Platform.OS === 'web') {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      try {
        return globalThis.localStorage.getItem(CONSENT_STORAGE_KEY) === '1';
      } catch {
        return false;
      }
    }
    return false;
  }

  try {
    const val = await SecureStore.getItemAsync(CONSENT_STORAGE_KEY);
    return val === '1';
  } catch {
    return false;
  }
}

interface BackgroundLocationTaskPayload {
  locations?: ExpoLocation.LocationObject[];
}

function toDeviceLocation(loc: ExpoLocation.LocationObject): DeviceLocation {
  return {
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    accuracy:
      typeof loc.coords.accuracy === 'number' ? loc.coords.accuracy : null,
    altitude:
      typeof loc.coords.altitude === 'number' ? loc.coords.altitude : null,
    speed: typeof loc.coords.speed === 'number' ? loc.coords.speed : null,
    heading:
      typeof loc.coords.heading === 'number' ? loc.coords.heading : null,
    timestamp:
      typeof loc.timestamp === 'number' && loc.timestamp > 0
        ? loc.timestamp
        : Date.now(),
    isMocked: Boolean(loc.mocked),
  };
}

/**
 * Top-level Expo TaskManager registration for iOS Core Location background waking
 * and Expo Go fallback. Must be defined at module load time outside components.
 */
if (
  Platform.OS !== 'web' &&
  typeof TaskManager?.defineTask === 'function'
) {
  try {
    TaskManager.defineTask<BackgroundLocationTaskPayload>(
      BACKGROUND_LOCATION_TASK_NAME,
      async ({ data, error }) => {
        if (error) {
          return;
        }
        const rawLocations = data?.locations;
        if (!Array.isArray(rawLocations) || rawLocations.length === 0) {
          return;
        }

        const consented = await isBackgroundSharingConsented();
        const token = await tokenStorage.getToken();
        if (!consented || !token) {
          return;
        }

        for (const raw of rawLocations) {
          const deviceLoc = toDeviceLocation(raw);
          await offlineLocationQueue.enqueueFix(deviceLoc);
        }

        try {
          const netState = await NetInfo.fetch();
          const isOnline =
            netState.isConnected !== false &&
            netState.isInternetReachable !== false;
          if (!isOnline) {
            return;
          }

          if (rawLocations.length === 1) {
            const pendingBefore = await offlineLocationQueue.getPendingCount();
            if (pendingBefore <= 1) {
              const latestFix = (
                await offlineLocationQueue.getChronologicalBatch(1)
              )[0];
              if (latestFix) {
                try {
                  await locationApiService.updateLocation({
                    latitude: latestFix.latitude,
                    longitude: latestFix.longitude,
                    accuracy: latestFix.accuracy,
                    altitude: latestFix.altitude,
                    speed: latestFix.speed,
                    heading: latestFix.heading,
                    deviceTimestamp: latestFix.deviceTimestamp,
                    updateSequence: latestFix.updateSequence,
                  });
                  await offlineLocationQueue.removeFixes([latestFix.clientFixId]);
                  return;
                } catch {
                  // Leave item safely in SQLite offline queue for retry
                }
              }
            }
          }

          await offlineLocationQueue.flushPendingFixes();
        } catch {
          // Offline or transient network error; fixes remain safely queued in SQLite
        }
      }
    );
  } catch {
    // Ignore duplicate task definitions under Fast Refresh
  }
}

export interface StartBackgroundTrackingConfig {
  apiBaseUrl: string;
  authToken: string;
  distanceMeters?: number;
  intervalMs?: number;
}

export const backgroundLocationCoordinator = {
  hasAndroidNativeService(): boolean {
    return Boolean(nativeAndroidModule);
  },

  async start(
    config: StartBackgroundTrackingConfig
  ): Promise<{ started: boolean; mode: NativeBackgroundSyncStatus['mode'] }> {
    await setPersistedSharingConsent(true);

    if (Platform.OS === 'web') {
      return {
        started: false,
        mode: 'BROWSER_FOREGROUND_ONLY',
      };
    }

    const distanceMeters = config.distanceMeters ?? 5;
    const intervalMs = config.intervalMs ?? 5000;

    if (Platform.OS === 'android' && nativeAndroidModule) {
      await nativeAndroidModule.startBackgroundTracking(
        config.apiBaseUrl,
        config.authToken,
        distanceMeters,
        intervalMs
      );
      return {
        started: true,
        mode: 'NATIVE_FOREGROUND_SERVICE',
      };
    }

    // iOS Core Location background mode or Android fallback without custom native module
    const alreadyStarted = await ExpoLocation.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK_NAME
    ).catch(() => false);

    if (!alreadyStarted) {
      await ExpoLocation.startLocationUpdatesAsync(
        BACKGROUND_LOCATION_TASK_NAME,
        {
          accuracy: ExpoLocation.Accuracy.BestForNavigation,
          distanceInterval: distanceMeters,
          timeInterval: intervalMs,
          deferredUpdatesInterval: intervalMs,
          deferredUpdatesDistance: distanceMeters,
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
          activityType: ExpoLocation.ActivityType.Other,
          foregroundService: {
            notificationTitle: 'FindMyCrew Live Location Active',
            notificationBody:
              'Sharing live GPS location with authorized crew members.',
            notificationColor: '#789579',
          },
        }
      );
    }

    return {
      started: true,
      mode:
        Platform.OS === 'android'
          ? 'NATIVE_FOREGROUND_SERVICE'
          : 'IOS_TASK_MANAGER',
    };
  },

  async stop(): Promise<void> {
    await setPersistedSharingConsent(false);

    if (nativeAndroidModule) {
      await nativeAndroidModule.stopBackgroundTracking().catch(() => undefined);
    }

    if (Platform.OS !== 'web') {
      const started = await ExpoLocation.hasStartedLocationUpdatesAsync(
        BACKGROUND_LOCATION_TASK_NAME
      ).catch(() => false);
      if (started) {
        await ExpoLocation.stopLocationUpdatesAsync(
          BACKGROUND_LOCATION_TASK_NAME
        ).catch(() => undefined);
      }
    }

    await offlineLocationQueue.clearAll().catch(() => undefined);
  },

  async syncAuthConfig(
    apiBaseUrl: string,
    authToken: string,
    refreshToken?: string | null
  ): Promise<void> {
    if (!nativeAndroidModule || !apiBaseUrl || !authToken) {
      return;
    }
    const bridge = nativeAndroidModule as typeof nativeAndroidModule & {
      updateAuthTokens?: (
        baseUrl: string,
        accessToken: string,
        refreshToken: string | null
      ) => Promise<boolean>;
    };
    if (bridge.updateAuthTokens) {
      await bridge
        .updateAuthTokens(apiBaseUrl, authToken, refreshToken ?? null)
        .catch(() => undefined);
      return;
    }
    await nativeAndroidModule
      .updateAuthConfig(apiBaseUrl, authToken)
      .catch(() => undefined);
  },

  async flushAllOfflineQueues(): Promise<BatchSyncFlushResult> {
    let totalSynced = 0;
    let remaining = 0;
    let latestLocation = null;
    let online = true;
    let error: string | null = null;

    if (nativeAndroidModule) {
      try {
        const nativeRes = await nativeAndroidModule.flushOfflineQueueNow();
        totalSynced += nativeRes.syncedCount ?? 0;
        remaining += nativeRes.remainingCount ?? 0;
        online = nativeRes.online;
      } catch (err) {
        error =
          err instanceof Error ? err.message : 'Native offline sync failed.';
      }
    }

    const jsRes = await offlineLocationQueue.flushPendingFixes();
    totalSynced += jsRes.syncedCount;
    remaining += jsRes.remainingCount;
    latestLocation = jsRes.latestLocation;
    if (jsRes.error) {
      error = error ?? jsRes.error;
    }

    return {
      syncedCount: totalSynced,
      remainingCount: remaining,
      online,
      latestLocation,
      error,
    };
  },

  async clearQueues(): Promise<void> {
    if (nativeAndroidModule) {
      await nativeAndroidModule.clearOfflineQueue().catch(() => undefined);
    }
    await offlineLocationQueue.clearAll().catch(() => undefined);
  },

  async getStatus(online: boolean): Promise<NativeBackgroundSyncStatus> {
    const jsPending = await offlineLocationQueue.getPendingCount();

    if (Platform.OS === 'web') {
      return {
        supported: false,
        platform: 'web',
        mode: 'BROWSER_FOREGROUND_ONLY',
        sharingEnabled: await isBackgroundSharingConsented(),
        serviceRunning: false,
        taskManagerActive: false,
        online,
        pendingQueueCount: jsPending,
        lastFixAt: null,
        lastSyncAt: null,
        batteryOptimizationIgnored: false,
        browserLimitationNotice: BROWSER_BACKGROUND_LIMITATION_NOTICE,
      };
    }

    const taskActive = await ExpoLocation.hasStartedLocationUpdatesAsync(
      BACKGROUND_LOCATION_TASK_NAME
    ).catch(() => false);

    if (Platform.OS === 'android' && nativeAndroidModule) {
      try {
        const nativeStatus = await nativeAndroidModule.getNativeSyncStatus();
        return {
          supported: true,
          platform: 'android',
          mode: 'NATIVE_FOREGROUND_SERVICE',
          sharingEnabled: nativeStatus.sharingEnabled,
          serviceRunning: nativeStatus.serviceRunning,
          taskManagerActive: taskActive,
          online: nativeStatus.online,
          pendingQueueCount: nativeStatus.pendingQueueCount + jsPending,
          lastFixAt:
            nativeStatus.lastFixAt > 0 ? nativeStatus.lastFixAt : null,
          lastSyncAt:
            nativeStatus.lastSyncAt > 0 ? nativeStatus.lastSyncAt : null,
          batteryOptimizationIgnored:
            nativeStatus.batteryOptimizationIgnored,
          backgroundRestricted: Boolean(nativeStatus.backgroundRestricted),
          powerSaveMode: Boolean(nativeStatus.powerSaveMode),
          appStandbyBucket:
            typeof nativeStatus.appStandbyBucket === 'number'
              ? nativeStatus.appStandbyBucket
              : -1,
          batteryMode: nativeStatus.batteryMode,
          oemAggressiveBatteryManagement: Boolean(
            nativeStatus.oemAggressiveBatteryManagement
          ),
          manufacturer: nativeStatus.manufacturer ?? null,
          browserLimitationNotice: null,
        };
      } catch {
        // Fallback cleanly if native module call throws
      }
    }

    return {
      supported: true,
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      mode:
        Platform.OS === 'ios'
          ? 'IOS_TASK_MANAGER'
          : 'NATIVE_FOREGROUND_SERVICE',
      sharingEnabled: await isBackgroundSharingConsented(),
      serviceRunning: taskActive,
      taskManagerActive: taskActive,
      online,
      pendingQueueCount: jsPending,
      lastFixAt: null,
      lastSyncAt: null,
      batteryOptimizationIgnored: Platform.OS === 'ios',
      browserLimitationNotice: null,
    };
  },

  async openBatteryOptimizationSettings(): Promise<boolean> {
    if (Platform.OS === 'android' && nativeAndroidModule) {
      return nativeAndroidModule
        .openBatteryOptimizationSettings()
        .catch(() => false);
    }
    return false;
  },

  subscribeNativeEvents(handlers: {
    onNativeSharingStopped?: () => void;
    onNativeQueueSynced?: (payload: {
      syncedCount?: number;
      remainingCount?: number;
    }) => void;
    onNativeSessionReplaced?: (payload: {
      code?: string;
      message?: string;
    }) => void;
  }): () => void {
    if (Platform.OS !== 'android' || !nativeAndroidModule) {
      return () => undefined;
    }

    const emitter = new NativeEventEmitter(
      NativeModules.FindMyCrewLocationModule
    );
    const stopSub = emitter.addListener(
      'FindMyCrewNativeSharingStopped',
      () => handlers.onNativeSharingStopped?.()
    );
    const syncSub = emitter.addListener(
      'FindMyCrewNativeQueueSynced',
      (payload) => handlers.onNativeQueueSynced?.(payload ?? {})
    );
    const sessionSub = emitter.addListener(
      'FindMyCrewNativeSessionReplaced',
      (payload) => handlers.onNativeSessionReplaced?.(payload ?? {})
    );

    return () => {
      stopSub.remove();
      syncSub.remove();
      sessionSub.remove();
    };
  },
};
