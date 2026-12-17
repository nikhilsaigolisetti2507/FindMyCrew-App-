package com.findmycrew.controller;

import com.findmycrew.dto.MediaUploadResponseDto;
import com.findmycrew.model.UploadedMedia;
import com.findmycrew.security.UserPrincipal;
import com.findmycrew.service.MediaService;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/media")
public class MediaController {

    private final MediaService mediaService;

    public MediaController(MediaService mediaService) {
        this.mediaService = mediaService;
    }

    @PostMapping(value = "/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<MediaUploadResponseDto> uploadImage(
        @AuthenticationPrincipal UserPrincipal principal,
        @RequestParam("file") MultipartFile file,
        @RequestParam(value = "category", defaultValue = "CHAT_PHOTO") String category
    ) {
        MediaUploadResponseDto uploaded = mediaService.storeImage(principal.getId(), file, category);
        return ResponseEntity.status(HttpStatus.CREATED).body(uploaded);
    }

    @GetMapping("/{mediaId}")
    public ResponseEntity<byte[]> getMedia(@PathVariable UUID mediaId) {
        UploadedMedia media = mediaService.getMediaOrThrow(mediaId);
        MediaType contentType = MediaType.parseMediaType(media.getContentType());
        return ResponseEntity.ok()
            .contentType(contentType)
            .contentLength(media.getSizeBytes())
            .cacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePublic())
            .header("X-Content-Type-Options", "nosniff")
            .body(media.getData());
    }

    @GetMapping("/{mediaId}/thumbnail")
    public ResponseEntity<byte[]> getMediaThumbnail(@PathVariable UUID mediaId) {
        UploadedMedia media = mediaService.getMediaOrThrow(mediaId);
        byte[] bytes = media.getThumbnailData() != null ? media.getThumbnailData() : media.getData();
        String rawMime = media.getThumbnailContentType() != null
            ? media.getThumbnailContentType()
            : media.getContentType();
        MediaType contentType = MediaType.parseMediaType(rawMime);
        return ResponseEntity.ok()
            .contentType(contentType)
            .contentLength(bytes.length)
            .cacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePublic())
            .header("X-Content-Type-Options", "nosniff")
            .body(bytes);
    }
}
