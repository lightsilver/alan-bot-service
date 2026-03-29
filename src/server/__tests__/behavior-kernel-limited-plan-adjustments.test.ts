import { describe, expect, it } from 'vitest';
import type { ReplyBehaviorPlan } from '../../behavior/planner/index.js';
import {
  applyGuestPreviewPlanOverrides,
  applyLimitedEntryPlanOverrides,
  applyReciprocityGuardToLowPressureWarmth,
  applyRetellingUserReturnAdjustments,
} from '../behavior-kernel-limited-plan-adjustments.js';

function makePlan(overrides: Partial<ReplyBehaviorPlan> = {}): ReplyBehaviorPlan {
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 0,
    },
    speech_act_blueprint: {
      act_type: 'low_pressure_checkin',
      delivery_style: 'single',
      ...(overrides.speech_act_blueprint ?? {}),
    },
    content_strategy: {
      core_message: 'leave_a_soft_opening',
      emotional_tone: 'warm_reflective',
      must_include: [],
      must_avoid: [],
      ...(overrides.content_strategy ?? {}),
    },
    interaction_constraints: {
      may_ask_question: true,
      question_count_max: 1,
      may_open_new_topic: true,
      max_new_information_units: 2,
      max_emotional_intensity: 2,
      max_accusation_level: 0,
      max_submission_level: 1,
      ending_shape: 'await_reply',
      reply_length: 'long',
      ...(overrides.interaction_constraints ?? {}),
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
    ...overrides,
  };
}

describe('behavior-kernel limited plan adjustments', () => {
  it('downgrades await_reply and long through limited-entry overrides', () => {
    const result = applyLimitedEntryPlanOverrides(makePlan());

    expect(result.interaction_constraints.may_ask_question).toBe(false);
    expect(result.interaction_constraints.question_count_max).toBe(0);
    expect(result.interaction_constraints.may_open_new_topic).toBe(false);
    expect(result.interaction_constraints.ending_shape).toBe('soft_close');
    expect(result.interaction_constraints.reply_length).toBe('medium');
  });

  it('preserves a single grounded question for open_question through limited-entry overrides', () => {
    const result = applyLimitedEntryPlanOverrides(makePlan({
      speech_act_blueprint: {
        act_type: 'open_question' as any,
        delivery_style: 'single',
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
    }));

    expect(result.interaction_constraints.may_ask_question).toBe(true);
    expect(result.interaction_constraints.question_count_max).toBe(1);
    expect(result.interaction_constraints.may_open_new_topic).toBe(false);
    expect(result.interaction_constraints.ending_shape).toBe('await_reply');
  });

  it('warms a social retelling when the user comes back on their own', () => {
    const result = applyRetellingUserReturnAdjustments({
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'retelling_update',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'lightly_share_a_recent_public_life_result',
          emotional_tone: 'quiet_observational',
          must_include: [],
          must_avoid: [],
        },
      }),
      hook: {
        source_type: 'social_echo_return',
        retelling_pressure: 'medium',
      },
      userInitiatedRetellingReturnWindow: true,
      socialRetellingReturnBuffer: true,
    });

    expect(result.content_strategy.emotional_tone).toBe('soft_personal_return');
  });

  it('downgrades warm low-pressure contact when no relationship return window exists', () => {
    const result = applyReciprocityGuardToLowPressureWarmth({
      plan: makePlan({
        speech_act_blueprint: {
          act_type: 'low_pressure_checkin',
          delivery_style: 'single',
        },
        content_strategy: {
          core_message: 'leave_a_soft_opening',
          emotional_tone: 'warm_reflective',
          must_include: [],
          must_avoid: [],
        },
      }),
      relationshipReturnWindow: false,
    });

    expect(result.speech_act_blueprint.delivery_style).toBe('short_split');
    expect(result.content_strategy.emotional_tone).toBe('shy_but_warm');
  });

  it('coerces guest preview plans into low-density single-turn preview behavior', () => {
    const result = applyGuestPreviewPlanOverrides(makePlan({
      speech_act_blueprint: {
        act_type: 'emotional_bid',
        delivery_style: 'short_split',
      },
      interaction_constraints: {
        may_ask_question: false,
        question_count_max: 0,
        may_open_new_topic: false,
        max_new_information_units: 2,
        max_emotional_intensity: 3,
        max_accusation_level: 1,
        max_submission_level: 1,
        ending_shape: 'soft_close',
        reply_length: 'medium',
      },
    }));

    expect(result.speech_act_blueprint.act_type).toBe('closure');
    expect(result.speech_act_blueprint.delivery_style).toBe('single');
    expect(result.interaction_constraints.reply_length).toBe('short');
    expect(result.interaction_constraints.max_new_information_units).toBe(1);
    expect(result.interaction_constraints.max_emotional_intensity).toBe(1);
    expect(result.interaction_constraints.question_count_max).toBe(0);
  });

  it('preserves one grounded question for guest preview open-question turns', () => {
    const result = applyGuestPreviewPlanOverrides(makePlan({
      speech_act_blueprint: {
        act_type: 'open_question',
        delivery_style: 'short_split',
      },
      interaction_constraints: {
        may_ask_question: true,
        question_count_max: 1,
        may_open_new_topic: true,
        max_new_information_units: 2,
        max_emotional_intensity: 2,
        max_accusation_level: 0,
        max_submission_level: 0,
        ending_shape: 'await_reply',
        reply_length: 'medium',
      },
    }));

    expect(result.speech_act_blueprint.act_type).toBe('open_question');
    expect(result.speech_act_blueprint.delivery_style).toBe('single');
    expect(result.interaction_constraints.may_ask_question).toBe(true);
    expect(result.interaction_constraints.question_count_max).toBe(1);
    expect(result.interaction_constraints.reply_length).toBe('short');
  });
});
