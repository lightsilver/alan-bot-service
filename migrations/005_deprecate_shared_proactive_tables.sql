DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'soulvai2'
      AND table_name = 'alan_proactive_messages'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'soulvai2'
      AND table_name = 'alan_proactive_messages_bak'
  ) THEN
    ALTER TABLE soulvai2.alan_proactive_messages RENAME TO alan_proactive_messages_bak;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'soulvai2'
      AND table_name = 'alan_proactive_runtime'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'soulvai2'
      AND table_name = 'alan_proactive_runtime_bak'
  ) THEN
    ALTER TABLE soulvai2.alan_proactive_runtime RENAME TO alan_proactive_runtime_bak;
  END IF;
END $$;
