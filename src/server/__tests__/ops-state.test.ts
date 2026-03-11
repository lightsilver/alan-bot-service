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
  loadConfigOverrides,
  loadModelRegistry,
  saveConfigOverrides,
  saveModelRegistry,
  type ModelRegistry,
} from '../ops-state.js';

let workspacePath: string;

function makeScope() {
  return {
    scopeKey: 'tenant-test-agent-default',
    workspacePath,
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

  it('falls back to file-backed config and model registry when PG is unavailable', async () => {
    hasOpsPgMock.mockReturnValue(false);

    fs.writeFileSync(
      path.join(workspacePath, 'config.json'),
      JSON.stringify({ fire_threshold: 0.77 }, null, 2),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(workspacePath, 'internal', 'models.json'),
      JSON.stringify({
        models: [{
          id: 'model-s1',
          label: 'S1',
          base_url: 'http://s1.local',
          model_id: 's1-model',
          role: 's1',
          added_at: '2026-03-09T00:00:00.000Z',
        }],
        active: { s1: 'model-s1' },
      }, null, 2),
      'utf-8',
    );

    await expect(loadConfigOverrides(makeScope())).resolves.toEqual({ fire_threshold: 0.77 });
    await expect(loadModelRegistry(makeScope())).resolves.toEqual({
      models: [{
        id: 'model-s1',
        label: 'S1',
        base_url: 'http://s1.local',
        model_id: 's1-model',
        role: 's1',
        added_at: '2026-03-09T00:00:00.000Z',
      }],
      active: { s1: 'model-s1' },
    });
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

  it('promotes file-backed config into PG when no row exists yet', async () => {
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
      opsQueryMock.mock.calls.some((call) => String(call[0]).includes('INSERT INTO public.alan_config_overrides')),
    ).toBe(true);
  });

  it('saves model registry to PG and mirrors it to the workspace cache', async () => {
    hasOpsPgMock.mockReturnValue(true);
    const registry: ModelRegistry = {
      models: [{
        id: 'model-s2',
        label: 'S2',
        base_url: 'http://s2.local',
        api_key: 'secret',
        model_id: 's2-model',
        api_format: 'openai',
        role: 's2',
        added_at: '2026-03-09T00:00:00.000Z',
      }],
      active: { s2: 'model-s2' },
    };

    await saveModelRegistry(makeScope(), registry);

    const mirrored = JSON.parse(
      fs.readFileSync(path.join(workspacePath, 'internal', 'models.json'), 'utf-8'),
    ) as ModelRegistry;
    expect(mirrored).toEqual(registry);
    expect(
      opsQueryMock.mock.calls.some((call) => String(call[0]).includes('INSERT INTO public.alan_model_registry')),
    ).toBe(true);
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
});
