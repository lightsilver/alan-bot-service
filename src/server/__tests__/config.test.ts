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
    delete process.env.ALAN_S1_BASE_URL;
    delete process.env.ALAN_S1_MODEL;
    delete process.env.ALAN_S2_BASE_URL;
    delete process.env.ALAN_S2_MODEL;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('prefers ALAN_WORKSPACE_ROOT over ALAN_WORKSPACE', async () => {
    process.env.ALAN_WORKSPACE = path.join(tempRoot, 'legacy-workspace');
    process.env.ALAN_WORKSPACE_ROOT = path.join(tempRoot, 'root-workspace');

    const { loadConfig } = await import('../config.js');
    const config = loadConfig();

    expect(config.workspace_path).toBe(path.join(tempRoot, 'root-workspace'));
  });

  it('loads the public-life side-effect mode override', async () => {
    process.env.ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE = 'on';

    const { loadConfig } = await import('../config.js');
    const config = loadConfig();

    expect(config.behavior_public_life_side_effects_mode).toBe('on');

    delete process.env.ALAN_BEHAVIOR_PUBLIC_LIFE_SIDE_EFFECTS_MODE;
  });

  it('takes S1 and S2 selection from env at boot', async () => {
    process.env.ALAN_S1_BASE_URL = 'https://env-s1.example/v1';
    process.env.ALAN_S1_MODEL = 'env-s1-model';
    process.env.ALAN_S2_BASE_URL = 'https://env-s2.example/v1';
    process.env.ALAN_S2_MODEL = 'env-s2-model';

    const { loadConfig } = await import('../config.js');
    const config = loadConfig();

    expect(config.system1_base_url).toBe('https://env-s1.example/v1');
    expect(config.system1_model).toBe('env-s1-model');
    expect(config.system2_base_url).toBe('https://env-s2.example/v1');
    expect(config.system2_model).toBe('env-s2-model');
  });
});
