import { Platform } from 'react-native';
import * as ExpoLocation from 'expo-location';
import {
  LOCATION_PERMISSION_RATIONALE,
  LocationServiceError,
  classifyGpsAccuracy,
  getAccuracyDescription,
  isPoorGpsAccuracy,
  locationPermissionService,
  locationService,
  toMapLocation,
  validateDeviceLocation,
} from '../services/location';

describe('Phase 4 Location Permission, Accuracy & Validation Service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValue(true);
    (ExpoLocation.getProviderStatusAsync as jest.Mock).mockResolvedValue({
      locationServicesEnabled: true,
      backgroundModeEnabled: false,
      gpsAvailable: true,
      networkAvailable: true,
    });
    (ExpoLocation.getBackgroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'undetermined',
      granted: false,
      canAskAgain: true,
      expires: 'never',
    });
  });

  it('classifies permission states including precise vs approximate Android/iOS levels', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'undetermined',
      granted: false,
      canAskAgain: true,
    });
    expect((await locationPermissionService.getPermissionDetails()).state).toBe(
      'UNDETERMINED'
    );

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'denied',
      granted: false,
      canAskAgain: true,
    });
    expect((await locationPermissionService.getPermissionDetails()).state).toBe(
      'DENIED'
    );

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'denied',
      granted: false,
      canAskAgain: false,
    });
    expect((await locationPermissionService.getPermissionDetails()).state).toBe(
      'PERMANENTLY_DENIED'
    );

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(false);
    expect((await locationPermissionService.getPermissionDetails()).state).toBe(
      'SERVICES_DISABLED'
    );

    const prevOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    try {
      (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
        status: 'granted',
        granted: true,
        canAskAgain: true,
        android: { accuracy: 'coarse' },
      });
      const coarseDetails = await locationPermissionService.getPermissionDetails();
      expect(coarseDetails.state).toBe('FOREGROUND_GRANTED');
      expect(coarseDetails.precisionLevel).toBe('APPROXIMATE');
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: prevOs });
    }
  });

  it('requests foreground permission only and preserves required explanation copy', async () => {
    expect(LOCATION_PERMISSION_RATIONALE).toContain(
      'FindMyCrew needs access to your location so you can see your position on the map'
    );

    (ExpoLocation.requestForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValueOnce({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });

    const details = await locationPermissionService.requestForegroundPermission();
    expect(details.state).toBe('FOREGROUND_GRANTED');
    expect(ExpoLocation.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(ExpoLocation.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('validates coordinates and rejects out-of-range or stale cached fixes', async () => {
    expect(
      validateDeviceLocation({
        latitude: 95,
        longitude: 77.2,
        accuracy: 10,
        altitude: null,
        speed: null,
        heading: null,
        timestamp: Date.now(),
      })
    ).toEqual({ valid: false, isStale: false, reason: 'INVALID_COORDINATES' });

    expect(
      validateDeviceLocation({
        latitude: 28.61,
        longitude: 77.2,
        accuracy: 10,
        altitude: null,
        speed: null,
        heading: null,
        timestamp: Date.now() - 120000,
      })
    ).toEqual({ valid: false, isStale: true, reason: 'STALE_LOCATION' });

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });

    const staleTimestamp = Date.now() - 120000;
    (ExpoLocation.getCurrentPositionAsync as jest.Mock)
      .mockResolvedValueOnce({
        coords: { latitude: 19.076, longitude: 72.8777, accuracy: 20, altitude: null, speed: null, heading: null },
        timestamp: staleTimestamp,
      })
      .mockResolvedValueOnce({
        coords: { latitude: 19.076, longitude: 72.8777, accuracy: 20, altitude: null, speed: null, heading: null },
        timestamp: staleTimestamp,
      });

    await expect(locationService.getCurrentDevicePosition()).rejects.toMatchObject({
      code: 'STALE_LOCATION',
    });
  });

  it('retrieves BestForNavigation high-accuracy fix and refines poor initial accuracy within budget', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockResolvedValueOnce({
      coords: {
        latitude: 19.076,
        longitude: 72.8777,
        accuracy: 120,
        altitude: 11.5,
        speed: -1,
        heading: -1,
      },
      timestamp: Date.now(),
      mocked: false,
    });

    const removeMock = jest.fn();
    (ExpoLocation.watchPositionAsync as jest.Mock).mockImplementationOnce(
      async (_opts, onUpdate) => {
        setTimeout(() => {
          onUpdate({
            coords: {
              latitude: 19.0762,
              longitude: 72.8779,
              accuracy: 8.4,
              altitude: 12,
              speed: 1.4,
              heading: 90,
            },
            timestamp: Date.now(),
            mocked: false,
          });
        }, 10);
        return { remove: removeMock };
      }
    );

    const loc = await locationService.getCurrentDevicePosition({
      highAccuracy: true,
      refinePoorAccuracy: true,
      refinementWindowMs: 2000,
    });

    expect(ExpoLocation.getCurrentPositionAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        accuracy: ExpoLocation.Accuracy.BestForNavigation,
      })
    );
    expect(loc.latitude).toBe(19.0762);
    expect(loc.accuracy).toBe(8.4);
    expect(removeMock).toHaveBeenCalledTimes(1);

    const mapLoc = toMapLocation('usr-1', loc);
    expect(mapLoc.isSample).toBe(false);
    expect(mapLoc.accuracyMeters).toBe(8.4);
  });

  it('throws descriptive errors for GPS disabled, unavailable, and timeout scenarios', async () => {
    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });

    (ExpoLocation.hasServicesEnabledAsync as jest.Mock).mockResolvedValueOnce(false);
    await expect(locationService.getCurrentDevicePosition()).rejects.toMatchObject({
      code: 'SERVICES_DISABLED',
      message:
        'Location services are disabled. Please enable GPS in your device settings.',
    });

    (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockRejectedValueOnce(
      new Error('Provider error')
    );
    await expect(locationService.getCurrentDevicePosition()).rejects.toMatchObject({
      code: 'LOCATION_UNAVAILABLE',
      message: 'Unable to determine your current location. Please try again.',
    });

    jest.useFakeTimers();
    try {
      (ExpoLocation.getCurrentPositionAsync as jest.Mock).mockImplementationOnce(
        () => new Promise(() => {})
      );
      const pending = locationService.getCurrentDevicePosition({ timeoutMs: 2500 });
      const assertion = expect(pending).rejects.toBeInstanceOf(LocationServiceError);
      await jest.advanceTimersByTimeAsync(2600);
      await assertion;
    } finally {
      jest.useRealTimers();
    }
  });

  it('classifies GPS accuracy descriptions accurately and cleans up foreground watcher', async () => {
    expect(getAccuracyDescription(classifyGpsAccuracy(8))).toBe('High accuracy');
    expect(getAccuracyDescription(classifyGpsAccuracy(38))).toBe('Moderate accuracy');
    expect(getAccuracyDescription(classifyGpsAccuracy(110))).toBe('Low accuracy');
    expect(getAccuracyDescription(classifyGpsAccuracy(null))).toBe(
      'Accuracy unavailable'
    );
    expect(isPoorGpsAccuracy(null)).toBe(false);
    expect(isPoorGpsAccuracy(18)).toBe(false);
    expect(isPoorGpsAccuracy(85)).toBe(true);

    (ExpoLocation.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
      granted: true,
      canAskAgain: true,
    });
    const removeMock = jest.fn();
    (ExpoLocation.watchPositionAsync as jest.Mock).mockResolvedValueOnce({
      remove: removeMock,
    });

    const cleanup = await locationService.startForegroundDeviceWatch(jest.fn());
    cleanup();
    cleanup();
    expect(removeMock).toHaveBeenCalledTimes(1);
  });
});
