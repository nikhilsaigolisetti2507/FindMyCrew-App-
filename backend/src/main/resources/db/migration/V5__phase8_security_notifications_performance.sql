-- Phase 8: Security Hardening (Refresh Token Rotation & JWT Revocation),
-- Per-Room Sharing Privacy, Smart Notifications, Push Tokens, and Performance Indexes.

ALTER TABLE room_members
    ADD COLUMN IF NOT EXISTS is_location_shared BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id                      UUID PRIMARY KEY,
    user_id                 UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash              VARCHAR(128) NOT NULL,
    expires_at              TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked                 BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at              TIMESTAMP WITH TIME ZONE,
    replaced_by_token_hash  VARCHAR(128),
    created_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_rt_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_rt_user_revoked_exp
    ON refresh_tokens (user_id, revoked, expires_at);

CREATE TABLE IF NOT EXISTS revoked_access_tokens (
    jti         VARCHAR(64) PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at  TIMESTAMP WITH TIME ZONE NOT NULL,
    revoked_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_rat_expires_at
    ON revoked_access_tokens (expires_at);

CREATE TABLE IF NOT EXISTS push_device_tokens (
    id          UUID PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    push_token  VARCHAR(255) NOT NULL,
    platform    VARCHAR(16) NOT NULL,
    provider    VARCHAR(32) NOT NULL DEFAULT 'EXPO_PUSH',
    updated_at  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_pdt_user_token UNIQUE (user_id, push_token)
);

CREATE INDEX IF NOT EXISTS idx_pdt_user
    ON push_device_tokens (user_id);

CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id                 UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    notifications_enabled   BOOLEAN NOT NULL DEFAULT TRUE,
    room_membership_alerts  BOOLEAN NOT NULL DEFAULT TRUE,
    location_sharing_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    offline_sync_alerts     BOOLEAN NOT NULL DEFAULT TRUE,
    extended_offline_alerts BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at              TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_notifications (
    id                UUID PRIMARY KEY,
    recipient_user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    actor_user_id     UUID REFERENCES users (id) ON DELETE SET NULL,
    room_id           UUID REFERENCES rooms (id) ON DELETE CASCADE,
    event_type        VARCHAR(48) NOT NULL,
    title             VARCHAR(140) NOT NULL,
    body              VARCHAR(320) NOT NULL,
    is_read           BOOLEAN NOT NULL DEFAULT FALSE,
    dedup_key         VARCHAR(160),
    created_at        TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_un_recipient_read_created
    ON user_notifications (recipient_user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_un_dedup_created
    ON user_notifications (recipient_user_id, dedup_key, created_at DESC);

-- Composite performance indexes for room queries and active location snapshots
CREATE INDEX IF NOT EXISTS idx_rm_room_status_user
    ON room_members (room_id, membership_status, user_id);

CREATE INDEX IF NOT EXISTS idx_rm_user_status
    ON room_members (user_id, membership_status);

CREATE INDEX IF NOT EXISTS idx_ri_room_status_expires
    ON room_invitations (room_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_ull_sharing_received
    ON user_latest_locations (sharing_enabled, server_received_at);
