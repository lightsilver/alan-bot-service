-- Migration: Add clawti integration tables
-- Description: Creates tables for clawti emotion state, memory, and world info in alan-bot-service database

-- Emotion state table
CREATE TABLE IF NOT EXISTS clawti_emotion_state (
  workspace_key TEXT PRIMARY KEY,
  snapshot JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Memory tables (structured memory storage)
CREATE TABLE IF NOT EXISTS clawti_memory_facts (
  workspace_key TEXT NOT NULL,
  id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL DEFAULT 0.7,
  source TEXT,
  updated_at TEXT NOT NULL,
  expires_at TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, id),
  UNIQUE (workspace_key, key)
);

CREATE TABLE IF NOT EXISTS clawti_memory_episodes (
  workspace_key TEXT NOT NULL,
  id INTEGER NOT NULL,
  summary TEXT NOT NULL,
  salience DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TEXT NOT NULL,
  last_recalled_at TEXT,
  source TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, id)
);

CREATE TABLE IF NOT EXISTS clawti_memory_affective_traces (
  workspace_key TEXT NOT NULL,
  id INTEGER NOT NULL,
  emotion TEXT NOT NULL,
  valence DOUBLE PRECISION NOT NULL,
  intensity DOUBLE PRECISION NOT NULL,
  summary TEXT NOT NULL,
  created_at TEXT NOT NULL,
  source TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, id)
);

CREATE TABLE IF NOT EXISTS clawti_memory_commitments (
  workspace_key TEXT NOT NULL,
  id INTEGER NOT NULL,
  content TEXT NOT NULL,
  due_at TEXT,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  source TEXT,
  last_reminded_at TEXT,
  row_updated_at TEXT NOT NULL,
  PRIMARY KEY (workspace_key, id)
);

-- World Info table
CREATE TABLE IF NOT EXISTS clawti_wi_entry (
  id TEXT PRIMARY KEY,
  workspace_key TEXT NOT NULL,
  keys JSONB NOT NULL DEFAULT '[]'::jsonb,
  content TEXT NOT NULL,
  constant BOOLEAN NOT NULL DEFAULT false,
  embedding JSONB,
  state_conditions JSONB,
  temporal_conditions JSONB,
  priority INTEGER NOT NULL DEFAULT 0,
  enabled BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS clawti_emotion_state_updated_at_idx ON clawti_emotion_state(updated_at);
CREATE INDEX IF NOT EXISTS clawti_memory_facts_workspace_key_idx ON clawti_memory_facts(workspace_key);
CREATE INDEX IF NOT EXISTS clawti_memory_episodes_workspace_key_idx ON clawti_memory_episodes(workspace_key);
CREATE INDEX IF NOT EXISTS clawti_memory_affective_traces_workspace_key_idx ON clawti_memory_affective_traces(workspace_key);
CREATE INDEX IF NOT EXISTS clawti_memory_commitments_workspace_key_idx ON clawti_memory_commitments(workspace_key);
CREATE INDEX IF NOT EXISTS clawti_wi_entry_workspace_key_idx ON clawti_wi_entry(workspace_key);
CREATE INDEX IF NOT EXISTS clawti_wi_entry_enabled_idx ON clawti_wi_entry(enabled);
