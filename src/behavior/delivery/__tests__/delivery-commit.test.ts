import { describe, expect, it } from 'vitest';
import type { ReplyBehaviorPlan } from '../../planner/index.js';
import type { RuntimeState } from '../../state/types.js';
import {
  beginDeliveryAttempt,
  commitDeliveryAttempt,
  rollbackDeliveryAttempt,
} from '../commit.js';

function makeState(): RuntimeState {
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
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 54,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 81,
      attachment_score: 78,
      safety_score: 58,
      initiative_habit: 57,
      rupture_load: 28,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 18,
      inhibition: 82,
      expressivity: 34,
      attachment_need: 68,
      boundary_sensitivity: 62,
      conflict_reactivity: 27,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: -26,
      arousal: 68,
      sparse_tags: { anxiety: 61, hurt: 36 },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makePlan(): ReplyBehaviorPlan {
  return {
    action_decision: { suggest_will_reply: true, suggest_delay_seconds: 8 },
    speech_act_blueprint: { act_type: 'low_pressure_checkin', delivery_style: 'single' },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: [],
      must_avoid: [],
    },
    interaction_constraints: {
      may_ask_question: true,
      question_count_max: 1,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 2,
      max_accusation_level: 0,
      max_submission_level: 1,
      ending_shape: 'open_loop',
      reply_length: 'short',
    },
    tool_orchestration_blueprint: {
      tool_needed: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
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
    media_payload_blueprint: {
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
    await_contract_blueprint: {
      expects_reply: true,
      kind: 'low_pressure_checkin',
      urgency: 1,
      response_weight: 0.25,
    },
  };
}

describe('delivery commit safety', () => {
  it('does not activate await_contract before delivery commit', () => {
    const state = makeState();
    const attempt = beginDeliveryAttempt({
      state,
      plan: makePlan(),
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '今天有点安静。',
    });

    expect(attempt.next_state.await_contract.status).toBe('none');
    expect(attempt.staged.await_contract.status).toBe('staged');
  });

  it('activates await_contract, stamps last_character_message_at, and returns a committed delivery payload', () => {
    const state = makeState();
    const attempt = beginDeliveryAttempt({
      state,
      plan: makePlan(),
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '今天有点安静。',
    });
    const committed = commitDeliveryAttempt(attempt, {
      committed_at: '2026-03-07T12:00:09.000Z',
    });

    expect(committed.next_state.await_contract.status).toBe('active');
    expect(committed.next_state.temporal_context.last_character_message_at).toBe('2026-03-07T12:00:09.000Z');
    expect(committed.next_state.temporal_context.awaiting_reply_from).toBe('user');
    expect(committed.committed_delivery.message_text).toBe('今天有点安静。');
    expect(committed.committed_delivery.artifact_bundle).toBeNull();
  });

  it('learns cadence baseline hours on committed outgoing delivery', () => {
    const state = makeState();
    state.temporal_context.last_character_message_at = '2026-03-07T10:00:00.000Z';
    state.temporal_context.cadence_baseline_hours = 4;

    const attempt = beginDeliveryAttempt({
      state,
      plan: makePlan(),
      created_at: '2026-03-07T21:00:00.000Z',
      message_text: '今天有点安静。',
    });
    const committed = commitDeliveryAttempt(attempt, {
      committed_at: '2026-03-07T22:00:00.000Z',
    });

    expect(committed.next_state.temporal_context.cadence_baseline_hours).toBeCloseTo(5.2, 3);
  });

  it('rolls back staged send artifacts when delivery fails', () => {
    const state = makeState();
    const attempt = beginDeliveryAttempt({
      state,
      plan: makePlan(),
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '今天有点安静。',
    });
    const rolledBack = rollbackDeliveryAttempt(attempt);

    expect(rolledBack.next_state.await_contract.status).toBe('none');
    expect(rolledBack.next_state.temporal_context.last_character_message_at).toBeNull();
    expect(rolledBack.next_state.temporal_context.awaiting_reply_from).toBe('none');
  });

  it('applies accepted cognitive_modifier_proposals into next_state', () => {
    const state = makeState();
    state.cognitive_modifiers = [
      { tag: 'feeling_ignored', intensity: 40, ttl_hours: 12 },
    ];
    const plan = makePlan();
    plan.cognitive_modifier_proposals = [
      { tag: 'feeling_ignored', intensity: 72, ttl_hours: 24, rationale: 'escalation' },
      { tag: 'anxious_attachment', intensity: 55, ttl_hours: 8, rationale: 'new modifier' },
    ];
    const attempt = beginDeliveryAttempt({
      state,
      plan,
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '今天有点安静。',
    });

    expect(attempt.next_state.cognitive_modifiers).toEqual([
      { tag: 'feeling_ignored', intensity: 72, ttl_hours: 24 },
      { tag: 'anxious_attachment', intensity: 55, ttl_hours: 8 },
    ]);
    // base_state should be unaffected
    expect(attempt.base_state.cognitive_modifiers).toEqual([
      { tag: 'feeling_ignored', intensity: 40, ttl_hours: 12 },
    ]);
  });

  it('leaves cognitive_modifiers unchanged when proposals are empty', () => {
    const state = makeState();
    state.cognitive_modifiers = [
      { tag: 'feeling_ignored', intensity: 40, ttl_hours: 12 },
    ];
    const attempt = beginDeliveryAttempt({
      state,
      plan: makePlan(),
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '今天有点安静。',
    });

    expect(attempt.next_state.cognitive_modifiers).toEqual([
      { tag: 'feeling_ignored', intensity: 40, ttl_hours: 12 },
    ]);
  });

  it('fails fast if delivery flow carries a forbidden protected-field mutation', () => {
    const state = makeState();
    const attempt = beginDeliveryAttempt({
      state,
      plan: makePlan(),
      created_at: '2026-03-07T12:00:00.000Z',
      message_text: '今天有点安静。',
    });

    attempt.next_state.relationship_profile.safety_score = 62;

    expect(() => commitDeliveryAttempt(attempt, {
      committed_at: '2026-03-07T12:00:09.000Z',
    })).toThrow(/relationship_profile\.safety_score/);
  });
});
