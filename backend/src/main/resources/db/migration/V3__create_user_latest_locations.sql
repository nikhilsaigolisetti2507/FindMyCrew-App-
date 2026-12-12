-- Phase 5: Real-Time Latest Shared Location Table (Privacy-First: NO historical trail)
-- Stores at most ONE current row per user; coordinates are cleared immediately when sharing stops.

CREATE TABLE IF NOT EXISTS user_latest_locations (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    accuracy DOUBLE PRECISION,
    altitude DOUBLE PRECISION,
    speed DOUBLE PRECISION,
    heading DOUBLE PRECISION,
    device_timestamp TIMESTAMP WITH TIME ZONE,
    server_received_at TIMESTAMP WITH TIME ZONE NOT NULL,
    update_sequence BIGINT NOT NULL DEFAULT 0,
    sharing_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT fk_ull_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT uq_user_latest_locations_user UNIQUE (user_id),
    CONSTRAINT chk_ull_latitude_range CHECK (latitude IS NULL OR (latitude >= -90.0 AND latitude <= 90.0)),
    CONSTRAINT chk_ull_longitude_range CHECK (longitude IS NULL OR (longitude >= -180.0 AND longitude <= 180.0)),
    CONSTRAINT chk_ull_accuracy_nonneg CHECK (accuracy IS NULL OR accuracy >= 0.0),
    CONSTRAINT chk_ull_speed_nonneg CHECK (speed IS NULL OR speed >= 0.0)
);

CREATE INDEX IF NOT EXISTS idx_ull_user_sharing
    ON user_latest_locations (user_id, sharing_enabled);

CREATE INDEX IF NOT EXISTS idx_ull_server_received_at
    ON user_latest_locations (server_received_at);
