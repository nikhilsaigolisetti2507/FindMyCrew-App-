-- Phase 7: Offline GPS Buffering & Automatic Idempotent Synchronization
-- Stores NO raw historical route trail; synced_location_fixes records only clientFixId deduplication tokens
-- cleanly purged on stop-sharing or expiration.

ALTER TABLE user_latest_locations
    ADD COLUMN IF NOT EXISTS is_buffered BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS synced_location_fixes (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    client_fix_id VARCHAR(128) NOT NULL,
    device_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
    synced_at TIMESTAMP WITH TIME ZONE NOT NULL,
    CONSTRAINT fk_slf_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT uq_slf_user_fix_id UNIQUE (user_id, client_fix_id)
);

CREATE INDEX IF NOT EXISTS idx_slf_user_synced_at
    ON synced_location_fixes (user_id, synced_at);
