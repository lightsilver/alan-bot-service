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
      triggerConfidence?: number;
      triggerRank?: number;
      triggerMetadata?: Record<string, unknown>;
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
      triggerConfidence: 0.88,
      triggerRank: 1,
      triggerMetadata: { source: 'test' },
    });

    expect(queued).toHaveLength(1);
    expect(queued[0].characterId).toBe('engine-proactive-test');
    expect(queued[0].content).toContain('missed you');
    expect(queued[0].triggerType).toBe('idle');
    expect(queued[0].triggerConfidence).toBe(0.88);
    expect(queued[0].triggerRank).toBe(1);
    expect(queued[0].triggerMetadata?.source).toBe('test');

    engine.destroy();
  });

  it('maps proactive cooldown and quiet-hours config into trigger policy', () => {
    const engine = new AlanEngine(
      {
        ...makeConfig(tmpDir),
        proactive_cooldown_emotion_hours: 1.5,
        proactive_cooldown_idle_hours: 7,
        proactive_cooldown_night_checkin_hours: 10,
        proactive_cooldown_commitment_due_hours: 2.5,
        proactive_quiet_hours_start: 22,
        proactive_quiet_hours_end: 6,
        proactive_quiet_hours_urgent_confidence: 0.95,
      },
      { proactiveSink: { enqueue() {} } },
    );

    const internal = engine as unknown as {
      getTriggerCooldownHours: () => Record<string, number>;
      getQuietHoursPolicy: () => {
        startHour?: number;
        endHour?: number;
        urgentConfidence?: number;
      };
    };

    expect(internal.getTriggerCooldownHours()).toMatchObject({
      emotion: 1.5,
      idle: 7,
      night_checkin: 10,
      commitment_due: 2.5,
    });
    expect(internal.getQuietHoursPolicy()).toMatchObject({
      startHour: 22,
      endHour: 6,
      urgentConfidence: 0.95,
    });

    engine.destroy();
  });

  it('persists proactive runtime policy and reloads from file', () => {
    const engineA = new AlanEngine(
      makeConfig(tmpDir),
      { proactiveSink: { enqueue() {} } },
    );

    const updated = engineA.updateProactivePolicy({
      cooldown_hours_by_type: { emotion: 1.2, idle: 6 },
      quiet_hours: { enabled: false, start_hour: 22, end_hour: 6 },
    });
    expect(updated.cooldown_hours_by_type.emotion).toBe(1.2);
    expect(updated.quiet_hours.enabled).toBe(false);

    const policyPath = path.join(tmpDir, 'internal', 'proactive-policy.json');
    expect(fs.existsSync(policyPath)).toBe(true);
    engineA.destroy();

    const engineB = new AlanEngine(
      makeConfig(tmpDir),
      { proactiveSink: { enqueue() {} } },
    );
    const info = engineB.getProactivePolicyInfo();
    expect(info.file_exists).toBe(true);
    expect(info.policy.cooldown_hours_by_type.emotion).toBe(1.2);
    expect(info.policy.quiet_hours.enabled).toBe(false);
    engineB.destroy();
  });

  it('applies policy template and records audit log', () => {
    const engine = new AlanEngine(
      makeConfig(tmpDir),
      { proactiveSink: { enqueue() {} } },
    );

    const templates = engine.listProactivePolicyTemplates();
    expect(templates.length).toBeGreaterThan(0);

    const applied = engine.applyProactivePolicyTemplate(
      'quiet_mode',
      { actor: 'ops', reason: 'night experiment' },
    );
    expect(applied).not.toBeNull();
    if (!applied) {
      engine.destroy();
      throw new Error('quiet_mode template should exist');
    }
    expect(applied.template_id).toBe('quiet_mode');

    const audit = engine.getProactivePolicyAudit(10);
    expect(audit.length).toBeGreaterThan(0);
    expect(audit[0].action).toBe('apply_template');
    expect(audit[0].template_id).toBe('quiet_mode');
    expect(audit[0].actor).toBe('ops');

    engine.destroy();
  });

  it('evaluates proactive triggers with current runtime policy', () => {
    const engine = new AlanEngine(
      makeConfig(tmpDir),
      { proactiveSink: { enqueue() {} } },
    );

    const nowIso = '2026-03-05T02:00:00.000Z';
    const result = engine.evaluateProactiveNow({
      now_iso: nowIso,
      local_hour: 2,
      hours_since_last_interaction: 6,
      due_commitments: [
        {
          id: 12,
          content: '提醒明早面试',
          due_at: '2026-03-04T23:00:00.000Z',
        },
      ],
    });

    expect(result.now_iso).toBe(nowIso);
    expect(result.winner.type).toBeDefined();
    expect(Array.isArray(result.candidates)).toBe(true);
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.policy.quiet_hours.enabled).toBe(true);
    expect(result.suppression_summary).toBeDefined();

    engine.destroy();
  });

  it('aggregates suppression reasons in evaluation result', () => {
    const engine = new AlanEngine(
      makeConfig(tmpDir),
      { proactiveSink: { enqueue() {} } },
    );

    const result = engine.evaluateProactiveNow({
      now_iso: '2026-03-05T02:00:00.000Z',
      local_hour: 2,
      hours_since_last_interaction: 3,
      due_commitments: [],
      emotion_override: {
        longing: 0.82,
        trust: 0.6,
      },
    });

    expect(result.suppression_summary.total_suppressed).toBeGreaterThan(0);
    expect(result.suppression_summary.by_reason.quiet_hours).toBeGreaterThan(0);
    expect(result.suppression_summary.top_reason).toBe('quiet_hours');

    engine.destroy();
  });
});
