-- FindMyCrew Complete PostgreSQL Schema Reference (Phases 2-8)
-- Authoritative schema migrations live under src/main/resources/db/migration/ (Flyway V1..V5).

CREATE TABLE IF NOT EXISTS users (
    id              UUID PRIMARY KEY,
    full_name       VARCHAR(100) NOT NULL,
    username        VARCHAR(32)  NOT NULL,
    email           VARCHAR(255) NOT NULL,
    password        VARCHAR(255) NOT NULL,
    profile_image     TEXT,
    avatar_color      VARCHAR(16)  NOT NULL DEFAULT '#789579',
    bio               VARCHAR(240),
    terms_accepted_at TIMESTAMPTZ,
    sharing_precision VARCHAR(16)  NOT NULL DEFAULT 'PRECISE',
    active_session_id VARCHAR(64),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_users_username UNIQUE (username),
    CONSTRAINT uq_users_email UNIQUE (email)
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_username ON users (username);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id              UUID PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash      VARCHAR(128) NOT NULL,
    expires_at      TIMESTAMPTZ  NOT NULL,
    used            BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_password_reset_token_hash UNIQUE (token_hash)
);

CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_user_used ON password_reset_tokens (user_id, used);

CREATE TABLE IF NOT EXISTS user_password_history (
    id              UUID PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    password_hash   VARCHAR(255) NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_password_history_user_created
    ON user_password_history (user_id, created_at DESC);

-- Phase 3: Rooms, Room Memberships, and Room Invitations
CREATE TABLE IF NOT EXISTS rooms (
    id              UUID PRIMARY KEY,
    room_name       VARCHAR(80)  NOT NULL,
    description     VARCHAR(255),
    icon_name       VARCHAR(40)  NOT NULL DEFAULT 'compass',
    accent_color    VARCHAR(16)  NOT NULL DEFAULT '#789579',
    invite_code     VARCHAR(16)  NOT NULL,
    created_by      UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    is_active        BOOLEAN      NOT NULL DEFAULT TRUE,
    require_approval BOOLEAN      NOT NULL DEFAULT FALSE,
    CONSTRAINT uq_rooms_invite_code UNIQUE (invite_code)
);

CREATE INDEX IF NOT EXISTS idx_rooms_created_by ON rooms (created_by);
CREATE INDEX IF NOT EXISTS idx_rooms_active ON rooms (is_active);

CREATE TABLE IF NOT EXISTS room_members (
    id                  UUID PRIMARY KEY,
    room_id             UUID         NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id             UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role                VARCHAR(16)  NOT NULL CHECK (role IN ('ADMIN', 'MEMBER')),
    marker_color        VARCHAR(16)  NOT NULL DEFAULT '#789579',
    joined_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    membership_status   VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE' CHECK (membership_status IN ('ACTIVE', 'PENDING', 'LEFT', 'REMOVED')),
    CONSTRAINT uq_room_members_room_user UNIQUE (room_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_room_members_room ON room_members (room_id);
CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members (user_id);

CREATE TABLE IF NOT EXISTS room_invitations (
    id                  UUID PRIMARY KEY,
    room_id             UUID         NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    invited_by          UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    invited_user_id     UUID         REFERENCES users (id) ON DELETE SET NULL,
    invitation_code     VARCHAR(16)  NOT NULL UNIQUE,
    expires_at          TIMESTAMPTZ  NOT NULL,
    status              VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED', 'FULL')),
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    max_uses            INTEGER,
    usage_count         INTEGER      NOT NULL DEFAULT 0,
    CONSTRAINT chk_room_invitations_usage CHECK (usage_count >= 0 AND (max_uses IS NULL OR max_uses > 0))
);

CREATE INDEX IF NOT EXISTS idx_room_invitations_code ON room_invitations (invitation_code);
CREATE INDEX IF NOT EXISTS idx_room_invitations_room ON room_invitations (room_id);
CREATE INDEX IF NOT EXISTS idx_room_invitations_invited_user ON room_invitations (invited_user_id);

-- Planned for Phases 4-7 (Location Sharing & Live Tracking):
CREATE TABLE IF NOT EXISTS location_share_status (
    id                  UUID PRIMARY KEY,
    user_id             UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    is_sharing_enabled  BOOLEAN      NOT NULL DEFAULT FALSE,
    last_updated        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_location_share_status_user UNIQUE (user_id)
);

CREATE TABLE IF NOT EXISTS user_locations (
    id              UUID PRIMARY KEY,
    user_id         UUID             NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    latitude        DOUBLE PRECISION NOT NULL,
    longitude       DOUBLE PRECISION NOT NULL,
    accuracy        DOUBLE PRECISION,
    speed           DOUBLE PRECISION,
    updated_at      TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_user_locations_user UNIQUE (user_id)
);

-- Phase 8: Refresh tokens, revoked JWTs, per-room sharing, smart notifications & push tokens
-- See V5__phase8_security_notifications_performance.sql for authoritative Flyway DDL.
CREATE TABLE IF NOT EXISTS refresh_tokens (
    id              UUID PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    token_hash      VARCHAR(128) NOT NULL UNIQUE,
    family_id       UUID         NOT NULL,
    session_id      VARCHAR(64),
    expires_at      TIMESTAMPTZ  NOT NULL,
    revoked         BOOLEAN      NOT NULL DEFAULT FALSE,
    revoked_at      TIMESTAMPTZ,
    replaced_by_id  UUID,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS revoked_access_tokens (
    jti             VARCHAR(64) PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    expires_at      TIMESTAMPTZ  NOT NULL,
    revoked_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS push_device_tokens (
    id              UUID PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    platform        VARCHAR(20)  NOT NULL,
    push_token      VARCHAR(512) NOT NULL UNIQUE,
    provider        VARCHAR(24)  NOT NULL DEFAULT 'FCM',
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id                  UUID PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    notifications_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
    room_membership_alerts   BOOLEAN NOT NULL DEFAULT TRUE,
    location_sharing_alerts  BOOLEAN NOT NULL DEFAULT TRUE,
    offline_sync_alerts      BOOLEAN NOT NULL DEFAULT TRUE,
    extended_offline_alerts  BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_notifications (
    id                    UUID PRIMARY KEY,
    user_id               UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    room_id               UUID         REFERENCES rooms (id) ON DELETE CASCADE,
    actor_user_id         UUID         REFERENCES users (id) ON DELETE SET NULL,
    event_type            VARCHAR(48)  NOT NULL,
    title                 VARCHAR(160) NOT NULL,
    message               VARCHAR(400) NOT NULL,
    is_read               BOOLEAN      NOT NULL DEFAULT FALSE,
    related_invitation_id UUID,
    related_user_id       UUID,
    action_status         VARCHAR(24),
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Phase 9: Room-Based Group Chat & Read States (see V6__phase9_room_group_chat.sql & V7__stitch_redesign_features.sql)
CREATE SEQUENCE IF NOT EXISTS seq_room_messages START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS room_messages (
    id                   UUID PRIMARY KEY,
    room_id              UUID          NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    sender_id            UUID          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    message_seq          BIGINT        NOT NULL,
    message_type         VARCHAR(24)   NOT NULL DEFAULT 'TEXT',
    content              VARCHAR(2000) NOT NULL,
    client_message_id    VARCHAR(64),
    media_url            TEXT,
    thumbnail_url        TEXT,
    media_width          INTEGER,
    media_height         INTEGER,
    media_size_bytes     BIGINT,
    latitude             DOUBLE PRECISION,
    longitude            DOUBLE PRECISION,
    location_accuracy    DOUBLE PRECISION,
    place_label          VARCHAR(160),
    deleted_for_everyone  BOOLEAN       NOT NULL DEFAULT FALSE,
    deleted_at            TIMESTAMPTZ,
    deleted_by            UUID          REFERENCES users (id) ON DELETE SET NULL,
    reply_to_message_id   UUID          REFERENCES room_messages (id) ON DELETE SET NULL,
    reply_to_sender_id    UUID,
    reply_to_sender_name  VARCHAR(100),
    reply_to_message_type VARCHAR(24),
    reply_to_preview      VARCHAR(240),
    created_at            TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_message_receipts (
    id           UUID PRIMARY KEY,
    message_id   UUID        NOT NULL REFERENCES room_messages (id) ON DELETE CASCADE,
    room_id      UUID        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    recipient_id UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    delivered_at TIMESTAMPTZ,
    read_at      TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rmr_message_recipient UNIQUE (message_id, recipient_id)
);

CREATE TABLE IF NOT EXISTS room_message_hidden (
    id         UUID PRIMARY KEY,
    message_id UUID        NOT NULL REFERENCES room_messages (id) ON DELETE CASCADE,
    user_id    UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    hidden_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rmh_message_user UNIQUE (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS room_activity_events (
    id              UUID PRIMARY KEY,
    room_id         UUID         NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    actor_user_id   UUID         REFERENCES users (id) ON DELETE SET NULL,
    event_type      VARCHAR(48)  NOT NULL,
    title           VARCHAR(160) NOT NULL,
    subtitle        VARCHAR(240),
    place_label     VARCHAR(160),
    accuracy_meters DOUBLE PRECISION,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_chat_read_states (
    id                   UUID PRIMARY KEY,
    room_id              UUID        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id              UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    last_read_seq        BIGINT      NOT NULL DEFAULT 0,
    cleared_before_seq   BIGINT      NOT NULL DEFAULT 0,
    last_read_message_id UUID        REFERENCES room_messages (id) ON DELETE SET NULL,
    last_read_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rcrs_room_user UNIQUE (room_id, user_id)
);

CREATE TABLE IF NOT EXISTS uploaded_media (
    id           UUID PRIMARY KEY,
    owner_id     UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    category     VARCHAR(32)  NOT NULL,
    content_type VARCHAR(64)  NOT NULL,
    file_name    VARCHAR(255) NOT NULL,
    size_bytes   BIGINT       NOT NULL,
    data                   BYTEA        NOT NULL,
    thumbnail_data         BYTEA,
    thumbnail_content_type VARCHAR(64),
    width                  INTEGER,
    height                 INTEGER,
    created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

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
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_change_tokens (
    id          UUID PRIMARY KEY,
    user_id     UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    new_email   VARCHAR(255) NOT NULL,
    token_hash  VARCHAR(128) NOT NULL UNIQUE,
    expires_at  TIMESTAMPTZ  NOT NULL,
    used        BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_change_user_used
    ON email_change_tokens (user_id, used);
