ALTER TABLE IF EXISTS clawti.alan_proactive_user_messages
  ADD COLUMN IF NOT EXISTS display_segments JSONB;

ALTER TABLE IF EXISTS soulvai2.alan_proactive_user_messages
  ADD COLUMN IF NOT EXISTS display_segments JSONB;
