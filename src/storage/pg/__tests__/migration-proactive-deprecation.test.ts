import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationPath = path.resolve(
  process.cwd(),
  'migrations',
  '005_deprecate_shared_proactive_tables.sql',
);

describe('shared proactive table deprecation migration', () => {
  it('renames legacy shared proactive tables to *_bak', () => {
    expect(fs.existsSync(migrationPath)).toBe(true);

    const sql = fs.readFileSync(migrationPath, 'utf-8');

    expect(sql).toContain('ALTER TABLE soulvai2.alan_proactive_messages RENAME TO alan_proactive_messages_bak');
    expect(sql).toContain('ALTER TABLE soulvai2.alan_proactive_runtime RENAME TO alan_proactive_runtime_bak');
  });
});
