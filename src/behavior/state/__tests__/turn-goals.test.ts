import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../types.js';
import type { EventInterpretationOutput } from '../../event-processor/index.js';
import type { ReplyBehaviorPlan } from '../../planner/index.js';
import { finalizeTurnGoals, refreshTurnGoals } from '../turn-goals.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    },
    temporal_context: {
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: '2026-03-07T10:00:00.000Z',
      last_state_settled_at: '2026-03-07T10:00:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 6,
      interaction_momentum: 64,
    },
    relationship_profile: {
      familiarity_score: 78,
      trust_score: 85,
      attachment_score: 72,
      safety_score: 82,
      initiative_habit: 40,
      rupture_load: 8,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 50,
      inhibition: 50,
      expressivity: 50,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 50,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 8,
      arousal: 24,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makeInterpretation(overrides: Partial<EventInterpretationOutput> = {}): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'recent_reply',
      interaction_read: 'open',
      primary_meaning: 'gentle reconnection',
      significance: 0.7,
      ...(overrides.event_interpretation ?? {}),
    },
    signals: {
      warmth: 3,
      engagement: 4,
      repair: 0,
      boundary: 0,
      ...(overrides.signals ?? {}),
    },
    affect_delta_hint: {
      valence: 6,
      arousal: 10,
      ...(overrides.affect_delta_hint ?? {}),
      tags: {
        ...(overrides.affect_delta_hint?.tags ?? {}),
      },
    },
    relationship_delta_hint: {
      trust: 1,
      safety: 1,
      rupture_load: 0,
      interaction_momentum: 2,
      initiative_habit: 0,
      ...(overrides.relationship_delta_hint ?? {}),
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 18,
      reply_pressure: 'low',
      delivery_bias: 'single',
      await_reply_from_user: true,
      ...(overrides.behavior_hint ?? {}),
    },
  };
}

function makePlan(outingEnabled: boolean): ReplyBehaviorPlan {
  return {
    action_decision: { suggest_will_reply: true, suggest_delay_seconds: 0 },
    speech_act_blueprint: { act_type: 'low_pressure_checkin', delivery_style: 'single' },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: [],
      must_avoid: [],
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
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
    },
    outing_offer_blueprint: outingEnabled
      ? {
          enabled: true,
          offer_type: 'public_dispatch',
          dispatch_intent: 'gentle_public_presence',
          intent_summary: 'share a small outing',
          candidate_hubs: ['the_midnight_convenience_store'],
          tone_profile: 'share_not_beg',
          user_visible_pitch: 'I want to go out for a bit and tell you after.',
          shadow_ref: 'shadow:char-a',
          public_identity_handle: null,
        }
      : {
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
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
  };
}

describe('turn goal lifecycle', () => {
  it('creates propose_public_dispatch for a warm creator-adult turn that qualifies', () => {
    const result = refreshTurnGoals(makeState(), {
      interpretation: makeInterpretation(),
    });

    expect(result.next_state.goal_stack.turn_goals).toEqual(['propose_public_dispatch']);
    expect(result.debug.created).toEqual(['propose_public_dispatch']);
  });

  it('expires stale turn goals when the current turn no longer qualifies', () => {
    const state = makeState();
    state.goal_stack.turn_goals = ['propose_public_dispatch'];

    const result = refreshTurnGoals(state, {
      interpretation: makeInterpretation({
        signals: { warmth: 1, engagement: 1, repair: 0, boundary: 3 },
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'guarded',
          primary_meaning: 'boundary pressure',
          significance: 0.2,
        },
      }),
    });

    expect(result.next_state.goal_stack.turn_goals).toEqual([]);
    expect(result.debug.expired).toEqual(['propose_public_dispatch']);
  });

  it('consumes outing turn goals after planner emits an outing blueprint', () => {
    const state = makeState();
    state.goal_stack.turn_goals = ['propose_public_dispatch'];

    const result = finalizeTurnGoals(state, {
      plan: makePlan(true),
    });

    expect(result.next_state.goal_stack.turn_goals).toEqual([]);
    expect(result.debug.consumed).toEqual(['propose_public_dispatch']);
  });

  it('clears leftover ephemeral turn goals after the turn even when none were consumed', () => {
    const state = makeState();
    state.goal_stack.turn_goals = ['propose_public_dispatch'];

    const result = finalizeTurnGoals(state, {
      plan: makePlan(false),
    });

    expect(result.next_state.goal_stack.turn_goals).toEqual([]);
    expect(result.debug.expired).toEqual(['propose_public_dispatch']);
  });
});
