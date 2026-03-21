-- Migration: Soulvai2 behavior state table
-- Description: Create the canonical user-scoped runtime state table in soulvai2 schema

CREATE SCHEMA IF NOT EXISTS soulvai2;

CREATE TABLE IF NOT EXISTS soulvai2.alan_behavior_state (
  workspace_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  state JSONB NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_behavior_state_updated_at
  ON soulvai2.alan_behavior_state (updated_at DESC);
