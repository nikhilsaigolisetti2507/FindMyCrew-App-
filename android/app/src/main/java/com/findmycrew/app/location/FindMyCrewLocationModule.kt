package com.findmycrew.app.location

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.lang.ref.WeakReference
import java.util.concurrent.Executors

/**
 * React Native bridge exposing Android native ForegroundService, SQLite offline
 * buffer inspection/flushing, and battery optimization deep links to TypeScript.
 */
class FindMyCrewLocationModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val bgExecutor = Executors.newSingleThreadExecutor()

    init {
        activeReactContext = WeakReference(reactContext)
    }

    override fun getName(): String = "FindMyCrewLocationModule"

    @ReactMethod
    fun startBackgroundTracking(
        apiBaseUrl: String,
        authToken: String,
        distanceMeters: Double,
        intervalMs: Double,
        promise: Promise
    ) {
        try {
            val ctx = reactApplicationContext
            if (apiBaseUrl.isBlank() || authToken.isBlank()) {
                promise.reject("INVALID_SYNC_CONFIG", "API base URL and auth token are required.")
                return
            }
            if (!LocationTrackingForegroundService.hasLocationPermission(ctx)) {
                promise.reject(
                    "LOCATION_PERMISSION_REQUIRED",
                    "Location permission must be granted before starting background tracking."
                )
                return
            }

            SyncConfigPreferences.configureForActiveSharing(
                context = ctx,
                apiBaseUrl = apiBaseUrl,
                authToken = authToken,
                distanceMeters = distanceMeters.toFloat(),
                intervalMs = intervalMs.toLong()
            )
            val serviceStarted = LocationTrackingForegroundService.startService(ctx)
            OfflineLocationSyncWorker.enqueueNetworkSync(ctx)

            val result = Arguments.createMap().apply {
                putBoolean("started", serviceStarted)
                putBoolean("serviceRunning", serviceStarted || SyncConfigPreferences.isServiceRunning(ctx))
                putInt(
                    "pendingQueueCount",
                    OfflineLocationDatabaseHelper.getInstance(ctx).getPendingCount()
                )
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("START_NATIVE_TRACKING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun stopBackgroundTracking(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            SyncConfigPreferences.clearAuthAndDisable(ctx)
            OfflineLocationSyncWorker.cancelPendingSync(ctx)
            LocationTrackingForegroundService.stopService(ctx)

            bgExecutor.execute {
                runCatching {
                    OfflineLocationDatabaseHelper.getInstance(ctx).clearAll()
                }
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("STOP_NATIVE_TRACKING_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun updateAuthConfig(apiBaseUrl: String, authToken: String, promise: Promise) {
        try {
            if (apiBaseUrl.isNotBlank() && authToken.isNotBlank()) {
                SyncConfigPreferences.updateAuthAndUrl(reactApplicationContext, apiBaseUrl, authToken)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("UPDATE_AUTH_CONFIG_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun updateAuthTokens(
        apiBaseUrl: String,
        authToken: String,
        refreshToken: String?,
        promise: Promise
    ) {
        try {
            if (apiBaseUrl.isNotBlank() && authToken.isNotBlank()) {
                SyncConfigPreferences.updateAuthAndUrl(
                    reactApplicationContext,
                    apiBaseUrl,
                    authToken,
                    refreshToken
                )
            }
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("UPDATE_AUTH_TOKENS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getNativeSyncStatus(promise: Promise) {
        bgExecutor.execute {
            try {
                val ctx = reactApplicationContext
                val db = OfflineLocationDatabaseHelper.getInstance(ctx)
                val battery = BatteryOptimizationInspector.inspect(ctx)
                val serviceAlive = BatteryOptimizationInspector.isForegroundLocationServiceAlive(ctx)
                val map = Arguments.createMap().apply {
                    putBoolean("supported", true)
                    putBoolean("sharingEnabled", SyncConfigPreferences.isSharingEnabled(ctx))
                    putBoolean("serviceRunning", serviceAlive)
                    putBoolean("online", OfflineLocationSyncHelper.isNetworkAvailable(ctx))
                    putInt("pendingQueueCount", db.getPendingCount())
                    putDouble("lastFixAt", SyncConfigPreferences.getLastFixAt(ctx).toDouble())
                    putDouble("lastSyncAt", SyncConfigPreferences.getLastSyncAt(ctx).toDouble())
                    putBoolean("batteryOptimizationIgnored", battery.batteryOptimizationIgnored)
                    putBoolean("backgroundRestricted", battery.backgroundRestricted)
                    putBoolean("powerSaveMode", battery.powerSaveMode)
                    putInt("appStandbyBucket", battery.appStandbyBucket)
                    putString("batteryMode", battery.mode.name)
                    putBoolean("oemAggressiveBatteryManagement", battery.oemAggressiveBatteryManagement)
                    putString("manufacturer", battery.manufacturer)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("STATUS_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun flushOfflineQueueNow(promise: Promise) {
        bgExecutor.execute {
            try {
                val ctx = reactApplicationContext
                val outcome = OfflineLocationSyncHelper.syncBatchSynchronously(ctx)
                val map = Arguments.createMap().apply {
                    putInt("syncedCount", outcome.syncedCount)
                    putInt("remainingCount", outcome.remainingCount)
                    putBoolean("online", outcome.online)
                    putBoolean("authRejected", outcome.authRejected)
                }
                promise.resolve(map)
            } catch (e: Exception) {
                promise.reject("FLUSH_QUEUE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun enqueueBufferedFix(
        latitude: Double,
        longitude: Double,
        accuracy: Double,
        altitude: Double,
        speed: Double,
        heading: Double,
        deviceTimestampMs: Double,
        promise: Promise
    ) {
        bgExecutor.execute {
            try {
                val ctx = reactApplicationContext
                val db = OfflineLocationDatabaseHelper.getInstance(ctx)
                val seq = SyncConfigPreferences.nextUpdateSequence(ctx)
                val fixId = db.insertFix(
                    latitude = latitude,
                    longitude = longitude,
                    accuracy = if (accuracy >= 0) accuracy else null,
                    altitude = if (!altitude.isNaN()) altitude else null,
                    speed = if (speed >= 0) speed else null,
                    heading = if (heading >= 0) heading else null,
                    deviceTimestampMs = deviceTimestampMs.toLong(),
                    updateSequence = seq
                )
                if (fixId != null) {
                    OfflineLocationSyncWorker.enqueueNetworkSync(ctx)
                }
                promise.resolve(db.getPendingCount())
            } catch (e: Exception) {
                promise.reject("ENQUEUE_FIX_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun clearOfflineQueue(promise: Promise) {
        bgExecutor.execute {
            try {
                OfflineLocationDatabaseHelper.getInstance(reactApplicationContext).clearAll()
                promise.resolve(true)
            } catch (e: Exception) {
                promise.reject("CLEAR_QUEUE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun openBatteryOptimizationSettings(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            // Open FindMyCrew's own App Details screen directly (1 tap to App battery usage ->
            // Allow background usage / Optimized / Unrestricted across ColorOS, OneUI, MIUI, Pixel).
            val appDetailsIntent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.fromParts("package", ctx.packageName, null)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(appDetailsIntent)
            promise.resolve(true)
        } catch (e: Exception) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    val optIntent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    reactApplicationContext.startActivity(optIntent)
                    promise.resolve(true)
                } else {
                    promise.resolve(false)
                }
            } catch (inner: Exception) {
                promise.resolve(false)
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for NativeEventEmitter compatibility
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for NativeEventEmitter compatibility
    }

    @Suppress("unused")
    private fun isIgnoringBatteryOptimizations(ctx: android.content.Context): Boolean {
        return BatteryOptimizationInspector.inspect(ctx).batteryOptimizationIgnored
    }

    companion object {
        @Volatile
        private var activeReactContext: WeakReference<ReactApplicationContext>? = null

        @JvmStatic
        fun emitNativeEvent(eventName: String, payload: Map<String, Any?>) {
            val ctx = activeReactContext?.get() ?: return
            if (!ctx.hasActiveReactInstance()) return
            val map = Arguments.createMap()
            for ((key, value) in payload) {
                when (value) {
                    is Boolean -> map.putBoolean(key, value)
                    is Int -> map.putInt(key, value)
                    is Long -> map.putDouble(key, value.toDouble())
                    is Double -> map.putDouble(key, value)
                    is String -> map.putString(key, value)
                    null -> map.putNull(key)
                }
            }
            runCatching {
                ctx.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit(eventName, map)
            }
        }
    }
}
