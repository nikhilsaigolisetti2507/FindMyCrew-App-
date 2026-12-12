import { ILocationService } from './locationContracts';
import { DeviceLocation, LocationPermissionDetails, LocationPermissionState } from './locationTypes';
import { Location } from '../../types';

/**
 * Legacy placeholder retained only for test/reference compatibility.
 * Production builds use locationService & locationPermissionService in Phase 4+.
 */
export const placeholderLocationService: ILocationService = {
  async getPermissionStatus(): Promise<LocationPermissionState> {
    return 'UNDETERMINED';
  },

  async getPermissionDetails(): Promise<LocationPermissionDetails> {
    return {
      state: 'UNDETERMINED',
      granted: false,
      canAskAgain: true,
      servicesEnabled: true,
      backgroundGranted: false,
      supported: true,
      precisionLevel: 'UNKNOWN',
      gpsHardwareAvailable: true,
    };
  },

  async requestForegroundPermission(): Promise<LocationPermissionState> {
    return 'UNDETERMINED';
  },

  async requestBackgroundPermission(): Promise<LocationPermissionState> {
    return 'UNDETERMINED';
  },

  async getCurrentPosition(): Promise<Location | null> {
    return null;
  },

  async getCurrentDevicePosition(): Promise<DeviceLocation> {
    throw new Error('Placeholder location service is not backed by GPS hardware.');
  },

  async startForegroundWatch(): Promise<() => void> {
    return () => {};
  },

  async startBackgroundTracking(): Promise<void> {
    // Deferred to Phase 7.
  },

  async stopBackgroundTracking(): Promise<void> {
    // Deferred to Phase 7.
  },
};
