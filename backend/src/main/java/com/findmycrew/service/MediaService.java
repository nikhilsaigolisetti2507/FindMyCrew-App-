package com.findmycrew.service;

import com.findmycrew.dto.MediaUploadResponseDto;
import com.findmycrew.exception.BadRequestException;
import com.findmycrew.exception.ResourceNotFoundException;
import com.findmycrew.model.UploadedMedia;
import com.findmycrew.repository.UploadedMediaRepository;
import com.findmycrew.repository.UserRepository;
import java.awt.AlphaComposite;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageOutputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * Handles validated image uploads for group chat attachments and cropped user profile photos.
 */
@Service
public class MediaService {

    private static final Logger log = LoggerFactory.getLogger(MediaService.class);
    public static final long MAX_IMAGE_BYTES = 12L * 1024L * 1024L;
    private static final int THUMBNAIL_MAX_SIDE_PX = 480;

    private static final Set<String> ALLOWED_MIME_TYPES = Set.of(
        "image/jpeg",
        "image/jpg",
        "image/png",
        "image/webp",
        "image/gif"
    );

    private static final Set<String> HEIC_BRANDS = Set.of("heic", "heix", "hevc", "hevx", "mif1", "msf1");

    private final UploadedMediaRepository mediaRepository;
    private final UserRepository userRepository;

    public MediaService(
        UploadedMediaRepository mediaRepository,
        UserRepository userRepository
    ) {
        this.mediaRepository = mediaRepository;
        this.userRepository = userRepository;
    }

