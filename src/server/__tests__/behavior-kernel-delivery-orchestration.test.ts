import { describe, expect, it, vi } from 'vitest';
import type { ActionList } from '../../coordinator/types.js';
import { buildKernelDeliveryAudit, buildKernelOwnershipAudit, buildKernelMediaBlueprintAudit } from '../behavior-kernel-audit-helpers.js';
import { beginDeliveryAttempt } from '../../behavior/delivery/commit.js';
import { runBehaviorKernelDeliveryOrchestration } from '../behavior-kernel-delivery-orchestration.js';
import type { RuntimeState } from '../../behavior/state/types.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-a',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: '2026-03-12T09:00:00.000Z',
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 3,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 50,
      trust_score: 50,
      attachment_score: 50,
      safety_score: 50,
      initiative_habit: 30,
      rupture_load: 5,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 30,
      inhibition: 60,
      expressivity: 40,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 30,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 0,
      arousal: 20,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

describe('runBehaviorKernelDeliveryOrchestration', () => {
  it('dispatches actions, stages artifact metadata, commits delivery, and records retelling consumption', async () => {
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
      impulse: { value: 0, components: { base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0, memory_pressure: 0, time_pressure: 0, event_importance: 0, user_message_increment: 0 }, fire_threshold: 1, fired: false },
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
      kernel_entry: {
        accepted: true,
        entry_mode: 'limited',
        reject_reasons: [],
        delivery_audit: buildKernelDeliveryAudit('not_attempted'),
        ownership_audit: buildKernelOwnershipAudit(['event_ingestion'], true),
        media_blueprint_audit: buildKernelMediaBlueprintAudit({
          media_payload_blueprint: {
            enabled: true,
            artifact_type: 'image',
            delivery_presentation: 'in_character_message',
            source_mode: 'asset_library',
            artifact_intent: 'share_memory',
            caption_required: true,
          },
        }, false),
      },
    };
    const deliveryAttempt = beginDeliveryAttempt({
      state: makeState(),
      plan: {
        action_decision: { suggest_will_reply: true, suggest_delay_seconds: 0 },
        speech_act_blueprint: { act_type: 'low_pressure_checkin', delivery_style: 'single' },
        content_strategy: {
          core_message: 'gently_reach_out_without_pressure',
          emotional_tone: 'shy_but_warm',
          must_include: ['lightly express remembering the user'],
          must_avoid: ['strong pressure'],
        },
        interaction_constraints: {
          may_ask_question: false,
          question_count_max: 0,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 2,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'soft_close',
          reply_length: 'short',
        },
        tool_orchestration_blueprint: {
          tool_needed: false,
          tool_family: null,
          goal_alignment: null,
          user_visible: false,
          blocking: false,
        },
        media_payload_blueprint: {
          enabled: true,
          artifact_type: 'image',
          delivery_presentation: 'in_character_message',
          source_mode: 'asset_library',
          artifact_intent: 'share_memory',
          caption_required: true,
        },
        outing_offer_blueprint: {
          enabled: false,
          offer_type: 'public_dispatch',
          dispatch_intent: 'none',
          intent_summary: '',
          candidate_hubs: [],
          tone_profile: 'share_not_beg',
          user_visible_pitch: '',
          shadow_ref: null,
          public_identity_handle: null,
        },
        await_contract_blueprint: {
          expects_reply: true,
          kind: 'low_pressure_checkin',
          urgency: 1,
          response_weight: 0.25,
        },
        retelling_hook_consumed: false,
        cognitive_modifier_proposals: [],
      },
      created_at: '2026-03-12T10:00:00.000Z',
      message_text: 'hello there',
    });

    const saveState = vi.fn(async () => undefined);
    const recordRetellingHookConsumption = vi.fn(async () => undefined);
    const dispatch = vi.fn(async () => ({
      success: true,
      results: [{
        success: true,
        payload: {
          segments: [{ content: 'hello there', delay_ms: 0 }],
          delivery_mode: 'single',
          artifact_bundle: { presentation: 'in_character_message', artifacts: [{ type: 'image', intent: 'share_memory', source_mode: 'asset_library' }] },
        },
      }],
    }));

    await runBehaviorKernelDeliveryOrchestration({
      dispatcher: { dispatch },
      result,
      limitedDeliveryAttempt: deliveryAttempt,
      behaviorRuntimeStore: { saveState },
      publicLifeStore: {} as never,
      proactiveRetellingConsumption: {
        hook: { hook_id: 'hook-1' } as never,
        retelling_hook_consumed: true,
      },
      recordLimitedRetellingHookConsumption: recordRetellingHookConsumption,
      committed_at: '2026-03-12T10:01:00.000Z',
    });

    expect(dispatch).toHaveBeenCalledWith(result.actions);
    expect(saveState).toHaveBeenCalledTimes(1);
    expect(result.delivery_mode).toBe('single');
    expect(result.segments).toEqual([{ content: 'hello there', delay_ms: 0 }]);
    expect(result.artifact_bundle).toEqual({
      presentation: 'in_character_message',
      artifacts: [{ type: 'image', intent: 'share_memory', source_mode: 'asset_library' }],
    });
    expect(result.kernel_entry?.media_blueprint_audit?.execution_status).toBe('artifact_bundle_staged');
    expect(result.kernel_entry?.delivery_audit).toEqual(buildKernelDeliveryAudit('committed'));
    expect(result.kernel_entry?.ownership_audit?.stages).toEqual(['event_ingestion', 'delivery_commit']);
    expect(recordRetellingHookConsumption).toHaveBeenCalledTimes(1);
  });
});
