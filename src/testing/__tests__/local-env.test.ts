import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyRepoLocalEnv, readRepoLocalEnv } from '../local-env.js';

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-local-env-'));
  fs.writeFileSync(
    path.join(repoRoot, 'package.json'),
    JSON.stringify({ name: 'local-env-test', type: 'module' }, null, 2),
    'utf-8',
  );
  tempDirs.push(repoRoot);
  return repoRoot;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('local env loader', () => {
  it('reads repo-root .env.local values', () => {
    const repoRoot = makeTempRepo();
    fs.writeFileSync(
      path.join(repoRoot, '.env.local'),
      [
        'ALAN_S1_MODEL=gemini-test',
        'ALAN_S2_MODEL="claude-test"',
        'export CLAWTI_PG_URL=postgresql://example.test/postgres?schema=soulvai2',
      ].join('\n'),
      'utf-8',
    );

    expect(readRepoLocalEnv({ repoRoot })).toEqual({
      repoRoot,
      envFilePath: path.join(repoRoot, '.env.local'),
      envFileValues: {
        ALAN_S1_MODEL: 'gemini-test',
        ALAN_S2_MODEL: 'claude-test',
        CLAWTI_PG_URL: 'postgresql://example.test/postgres?schema=soulvai2',
      },
    });
  });

  it('backfills missing process env values from .env.local without overriding explicit env', () => {
    const repoRoot = makeTempRepo();
    fs.writeFileSync(
      path.join(repoRoot, '.env.local'),
      [
        'ALAN_S1_MODEL=gemini-test',
        'ALAN_S2_MODEL=claude-test',
        'ALAN_SERVICE_KEY=from-file',
      ].join('\n'),
      'utf-8',
    );

    const env: NodeJS.ProcessEnv = {
      ALAN_S2_MODEL: 'explicit-s2',
    };

    const result = applyRepoLocalEnv({ repoRoot, env });

    expect(result.appliedKeys).toEqual(['ALAN_S1_MODEL', 'ALAN_SERVICE_KEY']);
    expect(env.ALAN_S1_MODEL).toBe('gemini-test');
    expect(env.ALAN_S2_MODEL).toBe('explicit-s2');
    expect(env.ALAN_SERVICE_KEY).toBe('from-file');
  });

  it('throws when .env.local is required but missing', () => {
    const repoRoot = makeTempRepo();

    expect(() => applyRepoLocalEnv({ repoRoot, env: {}, required: true })).toThrow(
      `Missing required .env.local at ${path.join(repoRoot, '.env.local')}`,
    );
  });
});
