import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationPath = path.resolve(
  process.cwd(),
  'migrations',
  '006_soulvai2_private_emotion.sql',
);

describe('soulvai2 private emotion migration schema', () => {
  it('declares the expected private emotion table in soulvai2 schema', () => {
    expect(fs.existsSync(migrationPath)).toBe(true);

    const sql = fs.readFileSync(migrationPath, 'utf-8');

    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS soulvai2');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_emotion');
    expect(sql).toContain('workspace_key TEXT NOT NULL REFERENCES soulvai2.vibe_agent(workspace_key) ON DELETE CASCADE');
    expect(sql).toContain('user_id TEXT NOT NULL');
    expect(sql).toContain('snapshot JSONB NOT NULL');
    expect(sql).toContain('version INTEGER NOT NULL DEFAULT 1');
    expect(sql).toContain('updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()');
    expect(sql).toContain('PRIMARY KEY (workspace_key, user_id)');
    expect(sql).not.toContain('CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion');
  });
});
