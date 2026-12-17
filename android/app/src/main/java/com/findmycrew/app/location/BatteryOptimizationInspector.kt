package com.findmycrew.app.location

import android.app.ActivityManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.os.Build
import android.os.PowerManager
import java.util.Locale

enum class BackgroundBatteryMode {
    UNRESTRICTED,
    OPTIMIZED_ALLOWED,
    POWER_SAVE,
    RESTRICTED,
}

data class BatteryDiagnosticsSnapshot(
    val batteryOptimizationIgnored: Boolean,
    val backgroundRestricted: Boolean,
    val powerSaveMode: Boolean,
    val appStandbyBucket: Int,
    val oemAggressiveBatteryManagement: Boolean,
    val manufacturer: String,
    val brand: String,
    val model: String,
    val mode: BackgroundBatteryMode,
)

/**
 * Inspects real Android OS battery, standby-bucket, and foreground-service state.
 * Distinguishes Android's "Allow background usage = ON (Optimized)" from
 * "Allow background usage = OFF (ActivityManager.isBackgroundRestricted == true)".
 */
object BatteryOptimizationInspector {

    const val STANDBY_BUCKET_RESTRICTED = 45

    private val KNOWN_OEM_AGGRESSIVE_MANUFACTURERS = setOf(
        "oneplus",
        "oppo",
        "realme",
        "xiaomi",
        "redmi",
        "poco",
        "vivo",
        "iqoo",
        "huawei",
        "honor",
        "samsung",
        "meizu",
        "asus",
        "tecno",
        "infinix",
    )

    @JvmStatic
    fun classifyBackgroundBatteryMode(
        batteryOptimizationIgnored: Boolean,
        backgroundRestricted: Boolean,
        powerSaveMode: Boolean,
        appStandbyBucket: Int,
    ): BackgroundBatteryMode {
        if (backgroundRestricted || appStandbyBucket >= STANDBY_BUCKET_RESTRICTED) {
            return BackgroundBatteryMode.RESTRICTED
        }
        if (batteryOptimizationIgnored) {
            return BackgroundBatteryMode.UNRESTRICTED
        }
        if (powerSaveMode) {
            return BackgroundBatteryMode.POWER_SAVE
        }
        return BackgroundBatteryMode.OPTIMIZED_ALLOWED
    }

    @JvmStatic
    fun isKnownAggressiveOem(manufacturer: String?, brand: String?): Boolean {
        val m = manufacturer?.trim()?.lowercase(Locale.ROOT) ?: ""
        val b = brand?.trim()?.lowercase(Locale.ROOT) ?: ""
        return KNOWN_OEM_AGGRESSIVE_MANUFACTURERS.any { oem ->
            m.contains(oem) || b.contains(oem)
        }
    }

    @JvmStatic
    fun inspect(context: Context): BatteryDiagnosticsSnapshot {
        val appCtx = context.applicationContext
        val pm = appCtx.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val am = appCtx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager

        val batteryOptimizationIgnored = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && pm != null) {
            runCatching { pm.isIgnoringBatteryOptimizations(appCtx.packageName) }.getOrDefault(false)
        } else {
            true
        }

        val backgroundRestricted = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && am != null) {
            runCatching { am.isBackgroundRestricted }.getOrDefault(false)
        } else {
            false
        }

        val powerSaveMode = if (pm != null) {
            runCatching { pm.isPowerSaveMode }.getOrDefault(false)
        } else {
            false
        }

        val appStandbyBucket = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            val usm = appCtx.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
            runCatching { usm?.appStandbyBucket ?: -1 }.getOrDefault(-1)
        } else {
            -1
        }

        val manufacturer = Build.MANUFACTURER ?: ""
        val brand = Build.BRAND ?: ""
        val model = Build.MODEL ?: ""

        val mode = classifyBackgroundBatteryMode(
            batteryOptimizationIgnored = batteryOptimizationIgnored,
            backgroundRestricted = backgroundRestricted,
            powerSaveMode = powerSaveMode,
            appStandbyBucket = appStandbyBucket,
        )

        return BatteryDiagnosticsSnapshot(
            batteryOptimizationIgnored = batteryOptimizationIgnored,
            backgroundRestricted = backgroundRestricted,
            powerSaveMode = powerSaveMode,
            appStandbyBucket = appStandbyBucket,
            oemAggressiveBatteryManagement = isKnownAggressiveOem(manufacturer, brand),
            manufacturer = manufacturer,
            brand = brand,
            model = model,
            mode = mode,
        )
    }

    @JvmStatic
    fun isForegroundLocationServiceAlive(context: Context): Boolean {
        val appCtx = context.applicationContext
        val am = appCtx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
        val expectedClass = LocationTrackingForegroundService::class.java.name
        val aliveFromSystem = runCatching {
            @Suppress("DEPRECATION")
            am?.getRunningServices(100)?.any { info ->
                info.service.className == expectedClass && info.foreground
            }
        }.getOrNull()

        if (aliveFromSystem == true) {
            if (!SyncConfigPreferences.isServiceRunning(appCtx)) {
                SyncConfigPreferences.setServiceRunning(appCtx, true)
            }
            return true
        }
        if (aliveFromSystem == false && SyncConfigPreferences.isServiceRunning(appCtx)) {
            SyncConfigPreferences.setServiceRunning(appCtx, false)
        }
        return aliveFromSystem ?: SyncConfigPreferences.isServiceRunning(appCtx)
    }
}
