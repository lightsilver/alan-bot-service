import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const migrationPath = path.resolve(
  process.cwd(),
  'migrations',
  '003_soulvai2_private_state_schema_fix.sql',
);

describe('soulvai2 private state migration schema', () => {
  it('declares the expected private and collective tables in soulvai2 schema', () => {
    expect(fs.existsSync(migrationPath)).toBe(true);

    const sql = fs.readFileSync(migrationPath, 'utf-8');

    expect(sql).toContain('CREATE SCHEMA IF NOT EXISTS soulvai2');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_facts');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_episodes');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_affective_traces');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_memory_commitments');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_private_fault_state');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_goal_user_state');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_proactive_user_runtime');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_proactive_user_messages');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_collective_event_log');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS soulvai2.alan_collective_snapshot');
    expect(sql).not.toContain('CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_facts');
  });
});
