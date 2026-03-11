import { describe, expect, it, vi } from 'vitest';
import { finalizeBehaviorTurnStateSettlement } from '../behavior-kernel-state-settlement.js';
import type { ActionList, CoordinatorEvent } from '../../coordinator/types.js';
import { buildKernelDeliveryAudit } from '../behavior-kernel-audit-helpers.js';

describe('finalizeBehaviorTurnStateSettlement', () => {
  it('patches the trace, writes chat history, updates goal runtime, and reschedules proactively', () => {
    const patchById = vi.fn(() => true);
    const getOrCreateSession = vi.fn(() => 'session-42');
    const write = vi.fn();
    const applyEvent = vi.fn(() => ({
      before_active: { primary_goal_id: 'baseline', secondary_goal_id: null, source: 'baseline', primary_prompt_hint: null, secondary_prompt_hint: null },
      active: { primary_goal_id: 'pet_bonding', secondary_goal_id: null, source: 'mission', primary_prompt_hint: 'be warm', secondary_prompt_hint: null },
      switched_to_baseline: false,
      secondary_disabled: false,
      transition: { actor: 'system' },
    }));
    const reschedule = vi.fn();

    const result: ActionList = {
      trace_id: 'trace-1',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'hello there', delivery_mode: 'single' }],
      metrics: {
        timestamp: '2026-03-12T10:00:00.000Z',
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
      impulse: { value: 0.2, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 1, fired: false },
      emotion: {
        current: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 },
        baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.2, trust: 0.6 },
        suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
        last_interaction: '2026-03-12T10:00:00.000Z',
        session_start: '2026-03-12T09:00:00.000Z',
      },
      system1: {
        event_classification: { type: 'user_message', importance: 0.5 },
        emotional_interpretation: {},
        cognitive_projection: '',
        wi_expansion: [],
        impulse_narrative: '',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'hello there',
      delivery_mode: 'single',
      kernel_entry: {
        accepted: true,
        entry_mode: 'limited',
        reject_reasons: [],
        delivery_audit: buildKernelDeliveryAudit('committed'),
        limited_s2_attempted: true,
        limited_s2_act_eligible: true,
        limited_s2_source: 'generated',
        limited_reply_validation_errors: [],
      },
    };
    const enrichedEvent: CoordinatorEvent = {
      trigger: 'user_message',
      content: 'hi',
      timestamp: '2026-03-12T10:00:00.000Z',
      metadata: { any: 'thing' },
    };

    finalizeBehaviorTurnStateSettlement({
      result,
      enrichedEvent,
      prevLastInteraction: '2026-03-12T09:55:00.000Z',
      session_timeout_hours: 4,
      runKind: 'real',
      debugCapabilityLevel: 1,
      limitedPlan: {
        rule_id: 'soft_approach_low_pressure',
        rule_summary: 'Default low pressure',
        plan: { speech_act_blueprint: { act_type: 'low_pressure_checkin' } },
      } as never,
      traceWriter: { patchById },
      chatHistory: { getOrCreateSession, write },
      goalRuntimeStore: { applyEvent },
      goalUserId: 'user-a',
      proactiveScheduler: { reschedule },
    });

    expect(patchById).toHaveBeenCalledTimes(1);
    expect(patchById.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      run_kind: 'real',
      debug_capability_level: 1,
      stage_envelope: expect.objectContaining({
        stage: 'full',
        t7_delivery: expect.objectContaining({
          delivery_mode: 'single',
        }),
      }),
      reply: 'hello there',
    }));
    expect(getOrCreateSession).toHaveBeenCalledWith('2026-03-12T09:55:00.000Z', 4);
    expect(write).toHaveBeenNthCalledWith(1, 'session-42', 'user', 'hi');
    expect(write).toHaveBeenNthCalledWith(2, 'session-42', 'assistant', 'hello there');
    expect(applyEvent).toHaveBeenCalledWith('user-a', expect.objectContaining({
      trigger: 'user_message',
      timestamp: '2026-03-12T10:00:00.000Z',
    }));
    expect(result.goal_runtime?.user_id).toBe('user-a');
    expect(reschedule).toHaveBeenCalledWith(result.impulse, result.emotion, result.decision);
  });
});
