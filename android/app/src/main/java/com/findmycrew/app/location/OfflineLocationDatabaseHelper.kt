package com.findmycrew.app.location

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID

data class BufferedGpsFix(
    val clientFixId: String,
    val latitude: Double,
    val longitude: Double,
    val accuracy: Double?,
    val altitude: Double?,
    val speed: Double?,
    val heading: Double?,
    val deviceTimestamp: Long,
    val updateSequence: Long,
    val createdAt: Long
)

/**
 * Local native SQLite queue storing GPS fixes captured while mobile data / Wi-Fi
 * are unavailable or when transient upload failures occur.
 *
 * Strictly bound to a 24-hour retention window and bounded row cap so old route
 * histories do not accumulate indefinitely.
 */
class OfflineLocationDatabaseHelper private constructor(context: Context) :
    SQLiteOpenHelper(context.applicationContext, DATABASE_NAME, null, DATABASE_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE IF NOT EXISTS $TABLE_FIXES (
                $COL_FIX_ID TEXT PRIMARY KEY,
                $COL_LAT REAL NOT NULL,
                $COL_LNG REAL NOT NULL,
                $COL_ACCURACY REAL,
                $COL_ALTITUDE REAL,
                $COL_SPEED REAL,
                $COL_HEADING REAL,
                $COL_DEVICE_TS INTEGER NOT NULL,
                $COL_UPDATE_SEQ INTEGER NOT NULL,
                $COL_CREATED_AT INTEGER NOT NULL
            )
            """.trimIndent()
        )
        db.execSQL(
            """
            CREATE INDEX IF NOT EXISTS idx_olf_chronological
            ON $TABLE_FIXES ($COL_DEVICE_TS ASC, $COL_UPDATE_SEQ ASC)
            """.trimIndent()
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        db.execSQL("DROP TABLE IF EXISTS $TABLE_FIXES")
        onCreate(db)
    }

    @Synchronized
    fun insertFix(
        latitude: Double,
        longitude: Double,
        accuracy: Double?,
        altitude: Double?,
        speed: Double?,
        heading: Double?,
        deviceTimestampMs: Long,
        updateSequence: Long,
        clientFixId: String = "and_${deviceTimestampMs}_${updateSequence}_${UUID.randomUUID().toString().take(8)}",
        nowMs: Long = System.currentTimeMillis()
    ): String? {
        if (!isValidCoordinates(latitude, longitude, deviceTimestampMs, nowMs)) {
            return null
        }

        val db = writableDatabase
        db.beginTransaction()
        try {
            pruneExpiredInternal(db, nowMs)

            val values = ContentValues().apply {
                put(COL_FIX_ID, clientFixId)
                put(COL_LAT, latitude)
                put(COL_LNG, longitude)
                if (accuracy != null && accuracy.isFinite() && accuracy >= 0.0) {
                    put(COL_ACCURACY, accuracy)
                } else {
                    putNull(COL_ACCURACY)
                }
                if (altitude != null && altitude.isFinite()) {
                    put(COL_ALTITUDE, altitude)
                } else {
                    putNull(COL_ALTITUDE)
                }
                if (speed != null && speed.isFinite() && speed >= 0.0) {
                    put(COL_SPEED, speed)
                } else {
                    putNull(COL_SPEED)
                }
                if (heading != null && heading.isFinite()) {
                    put(COL_HEADING, heading)
                } else {
                    putNull(COL_HEADING)
                }
                put(COL_DEVICE_TS, deviceTimestampMs)
                put(COL_UPDATE_SEQ, updateSequence)
                put(COL_CREATED_AT, nowMs)
            }

            val insertedRowId = db.insertWithOnConflict(
                TABLE_FIXES,
                null,
                values,
                SQLiteDatabase.CONFLICT_IGNORE
            )
            enforceMaxQueueSizeInternal(db, MAX_QUEUE_ROWS)
            db.setTransactionSuccessful()
            return if (insertedRowId >= 0L) clientFixId else clientFixId
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun getChronologicalBatch(
        limit: Int = 100,
        nowMs: Long = System.currentTimeMillis()
    ): List<BufferedGpsFix> {
        val db = writableDatabase
        db.beginTransaction()
        return try {
            pruneExpiredInternal(db, nowMs)
            val result = mutableListOf<BufferedGpsFix>()
            db.query(
                TABLE_FIXES,
                null,
                null,
                null,
                null,
                null,
                "$COL_DEVICE_TS ASC, $COL_UPDATE_SEQ ASC",
                limit.coerceIn(1, 500).toString()
            ).use { cursor ->
                val idxId = cursor.getColumnIndexOrThrow(COL_FIX_ID)
                val idxLat = cursor.getColumnIndexOrThrow(COL_LAT)
                val idxLng = cursor.getColumnIndexOrThrow(COL_LNG)
                val idxAcc = cursor.getColumnIndexOrThrow(COL_ACCURACY)
                val idxAlt = cursor.getColumnIndexOrThrow(COL_ALTITUDE)
                val idxSpd = cursor.getColumnIndexOrThrow(COL_SPEED)
                val idxHdg = cursor.getColumnIndexOrThrow(COL_HEADING)
                val idxTs = cursor.getColumnIndexOrThrow(COL_DEVICE_TS)
                val idxSeq = cursor.getColumnIndexOrThrow(COL_UPDATE_SEQ)
                val idxCreated = cursor.getColumnIndexOrThrow(COL_CREATED_AT)

                while (cursor.moveToNext()) {
                    result.add(
                        BufferedGpsFix(
                            clientFixId = cursor.getString(idxId),
                            latitude = cursor.getDouble(idxLat),
                            longitude = cursor.getDouble(idxLng),
                            accuracy = if (cursor.isNull(idxAcc)) null else cursor.getDouble(idxAcc),
                            altitude = if (cursor.isNull(idxAlt)) null else cursor.getDouble(idxAlt),
                            speed = if (cursor.isNull(idxSpd)) null else cursor.getDouble(idxSpd),
                            heading = if (cursor.isNull(idxHdg)) null else cursor.getDouble(idxHdg),
                            deviceTimestamp = cursor.getLong(idxTs),
                            updateSequence = cursor.getLong(idxSeq),
                            createdAt = cursor.getLong(idxCreated)
                        )
                    )
                }
            }
            db.setTransactionSuccessful()
            result
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun deleteFixesByIds(fixIds: Collection<String>) {
        if (fixIds.isEmpty()) return
        val db = writableDatabase
        db.beginTransaction()
        try {
            for (chunk in fixIds.chunked(200)) {
                val placeholders = chunk.joinToString(",") { "?" }
                db.delete(
                    TABLE_FIXES,
                    "$COL_FIX_ID IN ($placeholders)",
                    chunk.toTypedArray()
                )
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    @Synchronized
    fun getPendingCount(nowMs: Long = System.currentTimeMillis()): Int {
        val db = writableDatabase
        pruneExpiredInternal(db, nowMs)
        db.rawQuery("SELECT COUNT(*) FROM $TABLE_FIXES", null).use { cursor ->
            return if (cursor.moveToFirst()) cursor.getInt(0) else 0
        }
    }

    @Synchronized
    fun clearAll() {
        writableDatabase.delete(TABLE_FIXES, null, null)
    }

    private fun pruneExpiredInternal(db: SQLiteDatabase, nowMs: Long) {
        val cutoff = nowMs - SyncConfigPreferences.MAX_OFFLINE_AGE_MS
        db.delete(TABLE_FIXES, "$COL_DEVICE_TS < ?", arrayOf(cutoff.toString()))
    }

    private fun enforceMaxQueueSizeInternal(db: SQLiteDatabase, maxRows: Int) {
        db.execSQL(
            """
            DELETE FROM $TABLE_FIXES
            WHERE $COL_FIX_ID IN (
                SELECT $COL_FIX_ID FROM $TABLE_FIXES
                ORDER BY $COL_DEVICE_TS DESC, $COL_UPDATE_SEQ DESC
                LIMIT -1 OFFSET $maxRows
            )
            """.trimIndent()
        )
    }

    companion object {
        private const val DATABASE_NAME = "findmycrew_offline_locations.db"
        private const val DATABASE_VERSION = 1
        private const val TABLE_FIXES = "offline_location_fixes"
        private const val MAX_QUEUE_ROWS = 5000

        private const val COL_FIX_ID = "client_fix_id"
        private const val COL_LAT = "latitude"
        private const val COL_LNG = "longitude"
        private const val COL_ACCURACY = "accuracy"
        private const val COL_ALTITUDE = "altitude"
        private const val COL_SPEED = "speed"
        private const val COL_HEADING = "heading"
        private const val COL_DEVICE_TS = "device_timestamp"
        private const val COL_UPDATE_SEQ = "update_sequence"
        private const val COL_CREATED_AT = "created_at"

        @Volatile
        private var instance: OfflineLocationDatabaseHelper? = null

        @JvmStatic
        fun getInstance(context: Context): OfflineLocationDatabaseHelper =
            instance ?: synchronized(this) {
                instance ?: OfflineLocationDatabaseHelper(context).also { instance = it }
            }

        @JvmStatic
        fun isValidCoordinates(
            latitude: Double,
            longitude: Double,
            deviceTimestampMs: Long,
            nowMs: Long = System.currentTimeMillis()
        ): Boolean {
            if (!latitude.isFinite() || latitude < -90.0 || latitude > 90.0) return false
            if (!longitude.isFinite() || longitude < -180.0 || longitude > 180.0) return false
            return SyncConfigPreferences.isFixWithinRetentionWindow(deviceTimestampMs, nowMs)
        }
    }
}
