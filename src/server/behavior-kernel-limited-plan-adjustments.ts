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
