import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';
import {
  DeviceLocation,
  LocationBatchSyncResponseDto,
  MemberLocationDto,
  OfflineLocationPointRequestDto,
  OfflineQueuedFix,
} from '../../types/location';
import { locationApiService } from '../api/locationApi';
import { validateDeviceLocation } from './locationTypes';

export const OFFLINE_QUEUE_DB_NAME = 'findmycrew_js_offline_queue.db';
export const OFFLINE_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
export const OFFLINE_MAX_ROWS = 5000;
const WEB_STORAGE_KEY = 'findmycrew_offline_gps_queue_v1';

interface SqliteRow {
  client_fix_id: string;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  altitude: number | null;
  speed: number | null;
  heading: number | null;
  device_timestamp: number;
  update_sequence: number;
  created_at: number;
}

class OfflineLocationQueueService {
  private dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
  private memoryFallback: OfflineQueuedFix[] = [];
  private seqCounter = 0;
  private flushInFlight: Promise<{
    syncedCount: number;
    remainingCount: number;
    latestLocation: MemberLocationDto | null;
    error: string | null;
  }> | null = null;

  private async getDatabase(): Promise<SQLite.SQLiteDatabase | null> {
    if (Platform.OS === 'web') {
      return null;
    }
    if (!this.dbPromise) {
      this.dbPromise = (async () => {
        const db = await SQLite.openDatabaseAsync(OFFLINE_QUEUE_DB_NAME);
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS offline_location_fixes (
            client_fix_id TEXT PRIMARY KEY NOT NULL,
            latitude REAL NOT NULL,
            longitude REAL NOT NULL,
            accuracy REAL,
            altitude REAL,
            speed REAL,
            heading REAL,
            device_timestamp INTEGER NOT NULL,
            update_sequence INTEGER NOT NULL,
            created_at INTEGER NOT NULL
          );
          CREATE INDEX IF NOT EXISTS idx_js_olf_ts
          ON offline_location_fixes (device_timestamp ASC, update_sequence ASC);
        `);
        return db;
      })().catch(() => {
        this.dbPromise = null;
        throw new Error('SQLite unavailable');
      });
    }

    try {
      return await this.dbPromise;
    } catch {
      return null;
    }
  }

  private readFallbackStore(nowMs: number = Date.now()): OfflineQueuedFix[] {
    const cutoff = nowMs - OFFLINE_MAX_AGE_MS;
    let items: OfflineQueuedFix[] = [];
    if (
      Platform.OS === 'web' &&
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis
    ) {
      try {
        const raw = globalThis.localStorage.getItem(WEB_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            items = parsed;
          }
        }
      } catch {
        items = this.memoryFallback;
      }
    } else {
      items = this.memoryFallback;
    }

    const filtered = items
      .filter((item) => item.deviceTimestamp >= cutoff)
      .sort(
        (a, b) =>
          a.deviceTimestamp - b.deviceTimestamp ||
          (a.updateSequence ?? 0) - (b.updateSequence ?? 0)
      );

    if (filtered.length !== items.length) {
      this.writeFallbackStore(filtered);
    }
    return filtered;
  }

  private writeFallbackStore(items: OfflineQueuedFix[]): void {
    const trimmed =
      items.length > OFFLINE_MAX_ROWS
        ? items.slice(items.length - OFFLINE_MAX_ROWS)
        : items;
    this.memoryFallback = trimmed;

    if (
      Platform.OS === 'web' &&
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis
    ) {
      try {
        globalThis.localStorage.setItem(WEB_STORAGE_KEY, JSON.stringify(trimmed));
      } catch {
        // Ignore storage quota exceptions safely
      }
    }
  }

  generateFixId(deviceTimestampMs: number, updateSequence: number): string {
    const rand = Math.random().toString(36).slice(2, 10);
    return `js_${deviceTimestampMs}_${updateSequence}_${rand}`;
  }

  async enqueueFix(
    location: DeviceLocation,
    updateSequence?: number,
    nowMs: number = Date.now()
  ): Promise<OfflineQueuedFix | null> {
    const validation = validateDeviceLocation(location, {
      maxAgeMs: OFFLINE_MAX_AGE_MS,
      allowStale: true,
    });
    if (
      !validation.valid ||
      nowMs - location.timestamp > OFFLINE_MAX_AGE_MS ||
      location.timestamp > nowMs + 120_000
    ) {
      return null;
    }

    const seq = updateSequence ?? ++this.seqCounter;
    const clientFixId = this.generateFixId(location.timestamp, seq);
    const fix: OfflineQueuedFix = {
      clientFixId,
      latitude: location.latitude,
      longitude: location.longitude,
      accuracy: location.accuracy,
      altitude: location.altitude,
      speed: location.speed,
      heading: location.heading,
      deviceTimestamp: location.timestamp,
      updateSequence: seq,
      createdAt: nowMs,
    };

    const db = await this.getDatabase();
    if (!db) {
      const existing = this.readFallbackStore(nowMs);
      existing.push(fix);
      existing.sort(
        (a, b) =>
          a.deviceTimestamp - b.deviceTimestamp ||
          (a.updateSequence ?? 0) - (b.updateSequence ?? 0)
      );
      this.writeFallbackStore(existing);
      return fix;
    }

    const cutoff = nowMs - OFFLINE_MAX_AGE_MS;
    await db.runAsync(
      'DELETE FROM offline_location_fixes WHERE device_timestamp < ?',
      [cutoff]
    );
    await db.runAsync(
      `INSERT OR IGNORE INTO offline_location_fixes (
        client_fix_id, latitude, longitude, accuracy, altitude, speed, heading,
        device_timestamp, update_sequence, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        fix.clientFixId,
        fix.latitude,
        fix.longitude,
        fix.accuracy ?? null,
        fix.altitude ?? null,
        fix.speed ?? null,
        fix.heading ?? null,
        fix.deviceTimestamp,
        fix.updateSequence ?? 0,
        fix.createdAt,
      ]
    );
    await db.runAsync(
      `DELETE FROM offline_location_fixes WHERE client_fix_id IN (
        SELECT client_fix_id FROM offline_location_fixes
        ORDER BY device_timestamp DESC, update_sequence DESC
        LIMIT -1 OFFSET ?
      )`,
      [OFFLINE_MAX_ROWS]
    );
    return fix;
  }

  async getChronologicalBatch(
    limit: number = 100,
    nowMs: number = Date.now()
  ): Promise<OfflineQueuedFix[]> {
    const safeLimit = Math.max(1, Math.min(limit, 500));
    const cutoff = nowMs - OFFLINE_MAX_AGE_MS;
    const db = await this.getDatabase();
    if (!db) {
      return this.readFallbackStore(nowMs).slice(0, safeLimit);
    }

    await db.runAsync(
      'DELETE FROM offline_location_fixes WHERE device_timestamp < ?',
      [cutoff]
    );
    const rows = await db.getAllAsync<SqliteRow>(
      `SELECT client_fix_id, latitude, longitude, accuracy, altitude, speed, heading,
              device_timestamp, update_sequence, created_at
       FROM offline_location_fixes
       ORDER BY device_timestamp ASC, update_sequence ASC
       LIMIT ?`,
      [safeLimit]
    );
    return rows.map((row) => ({
      clientFixId: row.client_fix_id,
      latitude: row.latitude,
      longitude: row.longitude,
      accuracy: row.accuracy,
      altitude: row.altitude,
      speed: row.speed,
      heading: row.heading,
      deviceTimestamp: row.device_timestamp,
      updateSequence: row.update_sequence,
      createdAt: row.created_at,
    }));
  }

  async removeFixes(fixIds: string[]): Promise<void> {
    if (fixIds.length === 0) return;
    const db = await this.getDatabase();
    if (!db) {
      const idSet = new Set(fixIds);
      const remaining = this.readFallbackStore().filter(
        (item) => !idSet.has(item.clientFixId)
      );
      this.writeFallbackStore(remaining);
      return;
    }

    for (let i = 0; i < fixIds.length; i += 200) {
      const chunk = fixIds.slice(i, i + 200);
      const placeholders = chunk.map(() => '?').join(',');
      await db.runAsync(
        `DELETE FROM offline_location_fixes WHERE client_fix_id IN (${placeholders})`,
        chunk
      );
    }
  }

  async getPendingCount(nowMs: number = Date.now()): Promise<number> {
    const cutoff = nowMs - OFFLINE_MAX_AGE_MS;
    const db = await this.getDatabase();
    if (!db) {
      return this.readFallbackStore(nowMs).length;
    }

    await db.runAsync(
      'DELETE FROM offline_location_fixes WHERE device_timestamp < ?',
      [cutoff]
    );
    const row = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM offline_location_fixes'
    );
    return row?.count ?? 0;
  }

  async clearAll(): Promise<void> {
    this.memoryFallback = [];
    if (
      Platform.OS === 'web' &&
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis
    ) {
      try {
        globalThis.localStorage.removeItem(WEB_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
    const db = await this.getDatabase();
    if (db) {
      await db.runAsync('DELETE FROM offline_location_fixes');
    }
  }

  async flushPendingFixes(): Promise<{
    syncedCount: number;
    remainingCount: number;
    latestLocation: MemberLocationDto | null;
    error: string | null;
  }> {
    if (this.flushInFlight) {
      return this.flushInFlight;
    }

    const runner = (async () => {
      let totalSynced = 0;
      let latestLocation: MemberLocationDto | null = null;
      let errorMsg: string | null = null;

      try {
        while (true) {
          const batch = await this.getChronologicalBatch(100);
          if (batch.length === 0) {
            break;
          }

          const points: OfflineLocationPointRequestDto[] = batch.map((fix) => ({
            clientFixId: fix.clientFixId,
            latitude: fix.latitude,
            longitude: fix.longitude,
            accuracy: fix.accuracy ?? null,
            altitude: fix.altitude ?? null,
            speed: fix.speed ?? null,
            heading: fix.heading ?? null,
            deviceTimestamp: fix.deviceTimestamp,
            updateSequence: fix.updateSequence,
          }));

          const response: LocationBatchSyncResponseDto =
            await locationApiService.syncOfflineBatch({ points });

          if (response.latestLocation) {
            latestLocation = response.latestLocation;
          }

          const acknowledgedIds = [
            ...(response.syncedFixIds ?? []),
            ...(response.rejectedFixIds ?? []),
          ];
          const toDelete =
            acknowledgedIds.length > 0
              ? acknowledgedIds
              : batch.map((b) => b.clientFixId);

          await this.removeFixes(toDelete);
          totalSynced += response.acceptedCount + response.duplicateCount;
        }
      } catch (err) {
        errorMsg =
          err instanceof Error
            ? err.message
            : 'Unable to sync buffered offline GPS fixes.';
      }

      const remainingCount = await this.getPendingCount();
      return {
        syncedCount: totalSynced,
        remainingCount,
        latestLocation,
        error: errorMsg,
      };
    })();

    this.flushInFlight = runner;
    try {
      return await runner;
    } finally {
      this.flushInFlight = null;
    }
  }
}

export const offlineLocationQueue = new OfflineLocationQueueService();
