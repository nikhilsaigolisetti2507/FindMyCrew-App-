import {
  DeviceLocation,
  LocationFetchOptions,
  LocationPermissionDetails,
  LocationPermissionState,
} from './locationTypes';
import { Location } from '../../types';

export type { LocationPermissionState, LocationPermissionDetails };

/**
 * Contract for device GPS & foreground/background location services.
 * Phase 4 implements foreground permission & live GPS retrieval.
 * Background tracking remains deferred to Phase 7.
 */
export interface ILocationService {
  getPermissionStatus(): Promise<LocationPermissionState>;
  getPermissionDetails(): Promise<LocationPermissionDetails>;
  requestForegroundPermission(): Promise<LocationPermissionState>;
  requestBackgroundPermission(): Promise<LocationPermissionState>;
  getCurrentPosition(options?: LocationFetchOptions): Promise<Location | null>;
  getCurrentDevicePosition(options?: LocationFetchOptions): Promise<DeviceLocation>;
  startForegroundWatch(
    onUpdate: (loc: Location) => void,
    onError?: (reason: string) => void
  ): Promise<() => void>;
  startBackgroundTracking(): Promise<void>;
  stopBackgroundTracking(): Promise<void>;
}
