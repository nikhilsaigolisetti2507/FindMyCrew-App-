package com.findmycrew.app.location

import android.Manifest
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.findmycrew.app.MainActivity
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.Granularity
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import java.util.concurrent.Executors

/**
 * Android Foreground Service (foregroundServiceType="location") providing continuous,
 * user-consented background GPS collection via FusedLocationProviderClient independently
 * of the React Native UI lifecycle.
 */
class LocationTrackingForegroundService : Service() {

    private lateinit var fusedClient: FusedLocationProviderClient
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var connectivityCallback: ConnectivityManager.NetworkCallback? = null
    private var locationCallback: LocationCallback? = null
    private var lastSubmittedLocation: Location? = null
    private val stationaryHeartbeatRunnable = object : Runnable {
        override fun run() {
            if (!SyncConfigPreferences.isSharingEnabled(applicationContext)) {
                return
            }
            val elapsedSinceLastFix = System.currentTimeMillis() - SyncConfigPreferences.getLastFixAt(applicationContext)
            if (elapsedSinceLastFix >= HEARTBEAT_CHECK_MS && hasLocationPermission()) {
                try {
                    fusedClient.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, null)
                        .addOnSuccessListener { freshLoc ->
                            if (freshLoc != null) {
                                submitLocationFix(freshLoc)
                            }
                        }
                } catch (se: SecurityException) {
                    Log.w(TAG, "Stationary heartbeat skipped due to revoked location permission")
                }
            }
            mainHandler.postDelayed(this, HEARTBEAT_CHECK_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            handleExplicitStopFromService()
            return START_NOT_STICKY
        }

        if (!hasLocationPermission()) {
            Log.w(TAG, "Cannot start ForegroundService without runtime location permission.")
            OfflineLocationSyncWorker.enqueueNetworkSync(applicationContext)
            stopSelfSafely()
            return START_NOT_STICKY
        }

        // Satisfy Android's startForeground() contract immediately with zero SQLite/network I/O
        // so slow disk locks or connectivity checks can never trigger ForegroundServiceDidNotStartInTimeException.
        promoteToForeground(buildImmediateNotification())

        if (!SyncConfigPreferences.isSharingEnabled(this)) {
            if (intent?.action == ACTION_SYNC_NOW) {
                OfflineLocationSyncWorker.enqueueNetworkSync(applicationContext)
            }
            stopSelfSafely()
            return START_NOT_STICKY
        }

        SyncConfigPreferences.setServiceRunning(this, true)
        startLocationUpdates()
        registerNetworkRecoveryCallback()

        ioExecutor.execute {
            OfflineLocationSyncHelper.syncBatchSynchronously(applicationContext)
            refreshNotificationStatus()
        }

        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (!SyncConfigPreferences.isSharingEnabled(this) || !hasLocationPermission()) {
            return
        }

        // Preserve offline-to-online sync guarantee even if the OS or OEM stops the task
        OfflineLocationSyncWorker.enqueueNetworkSync(applicationContext)

        // On Android 12+ (API 31+), scheduling a background PendingIntent.getForegroundService
        // can fail with ForegroundServiceStartNotAllowedException / DidNotStartInTimeException;
        // START_STICKY + WorkManager handle recovery cleanly without background alarm starts.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            try {
                val restartIntent = Intent(applicationContext, LocationTrackingForegroundService::class.java).apply {
                    action = ACTION_START
                }
                val pendingFlags = PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
                val restartPendingIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    PendingIntent.getForegroundService(applicationContext, REQUEST_CODE_RESTART, restartIntent, pendingFlags)
                } else {
                    PendingIntent.getService(applicationContext, REQUEST_CODE_RESTART, restartIntent, pendingFlags)
                }
                val alarmManager = getSystemService(Context.ALARM_SERVICE) as? AlarmManager
                alarmManager?.set(
                    AlarmManager.ELAPSED_REALTIME,
                    SystemClock.elapsedRealtime() + 1_200L,
                    restartPendingIntent
                )
            } catch (e: Exception) {
                Log.d(TAG, "Recent Apps restart nudge not permitted by OS: ${e.message}")
            }
        }
    }

    override fun onDestroy() {
        unregisterNetworkRecoveryCallback()
        stopLocationUpdates()
        SyncConfigPreferences.setServiceRunning(this, false)
        ioExecutor.shutdown()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun handleExplicitStopFromService() {
        val prevBaseUrl = SyncConfigPreferences.getApiBaseUrl(this)
        val prevToken = SyncConfigPreferences.getAuthToken(this)

        SyncConfigPreferences.clearAuthAndDisable(this)
        OfflineLocationSyncWorker.cancelPendingSync(this)
        stopLocationUpdates()
        unregisterNetworkRecoveryCallback()

        FindMyCrewLocationModule.emitNativeEvent(
            "FindMyCrewNativeSharingStopped",
            mapOf("source" to "notification_action")
        )

        ioExecutor.execute {
            OfflineLocationDatabaseHelper.getInstance(applicationContext).clearAll()
            OfflineLocationSyncHelper.notifyServerSharingStopped(prevBaseUrl, prevToken)
        }

        stopSelfSafely()
    }

    private fun stopSelfSafely() {
        SyncConfigPreferences.setServiceRunning(this, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun promoteToForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        val channel = NotificationChannel(
            CHANNEL_ID,
            "FindMyCrew Live Location",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Persistent status notification while you share live GPS location with your crew."
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(channel)
    }

    private fun refreshNotificationStatus() {
        if (!SyncConfigPreferences.isSharingEnabled(this)) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        nm.notify(NOTIFICATION_ID, buildNotification())
    }

    private fun buildImmediateNotification(): Notification {
        return createNotificationWithText("Sharing live GPS location with authorized crew members")
    }

    private fun buildNotification(): Notification {
        val pendingCount = OfflineLocationDatabaseHelper.getInstance(this).getPendingCount()
        val isOnline = OfflineLocationSyncHelper.isNetworkAvailable(this)
        val contentText = when {
            !isOnline && pendingCount > 0 ->
                "Offline GPS active • $pendingCount location fix(es) buffered for auto-sync"
            !isOnline ->
                "Offline GPS active • Saving fixes locally until connection returns"
            pendingCount > 0 ->
                "Sharing active • Syncing $pendingCount buffered GPS fix(es)..."
            else ->
                "Sharing live GPS location with authorized crew members"
        }
        return createNotificationWithText(contentText)
    }

    private fun createNotificationWithText(contentText: String): Notification {
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openAppPendingIntent = PendingIntent.getActivity(
            this,
            REQUEST_CODE_OPEN,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, LocationTrackingForegroundService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPendingIntent = PendingIntent.getService(
            this,
            REQUEST_CODE_STOP,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setColor(0xFF789579.toInt())
            .setContentTitle("FindMyCrew Live Location Active")
            .setContentText(contentText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(contentText))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(openAppPendingIntent)
            .addAction(
                android.R.drawable.ic_media_pause,
                "Stop Sharing",
                stopPendingIntent
            )
            .build()
    }

    private fun hasLocationPermission(): Boolean = hasLocationPermission(this)

    private fun startLocationUpdates() {
        stopLocationUpdates()
        if (!hasLocationPermission()) return

        val intervalMs = SyncConfigPreferences.getIntervalMs(this)
        val minDistanceMeters = SyncConfigPreferences.getDistanceMeters(this)

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, intervalMs)
            .setGranularity(Granularity.GRANULARITY_FINE)
            .setMinUpdateIntervalMillis(intervalMs.coerceAtLeast(3_000L))
            .setMaxUpdateDelayMillis((intervalMs * 2L).coerceAtLeast(5_000L))
            .setMinUpdateDistanceMeters(minDistanceMeters)
            .setWaitForAccurateLocation(false)
            .build()

        val callback = object : LocationCallback() {
            override fun onLocationResult(result: LocationResult) {
                val location = result.lastLocation ?: return
                submitLocationFix(location)
            }
        }
        locationCallback = callback
        try {
            fusedClient.requestLocationUpdates(request, callback, Looper.getMainLooper())
            mainHandler.removeCallbacks(stationaryHeartbeatRunnable)
            mainHandler.postDelayed(stationaryHeartbeatRunnable, HEARTBEAT_CHECK_MS)
        } catch (se: SecurityException) {
            Log.e(TAG, "Location permission revoked while requesting updates", se)
            stopSelfSafely()
        }
    }

    private fun submitLocationFix(location: Location) {
        if (!SyncConfigPreferences.isSharingEnabled(applicationContext)) {
            stopSelfSafely()
            return
        }
        if (!shouldAcceptLocation(location)) {
            return
        }
        lastSubmittedLocation = location
        val seq = SyncConfigPreferences.nextUpdateSequence(applicationContext)
        ioExecutor.execute {
            OfflineLocationSyncHelper.handleCollectedFix(
                context = applicationContext,
                latitude = location.latitude,
                longitude = location.longitude,
                accuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else null,
                altitude = if (location.hasAltitude()) location.altitude else null,
                speed = if (location.hasSpeed()) location.speed.toDouble() else null,
                heading = if (location.hasBearing()) location.bearing.toDouble() else null,
                deviceTimestampMs = if (location.time > 0L) location.time else System.currentTimeMillis(),
                updateSequence = seq
            )
            refreshNotificationStatus()
        }
    }

    private fun stopLocationUpdates() {
        mainHandler.removeCallbacks(stationaryHeartbeatRunnable)
        locationCallback?.let { callback ->
            fusedClient.removeLocationUpdates(callback)
        }
        locationCallback = null
    }

    private fun shouldAcceptLocation(location: Location): Boolean {
        if (!location.latitude.isFinite() || !location.longitude.isFinite()) return false
        val prev = lastSubmittedLocation ?: return true
        val elapsedMs = (location.time - prev.time).coerceAtLeast(0L)
        val distance = prev.distanceTo(location)
        val minDist = SyncConfigPreferences.getDistanceMeters(this)
        val maxInterval = SyncConfigPreferences.getIntervalMs(this)
        // Reject transient coarse Wi-Fi/cell spikes (>180m) from overwriting a recent high-accuracy GPS fix
        // unless enough time has elapsed for a genuinely new reading.
        if (
            prev.hasAccuracy() &&
            location.hasAccuracy() &&
            prev.accuracy <= 35f &&
            location.accuracy > 180f &&
            location.accuracy > prev.accuracy * 3f &&
            elapsedMs < 35_000L
        ) {
            return false
        }
        return distance >= minDist || elapsedMs >= maxInterval
    }

    private fun registerNetworkRecoveryCallback() {
        unregisterNetworkRecoveryCallback()
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (!SyncConfigPreferences.isSharingEnabled(applicationContext)) return
                ioExecutor.execute {
                    OfflineLocationSyncHelper.syncBatchSynchronously(applicationContext)
                    refreshNotificationStatus()
                }
            }
        }
        connectivityCallback = callback
        try {
            cm.registerDefaultNetworkCallback(callback)
        } catch (e: Exception) {
            Log.w(TAG, "Unable to register default network callback: ${e.message}")
        }
    }

    private fun unregisterNetworkRecoveryCallback() {
        val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
        connectivityCallback?.let { cb ->
            runCatching { cm.unregisterNetworkCallback(cb) }
        }
        connectivityCallback = null
    }

    companion object {
        private const val TAG = "FindMyCrewFgService"
        const val CHANNEL_ID = "findmycrew-live-location"
        const val NOTIFICATION_ID = 7071
        const val ACTION_START = "com.findmycrew.app.location.ACTION_START"
        const val ACTION_STOP = "com.findmycrew.app.location.ACTION_STOP"
        const val ACTION_SYNC_NOW = "com.findmycrew.app.location.ACTION_SYNC_NOW"
        private const val REQUEST_CODE_OPEN = 1001
        private const val REQUEST_CODE_STOP = 1002
        private const val REQUEST_CODE_RESTART = 1003
        private const val HEARTBEAT_CHECK_MS = 25_000L

        @JvmStatic
        fun hasLocationPermission(context: Context): Boolean {
            val appCtx = context.applicationContext
            val fine = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_FINE_LOCATION)
            val coarse = ContextCompat.checkSelfPermission(appCtx, Manifest.permission.ACCESS_COARSE_LOCATION)
            return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
        }

        @JvmStatic
        fun startService(context: Context): Boolean {
            val appCtx = context.applicationContext
            if (!SyncConfigPreferences.isSharingEnabled(appCtx)) {
                Log.w(TAG, "Skipping ForegroundService start because sharing is disabled.")
                return false
            }
            if (!hasLocationPermission(appCtx)) {
                Log.w(TAG, "Skipping ForegroundService start without runtime location permission.")
                return false
            }
            val intent = Intent(appCtx, LocationTrackingForegroundService::class.java).apply {
                action = ACTION_START
            }
            return try {
                ContextCompat.startForegroundService(appCtx, intent)
                true
            } catch (se: SecurityException) {
                Log.w(TAG, "ForegroundService start blocked by OS permission check: ${se.message}")
                false
            } catch (ise: IllegalStateException) {
                Log.w(TAG, "ForegroundService start deferred by OS background restriction: ${ise.message}")
                false
            }
        }

        @JvmStatic
        fun stopService(context: Context) {
            val appCtx = context.applicationContext
            appCtx.stopService(Intent(appCtx, LocationTrackingForegroundService::class.java))
        }
    }
}
