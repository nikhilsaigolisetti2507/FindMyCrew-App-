package com.findmycrew.app.location

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

data class BatchSyncOutcome(
    val syncedCount: Int,
    val remainingCount: Int,
    val online: Boolean,
    val retryableFailure: Boolean,
    val authRejected: Boolean
)

/**
 * Coordinates immediate live coordinate transmission and transactional SQLite
 * queue draining against the FindMyCrew Spring Boot API.
 */
object OfflineLocationSyncHelper {
    private const val TAG = "FindMyCrewLocationSync"
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 12_000
    private val syncLock = Any()

    @JvmStatic
    fun isNetworkAvailable(context: Context): Boolean {
        val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            ?: return false
        val network = cm.activeNetwork ?: return false
        val capabilities = cm.getNetworkCapabilities(network) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            (capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) ||
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) ||
                capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN))
    }

    /**
     * Collects GPS fix cleanly:
     * - If offline or prior offline queue entries exist, appends to native SQLite queue and arms WorkManager.
     * - If online and queue already has entries, drains chronological queue via POST /locations/sync-batch first,
     *   then sends the live coordinate via PUT /locations/update.
     */
    @JvmStatic
    fun handleCollectedFix(
        context: Context,
        latitude: Double,
        longitude: Double,
        accuracy: Double?,
        altitude: Double?,
        speed: Double?,
        heading: Double?,
        deviceTimestampMs: Long,
        updateSequence: Long
    ) {
        val appCtx = context.applicationContext
        if (!SyncConfigPreferences.isSharingEnabled(appCtx)) {
            return
        }

        val db = OfflineLocationDatabaseHelper.getInstance(appCtx)
        SyncConfigPreferences.recordLastFixAt(appCtx, deviceTimestampMs)

        if (!isNetworkAvailable(appCtx)) {
            db.insertFix(
                latitude = latitude,
                longitude = longitude,
                accuracy = accuracy,
                altitude = altitude,
                speed = speed,
                heading = heading,
                deviceTimestampMs = deviceTimestampMs,
                updateSequence = updateSequence
            )
            OfflineLocationSyncWorker.enqueueNetworkSync(appCtx)
            return
        }

        // Drain any earlier buffered points first so chronological history reaches backend first
        val pendingCount = db.getPendingCount()
        if (pendingCount > 0) {
            db.insertFix(
                latitude = latitude,
                longitude = longitude,
                accuracy = accuracy,
                altitude = altitude,
                speed = speed,
                heading = heading,
                deviceTimestampMs = deviceTimestampMs,
                updateSequence = updateSequence
            )
            val outcome = syncBatchSynchronously(appCtx)
            if (outcome.retryableFailure && outcome.remainingCount > 0) {
                OfflineLocationSyncWorker.enqueueNetworkSync(appCtx)
            }
            return
        }

        // Queue is empty and device is online: transmit directly as a LIVE coordinate
        val sentLive = postSingleLiveUpdate(
            context = appCtx,
            latitude = latitude,
            longitude = longitude,
            accuracy = accuracy,
            altitude = altitude,
            speed = speed,
            heading = heading,
            deviceTimestampMs = deviceTimestampMs,
            updateSequence = updateSequence
        )

        if (!sentLive) {
            db.insertFix(
                latitude = latitude,
                longitude = longitude,
                accuracy = accuracy,
                altitude = altitude,
                speed = speed,
                heading = heading,
                deviceTimestampMs = deviceTimestampMs,
                updateSequence = updateSequence
            )
            OfflineLocationSyncWorker.enqueueNetworkSync(appCtx)
        } else {
            SyncConfigPreferences.recordLastSyncAt(appCtx, System.currentTimeMillis())
        }
    }

    @JvmStatic
    fun syncBatchSynchronously(context: Context): BatchSyncOutcome = synchronized(syncLock) {
        val appCtx = context.applicationContext
        val db = OfflineLocationDatabaseHelper.getInstance(appCtx)
        val remainingInitial = db.getPendingCount()

        if (!SyncConfigPreferences.isSharingEnabled(appCtx)) {
            return BatchSyncOutcome(0, remainingInitial, isNetworkAvailable(appCtx), false, false)
        }

        val apiBaseUrl = SyncConfigPreferences.getApiBaseUrl(appCtx)
        val token = SyncConfigPreferences.getAuthToken(appCtx)
        if (apiBaseUrl.isNullOrBlank() || token.isNullOrBlank()) {
            return BatchSyncOutcome(0, remainingInitial, isNetworkAvailable(appCtx), false, true)
        }

        if (!isNetworkAvailable(appCtx)) {
            OfflineLocationSyncWorker.enqueueNetworkSync(appCtx)
            return BatchSyncOutcome(0, remainingInitial, false, true, false)
        }

        var totalSynced = 0
        while (SyncConfigPreferences.isSharingEnabled(appCtx)) {
            val batch = db.getChronologicalBatch(limit = 100)
            if (batch.isEmpty()) {
                break
            }

            val payload = JSONObject().apply {
                val pointsArray = JSONArray()
                for (fix in batch) {
                    pointsArray.put(JSONObject().apply {
                        put("clientFixId", fix.clientFixId)
                        put("latitude", fix.latitude)
                        put("longitude", fix.longitude)
                        if (fix.accuracy != null) put("accuracy", fix.accuracy) else put("accuracy", JSONObject.NULL)
                        if (fix.altitude != null) put("altitude", fix.altitude) else put("altitude", JSONObject.NULL)
                        if (fix.speed != null) put("speed", fix.speed) else put("speed", JSONObject.NULL)
                        if (fix.heading != null) put("heading", fix.heading) else put("heading", JSONObject.NULL)
                        put("deviceTimestamp", fix.deviceTimestamp)
                        put("updateSequence", fix.updateSequence)
                    })
                }
                put("points", pointsArray)
            }

            var httpResult = executeJsonRequest(
                method = "POST",
                fullUrl = "$apiBaseUrl/locations/sync-batch",
                token = token,
                jsonBody = payload.toString(),
                backgroundService = true
            )

            if (isSessionEvictionResponse(httpResult)) {
                handleNativeSessionEvicted(appCtx, httpResult.body)
                return BatchSyncOutcome(
                    syncedCount = totalSynced,
                    remainingCount = db.getPendingCount(),
                    online = true,
                    retryableFailure = false,
                    authRejected = true
                )
            }

            if (httpResult.statusCode == 401 && tryRefreshAccessTokenSynchronously(appCtx)) {
                val refreshedToken = SyncConfigPreferences.getAuthToken(appCtx) ?: token
                httpResult = executeJsonRequest(
                    method = "POST",
                    fullUrl = "$apiBaseUrl/locations/sync-batch",
                    token = refreshedToken,
                    jsonBody = payload.toString(),
                    backgroundService = true
                )
            }

            when (httpResult.statusCode) {
                200 -> {
                    val removeIds = mutableListOf<String>()
                    val resJson = runCatching { JSONObject(httpResult.body ?: "{}") }.getOrNull()
                    if (resJson != null) {
                        val syncedArr = resJson.optJSONArray("syncedFixIds")
                        if (syncedArr != null) {
                            for (i in 0 until syncedArr.length()) {
                                syncedArr.optString(i)?.takeIf { it.isNotBlank() }?.let { removeIds.add(it) }
                            }
                        }
                        val rejectedArr = resJson.optJSONArray("rejectedFixIds")
                        if (rejectedArr != null) {
                            for (i in 0 until rejectedArr.length()) {
                                rejectedArr.optString(i)?.takeIf { it.isNotBlank() }?.let { removeIds.add(it) }
                            }
                        }
                    }
                    if (removeIds.isEmpty()) {
                        // Server processed the batch cleanly if it responded 200 without id arrays
                        removeIds.addAll(batch.map { it.clientFixId })
                    }
                    db.deleteFixesByIds(removeIds)
                    totalSynced += removeIds.size
                    SyncConfigPreferences.recordLastSyncAt(appCtx, System.currentTimeMillis())
                }
                401, 403 -> {
                    Log.w(TAG, "Offline batch sync rejected by server status=${httpResult.statusCode}")
                    if (isSessionEvictionResponse(httpResult)) {
                        handleNativeSessionEvicted(appCtx, httpResult.body)
                    }
                    return BatchSyncOutcome(
                        syncedCount = totalSynced,
                        remainingCount = db.getPendingCount(),
                        online = true,
                        retryableFailure = false,
                        authRejected = true
                    )
                }
                400 -> {
                    // Drop malformed batch entries if server rejected entire payload structure
                    Log.w(TAG, "Offline batch rejected with 400: ${httpResult.body}")
                    return BatchSyncOutcome(
                        syncedCount = totalSynced,
                        remainingCount = db.getPendingCount(),
                        online = true,
                        retryableFailure = false,
                        authRejected = false
                    )
                }
                else -> {
                    Log.w(TAG, "Transient failure syncing offline batch status=${httpResult.statusCode}")
                    return BatchSyncOutcome(
                        syncedCount = totalSynced,
                        remainingCount = db.getPendingCount(),
                        online = isNetworkAvailable(appCtx),
                        retryableFailure = true,
                        authRejected = false
                    )
                }
            }
        }

        val remaining = db.getPendingCount()
        if (totalSynced > 0) {
            FindMyCrewLocationModule.emitNativeEvent(
                "FindMyCrewNativeQueueSynced",
                mapOf("syncedCount" to totalSynced, "remainingCount" to remaining)
            )
        }
        return BatchSyncOutcome(totalSynced, remaining, true, false, false)
    }

    @JvmStatic
    fun notifyServerSharingStopped(apiBaseUrl: String?, token: String?) {
        if (apiBaseUrl.isNullOrBlank() || token.isNullOrBlank()) return
        executeJsonRequest(
            method = "POST",
            fullUrl = "$apiBaseUrl/locations/share/stop",
            token = token,
            jsonBody = "{}"
        )
    }

    private fun postSingleLiveUpdate(
        context: Context,
        latitude: Double,
        longitude: Double,
        accuracy: Double?,
        altitude: Double?,
        speed: Double?,
        heading: Double?,
        deviceTimestampMs: Long,
        updateSequence: Long
    ): Boolean {
        val apiBaseUrl = SyncConfigPreferences.getApiBaseUrl(context) ?: return false
        val token = SyncConfigPreferences.getAuthToken(context) ?: return false
        if (apiBaseUrl.isBlank() || token.isBlank()) return false

        val payload = JSONObject().apply {
            put("latitude", latitude)
            put("longitude", longitude)
            if (accuracy != null) put("accuracy", accuracy) else put("accuracy", JSONObject.NULL)
            if (altitude != null) put("altitude", altitude) else put("altitude", JSONObject.NULL)
            if (speed != null) put("speed", speed) else put("speed", JSONObject.NULL)
            if (heading != null) put("heading", heading) else put("heading", JSONObject.NULL)
            put("deviceTimestamp", deviceTimestampMs)
            put("updateSequence", updateSequence)
        }

        var result = executeJsonRequest(
            method = "PUT",
            fullUrl = "$apiBaseUrl/locations/update",
            token = token,
            jsonBody = payload.toString(),
            backgroundService = true
        )
        if (isSessionEvictionResponse(result)) {
            handleNativeSessionEvicted(context, result.body)
            return false
        }
        if (result.statusCode == 401 && tryRefreshAccessTokenSynchronously(context)) {
            val refreshedToken = SyncConfigPreferences.getAuthToken(context) ?: return false
            result = executeJsonRequest(
                method = "PUT",
                fullUrl = "$apiBaseUrl/locations/update",
                token = refreshedToken,
                jsonBody = payload.toString(),
                backgroundService = true
            )
            if (isSessionEvictionResponse(result)) {
                handleNativeSessionEvicted(context, result.body)
                return false
            }
        }
        return result.statusCode in 200..299
    }

    private fun isSessionEvictionResponse(result: HttpCallResult): Boolean {
        if (result.statusCode != 401 && result.statusCode != 403) return false
        val body = result.body ?: return false
        return body.contains("SESSION_REPLACED", ignoreCase = true) ||
            body.contains("TOKEN_REVOKED", ignoreCase = true)
    }

    private fun handleNativeSessionEvicted(context: Context, body: String?) {
        val appCtx = context.applicationContext
        val isReplaced = body?.contains("SESSION_REPLACED", ignoreCase = true) == true
        val code = if (isReplaced) "SESSION_REPLACED" else "TOKEN_REVOKED"
        val defaultMsg = if (isReplaced) {
            "Your account was logged in on another device. You have been logged out."
        } else {
            "Your session was signed out or revoked. Please sign in again."
        }
        val parsedMsg = runCatching {
            JSONObject(body ?: "{}").optString("message", "").trim()
        }.getOrNull().orEmpty().ifEmpty { defaultMsg }

        SyncConfigPreferences.clearAuthAndDisable(appCtx)
        OfflineLocationSyncWorker.cancelPendingSync(appCtx)
        LocationTrackingForegroundService.stopService(appCtx)
        FindMyCrewLocationModule.emitNativeEvent(
            "FindMyCrewNativeSessionReplaced",
            mapOf("code" to code, "message" to parsedMsg)
        )
    }

    private fun tryRefreshAccessTokenSynchronously(context: Context): Boolean {
        val apiBaseUrl = SyncConfigPreferences.getApiBaseUrl(context) ?: return false
        val refreshToken = SyncConfigPreferences.getRefreshToken(context) ?: return false
        if (apiBaseUrl.isBlank() || refreshToken.isBlank()) return false

        val body = JSONObject().apply {
            put("refreshToken", refreshToken)
        }.toString()

        val result = executeJsonRequest(
            method = "POST",
            fullUrl = "$apiBaseUrl/auth/refresh",
            token = null,
            jsonBody = body
        )
        if (isSessionEvictionResponse(result)) {
            handleNativeSessionEvicted(context, result.body)
            return false
        }
        if (result.statusCode != 200 || result.body.isNullOrBlank()) {
            return false
        }
        val json = runCatching { JSONObject(result.body) }.getOrNull() ?: return false
        val nextAccess = json.optString("accessToken", "").trim()
        val nextRefresh = json.optString("refreshToken", "").trim()
        if (nextAccess.isEmpty()) return false

        SyncConfigPreferences.updateAuthAndUrl(
            context,
            apiBaseUrl,
            nextAccess,
            nextRefresh.ifEmpty { refreshToken }
        )
        FindMyCrewLocationModule.emitNativeEvent(
            "FindMyCrewNativeTokensRotated",
            mapOf("rotated" to true)
        )
        return true
    }

    private data class HttpCallResult(val statusCode: Int, val body: String?)

    private fun executeJsonRequest(
        method: String,
        fullUrl: String,
        token: String?,
        jsonBody: String?,
        backgroundService: Boolean = false
    ): HttpCallResult {
        var connection: HttpURLConnection? = null
        return try {
            val url = URL(fullUrl)
            connection = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                useCaches = false
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Content-Type", "application/json")
                if (backgroundService) {
                    setRequestProperty("X-FindMyCrew-Tracking-Mode", "background-service")
                }
                if (!token.isNullOrBlank()) {
                    setRequestProperty("Authorization", "Bearer $token")
                }
                if (jsonBody != null) {
                    doOutput = true
                    OutputStreamWriter(outputStream, Charsets.UTF_8).use { writer ->
                        writer.write(jsonBody)
                        writer.flush()
                    }
                }
            }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val bodyText = stream?.let {
                BufferedReader(InputStreamReader(it, Charsets.UTF_8)).use { reader ->
                    reader.readText()
                }
            }
            HttpCallResult(code, bodyText)
        } catch (e: Exception) {
            Log.d(TAG, "HTTP call failed ($method $fullUrl): ${e.message}")
            HttpCallResult(-1, null)
        } finally {
            connection?.disconnect()
        }
    }
}
