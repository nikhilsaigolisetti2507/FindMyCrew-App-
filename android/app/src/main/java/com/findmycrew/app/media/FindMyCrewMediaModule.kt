package com.findmycrew.app.media

import android.content.ContentValues
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Native Android media helper that downloads or exports chat photos directly
 * into Pictures/FindMyCrew via MediaStore (API 29+) or public Pictures storage (API <= 28),
 * emitting real byte-level download progress events to React Native.
 */
class FindMyCrewMediaModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val ioExecutor = Executors.newSingleThreadExecutor()

    override fun getName(): String = "FindMyCrewMediaModule"

    @ReactMethod
    fun saveImageToPictures(
        imageUrl: String,
        requestedFileName: String,
        authToken: String?,
        promise: Promise
    ) {
        val trimmedUrl = imageUrl.trim()
        if (trimmedUrl.isEmpty()) {
            promise.reject("INVALID_IMAGE_URL", "Image URL is required.")
            return
        }

        ioExecutor.execute {
            try {
                emitProgress(trimmedUrl, 2)
                val payload = readImageBytes(trimmedUrl, authToken)
                emitProgress(trimmedUrl, 85)

                val mimeType = normalizeMimeType(payload.mimeType, payload.bytes, trimmedUrl)
                val finalFileName = ensureExtension(sanitizeFileName(requestedFileName), mimeType)

                val saved = writeToPicturesFindMyCrew(finalFileName, mimeType, payload.bytes)
                emitProgress(trimmedUrl, 100)

                val result = Arguments.createMap().apply {
                    putString("uri", saved.contentUri)
                    putString("fileName", finalFileName)
                    putString("album", "Pictures/FindMyCrew")
                    putInt("sizeBytes", payload.bytes.size)
                }
                promise.resolve(result)
            } catch (sec: SecurityException) {
                promise.reject(
                    "SAVE_PERMISSION_DENIED",
                    "Storage or photo media permission is required to save images.",
                    sec
                )
            } catch (e: Exception) {
                promise.reject(
                    "DOWNLOAD_FAILED",
                    e.message ?: "Unable to download and save this image.",
                    e
                )
            }
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for React Native NativeEventEmitter compatibility
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for React Native NativeEventEmitter compatibility
    }

    private data class FetchedImagePayload(
        val bytes: ByteArray,
        val mimeType: String?
    )

    private fun readImageBytes(sourceUrl: String, authToken: String?): FetchedImagePayload {
        if (sourceUrl.startsWith("data:", ignoreCase = true)) {
            val commaIdx = sourceUrl.indexOf(',')
            if (commaIdx <= 5) {
                throw IllegalArgumentException("Invalid data URI image.")
            }
            val header = sourceUrl.substring(5, commaIdx)
            val mime = header.substringBefore(';').takeIf { it.startsWith("image/") }
            val encoded = sourceUrl.substring(commaIdx + 1)
            val decoded = Base64.decode(encoded, Base64.DEFAULT)
            if (decoded.isEmpty()) {
                throw IllegalArgumentException("Image payload is empty.")
            }
            emitProgress(sourceUrl, 80)
            return FetchedImagePayload(decoded, mime)
        }

        if (sourceUrl.startsWith("content://", ignoreCase = true)) {
            val parsed = Uri.parse(sourceUrl)
            val resolver = reactApplicationContext.contentResolver
            val mime = resolver.getType(parsed)
            val bytes = resolver.openInputStream(parsed)?.use { it.readBytes() }
                ?: throw IllegalStateException("Unable to read local content URI.")
            emitProgress(sourceUrl, 80)
            return FetchedImagePayload(bytes, mime)
        }

        if (sourceUrl.startsWith("file://", ignoreCase = true) || sourceUrl.startsWith("/")) {
            val path = Uri.parse(sourceUrl).path ?: sourceUrl
            val bytes = FileInputStream(File(path)).use { it.readBytes() }
            emitProgress(sourceUrl, 80)
            return FetchedImagePayload(bytes, null)
        }

        val url = URL(sourceUrl)
        val conn = (url.openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = true
            connectTimeout = 15_000
            readTimeout = 30_000
            if (!authToken.isNullOrBlank()) {
                setRequestProperty("Authorization", "Bearer ${authToken.trim()}")
            }
        }

        return try {
            val status = conn.responseCode
            if (status !in 200..299) {
                throw IllegalStateException("Image server returned HTTP $status.")
            }
            val contentType = conn.contentType?.substringBefore(';')?.trim()
            val totalBytes = conn.contentLengthLong
            val buffer = ByteArray(16 * 1024)
            val out = ByteArrayOutputStream()

            val stream: InputStream = conn.inputStream
            stream.use { input ->
                var downloaded = 0L
                var lastReported = 5
                while (true) {
                    val read = input.read(buffer)
                    if (read == -1) break
                    out.write(buffer, 0, read)
                    downloaded += read
                    if (totalBytes > 0) {
                        val pct = ((downloaded * 75L) / totalBytes).toInt() + 5
                        if (pct > lastReported + 3) {
                            lastReported = pct.coerceAtMost(82)
                            emitProgress(sourceUrl, lastReported)
                        }
                    }
                }
            }

            val resultBytes = out.toByteArray()
            if (resultBytes.isEmpty()) {
                throw IllegalStateException("Downloaded image was empty.")
            }
            FetchedImagePayload(resultBytes, contentType)
        } finally {
            conn.disconnect()
        }
    }

    private data class SavedMediaResult(val contentUri: String)

    private fun writeToPicturesFindMyCrew(
        fileName: String,
        mimeType: String,
        bytes: ByteArray
    ): SavedMediaResult {
        val ctx = reactApplicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val resolver = ctx.contentResolver
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    "${Environment.DIRECTORY_PICTURES}/FindMyCrew"
                )
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }

            val collection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            val itemUri = resolver.insert(collection, values)
                ?: throw IllegalStateException("Unable to create image entry in Pictures/FindMyCrew.")

            try {
                resolver.openOutputStream(itemUri)?.use { out ->
                    out.write(bytes)
                    out.flush()
                } ?: throw IllegalStateException("Unable to open gallery output stream.")

                val doneValues = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(itemUri, doneValues, null, null)
                return SavedMediaResult(itemUri.toString())
            } catch (err: Exception) {
                runCatching { resolver.delete(itemUri, null, null) }
                throw err
            }
        }

        @Suppress("DEPRECATION")
        val picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES)
        val targetDir = File(picturesDir, "FindMyCrew")
        if (!targetDir.exists() && !targetDir.mkdirs()) {
            throw IllegalStateException("Unable to create Pictures/FindMyCrew directory.")
        }
        val destFile = resolveUniqueFile(targetDir, fileName)
        FileOutputStream(destFile).use { out ->
            out.write(bytes)
            out.flush()
        }
        MediaScannerConnection.scanFile(
            ctx,
            arrayOf(destFile.absolutePath),
            arrayOf(mimeType),
            null
        )
        return SavedMediaResult(Uri.fromFile(destFile).toString())
    }

    private fun resolveUniqueFile(dir: File, fileName: String): File {
        val candidate = File(dir, fileName)
        if (!candidate.exists()) return candidate
        val dot = fileName.lastIndexOf('.')
        val stem = if (dot > 0) fileName.substring(0, dot) else fileName
        val ext = if (dot > 0) fileName.substring(dot) else ".jpg"
        return File(dir, "${stem}_${System.currentTimeMillis()}$ext")
    }

    private fun normalizeMimeType(headerMime: String?, bytes: ByteArray, url: String): String {
        val clean = headerMime?.lowercase()?.trim()
        if (clean == "image/png" || clean == "image/webp" || clean == "image/gif" || clean == "image/jpeg") {
            return clean
        }
        if (bytes.size >= 8 &&
            bytes[0] == 0x89.toByte() &&
            bytes[1] == 0x50.toByte() &&
            bytes[2] == 0x4E.toByte() &&
            bytes[3] == 0x47.toByte()
        ) {
            return "image/png"
        }
        if (bytes.size >= 12 &&
            bytes[0] == 0x52.toByte() &&
            bytes[1] == 0x49.toByte() &&
            bytes[2] == 0x46.toByte() &&
            bytes[3] == 0x46.toByte() &&
            bytes[8] == 0x57.toByte() &&
            bytes[9] == 0x45.toByte() &&
            bytes[10] == 0x42.toByte() &&
            bytes[11] == 0x50.toByte()
        ) {
            return "image/webp"
        }
        if (bytes.size >= 3 &&
            bytes[0] == 0x47.toByte() &&
            bytes[1] == 0x49.toByte() &&
            bytes[2] == 0x46.toByte()
        ) {
            return "image/gif"
        }
        val lowerUrl = url.lowercase()
        return when {
            lowerUrl.endsWith(".png") -> "image/png"
            lowerUrl.endsWith(".webp") -> "image/webp"
            lowerUrl.endsWith(".gif") -> "image/gif"
            else -> "image/jpeg"
        }
    }

    private fun sanitizeFileName(raw: String): String {
        val cleaned = raw.trim().replace(Regex("[^a-zA-Z0-9._-]"), "_")
        return if (cleaned.isNotEmpty()) cleaned else "FindMyCrew_${System.currentTimeMillis()}"
    }

    private fun ensureExtension(name: String, mimeType: String): String {
        val ext = when (mimeType) {
            "image/png" -> ".png"
            "image/webp" -> ".webp"
            "image/gif" -> ".gif"
            else -> ".jpg"
        }
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        return "$stem$ext"
    }

    private fun emitProgress(url: String, progress: Int) {
        if (!reactApplicationContext.hasActiveReactInstance()) return
        val map = Arguments.createMap().apply {
            putString("url", url)
            putInt("progress", progress.coerceIn(0, 100))
        }
        runCatching {
            reactApplicationContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit("onChatImageDownloadProgress", map)
        }
    }
}
