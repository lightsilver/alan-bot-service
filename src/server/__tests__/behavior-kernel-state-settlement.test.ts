import { describe, expect, it, vi } from 'vitest';
import { finalizeBehaviorTurnStateSettlement } from '../behavior-kernel-state-settlement.js';
import type { ActionList, CoordinatorEvent } from '../../coordinator/types.js';
import { buildKernelDeliveryAudit } from '../behavior-kernel-audit-helpers.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { GoalApplyResult } from '../../goals/runtime.js';

function makeRuntimeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: '2026-03-12T09:55:00.000Z',
      last_character_message_at: '2026-03-12T09:56:00.000Z',
      last_state_settled_at: '2026-03-12T09:56:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 7,
      cadence_baseline_hours: 6,
      interaction_momentum: 42,
    },
    relationship_profile: {
      familiarity_score: 60,
      trust_score: 71,
      attachment_score: 55,
      safety_score: 64,
      initiative_habit: 38,
      rupture_load: 12,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 44,
      inhibition: 66,
      expressivity: 31,
      attachment_need: 58,
      boundary_sensitivity: 49,
      conflict_reactivity: 35,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: -8,
      arousal: 36,
      sparse_tags: { wary: 24 },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

describe('finalizeBehaviorTurnStateSettlement', () => {
  it('patches the trace, writes chat history, updates goal runtime, and reschedules proactively', () => {
    const patchById = vi.fn<(traceId: string, patch: Record<string, unknown>) => boolean>(() => true);
    const getOrCreateSession = vi.fn(() => 'session-42');
    const write = vi.fn();
    const applyEvent = vi.fn<(userId: string, event: CoordinatorEvent) => GoalApplyResult>(() => ({
      before_active: { primary_goal_id: 'baseline', source: 'baseline', primary_prompt_hint: null, secondary_prompt_hint: null },
      active: { primary_goal_id: 'pet_bonding', source: 'mission', primary_prompt_hint: 'be warm', secondary_prompt_hint: null },
      switched_to_baseline: false,
      secondary_disabled: false,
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
        event_classification: { type: 'user_message', importance: 0.6 },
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
        tool_blueprint_audit: {
          requested: true,
          tool_family: 'calendar',
          goal_alignment: 'schedule_follow_up',
          user_visible: true,
          blocking: false,
          execution_status: 'planned_only_unsupported',
        },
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
        plan: {
          speech_act_blueprint: { act_type: 'low_pressure_checkin' },
          tool_orchestration_blueprint: {
            tool_needed: true,
            tool_family: 'calendar',
            goal_alignment: 'schedule_follow_up',
            user_visible: true,
            blocking: false,
          },
        },
      } as never,
      traceContext: {
        pre_event_state: makeRuntimeState(),
        time_sync: {
          dt_hours: 0.067,
          await_contract_effect: {
            breach_level: 'none',
          },
        },
        event_context: {
          event: {
            type: 'user_message',
            content: 'hi',
            timestamp: '2026-03-12T10:00:00.000Z',
          },
          packaged_as: 'reactive_user_turn',
        },
        s1_output: {
          raw: result.system1,
          interpretation: {
            event_interpretation: {
              timing_read: 'steady',
              interaction_read: 'open',
              primary_meaning: 'gentle reconnection',
              significance: 62,
            },
            signals: {
              warmth: 71,
              engagement: 65,
              repair: 12,
              boundary: 6,
            },
            affect_delta_hint: {
              valence: 6,
              arousal: 3,
              tags: {},
            },
            relationship_delta_hint: {
              trust: 2,
              safety: 1,
              rupture_load: -1,
              interaction_momentum: 4,
              initiative_habit: 0,
            },
            behavior_hint: {
              stance: 'soft_approach',
              urgency: 22,
              reply_pressure: 'low',
              delivery_bias: 'short_split',
              await_reply_from_user: true,
            },
          },
        },
        tool_orchestration: {
          request: {
            tool_family: 'calendar',
          },
          result: null,
        },
      },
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
        t0_state: expect.objectContaining({
          temporal_context: expect.objectContaining({
            turn_count: 7,
          }),
        }),
        t1_time_sync: expect.objectContaining({
          dt_hours: 0.067,
        }),
        t2_event_context: expect.objectContaining({
          packaged_as: 'reactive_user_turn',
        }),
        t3_s1_output: expect.objectContaining({
          interpretation: expect.objectContaining({
            event_interpretation: expect.objectContaining({
              primary_meaning: 'gentle reconnection',
            }),
          }),
        }),
        t5_tool_orchestration: expect.objectContaining({
          request: expect.objectContaining({
            tool_family: 'calendar',
          }),
          result: null,
        }),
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
