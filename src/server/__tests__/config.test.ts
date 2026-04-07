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

  it('floors S2 max tokens for gpt-5 openai runtime while keeping explicit thinking override untouched', async () => {
    process.env.ALAN_S2_MODEL = 'gpt-5.4';
    process.env.ALAN_S2_API_FORMAT = 'openai';
    process.env.ALAN_S2_MAX_TOKENS = '800';
    process.env.ALAN_S2_ENABLE_THINKING = 'false';

    const { loadConfig } = await import('../config.js');
    const config = loadConfig();

    expect(config.system2_model).toBe('gpt-5.4');
    expect(config.system2_api_format).toBe('openai');
    expect(config.s2_max_tokens).toBe(4000);
    expect(process.env.ALAN_S2_ENABLE_THINKING).toBe('false');

    delete process.env.ALAN_S2_API_FORMAT;
    delete process.env.ALAN_S2_MAX_TOKENS;
    delete process.env.ALAN_S2_ENABLE_THINKING;
  });

  it('splits runtime config into provider-aware model endpoints and non-model settings', async () => {
    process.env.ALAN_S1_BASE_URL = 'http://s1.local';
    process.env.ALAN_S1_MODEL = 's1-model';
    process.env.ALAN_S1_API_FORMAT = 'anthropic';
    process.env.ALAN_S2_BASE_URL = 'http://s2.local';
    process.env.ALAN_S2_MODEL = 's2-model';
    process.env.ALAN_S2_API_FORMAT = 'openai';
    process.env.ALAN_IMPORT_LLM_API_FORMAT = 'openai';
    process.env.ALAN_PARSE_LLM_BASE_URL = 'http://parse.local';
    process.env.ALAN_PARSE_LLM_MODEL = 'parse-model';
    process.env.ALAN_DEBUG_MODE = 'true';
    process.env.ALAN_EXPLICIT_SEGMENT_CONTRACT = 'false';
    process.env.ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW = 'true';

    const { loadRuntimeConfig } = await import('../config.js');
    const runtime = loadRuntimeConfig();

    expect(runtime.modelEndpoints.system1).toMatchObject({
      role: 'system1',
      provider: 'anthropic',
      apiFormat: 'anthropic',
      baseUrl: 'http://s1.local',
      model: 's1-model',
    });
    expect(runtime.modelEndpoints.system2).toMatchObject({
      role: 'system2',
      provider: 'openai',
      apiFormat: 'openai',
      baseUrl: 'http://s2.local',
      model: 's2-model',
    });
    expect(runtime.modelEndpoints.parse_llm).toMatchObject({
      role: 'parse_llm',
      provider: 'openai',
      apiFormat: 'openai',
      baseUrl: 'http://parse.local',
      model: 'parse-model',
    });
    expect(runtime.nonModel).toMatchObject({
      debugMode: true,
      explicitSegmentContract: false,
      fullPathBehaviorContextView: true,
    });

    delete process.env.ALAN_S1_API_FORMAT;
    delete process.env.ALAN_IMPORT_LLM_API_FORMAT;
    delete process.env.ALAN_PARSE_LLM_BASE_URL;
    delete process.env.ALAN_PARSE_LLM_MODEL;
    delete process.env.ALAN_DEBUG_MODE;
    delete process.env.ALAN_EXPLICIT_SEGMENT_CONTRACT;
    delete process.env.ALAN_FULL_PATH_BEHAVIOR_CONTEXT_VIEW;
  });
});
