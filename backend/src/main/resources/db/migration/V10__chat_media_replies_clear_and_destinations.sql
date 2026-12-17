-- Phase 1-3 Unified Migration:
-- 1. Uploaded media storage (chat camera/gallery photos & 1:1 cropped profile avatars)
-- 2. WhatsApp-style chat message reply metadata
-- 3. Per-user conversation clear watermark (cleared_before_seq)
-- 4. Room shared destination location metadata

CREATE TABLE IF NOT EXISTS uploaded_media (
    id           UUID PRIMARY KEY,
    owner_id     UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    category     VARCHAR(32)  NOT NULL,
    content_type VARCHAR(64)  NOT NULL,
    file_name    VARCHAR(255) NOT NULL,
    size_bytes   BIGINT       NOT NULL,
    data         BYTEA        NOT NULL,
    created_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_uploaded_media_owner
    ON uploaded_media (owner_id, created_at DESC);

ALTER TABLE room_messages
    DROP CONSTRAINT IF EXISTS chk_room_messages_type;

ALTER TABLE room_messages
    ADD CONSTRAINT chk_room_messages_type
    CHECK (message_type IN ('TEXT', 'SYSTEM', 'IMAGE', 'LOCATION_PIN', 'DESTINATION'));

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS reply_to_message_id UUID REFERENCES room_messages (id) ON DELETE SET NULL;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS reply_to_sender_id UUID;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS reply_to_sender_name VARCHAR(100);

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS reply_to_message_type VARCHAR(24);

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS reply_to_preview VARCHAR(240);

CREATE INDEX IF NOT EXISTS idx_rm_msg_reply_to
    ON room_messages (reply_to_message_id);

ALTER TABLE room_chat_read_states
    ADD COLUMN IF NOT EXISTS cleared_before_seq BIGINT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS room_destinations (
    room_id        UUID PRIMARY KEY REFERENCES rooms (id) ON DELETE CASCADE,
    shared_by_id   UUID REFERENCES users (id) ON DELETE SET NULL,
    shared_by_name VARCHAR(100),
    place_id       VARCHAR(255),
    name           VARCHAR(160) NOT NULL,
    address        VARCHAR(320),
    latitude       DOUBLE PRECISION NOT NULL,
    longitude      DOUBLE PRECISION NOT NULL,
    message_id     UUID REFERENCES room_messages (id) ON DELETE SET NULL,
    updated_at     TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);
