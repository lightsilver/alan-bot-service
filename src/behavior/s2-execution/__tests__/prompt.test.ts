import { describe, expect, it } from 'vitest';
import { buildS2SystemPrompt } from '../prompt.js';
import type { ReplyBehaviorPlan } from '../../planner/index.js';
import type { RuntimeState } from '../../state/types.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'alan-test',
      user_id: 'user-a',
      session_id: 'session-a',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: null,
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 0,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 70,
      trust_score: 82,
      attachment_score: 68,
      safety_score: 79,
      initiative_habit: 32,
      rupture_load: 4,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 35,
      inhibition: 70,
      expressivity: 40,
      attachment_need: 60,
      boundary_sensitivity: 55,
      conflict_reactivity: 30,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 8,
      arousal: 22,
      sparse_tags: {
        longing: 18,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makePlan(overrides: Partial<ReplyBehaviorPlan> = {}): ReplyBehaviorPlan {
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'low_pressure_checkin',
      delivery_style: 'short_split',
      ...(overrides.speech_act_blueprint ?? {}),
    },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: ['lightly express remembering the user'],
      must_avoid: ['strong pressure'],
      ...(overrides.content_strategy ?? {}),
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
      ...(overrides.interaction_constraints ?? {}),
    },
    tool_orchestration_blueprint: {
      tool_needed: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
      ...(overrides.tool_orchestration_blueprint ?? {}),
    },
    media_payload_blueprint: {
      enabled: false,
      artifact_type: 'image',
      delivery_presentation: 'in_character_message',
      source_mode: 'asset_library',
      artifact_intent: 'none',
      caption_required: false,
      ...(overrides.media_payload_blueprint ?? {}),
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
      ...(overrides.outing_offer_blueprint ?? {}),
    },
    await_contract_blueprint: {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
      ...(overrides.await_contract_blueprint ?? {}),
    },
    retelling_hook_consumed: false,
    ...overrides,
  };
}

describe('buildS2SystemPrompt', () => {
  it('renders hard MUST/MUST NOT constraint translations for planner limits', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan(),
      situation_summary: 'The user sent a short message after a calm gap.',
    });

    expect(prompt).toContain('You MUST ask zero questions.');
    expect(prompt).toContain('You MUST NOT disguise a question as a rhetorical question.');
    expect(prompt).toContain('You MUST NOT open a new topic.');
    expect(prompt).toContain('You MUST NOT add background information, future plans, or side threads beyond the approved message goal.');
    expect(prompt).toContain('You MUST NOT beg. You MUST NOT plead. You MUST NOT become clingy. You MUST NOT lower your dignity.');
    expect(prompt).toContain('You MUST NOT accuse. You MUST NOT assign blame. You MUST NOT imply moral failure.');
    expect(prompt).toContain('You MUST end softly.');
    expect(prompt).toContain('You MUST return only the final user-visible text.');
  });

  it('renders await-reply and single-question rules as hard constraints', () => {
    const prompt = buildS2SystemPrompt({
      state: makeState(),
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'open_question',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_ask_one_grounded_follow_up_question',
          emotional_tone: 'curious_and_grounded',
          must_include: ['ask one grounded follow-up question'],
          must_avoid: ['pressure'],
        },
        interaction_constraints: {
          may_ask_question: true,
          question_count_max: 1,
          may_open_new_topic: false,
          max_new_information_units: 1,
          max_emotional_intensity: 1,
          max_accusation_level: 0,
          max_submission_level: 0,
          ending_shape: 'await_reply',
          reply_length: 'short',
        },
        await_contract_blueprint: {
          expects_reply: true,
          kind: 'open_question',
          urgency: 1,
          response_weight: 0.3,
        },
      }),
      situation_summary: 'The user shared something that invites one grounded follow-up.',
    });

    expect(prompt).toContain('You MUST ask at most one question. You MUST NEVER exceed one.');
    expect(prompt).toContain('You MUST end in a way that clearly expects a response.');
    expect(prompt).toContain('You MUST NOT violate the question limit or the emotional-intensity cap.');
    expect(prompt).toContain('Delivery & Formatting Rule: SINGLE');
  });
});
