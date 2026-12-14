-- Phase 10 (Stitch Redesign): Room privacy approval workflow, chat photo/pin attachments,
-- telemetry battery & place labels, interactive notification actions, and crew activity feed.

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMP WITH TIME ZONE;

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS sharing_precision VARCHAR(16) NOT NULL DEFAULT 'PRECISE';

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS require_approval BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE room_members
    DROP CONSTRAINT IF EXISTS chk_room_members_status;

ALTER TABLE room_members
    ADD CONSTRAINT chk_room_members_status
    CHECK (membership_status IN ('ACTIVE', 'PENDING', 'LEFT', 'REMOVED'));

ALTER TABLE user_latest_locations
    ADD COLUMN IF NOT EXISTS battery_level INTEGER;

ALTER TABLE user_latest_locations
    ADD COLUMN IF NOT EXISTS place_label VARCHAR(160);

ALTER TABLE user_latest_locations
    DROP CONSTRAINT IF EXISTS chk_ull_battery_range;

ALTER TABLE user_latest_locations
    ADD CONSTRAINT chk_ull_battery_range
    CHECK (battery_level IS NULL OR (battery_level >= 0 AND battery_level <= 100));

ALTER TABLE room_messages
    DROP CONSTRAINT IF EXISTS chk_room_messages_type;

ALTER TABLE room_messages
    ADD CONSTRAINT chk_room_messages_type
    CHECK (message_type IN ('TEXT', 'SYSTEM', 'IMAGE', 'LOCATION_PIN'));

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS media_url TEXT;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS location_accuracy DOUBLE PRECISION;

ALTER TABLE room_messages
    ADD COLUMN IF NOT EXISTS place_label VARCHAR(160);

ALTER TABLE user_notifications
    ADD COLUMN IF NOT EXISTS related_invitation_id UUID;

ALTER TABLE user_notifications
    ADD COLUMN IF NOT EXISTS related_user_id UUID;

ALTER TABLE user_notifications
    ADD COLUMN IF NOT EXISTS action_status VARCHAR(24);

CREATE TABLE IF NOT EXISTS room_activity_events (
    id              UUID PRIMARY KEY,
    room_id         UUID         NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    actor_user_id   UUID         REFERENCES users (id) ON DELETE SET NULL,
    event_type      VARCHAR(48)  NOT NULL,
    title           VARCHAR(160) NOT NULL,
    subtitle        VARCHAR(240),
    place_label     VARCHAR(160),
    accuracy_meters DOUBLE PRECISION,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rae_room_created_desc
    ON room_activity_events (room_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_rae_created_desc
    ON room_activity_events (created_at DESC);
