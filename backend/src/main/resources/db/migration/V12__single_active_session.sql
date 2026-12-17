ALTER TABLE users
    ADD COLUMN IF NOT EXISTS active_session_id VARCHAR(64);

ALTER TABLE refresh_tokens
    ADD COLUMN IF NOT EXISTS session_id VARCHAR(64);

CREATE INDEX IF NOT EXISTS idx_rt_session_id ON refresh_tokens (session_id);
