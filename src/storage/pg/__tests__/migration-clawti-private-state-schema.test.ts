import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationPath = path.resolve(
  process.cwd(),
  'migrations',
  '008_clawti_private_emotion_behavior_state.sql',
);

describe('clawti private state migration schema', () => {
  it('declares the expected clawti private emotion and behavior state tables', () => {
    expect(fs.existsSync(migrationPath)).toBe(true);

    const sql = fs.readFileSync(migrationPath, 'utf-8');

    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS clawti');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS clawti.alan_behavior_state');
    expect(sql).not.toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_emotion');
    expect(sql).not.toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_behavior_state');
  });
});
