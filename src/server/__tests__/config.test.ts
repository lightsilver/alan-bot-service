import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('loadConfig workspace aliases', () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-config-root-'));
    delete process.env.ALAN_WORKSPACE;
    delete process.env.ALAN_WORKSPACE_ROOT;
  });

  afterEach(() => {
    delete process.env.ALAN_WORKSPACE;
    delete process.env.ALAN_WORKSPACE_ROOT;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('prefers ALAN_WORKSPACE_ROOT over ALAN_WORKSPACE', async () => {
    process.env.ALAN_WORKSPACE = path.join(tempRoot, 'legacy-workspace');
    process.env.ALAN_WORKSPACE_ROOT = path.join(tempRoot, 'root-workspace');

    const { loadConfig } = await import('../config.js');
    const config = loadConfig();

    expect(config.workspace_path).toBe(path.join(tempRoot, 'root-workspace'));
  });
});
