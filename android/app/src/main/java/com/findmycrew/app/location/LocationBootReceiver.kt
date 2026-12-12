package com.findmycrew.app.location

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.content.ContextCompat

/**
 * Restores background location sharing and pending offline sync work only if the user
 * had explicitly left live location sharing enabled before device reboot or app update
 * AND background/foreground location permission remains granted.
 */
class LocationBootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }

        if (!SyncConfigPreferences.isSharingEnabled(context)) {
            return
        }

        val hasFine = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val hasBackground = if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.Q) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }

        if (!hasFine || !hasBackground) {
            Log.w(TAG, "Skipping background restart after boot/update because location permissions are absent.")
            return
        }

        OfflineLocationSyncWorker.enqueueNetworkSync(context)
        try {
            LocationTrackingForegroundService.startService(context)
        } catch (e: Exception) {
            Log.w(TAG, "OS blocked automatic ForegroundService start on boot/update: ${e.message}")
        }
    }

    companion object {
        private const val TAG = "FindMyCrewBootReceiver"
    }
}
