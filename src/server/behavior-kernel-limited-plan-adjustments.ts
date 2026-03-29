import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';

export function applyReciprocityGuardToLowPressureWarmth(input: {
  plan: ReplyBehaviorPlan;
  relationshipReturnWindow: boolean;
}): ReplyBehaviorPlan {
  if (input.plan.speech_act_blueprint.act_type !== 'low_pressure_checkin') return input.plan;
  if (input.relationshipReturnWindow) return input.plan;
  if (input.plan.content_strategy.emotional_tone !== 'warm_reflective' && input.plan.speech_act_blueprint.delivery_style !== 'single') {
    return input.plan;
  }
  return {
    ...input.plan,
    speech_act_blueprint: {
      ...input.plan.speech_act_blueprint,
      delivery_style: 'short_split',
    },
    content_strategy: {
      ...input.plan.content_strategy,
      emotional_tone: 'shy_but_warm',
    },
  };
}

export function applyRetellingUserReturnAdjustments(input: {
  plan: ReplyBehaviorPlan;
  hook: {
    source_type: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
    retelling_pressure: 'low' | 'medium' | 'high';
  } | null;
  userInitiatedRetellingReturnWindow: boolean;
  socialRetellingReturnBuffer: boolean;
}): ReplyBehaviorPlan {
  if (input.plan.speech_act_blueprint.act_type !== 'retelling_update') return input.plan;
  if (!input.hook || !input.userInitiatedRetellingReturnWindow) return input.plan;
  if (input.socialRetellingReturnBuffer) {
    return {
      ...input.plan,
      content_strategy: {
        ...input.plan.content_strategy,
        emotional_tone: 'soft_personal_return',
      },
    };
  }
  if (input.hook.source_type === 'ambient_return' && input.hook.retelling_pressure === 'low') {
    return {
      ...input.plan,
      content_strategy: {
        ...input.plan.content_strategy,
        emotional_tone: 'warm_reflective',
      },
    };
  }
  return input.plan;
}

export function applyLimitedEntryPlanOverrides(basePlan: ReplyBehaviorPlan): ReplyBehaviorPlan {
  const allowSingleQuestion = basePlan.speech_act_blueprint.act_type === 'open_question';
  return {
    ...basePlan,
    interaction_constraints: {
      ...basePlan.interaction_constraints,
      may_ask_question: allowSingleQuestion,
      question_count_max: allowSingleQuestion ? 1 : 0,
      may_open_new_topic: false,
      ending_shape: basePlan.interaction_constraints.ending_shape === 'await_reply'
        ? allowSingleQuestion
          ? 'await_reply'
          : 'soft_close'
        : basePlan.interaction_constraints.ending_shape,
      reply_length: basePlan.interaction_constraints.reply_length === 'long'
        ? 'medium'
        : basePlan.interaction_constraints.reply_length,
    },
  };
}

export function applyGuestPreviewPlanOverrides(
  basePlan: ReplyBehaviorPlan,
): ReplyBehaviorPlan {
  const allowSingleQuestion =
    basePlan.speech_act_blueprint.act_type === 'open_question';
  const actType = allowSingleQuestion
    ? 'open_question'
    : basePlan.speech_act_blueprint.act_type === 'task_confirmation'
      ? 'task_confirmation'
      : 'closure';

  return {
    ...basePlan,
    speech_act_blueprint: {
      ...basePlan.speech_act_blueprint,
      act_type: actType,
      delivery_style: 'single',
    },
    content_strategy:
      actType === 'closure'
        ? {
            core_message: 'gently_settle_the_moment_without_reopening_it',
            emotional_tone: 'calm_settling',
            must_include: ['只回应当前一句，不延展关系，不制造熟人感'],
            must_avoid: ['熟人式亲近', '主动拉扯关系', '连续追问', '情绪施压'],
          }
        : basePlan.content_strategy,
    interaction_constraints: {
      ...basePlan.interaction_constraints,
      may_ask_question: allowSingleQuestion,
      question_count_max: allowSingleQuestion ? 1 : 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: Math.min(
        basePlan.interaction_constraints.max_emotional_intensity,
        1,
      ),
      max_accusation_level: 0,
      max_submission_level: 0,
      ending_shape: allowSingleQuestion ? 'await_reply' : 'soft_close',
      reply_length:
        basePlan.interaction_constraints.reply_length === 'micro'
          ? 'micro'
          : 'short',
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
    await_contract_blueprint: allowSingleQuestion
      ? {
          ...basePlan.await_contract_blueprint,
          expects_reply: true,
          kind: 'open_question',
          urgency: Math.min(basePlan.await_contract_blueprint.urgency, 1),
          response_weight: Math.min(
            basePlan.await_contract_blueprint.response_weight,
            0.2,
          ),
        }
      : {
          expects_reply: false,
          kind: 'closure',
          urgency: 0,
          response_weight: 0,
        },
  };
}
