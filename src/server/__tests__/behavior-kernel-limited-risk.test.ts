import { describe, expect, it } from 'vitest';
import {
  blockedRiskClassesFromPlan,
  detectSemanticRiskClasses,
  normalizeAvoidRiskClasses,
} from '../behavior-kernel-limited-reply.js';
import type { ReplyBehaviorPlan } from '../../behavior/planner/index.js';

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
      must_include: ['轻微表达想起对方'],
      must_avoid: ['强烈索求回应'],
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
      expects_reply: true,
      kind: 'low_pressure_checkin',
      urgency: 1,
      response_weight: 0.25,
      ...(overrides.await_contract_blueprint ?? {}),
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
    ...overrides,
  };
}

describe('behavior-kernel limited risk helpers', () => {
  it('normalizes chinese avoid labels into shared risk classes', () => {
    const classes = normalizeAvoidRiskClasses(['强烈索求回应', '情绪施压']);
    expect(classes.has('pressure')).toBe(true);
  });

  it('detects clingy japanese replies as pressure and submission risk', () => {
    const classes = detectSemanticRiskClasses('離れないで。', 'ja');
    expect(classes.has('pressure')).toBe(true);
    expect(classes.has('submission')).toBe(true);
  });

  it('does not mark a single exclamation as emotional overdrive', () => {
    const classes = detectSemanticRiskClasses('Okay!', 'en');
    expect(classes.has('emotional_overdrive')).toBe(false);
  });

  it('marks repeated exclamation as emotional overdrive', () => {
    const classes = detectSemanticRiskClasses('Okay!!', 'en');
    expect(classes.has('emotional_overdrive')).toBe(true);
  });

  it('blocks emotional overdrive by default when max_emotional_intensity is 2', () => {
    const classes = blockedRiskClassesFromPlan(makePlan({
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
    }));
    expect(classes.has('emotional_overdrive')).toBe(true);
  });

  it('does not block emotional overdrive when max_emotional_intensity is raised above 2', () => {
    const classes = blockedRiskClassesFromPlan(makePlan({
      interaction_constraints: {
        may_ask_question: false,
        question_count_max: 0,
        may_open_new_topic: false,
        max_new_information_units: 1,
        max_emotional_intensity: 3,
        max_accusation_level: 0,
        max_submission_level: 0,
        ending_shape: 'soft_close',
        reply_length: 'short',
      },
    }));
    expect(classes.has('emotional_overdrive')).toBe(false);
  });
});
