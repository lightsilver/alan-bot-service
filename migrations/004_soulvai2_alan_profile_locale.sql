-- Migration: finalize soulvai2 locale kernel storage
-- Description: make locale kernel tables/columns idempotent and backfill source rows.

CREATE SCHEMA IF NOT EXISTS soulvai2;

CREATE TABLE IF NOT EXISTS soulvai2.alan_profile_locale (
  workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE,
  locale TEXT NOT NULL,
  is_source BOOLEAN NOT NULL DEFAULT FALSE,
  identity TEXT NOT NULL DEFAULT '',
  soul TEXT NOT NULL DEFAULT '',
  card_data JSONB,
  preset JSONB,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_key, locale)
);

ALTER TABLE soulvai2.alan_profile_locale
  ADD COLUMN IF NOT EXISTS is_source BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE soulvai2.alan_profile_locale
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP NOT NULL DEFAULT NOW();

ALTER TABLE soulvai2.alan_profile_locale
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();

ALTER TABLE soulvai2.alan_wi_entry
  ADD COLUMN IF NOT EXISTS locale TEXT;

ALTER TABLE soulvai2.vibe_relationship
  ADD COLUMN IF NOT EXISTS last_active_locale TEXT;

CREATE INDEX IF NOT EXISTS alan_profile_locale_source_idx
  ON soulvai2.alan_profile_locale (workspace_key, is_source);

CREATE INDEX IF NOT EXISTS alan_wi_entry_workspace_locale_idx
  ON soulvai2.alan_wi_entry (workspace_key, locale);

INSERT INTO soulvai2.alan_profile_locale (
  workspace_key,
  locale,
  is_source,
  identity,
  soul,
  card_data,
  preset,
  created_at,
  updated_at
)
SELECT
  p.workspace_key,
  COALESCE(
    NULLIF(REGEXP_REPLACE(LOWER(vac.locale), '[_-].*$', ''), ''),
    NULLIF(REGEXP_REPLACE(LOWER(COALESCE(p.card_data ->> 'detected_language', '')), '[_-].*$', ''), ''),
    NULLIF(REGEXP_REPLACE(LOWER(COALESCE(a.metadata::jsonb ->> 'locale', '')), '[_-].*$', ''), ''),
    CASE
      WHEN a.name ~ '[一-龥]' THEN 'zh'
      ELSE 'en'
    END
  ) AS locale,
  TRUE AS is_source,
  p.identity,
  p.soul,
  p.card_data,
  p.preset,
  NOW(),
  COALESCE(p.updated_at, NOW())
FROM soulvai2.alan_profile p
LEFT JOIN soulvai2.vibe_agent a
  ON a.workspace_key = p.workspace_key
LEFT JOIN LATERAL (
  SELECT c.locale
  FROM soulvai2.vibe_agent_content c
  WHERE c.agent_id = a.id
    AND c.is_source = TRUE
  ORDER BY c.updated_at DESC NULLS LAST, c.created_at ASC
  LIMIT 1
) vac ON TRUE
ON CONFLICT (workspace_key, locale) DO UPDATE
SET is_source = EXCLUDED.is_source,
    identity = EXCLUDED.identity,
    soul = EXCLUDED.soul,
    card_data = EXCLUDED.card_data,
    preset = EXCLUDED.preset,
    updated_at = EXCLUDED.updated_at;

UPDATE soulvai2.vibe_relationship vr
SET last_active_locale = src.locale
FROM (
  SELECT apl.workspace_key, apl.locale
  FROM soulvai2.alan_profile_locale apl
  WHERE apl.is_source = TRUE
) src
JOIN soulvai2.vibe_agent va
  ON va.workspace_key = src.workspace_key
WHERE vr.agent_id = va.id
  AND vr.last_active_locale IS NULL;
