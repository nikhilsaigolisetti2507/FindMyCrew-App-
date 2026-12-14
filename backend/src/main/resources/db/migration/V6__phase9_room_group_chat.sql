-- Phase 9: Real-Time Room-Based Group Chat, Unread Message Tracking & Online Presence

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMP WITH TIME ZONE;

CREATE SEQUENCE IF NOT EXISTS seq_room_messages START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS room_messages (
    id                UUID PRIMARY KEY,
    room_id           UUID          NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    sender_id         UUID          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    message_seq       BIGINT        NOT NULL,
    message_type      VARCHAR(24)   NOT NULL DEFAULT 'TEXT',
    content           VARCHAR(2000) NOT NULL,
    client_message_id VARCHAR(64),
    created_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_room_messages_type CHECK (message_type IN ('TEXT', 'SYSTEM'))
);

CREATE INDEX IF NOT EXISTS idx_rm_msg_room_seq_desc
    ON room_messages (room_id, message_seq DESC);

CREATE INDEX IF NOT EXISTS idx_rm_msg_room_created_desc
    ON room_messages (room_id, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_rm_msg_client_dedup
    ON room_messages (room_id, sender_id, client_message_id);

CREATE TABLE IF NOT EXISTS room_chat_read_states (
    id                   UUID PRIMARY KEY,
    room_id              UUID   NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id              UUID   NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    last_read_seq        BIGINT NOT NULL DEFAULT 0,
    last_read_message_id UUID   REFERENCES room_messages (id) ON DELETE SET NULL,
    last_read_at         TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_rcrs_room_user UNIQUE (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_rcrs_user_room
    ON room_chat_read_states (user_id, room_id);
