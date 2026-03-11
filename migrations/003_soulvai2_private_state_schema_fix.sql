-- Migration: Soulvai2 private/shared/collective state corrective schema
-- Description: Create the canonical soulvai2-scoped private and collective tables
-- Notes:
--   - 002 was shipped with clawti.* targets by mistake.
--   - 003 is the corrective additive migration for direct PG clients and existing environments.

CREATE SCHEMA IF NOT EXISTS soulvai2;

CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_facts (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.7,
  source TEXT,
  updated_at TEXT NOT NULL,
  expires_at TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, user_id, id),
  UNIQUE (workspace_key, user_id, key)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_private_memory_facts_scope_updated
  ON soulvai2.alan_private_memory_facts (workspace_key, user_id, row_updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_episodes (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  id INTEGER NOT NULL,
  summary TEXT NOT NULL,
  salience DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TEXT NOT NULL,
  last_recalled_at TEXT,
  source TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_private_memory_episodes_scope_updated
  ON soulvai2.alan_private_memory_episodes (workspace_key, user_id, row_updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_affective_traces (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  id INTEGER NOT NULL,
  emotion TEXT NOT NULL,
  valence DOUBLE PRECISION NOT NULL,
  intensity DOUBLE PRECISION NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  source TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_private_memory_affective_scope_updated
  ON soulvai2.alan_private_memory_affective_traces (workspace_key, user_id, row_updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_commitments (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  id INTEGER NOT NULL,
  content TEXT NOT NULL,
  due_at TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  source TEXT,
  last_reminded_at TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, user_id, id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_private_memory_commitments_scope_updated
  ON soulvai2.alan_private_memory_commitments (workspace_key, user_id, row_updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_private_fault_state (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_private_fault_state_scope_updated
  ON soulvai2.alan_private_fault_state (workspace_key, user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_goal_user_state (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_goal_user_state_scope_updated
  ON soulvai2.alan_goal_user_state (workspace_key, user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_proactive_user_runtime (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  state JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_proactive_user_runtime_scope_updated
  ON soulvai2.alan_proactive_user_runtime (workspace_key, user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_proactive_user_messages (
  id TEXT PRIMARY KEY,
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  character_id TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  is_muted BOOLEAN NOT NULL DEFAULT FALSE,
  trigger_reason TEXT,
  trigger_type TEXT,
  trigger_confidence DOUBLE PRECISION,
  trigger_rank INTEGER,
  trigger_metadata JSONB,
  goal_context JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_proactive_user_messages_scope_created
  ON soulvai2.alan_proactive_user_messages (workspace_key, user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_soulvai2_proactive_user_messages_scope_unread
  ON soulvai2.alan_proactive_user_messages (workspace_key, user_id, is_read, is_muted, created_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_collective_event_log (
  id TEXT PRIMARY KEY,
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  actor_user_id TEXT,
  event_type TEXT NOT NULL,
  visibility TEXT NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_collective_event_log_workspace_created
  ON soulvai2.alan_collective_event_log (workspace_key, created_at DESC);

CREATE TABLE IF NOT EXISTS soulvai2.alan_collective_snapshot (
  workspace_key TEXT PRIMARY KEY REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  snapshot JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_soulvai2_collective_snapshot_updated
  ON soulvai2.alan_collective_snapshot (updated_at DESC);