    @Transactional
    public MediaUploadResponseDto storeImage(UUID ownerId, MultipartFile file, String rawCategory) {
        if (!userRepository.existsById(ownerId)) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "User account not found.");
        }
        if (file == null || file.isEmpty()) {
            throw new BadRequestException("INVALID_MEDIA", "Select an image file before uploading.");
        }
        if (file.getSize() > MAX_IMAGE_BYTES) {
            throw new BadRequestException("MEDIA_TOO_LARGE", "Image size must not exceed 12 MB.");
        }

        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new BadRequestException("INVALID_MEDIA", "Unable to read the selected image.");
        }

        if (bytes.length == 0 || bytes.length > MAX_IMAGE_BYTES) {
            throw new BadRequestException("MEDIA_TOO_LARGE", "Image size must not exceed 12 MB.");
        }

        String declaredType = file.getContentType() != null
            ? file.getContentType().trim().toLowerCase(Locale.ROOT)
            : "";

        if (isHeicBytes(bytes)) {
            throw new BadRequestException(
                "UNSUPPORTED_MEDIA_TYPE",
                "HEIC/HEIF images must be converted to JPEG or WEBP before uploading."
            );
        }

        String detectedType = detectImageMimeFromBytes(bytes);
        if (detectedType == null) {
            throw new BadRequestException(
                "UNSUPPORTED_MEDIA_TYPE",
                "Only valid JPEG, PNG, WEBP, or GIF images are allowed."
            );
        }

        if (!declaredType.isEmpty()
            && !ALLOWED_MIME_TYPES.contains(declaredType)
            && !declaredType.equals("application/octet-stream")) {
            throw new BadRequestException(
                "UNSUPPORTED_MEDIA_TYPE",
                "Unsupported image content type."
            );
        }

        String category = "AVATAR".equalsIgnoreCase(rawCategory != null ? rawCategory.trim() : "")
            ? "AVATAR"
            : "CHAT_PHOTO";

        String safeFileName = sanitizeFileName(file.getOriginalFilename(), detectedType);

        UploadedMedia entity = new UploadedMedia();
        entity.setOwnerId(ownerId);
        entity.setCategory(category);
        entity.setContentType(detectedType);
        entity.setFileName(safeFileName);
        entity.setSizeBytes(bytes.length);
        entity.setData(bytes);

        // Extract original dimensions & generate an aspect-ratio-preserving thumbnail
        // without altering or down-compressing the original uploaded image bytes.
        try {
            BufferedImage sourceImage = ImageIO.read(new ByteArrayInputStream(bytes));
            if (sourceImage != null && sourceImage.getWidth() > 0 && sourceImage.getHeight() > 0) {
                entity.setWidth(sourceImage.getWidth());
                entity.setHeight(sourceImage.getHeight());
                if (!"image/gif".equals(detectedType)
                    && (Math.max(sourceImage.getWidth(), sourceImage.getHeight()) > THUMBNAIL_MAX_SIDE_PX
                        || bytes.length > 220 * 1024)) {
                    ThumbnailPayload thumb = generateThumbnail(sourceImage, detectedType);
                    if (thumb != null && thumb.bytes().length > 0 && thumb.bytes().length < bytes.length) {
                        entity.setThumbnailData(thumb.bytes());
                        entity.setThumbnailContentType(thumb.contentType());
                    }
                }
            }
        } catch (Exception ex) {
            log.debug("Skipping thumbnail generation for media ownerId={}: {}", ownerId, ex.getMessage());
        }

        UploadedMedia saved = mediaRepository.saveAndFlush(entity);
        log.info(
            "Stored original media id={} ownerId={} category={} mime={} sizeBytes={} dims={}x{} hasThumb={}",
            saved.getId(),
            ownerId,
            category,
            detectedType,
            bytes.length,
            saved.getWidth(),
            saved.getHeight(),
            saved.getThumbnailData() != null
        );
        String originalUrl = "/api/media/" + saved.getId();
        String thumbUrl = saved.getThumbnailData() != null
            ? originalUrl + "/thumbnail"
            : originalUrl;
        return new MediaUploadResponseDto(
            saved.getId().toString(),
            originalUrl,
            thumbUrl,
            saved.getContentType(),
            saved.getSizeBytes(),
            saved.getWidth(),
            saved.getHeight(),
            saved.getFileName(),
            saved.getCreatedAt()
        );
    }

    private record ThumbnailPayload(byte[] bytes, String contentType) {
    }

    private ThumbnailPayload generateThumbnail(BufferedImage source, String sourceMime) {
        int srcW = source.getWidth();
        int srcH = source.getHeight();
        int longest = Math.max(srcW, srcH);
        double scale = longest > THUMBNAIL_MAX_SIDE_PX ? (double) THUMBNAIL_MAX_SIDE_PX / longest : 1.0;
        int targetW = Math.max(1, (int) Math.round(srcW * scale));
        int targetH = Math.max(1, (int) Math.round(srcH * scale));

        boolean preserveAlpha = ("image/png".equals(sourceMime) || "image/webp".equals(sourceMime))
            && source.getColorModel().hasAlpha();
        int bufType = preserveAlpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB;
        BufferedImage scaled = new BufferedImage(targetW, targetH, bufType);
        Graphics2D g = scaled.createGraphics();
        try {
            if (preserveAlpha) {
                g.setComposite(AlphaComposite.Src);
            } else {
                g.setColor(Color.WHITE);
                g.fillRect(0, 0, targetW, targetH);
            }
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            g.drawImage(source, 0, 0, targetW, targetH, null);
        } finally {
            g.dispose();
        }

        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            if (preserveAlpha) {
                ImageIO.write(scaled, "png", baos);
                return new ThumbnailPayload(baos.toByteArray(), "image/png");
            }
            ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
            try (ImageOutputStream ios = ImageIO.createImageOutputStream(baos)) {
                writer.setOutput(ios);
                ImageWriteParam param = writer.getDefaultWriteParam();
                if (param.canWriteCompressed()) {
                    param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
                    param.setCompressionQuality(0.84f);
                }
                writer.write(null, new IIOImage(scaled, null, null), param);
            } finally {
                writer.dispose();
            }
            return new ThumbnailPayload(baos.toByteArray(), "image/jpeg");
        } catch (Exception ex) {
            return null;
        }
    }

    @Transactional(readOnly = true)
    public UploadedMedia getMediaOrThrow(UUID mediaId) {
        return mediaRepository.findById(mediaId)
            .orElseThrow(() -> new ResourceNotFoundException("MEDIA_NOT_FOUND", "Media item not found."));
    }

    private String sanitizeFileName(String originalName, String detectedMime) {
        String expectedExt = extensionForMime(detectedMime);
        if (originalName == null || originalName.isBlank()) {
            return "image." + expectedExt;
        }
        String clean = originalName.trim().replaceAll("[^A-Za-z0-9._-]", "_");
        int dotIdx = clean.lastIndexOf('.');
        if (dotIdx > 0) {
            String base = clean.substring(0, dotIdx);
            clean = base + "." + expectedExt;
        } else {
            clean = clean + "." + expectedExt;
        }
        if (clean.length() > 180) {
            clean = clean.substring(0, 175) + "." + expectedExt;
        }
        return clean;
    }

    private String extensionForMime(String mime) {
        return switch (mime) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "image/gif" -> "gif";
            default -> "jpg";
        };
    }

    private boolean isHeicBytes(byte[] bytes) {
        if (bytes.length < 12) {
            return false;
        }
        if (bytes[4] == 'f' && bytes[5] == 't' && bytes[6] == 'y' && bytes[7] == 'p') {
            String brand = new String(bytes, 8, 4, StandardCharsets.US_ASCII).toLowerCase(Locale.ROOT);
            return HEIC_BRANDS.contains(brand);
        }
        return false;
    }

    private String detectImageMimeFromBytes(byte[] bytes) {
        if (bytes.length >= 4
            && (bytes[0] & 0xFF) == 0xFF
            && (bytes[1] & 0xFF) == 0xD8
            && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        if (bytes.length >= 24
            && (bytes[0] & 0xFF) == 0x89
            && bytes[1] == 0x50
            && bytes[2] == 0x4E
            && bytes[3] == 0x47
            && bytes[4] == 0x0D
            && bytes[5] == 0x0A
            && bytes[6] == 0x1A
            && bytes[7] == 0x0A
            && bytes[12] == 'I'
            && bytes[13] == 'H'
            && bytes[14] == 'D'
            && bytes[15] == 'R') {
            return "image/png";
        }
        if (bytes.length >= 14
            && bytes[0] == 'G'
            && bytes[1] == 'I'
            && bytes[2] == 'F'
            && bytes[3] == '8'
            && (bytes[4] == '7' || bytes[4] == '9')
            && bytes[5] == 'a') {
            return "image/gif";
        }
        if (bytes.length >= 16
            && bytes[0] == 'R'
            && bytes[1] == 'I'
            && bytes[2] == 'F'
            && bytes[3] == 'F'
            && bytes[8] == 'W'
            && bytes[9] == 'E'
            && bytes[10] == 'B'
            && bytes[11] == 'P'
            && bytes[12] == 'V'
            && bytes[13] == 'P'
            && bytes[14] == '8') {
            return "image/webp";
        }
        return null;
    }
}
