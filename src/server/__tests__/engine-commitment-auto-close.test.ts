import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlanEngine } from '../engine.js';
import type { AlanConfig } from '../../types/actions.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../../types/actions.js';
import type { ActionList } from '../../coordinator/types.js';
import { makeEmotionState } from '../../emotion/calculator.js';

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
    agent_id: 'engine-commitment-auto-close-test',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
  };
}

function makePipelineResult(reply = 'ok'): ActionList {
  const now = new Date().toISOString();
  const emotion = makeEmotionState(0.5);
  return {
    trace_id: `trace_${Date.now()}`,
    decision: 'reply',
    actions: [{ type: 'reply', content: reply }],
    metrics: {
      timestamp: now,
      trigger: 'user_message',
      duration_ms: 10,
      system1_ms: 4,
      system2_ms: 6,
      emotion_delta: {},
      wi_activated: 0,
      wi_total: 0,
      actions: ['reply'],
      token_usage: {
        s1_in: 0,
        s1_out: 0,
        s2_in: 0,
        s2_out: 0,
      },
      degraded: false,
    },
    impulse: {
      value: 0.5,
      components: {
        base_impulse: 0.3,
        emotion_urgency: 0.1,
        suppression_pressure: 0.1,
        memory_pressure: 0,
        time_pressure: 0,
        event_importance: 0,
        user_message_increment: 0.1,
      },
      fire_threshold: 0.6,
      fired: false,
    },
    emotion: {
      current: emotion,
      baseline: emotion,
      suppression: {
        count: 0,
        consecutive_hesitate: 0,
        accumulated: 0,
        last_suppress: null,
      },
      last_interaction: now,
      session_start: now,
    },
    system1: {
      event_classification: {
        type: 'casual',
        importance: 0.3,
      },
      emotional_interpretation: {},
      cognitive_projection: '',
      wi_expansion: [],
      impulse_narrative: '',
      memory_consolidation: {
        should_save: false,
        summary: '',
      },
    },
    reply,
  };
}

describe('AlanEngine commitment auto-close', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-engine-commitment-'));
    fs.mkdirSync(path.join(tmpDir, 'internal'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('marks a related open commitment done on completion-style user message', async () => {
    const engine = new AlanEngine(makeConfig(tmpDir));
    engine.structuredMemoryStore.addCommitment('明天去面试，结束后告诉我', {
      dueAt: '2026-03-04T08:00:00.000Z',
      createdAt: '2026-03-03T08:00:00.000Z',
    });

    vi.spyOn(engine.pipeline, 'run').mockResolvedValue(makePipelineResult());
    vi.spyOn(engine.dispatcher, 'dispatch').mockResolvedValue({
      success: true,
      results: [],
      retried: [],
    });

    await engine.run({
      trigger: 'user_message',
      content: '面试完成了，我已经搞定。',
      timestamp: '2026-03-04T10:00:00.000Z',
    });

    const done = engine.structuredMemoryStore.listCommitments({
      status: 'done',
    });
    expect(done).toHaveLength(1);
    expect(done[0].content).toContain('面试');

    engine.destroy();
  });
});
