-- Production Push Notifications (FCM multi-device metadata, longer tokens) & Per-Room Chat Muting

ALTER TABLE push_device_tokens
    ALTER COLUMN push_token TYPE VARCHAR(512);

ALTER TABLE push_device_tokens
    ADD COLUMN IF NOT EXISTS device_id VARCHAR(128);

ALTER TABLE push_device_tokens
    ADD COLUMN IF NOT EXISTS device_name VARCHAR(120);

ALTER TABLE push_device_tokens
    ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_pdt_token
    ON push_device_tokens (push_token);

CREATE INDEX IF NOT EXISTS idx_pdt_user_device
    ON push_device_tokens (user_id, device_id);

ALTER TABLE room_members
    ADD COLUMN IF NOT EXISTS chat_muted BOOLEAN NOT NULL DEFAULT FALSE;
