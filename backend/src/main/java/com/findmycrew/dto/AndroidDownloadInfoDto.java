package com.findmycrew.dto;

import java.time.Instant;

public record AndroidDownloadInfoDto(
    boolean available,
    String version,
    String filename,
    String downloadPath,
    Long sizeBytes,
    int minAndroidSdk,
    Instant updatedAt,
    String message
) {
}
