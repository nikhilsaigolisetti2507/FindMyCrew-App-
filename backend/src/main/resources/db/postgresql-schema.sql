-- FindMyCrew Complete PostgreSQL Schema Reference (Phases 2-7)
-- Authoritative schema migrations live under src/main/resources/db/migration/ (Flyway).

CREATE TABLE IF NOT EXISTS users (
    id              UUID PRIMARY KEY,
    full_name       VARCHAR(100) NOT NULL,
    username        VARCHAR(32)  NOT NULL,
    email           VARCHAR(255) NOT NULL,
    password        VARCHAR(255) NOT NULL,
    profile_image   TEXT,
    avatar_color    VARCHAR(16)  NOT NULL DEFAULT '#789579',
    bio             VARCHAR(240),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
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

-- Phase 3: Rooms, Room Memberships, and Room Invitations
CREATE TABLE IF NOT EXISTS rooms (
    id              UUID PRIMARY KEY,
    room_name       VARCHAR(80)  NOT NULL,
    description     VARCHAR(255),
    icon_name       VARCHAR(40)  NOT NULL DEFAULT 'compass',
    accent_color    VARCHAR(16)  NOT NULL DEFAULT '#789579',
    invite_code     VARCHAR(16)  NOT NULL,
    created_by      UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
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
    membership_status   VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE' CHECK (membership_status IN ('ACTIVE', 'LEFT', 'REMOVED')),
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
