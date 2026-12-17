package com.findmycrew.dto;

import java.time.Instant;

public record MediaUploadResponseDto(
    String id,
    String url,
    String thumbnailUrl,
    String contentType,
    long sizeBytes,
    Integer width,
    Integer height,
    String fileName,
    Instant createdAt
) {
    public MediaUploadResponseDto(
        String id,
        String url,
        String contentType,
        long sizeBytes,
        String fileName,
        Instant createdAt
    ) {
        this(id, url, null, contentType, sizeBytes, null, null, fileName, createdAt);
    }
}
