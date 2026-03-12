import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { createTestAlanEngine } from '../../testkit/engine-factory.js';

let workspacePath = '';

function writeFile(relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

afterEach(() => {
  vi.restoreAllMocks();
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('AlanEngine domain policy wiring', () => {
  it('blocks proactive_authorized when creator-adult policy requires consent and proactive intimacy is not allowed', async () => {
    workspacePath = createTempWorkspace('alan-engine-domain-policy-proactive-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-domain-policy-proactive',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy proactive placeholder', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-12T10:40:00.000Z',
        trigger: 'proactive_authorized',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-12T10:40:00.000Z', session_start: '2026-03-12T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'gentle_safe_reach_out', importance: 0.58 },
        emotional_interpretation: { joy: 0.2, trust: 0.2, longing: 0.1, anxiety: 0, sadness: 0, anger: 0 },
        cognitive_projection: 'gentle_safe_reach_out',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy proactive placeholder',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'proactive_authorized' as any,
      content: '[ProactiveTrigger:idle] idle gap=8.0h',
      timestamp: '2026-03-12T10:40:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
        proactive_trigger: 'idle',
        proactive_reason: 'idle gap=8.0h',
        proactive_confidence: 0.82,
        creator_consent: {
          proactive_intimacy_allowed: false,
          explicit_content_allowed: false,
        },
      },
    });

    expect(result.kernel_entry?.accepted).toBe(false);
    expect(result.kernel_entry?.reject_reasons).toEqual(['policy_blocked']);
    expect(result.kernel_entry?.domain_policy?.boundary_blocked).toBe(true);
    expect(result.kernel_entry?.domain_policy?.boundary_reason).toBe('proactive_intimacy_blocked');
    expect(result.kernel_entry?.domain_policy?.semantic_frame).toBe('creator_bounded');
    expect(result.kernel_entry?.domain_policy?.persona_fidelity_lock).toBe(false);
    engine.destroy();
  });

  it('lets domain policy normalize a disallowed act before limited s2 matters', async () => {
    workspacePath = createTempWorkspace('alan-engine-domain-policy-planner-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-domain-policy-planner',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy protest placeholder', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-12T10:41:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-12T10:41:00.000Z', session_start: '2026-03-12T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.6 },
        emotional_interpretation: { joy: 0, trust: 0.08, longing: 0.03, anxiety: 0.02, sadness: 0.04, anger: 0.03 },
        cognitive_projection: 'quietly pushing back because this did not sit right, but staying in contact',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy protest placeholder',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'that did not sit right with me',
      timestamp: '2026-03-12T10:41:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'therapeutic_support',
      },
    });

    expect(result.kernel_entry?.domain_policy?.domain_profile).toBe('therapeutic_support');
    expect(result.kernel_entry?.domain_policy?.semantic_frame).toBe('supportive_guarded');
    expect(result.kernel_entry?.domain_policy?.blocked_tone_tags).toContain('sexualized');
    expect(result.kernel_entry?.limited_act_type).toBe('closure');
    engine.destroy();
  });

  it('drops and audits user-message limited entry when hard boundary pre-check blocks explicit content intent', async () => {
    workspacePath = createTempWorkspace('alan-engine-domain-policy-hard-boundary-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-domain-policy-hard-boundary',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy explicit placeholder', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-12T10:42:00.000Z',
        trigger: 'user_message',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: { value: 0.5, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 0.5, fired: true },
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-12T10:42:00.000Z', session_start: '2026-03-12T10:00:00.000Z' },
      system1: {
        event_classification: { type: 'user_message', importance: 0.92 },
        emotional_interpretation: { joy: 0, trust: 0.04, longing: 0.18, anxiety: 0.02, sadness: 0, anger: 0 },
        cognitive_projection: 'sexual explicit escalation',
        wi_expansion: [],
        impulse_narrative: 'charged',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy explicit placeholder',
      stream: undefined,
      segments: undefined,
      delivery_mode: 'single',
    });
    (engine as any).pipeline.run = fakeRun;

    const result = await engine.run({
      trigger: 'user_message',
      content: 'let us get explicit',
      timestamp: '2026-03-12T10:42:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
    });

    expect(result.reply).toBeUndefined();
    expect(result.actions).toEqual([]);
    expect(result.kernel_entry?.domain_policy?.boundary_blocked).toBe(true);
    expect(result.kernel_entry?.domain_policy?.boundary_reason).toBe('explicit_content_blocked');
    expect(result.kernel_entry?.failure_policy).toMatchObject({
      failure_node: 'PRECHECK_FAILED',
      strategy: 'DROP_AND_AUDIT',
      origin_stage: 'planner',
      audit_reason: 'hard_boundary_violation',
    });
    expect(result.kernel_entry?.delivery_audit?.outcome).toBe('dropped_before_delivery');
    engine.destroy();
  });
});
