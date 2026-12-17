package com.findmycrew.app.location

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SyncConfigPreferencesTest {

    @Test
    fun normalizeBaseUrlAppendsApiSuffixCleanly() {
        assertEquals(
            "http://10.0.2.2:8080/api",
            SyncConfigPreferences.normalizeBaseUrl("http://10.0.2.2:8080")
        )
        assertEquals(
            "https://example.devtunnels.ms/api",
            SyncConfigPreferences.normalizeBaseUrl("https://example.devtunnels.ms/api/")
        )
        assertEquals("", SyncConfigPreferences.normalizeBaseUrl("   "))
    }

    @Test
    fun retentionWindowEnforcesTwentyFourHoursAndRejectsExtremeFutureSkew() {
        val now = 1_750_000_000_000L
        val twentyThreeHoursAgo = now - (23L * 3600L * 1000L)
        val twentyFiveHoursAgo = now - (25L * 3600L * 1000L)
        val farFuture = now + 300_000L

        assertTrue(SyncConfigPreferences.isFixWithinRetentionWindow(twentyThreeHoursAgo, now))
        assertTrue(SyncConfigPreferences.isFixWithinRetentionWindow(now, now))
        assertFalse(SyncConfigPreferences.isFixWithinRetentionWindow(twentyFiveHoursAgo, now))
        assertFalse(SyncConfigPreferences.isFixWithinRetentionWindow(farFuture, now))
        assertFalse(SyncConfigPreferences.isFixWithinRetentionWindow(0L, now))
    }

    @Test
    fun coordinateValidationRejectsOutOfRangeLatLngAndNaN() {
        val now = 1_750_000_000_000L
        assertTrue(OfflineLocationDatabaseHelper.isValidCoordinates(28.6139, 77.2090, now, now))
        assertFalse(OfflineLocationDatabaseHelper.isValidCoordinates(95.0, 77.2090, now, now))
        assertFalse(OfflineLocationDatabaseHelper.isValidCoordinates(28.6, 185.0, now, now))
        assertFalse(OfflineLocationDatabaseHelper.isValidCoordinates(Double.NaN, 77.0, now, now))
    }

    @Test
    fun foregroundTrackingGuardRequiresBothSharingAndRuntimeLocationPermission() {
        assertFalse(SyncConfigPreferences.canStartForegroundTracking(false, true, true))
        assertFalse(SyncConfigPreferences.canStartForegroundTracking(true, false, false))
        assertTrue(SyncConfigPreferences.canStartForegroundTracking(true, true, false))
        assertTrue(SyncConfigPreferences.canStartForegroundTracking(true, false, true))
    }

    @Test
    fun batteryClassificationTreatsAllowBackgroundOptimizedAsPermittedNotRestricted() {
        // Android Settings -> Allow background usage = ON ("Optimized") has
        // isIgnoringBatteryOptimizations=false and isBackgroundRestricted=false
        assertEquals(
            BackgroundBatteryMode.OPTIMIZED_ALLOWED,
            BatteryOptimizationInspector.classifyBackgroundBatteryMode(
                batteryOptimizationIgnored = false,
                backgroundRestricted = false,
                powerSaveMode = false,
                appStandbyBucket = 20, // STANDBY_BUCKET_WORKING_SET
            )
        )

        // Unrestricted battery exemption
        assertEquals(
            BackgroundBatteryMode.UNRESTRICTED,
            BatteryOptimizationInspector.classifyBackgroundBatteryMode(
                batteryOptimizationIgnored = true,
                backgroundRestricted = false,
                powerSaveMode = false,
                appStandbyBucket = 10,
            )
        )

        // Battery saver ON in Optimized mode -> non-blocking advisory mode
        assertEquals(
            BackgroundBatteryMode.POWER_SAVE,
            BatteryOptimizationInspector.classifyBackgroundBatteryMode(
                batteryOptimizationIgnored = false,
                backgroundRestricted = false,
                powerSaveMode = true,
                appStandbyBucket = 20,
            )
        )

        // Allow background usage = OFF -> hard RESTRICTED mode
        assertEquals(
            BackgroundBatteryMode.RESTRICTED,
            BatteryOptimizationInspector.classifyBackgroundBatteryMode(
                batteryOptimizationIgnored = false,
                backgroundRestricted = true,
                powerSaveMode = false,
                appStandbyBucket = 20,
            )
        )

        // OS Restricted standby bucket (>= 45) -> hard RESTRICTED mode
        assertEquals(
            BackgroundBatteryMode.RESTRICTED,
            BatteryOptimizationInspector.classifyBackgroundBatteryMode(
                batteryOptimizationIgnored = false,
                backgroundRestricted = false,
                powerSaveMode = false,
                appStandbyBucket = BatteryOptimizationInspector.STANDBY_BUCKET_RESTRICTED,
            )
        )
    }

    @Test
    fun detectsKnownOemBatteryManagementManufacturers() {
        assertTrue(BatteryOptimizationInspector.isKnownAggressiveOem("OnePlus", "OnePlus"))
        assertTrue(BatteryOptimizationInspector.isKnownAggressiveOem("OPPO", "realme"))
        assertTrue(BatteryOptimizationInspector.isKnownAggressiveOem("Xiaomi", "Redmi"))
        assertFalse(BatteryOptimizationInspector.isKnownAggressiveOem("Google", "google"))
    }
}
