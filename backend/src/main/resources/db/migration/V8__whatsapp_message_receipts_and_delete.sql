-- Phase 1 (WhatsApp-style Group Message Info & Delete):
-- Per-recipient delivery/read receipts, Delete-for-everyone soft tombstone, and Delete-for-me per-user hiding.

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS deleted_for_everyone BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES users (id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS room_message_receipts (
    id           UUID PRIMARY KEY,
    message_id   UUID NOT NULL REFERENCES room_messages (id) ON DELETE CASCADE,
    room_id      UUID NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    delivered_at TIMESTAMP WITH TIME ZONE,
    read_at      TIMESTAMP WITH TIME ZONE,
    created_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at   TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_rmr_message_recipient UNIQUE (message_id, recipient_id)
);

CREATE INDEX IF NOT EXISTS idx_rmr_room_recipient
    ON room_message_receipts (room_id, recipient_id);

CREATE INDEX IF NOT EXISTS idx_rmr_message_id
    ON room_message_receipts (message_id);

CREATE TABLE IF NOT EXISTS room_message_hidden (
    id         UUID PRIMARY KEY,
    message_id UUID NOT NULL REFERENCES room_messages (id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    hidden_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_rmh_message_user UNIQUE (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_rmh_user_message
    ON room_message_hidden (user_id, message_id);
