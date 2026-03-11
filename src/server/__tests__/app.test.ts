import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AlanConfig } from '../../types/actions.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../../types/actions.js';
import { createServerAppRuntime } from '../app.js';

let workspacePath: string;
let consoleDistPath: string;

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
    agent_id: 'server-app-test-agent',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
  };
}

describe('createServerAppRuntime', () => {
  beforeEach(() => {
    workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-server-app-'));
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });

    consoleDistPath = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-console-dist-'));
    fs.writeFileSync(
      path.join(consoleDistPath, 'index.html'),
      '<!doctype html><html><head><script src="/assets/app.js"></script><link rel="stylesheet" href="/assets/app.css"></head><body>console ok</body></html>',
      'utf-8',
    );

    process.env.CLAWTI_SERVICE_KEY = 'shared-key';
    delete process.env.ALAN_SERVICE_KEY;
    delete process.env.CLAWTI_PG_URL;
    delete process.env.SOULVAI_PG_URL;
  });

  afterEach(() => {
    delete process.env.ALAN_SERVICE_KEY;
    delete process.env.CLAWTI_SERVICE_KEY;
    fs.rmSync(workspacePath, { recursive: true, force: true });
    fs.rmSync(consoleDistPath, { recursive: true, force: true });
  });

  it('serves api-v1 health publicly and protects config + console', async () => {
    const runtime = createServerAppRuntime({
      config: makeConfig(workspacePath),
      consoleDistPath,
    });

    try {
      const healthRes = await runtime.app.request('http://local/api/v1/health');
      expect(healthRes.status).toBe(200);

      const configUnauthorized = await runtime.app.request('http://local/api/v1/config');
      expect(configUnauthorized.status).toBe(401);

      const configAuthorized = await runtime.app.request('http://local/api/v1/config', {
        headers: { 'x-service-key': 'shared-key' },
      });
      expect(configAuthorized.status).toBe(200);

      const consoleUnauthorized = await runtime.app.request('http://local/console');
      expect(consoleUnauthorized.status).toBe(401);

      const basic = Buffer.from('alan:shared-key').toString('base64');
      const consoleAuthorized = await runtime.app.request('http://local/console', {
        headers: { Authorization: `Basic ${basic}` },
      });
      expect(consoleAuthorized.status).toBe(200);
      const consoleHtml = await consoleAuthorized.text();
      expect(consoleHtml).toContain('console ok');
      expect(consoleHtml).not.toContain('src="/assets/');
      expect(consoleHtml).not.toContain('href="/assets/');
      expect(consoleHtml).toContain('src="/console/assets/app.js"');
      expect(consoleHtml).toContain('href="/console/assets/app.css"');
    } finally {
      runtime.destroy();
    }
  });

  it('mounts soulvai and soulvai2 health routes when only ALAN_PG_URL is configured', async () => {
    process.env.ALAN_PG_URL = 'postgres://example.test/unified';

    const runtime = createServerAppRuntime({
      config: makeConfig(workspacePath),
      consoleDistPath,
    });

    try {
      const soulvaiRes = await runtime.app.request('http://local/soulvai/health');
      const soulvai2Res = await runtime.app.request('http://local/soulvai2/health');

      expect(soulvaiRes.status).toBe(200);
      await expect(soulvaiRes.json()).resolves.toEqual({
        status: 'ok',
        mode: 'soulvai-pg',
      });

      expect(soulvai2Res.status).toBe(200);
      await expect(soulvai2Res.json()).resolves.toEqual({
        status: 'ok',
        mode: 'soulvai2-pg',
      });
    } finally {
      runtime.destroy();
      delete process.env.ALAN_PG_URL;
    }
  });
});
