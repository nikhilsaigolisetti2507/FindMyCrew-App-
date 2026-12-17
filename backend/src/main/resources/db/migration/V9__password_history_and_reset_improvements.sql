-- Forgot Password & Security: retain last 5 previous password hashes per user
-- and index active password reset tokens cleanly.

CREATE TABLE IF NOT EXISTS user_password_history (
    id              UUID PRIMARY KEY,
    user_id         UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    password_hash   VARCHAR(255) NOT NULL,
    created_at      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_password_history_user_created
    ON user_password_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_password_reset_user_used
    ON password_reset_tokens (user_id, used);
