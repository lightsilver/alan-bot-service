import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../../types/actions.js';
import type { AlanConfig } from '../../types/actions.js';
import {
  TenantEngineManager,
  resolveTenantId,
} from '../tenant.js';

let tmpDir: string;

function makeConfig(workspacePath: string): AlanConfig {
  return {
    port: 3399,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:19991',
    system2_base_url: 'http://localhost:19992',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'tenant-test-agent',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
  };
}

describe('tenant helpers', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-tenant-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resolveTenantId prioritizes explicit tenant/client headers', () => {
    const tenantHeaders = new Headers({
      'x-alan-tenant-id': ' Team Alpha ',
      'x-forwarded-for': '1.2.3.4',
    });
    expect(resolveTenantId(tenantHeaders)).toBe('team-alpha');

    const clientHeaders = new Headers({
      'x-alan-client-id': 'Laptop_01',
    });
    expect(resolveTenantId(clientHeaders)).toBe('client-laptop-01');
  });

  it('TenantEngineManager creates isolated workspaces per tenant', () => {
    const manager = new TenantEngineManager(makeConfig(tmpDir));
    const engineA = manager.getEngine('user-a');
    const engineB = manager.getEngine('user-b');
    const engineAAgain = manager.getEngine('user-a');

    expect(engineA).not.toBe(engineB);
    expect(engineAAgain).toBe(engineA);
    expect(engineA.config.workspace_path).toContain(path.join('tenants', 'user-a'));
    expect(engineB.config.workspace_path).toContain(path.join('tenants', 'user-b'));
    expect(engineA.config.workspace_path).not.toBe(engineB.config.workspace_path);

    engineA.destroy();
    engineB.destroy();
  });
});
