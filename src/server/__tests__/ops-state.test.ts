import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hasOpsPgMock = vi.fn();
const opsQueryMock = vi.fn();
const opsQueryOneMock = vi.fn();

vi.mock('../../storage/pg/ops-pg.js', () => ({
  hasOpsPg: () => hasOpsPgMock(),
  opsQuery: (...args: unknown[]) => opsQueryMock(...args),
  opsQueryOne: (...args: unknown[]) => opsQueryOneMock(...args),
}));

import {
  applyConfigOverridesToConfig,
  loadConfigOverrides,
  saveConfigOverrides,
} from '../ops-state.js';
import type { AlanConfig } from '../../types/actions.js';

let workspacePath: string;

function makeScope() {
  return {
    scopeKey: 'tenant-test-agent-default',
    workspacePath,
  };
}

function makeConfig(): AlanConfig {
  return {
    port: 7090,
    workspace_path: workspacePath,
    system1_base_url: 'https://env-s1.example/v1',
    system2_base_url: 'https://env-s2.example/v1',
    system1_model: 'env-s1-model',
    system2_model: 'env-s2-model',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'ops-state-test',
    fire_threshold: 0.15,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: {
      text_scanner: 0.4,
      semantic_scorer: 0.3,
      state_evaluator: 0.2,
      temporal_evaluator: 0.1,
    },
    wi_activation_threshold: 0.5,
    s2_max_tokens: 4000,
    character_language: 'zh',
  };
}

describe('ops-state', () => {
  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-ops-state-'));
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
    hasOpsPgMock.mockReset();
    opsQueryMock.mockReset();
    opsQueryOneMock.mockReset();
    opsQueryMock.mockResolvedValue([]);
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('falls back to file-backed config when PG is unavailable', async () => {
    hasOpsPgMock.mockReturnValue(false);

    fs.writeFileSync(
      path.join(workspacePath, 'config.json'),
      JSON.stringify({ fire_threshold: 0.77 }, null, 2),
      'utf-8',
    );

    await expect(loadConfigOverrides(makeScope())).resolves.toEqual({ fire_threshold: 0.77 });
  });

  it('prefers PG-backed config and mirrors it into the workspace cache', async () => {
    hasOpsPgMock.mockReturnValue(true);
    opsQueryOneMock.mockResolvedValueOnce({
      config: { fire_threshold: 0.42, character_language: 'ja' },
    });

    const overrides = await loadConfigOverrides(makeScope());

    expect(overrides).toEqual({ fire_threshold: 0.42, character_language: 'ja' });
    const mirrored = JSON.parse(
      fs.readFileSync(path.join(workspacePath, 'config.json'), 'utf-8'),
    ) as Record<string, unknown>;
    expect(mirrored).toEqual({ fire_threshold: 0.42, character_language: 'ja' });
  });

  it('promotes file-backed config into soulvai2 PG overrides when no row exists yet', async () => {
    hasOpsPgMock.mockReturnValue(true);
    opsQueryOneMock.mockResolvedValue(null);
    fs.writeFileSync(
      path.join(workspacePath, 'config.json'),
      JSON.stringify({ fire_threshold: 0.91 }, null, 2),
      'utf-8',
    );

    const overrides = await loadConfigOverrides(makeScope());

    expect(overrides).toEqual({ fire_threshold: 0.91 });
    expect(
      opsQueryMock.mock.calls.some((call) => String(call[0]).includes('INSERT INTO soulvai2.alan_config_overrides')),
    ).toBe(true);
    expect(
      opsQueryMock.mock.calls.some((call) => String(call[0]).includes('public.alan_config_overrides')),
    ).toBe(false);
  });

  it('saves config overrides to the workspace cache even when PG is disabled', async () => {
    hasOpsPgMock.mockReturnValue(false);

    await saveConfigOverrides(makeScope(), {
      fire_threshold: 0.55,
      output_style: 'casual',
    });

    const mirrored = JSON.parse(
      fs.readFileSync(path.join(workspacePath, 'config.json'), 'utf-8'),
    ) as Record<string, unknown>;
    expect(mirrored).toEqual({
      fire_threshold: 0.55,
      output_style: 'casual',
    });
  });

  it('filters model-selection keys out of restored overrides so env stays authoritative', () => {
    const config = makeConfig();

    applyConfigOverridesToConfig(config, {
      fire_threshold: 0.88,
      system1_model: 'pg-s1-model',
      system2_model: 'pg-s2-model',
      system1_base_url: 'https://pg-s1.example/v1',
      system2_base_url: 'https://pg-s2.example/v1',
    });

    expect(config.fire_threshold).toBe(0.88);
    expect(config.system1_model).toBe('env-s1-model');
    expect(config.system2_model).toBe('env-s2-model');
    expect(config.system1_base_url).toBe('https://env-s1.example/v1');
    expect(config.system2_base_url).toBe('https://env-s2.example/v1');
  });
});
