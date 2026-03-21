-- Migration: Soulvai2 private emotion table
-- Description: Create the canonical user-scoped emotion snapshot table in soulvai2 schema

CREATE SCHEMA IF NOT EXISTS soulvai2;

CREATE TABLE IF NOT EXISTS soulvai2.alan_private_emotion (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  snapshot JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_private_emotion_updated
  ON soulvai2.alan_private_emotion (updated_at DESC);
