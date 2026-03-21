import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(process.cwd(), 'src', 'storage', 'pg');

const checks = [
  {
    file: 'goals-pg.ts',
    banned: [
      'CREATE TABLE IF NOT EXISTS clawti.alan_goal_user_state',
    ],
  },
  {
    file: 'clawti-faults-pg.ts',
    banned: [
      'CREATE TABLE IF NOT EXISTS clawti.alan_private_fault_state',
    ],
  },
  {
    file: 'proactive-pg.ts',
    banned: [
      'CREATE TABLE IF NOT EXISTS clawti.alan_proactive_user_runtime',
      'CREATE TABLE IF NOT EXISTS clawti.alan_proactive_user_messages',
    ],
  },
  {
    file: 'clawti-memory-pg.ts',
    banned: [
      'CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_facts',
      'CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_episodes',
      'CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_affective_traces',
      'CREATE TABLE IF NOT EXISTS clawti.alan_private_memory_commitments',
    ],
  },
  {
    file: 'clawti-emotion-pg.ts',
    banned: [
      'CREATE TABLE IF NOT EXISTS clawti.alan_private_emotion',
    ],
  },
  {
    file: 'behavior-state-pg.ts',
    banned: [
      'CREATE TABLE IF NOT EXISTS clawti.alan_behavior_state',
    ],
  },
];

describe('runtime ddl guard', () => {
  it('does not recreate migration-managed soulvai2 private-state tables at runtime', () => {
    for (const check of checks) {
      const source = fs.readFileSync(path.join(root, check.file), 'utf-8');
      for (const banned of check.banned) {
        expect(source).not.toContain(banned);
      }
    }
  });
});
