import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../../types/actions.js';
import type { AlanConfig } from '../../types/actions.js';

const loadConfigOverridesMock = vi.fn();
const loadModelRegistryMock = vi.fn();

vi.mock('../ops-state.js', async () => {
  const actual = await vi.importActual<typeof import('../ops-state.js')>('../ops-state.js');
  return {
    ...actual,
    loadConfigOverrides: (...args: unknown[]) => loadConfigOverridesMock(...args),
    loadModelRegistry: (...args: unknown[]) => loadModelRegistryMock(...args),
  };
});

import { TenantEngineManager } from '../tenant.js';

let workspacePath: string;

function makeConfig(root: string): AlanConfig {
  return {
    port: 3399,
    workspace_path: root,
    system1_base_url: 'http://localhost:19991',
    system2_base_url: 'http://localhost:19992',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'tenant-hydration-test',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
  };
}

describe('TenantEngineManager hydration', () => {
  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-tenant-hydration-'));
    loadConfigOverridesMock.mockReset();
    loadModelRegistryMock.mockReset();
    loadConfigOverridesMock.mockResolvedValue({
      fire_threshold: 0.85,
      character_language: 'ja',
      system1_model: 'hydrated-s1-model',
      system2_model: 'hydrated-s2-model',
      system1_base_url: 'http://hydrated-s1.local',
      system2_base_url: 'http://hydrated-s2.local',
    });
    loadModelRegistryMock.mockResolvedValue({
      models: [{
        id: 's1-active',
        label: 'Hydrated S1',
        base_url: 'http://hydrated-s1.local',
        api_key: 'hydrated-key',
        model_id: 'hydrated-s1-model',
        api_format: 'openai',
        role: 's1',
        added_at: '2026-03-09T00:00:00.000Z',
      }],
      active: { s1: 's1-active' },
    });
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('keeps env-loaded S1/S2 config authoritative while still hydrating non-model overrides once', async () => {
    const manager = new TenantEngineManager(makeConfig(workspacePath));
    const engine = manager.getEngine('user-a');

    expect(engine.config.fire_threshold).toBe(0.1);
    expect(engine.config.system1_model).toBe('test-s1');
    expect(engine.config.system2_model).toBe('test-s2');
    expect(engine.config.system1_base_url).toBe('http://localhost:19991');
    expect(engine.config.system2_base_url).toBe('http://localhost:19992');

    await manager.ensureTenantHydrated('user-a');

    expect(engine.config.fire_threshold).toBe(0.85);
    expect(engine.config.character_language).toBe('ja');
    expect(engine.config.system1_model).toBe('test-s1');
    expect(engine.config.system2_model).toBe('test-s2');
    expect(engine.config.system1_base_url).toBe('http://localhost:19991');
    expect(engine.config.system2_base_url).toBe('http://localhost:19992');
    expect(loadModelRegistryMock).not.toHaveBeenCalled();

    await manager.ensureTenantHydrated('user-a');

    expect(loadConfigOverridesMock).toHaveBeenCalledTimes(1);
    expect(loadModelRegistryMock).toHaveBeenCalledTimes(0);

    manager.destroyAll();
  });
});
