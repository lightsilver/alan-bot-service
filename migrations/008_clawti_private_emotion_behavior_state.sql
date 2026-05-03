-- Migration: Clawti private emotion and behavior state tables
-- Description: Create canonical user-scoped emotion/runtime state tables in clawti schema

CREATE SCHEMA IF NOT EXISTS clawti;

CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion (
  workspace_key TEXT NOT NULL REFERENCES clawti.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  snapshot JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clawti_private_emotion_updated
  ON clawti.alan_private_emotion (updated_at DESC);

CREATE TABLE IF NOT EXISTS clawti.alan_behavior_state (
  workspace_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  state JSONB NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_clawti_behavior_state_updated_at
  ON clawti.alan_behavior_state (updated_at DESC);
