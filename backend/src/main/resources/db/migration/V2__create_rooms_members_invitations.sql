-- Phase 3 Room Management, Memberships & Invitation Management Schema
CREATE TABLE IF NOT EXISTS rooms (
    id              UUID PRIMARY KEY,
    room_name       VARCHAR(80)  NOT NULL,
    description     VARCHAR(255),
    icon_name       VARCHAR(40)  NOT NULL DEFAULT 'compass',
    accent_color    VARCHAR(16)  NOT NULL DEFAULT '#789579',
    invite_code     VARCHAR(16)  NOT NULL,
    created_by      UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    CONSTRAINT uq_rooms_invite_code UNIQUE (invite_code)
);

CREATE INDEX IF NOT EXISTS idx_rooms_created_by ON rooms (created_by);
CREATE INDEX IF NOT EXISTS idx_rooms_active ON rooms (is_active);

CREATE TABLE IF NOT EXISTS room_members (
    id                  UUID PRIMARY KEY,
    room_id             UUID         NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    user_id             UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role                VARCHAR(16)  NOT NULL,
    marker_color        VARCHAR(16)  NOT NULL DEFAULT '#789579',
    joined_at           TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    membership_status   VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE',
    CONSTRAINT uq_room_members_room_user UNIQUE (room_id, user_id),
    CONSTRAINT chk_room_members_role CHECK (role IN ('ADMIN', 'MEMBER')),
    CONSTRAINT chk_room_members_status CHECK (membership_status IN ('ACTIVE', 'LEFT', 'REMOVED'))
);

CREATE INDEX IF NOT EXISTS idx_room_members_room ON room_members (room_id);
CREATE INDEX IF NOT EXISTS idx_room_members_user ON room_members (user_id);

CREATE TABLE IF NOT EXISTS room_invitations (
    id                  UUID PRIMARY KEY,
    room_id             UUID         NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    invited_by          UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    invited_user_id     UUID         REFERENCES users (id) ON DELETE SET NULL,
    invitation_code     VARCHAR(16)  NOT NULL,
    expires_at          TIMESTAMP WITH TIME ZONE NOT NULL,
    status              VARCHAR(16)  NOT NULL DEFAULT 'ACTIVE',
    created_at          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    max_uses            INTEGER,
    usage_count         INTEGER      NOT NULL DEFAULT 0,
    CONSTRAINT uq_room_invitations_code UNIQUE (invitation_code),
    CONSTRAINT chk_room_invitations_status CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED', 'FULL')),
    CONSTRAINT chk_room_invitations_usage CHECK (usage_count >= 0 AND (max_uses IS NULL OR max_uses > 0))
);

CREATE INDEX IF NOT EXISTS idx_room_invitations_code ON room_invitations (invitation_code);
CREATE INDEX IF NOT EXISTS idx_room_invitations_room ON room_invitations (room_id);
CREATE INDEX IF NOT EXISTS idx_room_invitations_invited_user ON room_invitations (invited_user_id);
