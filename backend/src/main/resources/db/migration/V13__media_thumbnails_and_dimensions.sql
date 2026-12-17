ALTER TABLE uploaded_media
    ADD COLUMN IF NOT EXISTS thumbnail_data BYTEA;

ALTER TABLE uploaded_media
    ADD COLUMN IF NOT EXISTS thumbnail_content_type VARCHAR(64);

ALTER TABLE uploaded_media
    ADD COLUMN IF NOT EXISTS width INTEGER;

ALTER TABLE uploaded_media
    ADD COLUMN IF NOT EXISTS height INTEGER;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS thumbnail_url TEXT;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS media_width INTEGER;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS media_height INTEGER;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS media_size_bytes BIGINT;
