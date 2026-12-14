import {
  Location,
  LocationBatchSyncRequestDto,
  LocationBatchSyncResponseDto,
  LocationShareStartRequestDto,
  LocationUpdateRequestDto,
  MemberLocationDto,
  PresenceStatus,
  RoomLocationSnapshotDto,
  SharingStatusDto,
} from '../../types';
import { apiRequest } from './httpClient';

export function mapStatusToPresence(
  status: MemberLocationDto['status'],
  sharingEnabled: boolean
): PresenceStatus {
  if (!sharingEnabled || status === 'SHARING_DISABLED') {
    return 'SHARING_DISABLED';
  }
  if (status === 'OFFLINE') {
    return 'OFFLINE';
  }
  return 'ONLINE';
}

export function memberLocationDtoToMapLocation(
  dto: MemberLocationDto
): Location | null {
  if (
    !dto.sharingEnabled ||
    typeof dto.latitude !== 'number' ||
    typeof dto.longitude !== 'number'
  ) {
    return null;
  }

  const updatedAt =
    dto.deviceTimestamp ?? dto.serverReceivedAt ?? new Date().toISOString();

  const statusLabel =
    dto.status === 'LIVE'
      ? 'Live GPS'
      : dto.status === 'BUFFERED'
      ? 'Buffered (Offline Synced)'
      : dto.status === 'STALE'
      ? 'Stale GPS'
      : dto.status === 'OFFLINE'
      ? 'Offline (Last Fix)'
      : 'Location Shared';

  return {
    id: `live-${dto.userId}`,
    userId: dto.userId,
    latitude: dto.latitude,
    longitude: dto.longitude,
    accuracyMeters: dto.accuracy,
    altitudeMeters: dto.altitude,
    speedMps: dto.speed,
    headingDegrees: dto.heading,
    placeLabel: dto.placeLabel || statusLabel,
    updatedAt,
    isSample: false,
    locationStatus: dto.status,
    quality: dto.quality,
    isStale: dto.status === 'STALE' || dto.status === 'OFFLINE',
    buffered: Boolean(dto.buffered || dto.status === 'BUFFERED'),
    online: dto.online,
    updateSequence: dto.updateSequence,
    batteryLevel: dto.batteryLevel ?? null,
  };
}

export const locationApiService = {
  async startSharing(
    initialFix?: LocationShareStartRequestDto
  ): Promise<SharingStatusDto> {
    return apiRequest<SharingStatusDto>('/locations/share/start', {
      method: 'POST',
      authenticated: true,
      body: initialFix ?? {},
    });
  },

  async stopSharing(): Promise<SharingStatusDto> {
    return apiRequest<SharingStatusDto>('/locations/share/stop', {
      method: 'POST',
      authenticated: true,
      body: {},
    });
  },

  async getSharingStatus(): Promise<SharingStatusDto> {
    return apiRequest<SharingStatusDto>('/locations/share/status', {
      method: 'GET',
      authenticated: true,
    });
  },

  async updateLocation(
    payload: LocationUpdateRequestDto
  ): Promise<MemberLocationDto> {
    return apiRequest<MemberLocationDto>('/locations/update', {
      method: 'PUT',
      authenticated: true,
      body: payload,
    });
  },

  async syncOfflineBatch(
    payload: LocationBatchSyncRequestDto
  ): Promise<LocationBatchSyncResponseDto> {
    return apiRequest<LocationBatchSyncResponseDto>('/locations/sync-batch', {
      method: 'POST',
      authenticated: true,
      body: payload,
    });
  },

  async getRoomLocationsSnapshot(
    roomId: string
  ): Promise<RoomLocationSnapshotDto> {
    return apiRequest<RoomLocationSnapshotDto>(
      `/rooms/${encodeURIComponent(roomId)}/locations/latest`,
      {
        method: 'GET',
        authenticated: true,
      }
    );
  },
};
