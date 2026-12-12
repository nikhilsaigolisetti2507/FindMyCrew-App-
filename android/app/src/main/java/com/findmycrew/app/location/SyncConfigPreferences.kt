package com.findmycrew.app.location

import android.content.Context
import android.content.SharedPreferences

/**
 * Stores runtime synchronization configuration for the native Android foreground
 * service and WorkManager sync worker in private app preferences.
 *
 * Security: The Bearer token is stored only while location sharing is explicitly
 * active and is wiped immediately when the user stops sharing or logs out.
 */
object SyncConfigPreferences {
    private const val PREFS_NAME = "findmycrew_native_location_sync"
    private const val KEY_SHARING_ENABLED = "sharing_enabled"
    private const val KEY_API_BASE_URL = "api_base_url"
    private const val KEY_AUTH_TOKEN = "auth_token"
    private const val KEY_REFRESH_TOKEN = "refresh_token"
    private const val KEY_DISTANCE_METERS = "distance_meters"
    private const val KEY_INTERVAL_MS = "interval_ms"
    private const val KEY_UPDATE_SEQUENCE = "update_sequence"
    private const val KEY_LAST_SYNC_AT = "last_sync_at"
    private const val KEY_LAST_FIX_AT = "last_fix_at"
    private const val KEY_SERVICE_RUNNING = "service_running"

    const val DEFAULT_DISTANCE_METERS = 5.0f
    const val DEFAULT_INTERVAL_MS = 5_000L
    const val MAX_OFFLINE_AGE_MS = 24L * 60L * 60L * 1000L
    const val MAX_FUTURE_SKEW_MS = 120_000L

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    @JvmStatic
    fun configureForActiveSharing(
        context: Context,
        apiBaseUrl: String,
        authToken: String,
        distanceMeters: Float,
        intervalMs: Long
    ) {
        val cleanBase = normalizeBaseUrl(apiBaseUrl)
        val cleanToken = authToken.trim()
        prefs(context).edit()
            .putBoolean(KEY_SHARING_ENABLED, true)
            .putString(KEY_API_BASE_URL, cleanBase)
            .putString(KEY_AUTH_TOKEN, cleanToken)
            .putFloat(KEY_DISTANCE_METERS, distanceMeters.coerceIn(1f, 500f))
            .putLong(KEY_INTERVAL_MS, intervalMs.coerceIn(2_000L, 60_000L))
            .apply()
    }

    @JvmStatic
    @JvmOverloads
    fun updateAuthAndUrl(
        context: Context,
        apiBaseUrl: String,
        authToken: String,
        refreshToken: String? = null
    ) {
        val editor = prefs(context).edit()
            .putString(KEY_API_BASE_URL, normalizeBaseUrl(apiBaseUrl))
            .putString(KEY_AUTH_TOKEN, authToken.trim())
        if (!refreshToken.isNullOrBlank()) {
            editor.putString(KEY_REFRESH_TOKEN, refreshToken.trim())
        }
        editor.apply()
    }

    @JvmStatic
    fun clearAuthAndDisable(context: Context) {
        prefs(context).edit()
            .putBoolean(KEY_SHARING_ENABLED, false)
            .putBoolean(KEY_SERVICE_RUNNING, false)
            .remove(KEY_AUTH_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .apply()
    }

    @JvmStatic
    fun isSharingEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_SHARING_ENABLED, false)

    @JvmStatic
    fun isServiceRunning(context: Context): Boolean =
        prefs(context).getBoolean(KEY_SERVICE_RUNNING, false)

    @JvmStatic
    fun setServiceRunning(context: Context, running: Boolean) {
        prefs(context).edit().putBoolean(KEY_SERVICE_RUNNING, running).apply()
    }

    @JvmStatic
    fun getApiBaseUrl(context: Context): String? =
        prefs(context).getString(KEY_API_BASE_URL, null)

    @JvmStatic
    fun getAuthToken(context: Context): String? =
        prefs(context).getString(KEY_AUTH_TOKEN, null)

    @JvmStatic
    fun getRefreshToken(context: Context): String? =
        prefs(context).getString(KEY_REFRESH_TOKEN, null)

    @JvmStatic
    fun getDistanceMeters(context: Context): Float =
        prefs(context).getFloat(KEY_DISTANCE_METERS, DEFAULT_DISTANCE_METERS)

    @JvmStatic
    fun getIntervalMs(context: Context): Long =
        prefs(context).getLong(KEY_INTERVAL_MS, DEFAULT_INTERVAL_MS)

    @JvmStatic
    @Synchronized
    fun nextUpdateSequence(context: Context): Long {
        val next = prefs(context).getLong(KEY_UPDATE_SEQUENCE, 0L) + 1L
        prefs(context).edit().putLong(KEY_UPDATE_SEQUENCE, next).apply()
        return next
    }

    @JvmStatic
    fun recordLastFixAt(context: Context, timestampMs: Long) {
        prefs(context).edit().putLong(KEY_LAST_FIX_AT, timestampMs).apply()
    }

    @JvmStatic
    fun getLastFixAt(context: Context): Long =
        prefs(context).getLong(KEY_LAST_FIX_AT, 0L)

    @JvmStatic
    fun recordLastSyncAt(context: Context, timestampMs: Long) {
        prefs(context).edit().putLong(KEY_LAST_SYNC_AT, timestampMs).apply()
    }

    @JvmStatic
    fun getLastSyncAt(context: Context): Long =
        prefs(context).getLong(KEY_LAST_SYNC_AT, 0L)

    @JvmStatic
    fun normalizeBaseUrl(rawUrl: String): String {
        val trimmed = rawUrl.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        return if (trimmed.endsWith("/api")) trimmed else "$trimmed/api"
    }

    @JvmStatic
    fun canStartForegroundTracking(
        sharingEnabled: Boolean,
        hasFinePermission: Boolean,
        hasCoarsePermission: Boolean
    ): Boolean = sharingEnabled && (hasFinePermission || hasCoarsePermission)

    @JvmStatic
    fun isFixWithinRetentionWindow(
        deviceTimestampMs: Long,
        nowMs: Long,
        maxAgeMs: Long = MAX_OFFLINE_AGE_MS
    ): Boolean {
        if (deviceTimestampMs <= 0L) return false
        if (deviceTimestampMs > nowMs + MAX_FUTURE_SKEW_MS) return false
        return (nowMs - deviceTimestampMs) <= maxAgeMs
    }
}
