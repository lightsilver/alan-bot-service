import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AlanEngine } from '../engine.js';
import type { AlanConfig } from '../../types/actions.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../../types/actions.js';

let tmpDir: string;

function makeConfig(workspacePath: string): AlanConfig {
  return {
    port: 3099,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:19991',
    system2_base_url: 'http://localhost:19992',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'engine-proactive-test',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
  };
}

describe('AlanEngine proactive sink', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-engine-proactive-'));
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('pushProactiveMessage forwards payload to sink', () => {
    const queued: Array<{
      characterId: string;
      content: string;
      triggerReason?: string;
      triggerType?: string;
    }> = [];
    const engine = new AlanEngine(
      makeConfig(tmpDir),
      {
        proactiveSink: {
          enqueue(msg) {
            queued.push(msg);
          },
        },
      },
    );

    engine.pushProactiveMessage('I missed you today.', {
      triggerReason: 'idle gap=8h',
      triggerType: 'idle',
    });

    expect(queued).toHaveLength(1);
    expect(queued[0].characterId).toBe('engine-proactive-test');
    expect(queued[0].content).toContain('missed you');
    expect(queued[0].triggerType).toBe('idle');

    engine.destroy();
  });
});
