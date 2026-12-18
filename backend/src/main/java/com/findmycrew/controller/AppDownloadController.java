package com.findmycrew.controller;

import com.findmycrew.dto.AndroidDownloadInfoDto;
import com.findmycrew.dto.ApiErrorResponse;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

/**
 * Public endpoints serving metadata and direct download streaming for the verified
 * production/release FindMyCrew Android APK. Never exposes debug APKs or internal build paths.
 */
@RestController
public class AppDownloadController {

    private static final MediaType APK_MEDIA_TYPE =
        MediaType.parseMediaType("application/vnd.android.package-archive");
    private static final String DOWNLOAD_ENDPOINT_PATH = "/api/app/download/android";
    private static final int MIN_ANDROID_SDK = 24;

    private final String configuredApkPath;
    private final String configuredFilename;
    private final String appVersion;

    public AppDownloadController(
        @Value("${app.download.android-apk-path:}") String configuredApkPath,
        @Value("${app.download.android-apk-filename:FindMyCrew.apk}") String configuredFilename,
        @Value("${app.version:2.4.0}") String appVersion
    ) {
        this.configuredApkPath = configuredApkPath == null ? "" : configuredApkPath.trim();
        this.configuredFilename = sanitizeApkFilename(configuredFilename);
        this.appVersion = (appVersion == null || appVersion.isBlank()) ? "2.4.0" : appVersion.trim();
    }

    @GetMapping("/api/app/download/android/info")
    public ResponseEntity<AndroidDownloadInfoDto> getAndroidDownloadInfo() {
        Optional<Path> apkOpt = resolveVerifiedReleaseApk();
        if (apkOpt.isEmpty()) {
            return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new AndroidDownloadInfoDto(
                    false,
                    appVersion,
                    configuredFilename,
                    DOWNLOAD_ENDPOINT_PATH,
                    null,
                    MIN_ANDROID_SDK,
                    null,
                    "Android APK is currently unavailable for direct download."
                ));
        }

        Path apkPath = apkOpt.get();
        try {
            long sizeBytes = Files.size(apkPath);
            Instant updatedAt = Files.getLastModifiedTime(apkPath).toInstant();
            return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new AndroidDownloadInfoDto(
                    true,
                    appVersion,
                    configuredFilename,
                    DOWNLOAD_ENDPOINT_PATH,
                    sizeBytes,
                    MIN_ANDROID_SDK,
                    updatedAt,
                    "Verified FindMyCrew Android release APK ready to download."
                ));
        } catch (IOException ex) {
            return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(new AndroidDownloadInfoDto(
                    false,
                    appVersion,
                    configuredFilename,
                    DOWNLOAD_ENDPOINT_PATH,
                    null,
                    MIN_ANDROID_SDK,
                    null,
                    "Android APK metadata could not be read."
                ));
        }
    }

    @RequestMapping(
        path = {"/api/app/download/android", "/downloads/FindMyCrew.apk"},
        method = {RequestMethod.GET, RequestMethod.HEAD}
    )
    public ResponseEntity<?> downloadAndroidApk() {
        Optional<Path> apkOpt = resolveVerifiedReleaseApk();
        if (apkOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorResponse(
                    Instant.now(),
                    HttpStatus.NOT_FOUND.value(),
                    HttpStatus.NOT_FOUND.getReasonPhrase(),
                    "APK_UNAVAILABLE",
                    "Android APK is currently unavailable for direct download. Please try again later.",
                    DOWNLOAD_ENDPOINT_PATH,
                    null
                ));
        }

        Path apkPath = apkOpt.get();
        try {
            long sizeBytes = Files.size(apkPath);
            HttpHeaders headers = new HttpHeaders();
            headers.setContentType(APK_MEDIA_TYPE);
            headers.setContentLength(sizeBytes);
            headers.setContentDisposition(
                ContentDisposition.attachment().filename(configuredFilename).build()
            );
            headers.setCacheControl(CacheControl.noStore());
            headers.set("X-App-Version", appVersion);

            return new ResponseEntity<>(new FileSystemResource(apkPath), headers, HttpStatus.OK);
        } catch (IOException ex) {
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_JSON)
                .body(new ApiErrorResponse(
                    Instant.now(),
                    HttpStatus.INTERNAL_SERVER_ERROR.value(),
                    HttpStatus.INTERNAL_SERVER_ERROR.getReasonPhrase(),
                    "APK_READ_ERROR",
                    "Unable to stream the Android APK package right now.",
                    DOWNLOAD_ENDPOINT_PATH,
                    null
                ));
        }
    }

    private Optional<Path> resolveVerifiedReleaseApk() {
        if (configuredApkPath.isEmpty()) {
            return Optional.empty();
        }
        String normalizedRaw = configuredApkPath.replace('\\', '/');
        if (isDisallowedApkPath(normalizedRaw)) {
            return Optional.empty();
        }

        Path rawPath = Path.of(configuredApkPath);
        List<Path> candidates;
        if (rawPath.isAbsolute()) {
            candidates = List.of(rawPath);
        } else {
            Path cwd = Path.of("").toAbsolutePath().normalize();
            candidates = List.of(
                cwd.resolve(rawPath).normalize(),
                cwd.resolve("backend").resolve(rawPath).normalize()
            );
        }

        for (Path candidate : candidates) {
            String normalizedCandidate = candidate.toString().replace('\\', '/');
            if (isDisallowedApkPath(normalizedCandidate)) {
                continue;
            }
            if (!Files.isRegularFile(candidate) || !Files.isReadable(candidate)) {
                continue;
            }
            try {
                if (Files.size(candidate) <= 0 || !hasZipApkMagicHeader(candidate)) {
                    continue;
                }
                return Optional.of(candidate);
            } catch (IOException ignored) {
                // Ignore unreadable candidate and continue fallback probing
            }
        }
        return Optional.empty();
    }

    private static boolean isDisallowedApkPath(String normalizedPath) {
        if (normalizedPath == null || normalizedPath.isBlank()) {
            return true;
        }
        String lower = normalizedPath.toLowerCase(Locale.ROOT);
        if (!lower.endsWith(".apk")) {
            return true;
        }
        if (lower.contains("..")) {
            return true;
        }
        return lower.endsWith("-debug.apk")
            || lower.contains("/debug/")
            || lower.contains("/build/outputs/apk/")
            || lower.contains("/android/app/build/");
    }

    private static boolean hasZipApkMagicHeader(Path candidate) throws IOException {
        byte[] magic = new byte[4];
        try (InputStream stream = Files.newInputStream(candidate)) {
            int read = stream.read(magic);
            return read == 4
                && magic[0] == 0x50
                && magic[1] == 0x4B
                && magic[2] == 0x03
                && magic[3] == 0x04;
        }
    }

    private static String sanitizeApkFilename(String rawFilename) {
        if (rawFilename == null || rawFilename.isBlank()) {
            return "FindMyCrew.apk";
        }
        String base = Path.of(rawFilename.trim()).getFileName().toString()
            .replaceAll("[^A-Za-z0-9._-]", "");
        if (base.isBlank() || base.toLowerCase(Locale.ROOT).endsWith("-debug.apk")) {
            return "FindMyCrew.apk";
        }
        if (!base.toLowerCase(Locale.ROOT).endsWith(".apk")) {
            return base + ".apk";
        }
        return base;
    }
}
