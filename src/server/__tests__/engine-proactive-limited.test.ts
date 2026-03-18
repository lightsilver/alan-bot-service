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

function makeOpenAIStreamingResponse(chunks: string[], usage = { prompt_tokens: 12, completion_tokens: 6 }): Response {
  const body = chunks
    .map((text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
    .join('')
    + `data: ${JSON.stringify({ choices: [{ finish_reason: 'stop' }], usage })}\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
    },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('AlanEngine proactive limited wiring', () => {
  it('admits proactive_authorized into limited mode and commits only send-side state', async () => {
    workspacePath = createTempWorkspace('alan-engine-proactive-limited-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({ system2_api_format: 'openai' } as any),
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.temporal_context.last_user_message_at = '2026-03-09T10:05:00.000Z';
    pre.temporal_context.last_state_settled_at = '2026-03-09T10:00:00.000Z';
    pre.temporal_context.turn_count = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.[SPLIT]No rush.'])));

    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-proactive-limited',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy proactive placeholder', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:40:00.000Z',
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
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:40:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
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
      timestamp: '2026-03-09T10:40:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        proactive_trigger: 'idle',
        proactive_reason: 'idle gap=8.0h',
        proactive_confidence: 0.82,
      },
    });

    expect(result.reply).toBe('You crossed my mind.\n\n---\n\nNo rush.');
    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.proactive).toEqual({
      authorization_present: true,
      runtime_policy_authorized: true,
      consent_allowed: true,
      await_stack_clear: true,
    });
    expect(result.kernel_entry?.limited_act_type).toBe('low_pressure_checkin');
    expect(result.kernel_entry?.limited_rule_id).toBe('proactive_low_pressure_checkin');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('validated_passthrough');

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    expect(after.temporal_context.last_user_message_at).toBe('2026-03-09T10:05:00.000Z');
    expect(after.temporal_context.turn_count).toBe(12);
    expect(after.temporal_context.last_character_message_at).toBe('2026-03-09T10:40:00.000Z');

    engine.destroy();
  });

  it('drops proactive_authorized on invalid generated text instead of falling back to a template', async () => {
    workspacePath = createTempWorkspace('alan-engine-proactive-drop-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({ system2_api_format: 'openai' } as any),
    });
    const pre = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    pre.temporal_context.last_user_message_at = '2026-03-09T10:05:00.000Z';
    pre.temporal_context.turn_count = 12;
    await engine.behaviorRuntimeStore.saveState(pre);

    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.'])));

    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-proactive-drop',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy proactive placeholder', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:41:00.000Z',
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
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:41:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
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
      timestamp: '2026-03-09T10:41:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        proactive_trigger: 'idle',
        proactive_reason: 'idle gap=8.0h',
        proactive_confidence: 0.82,
      },
    });

    expect(result.reply).toBeUndefined();
    expect(result.actions).toEqual([]);
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('dropped');
    expect(Array.isArray(result.kernel_entry?.limited_reply_validation_errors)).toBe(true);
    expect((result.kernel_entry?.limited_reply_validation_errors?.length ?? 0)).toBeGreaterThan(0);
    expect(result.kernel_entry?.limited_reply_validation_errors).toContain('proactive_authorized:S2_CONSTRAINT_VIOLATION');
    expect(result.kernel_entry?.limited_s2_source).toBe('dropped');
    expect(result.kernel_entry?.trigger_class).toBe('proactive_authorized');
    expect(result.kernel_entry?.failure_policy?.strategy).toBe('DROP_AND_AUDIT');
    expect(result.kernel_entry?.failure_policy?.failure_node).toBe('S2_CONSTRAINT_VIOLATION');
    expect(result.kernel_entry?.delivery_audit).toEqual({
      attempted: false,
      committed: false,
      outcome: 'dropped_before_delivery',
    });
    expect(result.kernel_entry?.ownership_audit).toEqual({
      asserted: true,
      passed: true,
      stages: ['time_sync'],
    });

    const after = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });
    expect(after.temporal_context.last_user_message_at).toBe('2026-03-09T10:05:00.000Z');
    expect(after.temporal_context.turn_count).toBe(12);
    expect(after.temporal_context.last_character_message_at).toBeNull();

    engine.destroy();
  });

  it('keeps a pending retelling hook when proactive delivery drops before commit', async () => {
    workspacePath = createTempWorkspace('alan-engine-proactive-retelling-drop-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: 'normal character',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({ system2_api_format: 'openai' } as any),
    });
    await engine.publicLifeStore.saveRetellingHook({
      hook_id: 'hook-proactive-drop',
      character_id: path.basename(workspacePath),
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-proactive-drop',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed quietly',
      tellable_summary: 'brought back a small thing',
      retelling_pressure: 'low',
      created_at: '2026-03-09T10:30:00.000Z',
      consumed: false,
    });

    vi.stubGlobal('fetch', vi.fn(async () => makeOpenAIStreamingResponse(['You crossed my mind.'])));

    const fakeRun = vi.fn().mockResolvedValue({
      trace_id: 'trace-proactive-retelling-drop',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'legacy proactive placeholder', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-09T10:41:00.000Z',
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
      emotion: { current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 }, suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null }, last_interaction: '2026-03-09T10:41:00.000Z', session_start: '2026-03-09T10:00:00.000Z' },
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
      timestamp: '2026-03-09T10:41:00.000Z',
      metadata: {
        client_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
        proactive_trigger: 'idle',
        proactive_reason: 'idle gap=8.0h',
        proactive_confidence: 0.82,
      },
    });

    expect(result.kernel_entry?.limited_act_type).toBe('retelling_update');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('dropped');
    expect(result.kernel_entry?.limited_reply_validation_errors).toContain('proactive_authorized:S2_CONSTRAINT_VIOLATION');
    expect(result.kernel_entry?.delivery_audit?.outcome).toBe('dropped_before_delivery');
    expect(result.kernel_entry?.failure_policy?.strategy).toBe('DROP_AND_AUDIT');
    expect(result.kernel_entry?.ownership_audit?.stages).toEqual(['time_sync']);
    const pendingAfter = await engine.publicLifeStore.loadPendingRetellingHooks(path.basename(workspacePath), 'user-a');
    expect(pendingAfter).toHaveLength(1);

    engine.destroy();
  });
});
