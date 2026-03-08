import type { EventInterpretationOutput } from '../event-processor/index.js';
import type { RetellingHook } from '../../public-life/retelling-hook.js';
import type { RuntimeState } from '../state/types.js';

export interface ReplyBehaviorPlan {
  action_decision: {
    suggest_will_reply: boolean;
    suggest_delay_seconds: number;
  };
  speech_act_blueprint: {
    act_type: string;
    delivery_style: 'single' | 'short_split' | 'burst_candidate' | 'minimal';
  };
  content_strategy: {
    core_message: string;
    emotional_tone: string;
    must_include: string[];
    must_avoid: string[];
  };
  interaction_constraints: {
    may_ask_question: boolean;
    question_count_max: number;
    may_open_new_topic: boolean;
    max_new_information_units: number;
    max_emotional_intensity: number;
    max_accusation_level: number;
    max_submission_level: number;
    ending_shape: 'soft_close' | 'hard_close' | 'open_loop' | 'await_reply';
    reply_length: 'micro' | 'short' | 'medium' | 'long';
  };
  tool_orchestration_blueprint: {
    tool_needed: boolean;
    tool_family: string | null;
    goal_alignment: string | null;
    user_visible: boolean;
    blocking: boolean;
  };
  media_payload_blueprint: {
    enabled: boolean;
    artifact_type: 'image' | 'voice_note' | 'link';
    delivery_presentation: 'in_character_message';
    source_mode: 'asset_library' | 'tool_result' | 'external_link';
    artifact_intent: string;
    caption_required: boolean;
  };
  outing_offer_blueprint: {
    enabled: boolean;
    offer_type: 'private_outing' | 'public_dispatch';
    dispatch_intent: string;
    intent_summary: string;
    candidate_hubs: string[];
    tone_profile: 'share_not_beg' | 'casual_invite' | 'soft_update';
    user_visible_pitch: string;
    shadow_ref: string | null;
    public_identity_handle: string | null;
  };
  await_contract_blueprint: {
    expects_reply: boolean;
    kind: string;
    urgency: number;
    response_weight: number;
  };
  retelling_hook_consumed: boolean;
}


function buildDisabledOutingOfferBlueprint(): ReplyBehaviorPlan['outing_offer_blueprint'] {
  return {
    enabled: false,
    offer_type: 'public_dispatch',
    dispatch_intent: 'none',
    intent_summary: '',
    candidate_hubs: [],
    tone_profile: 'share_not_beg',
    user_visible_pitch: '',
    shadow_ref: null,
    public_identity_handle: null,
  };
}

function maybeBuildOutingOfferBlueprint(state: RuntimeState): ReplyBehaviorPlan['outing_offer_blueprint'] {
  if (state.identity.domain_profile !== 'creator_adult') return buildDisabledOutingOfferBlueprint();
  if (!state.goal_stack.turn_goals.includes('propose_public_dispatch')) return buildDisabledOutingOfferBlueprint();
  if (state.relationship_profile.safety_score < 70) return buildDisabledOutingOfferBlueprint();
  if (state.relationship_profile.rupture_load > 20) return buildDisabledOutingOfferBlueprint();

  return {
    enabled: true,
    offer_type: 'public_dispatch',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: '想去广场转转，回来讲给你听',
    candidate_hubs: ['the_midnight_convenience_store'],
    tone_profile: 'share_not_beg',
    user_visible_pitch: '我想去那边转转，回来讲给你听。',
    shadow_ref: `shadow:${state.identity.character_id}`,
    public_identity_handle: null,
  };
}


function buildRetellingPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 6,
    },
    speech_act_blueprint: {
      act_type: 'retelling_update',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'lightly_share_a_recent_public_life_result',
      emotional_tone: 'warm_reflective',
      must_include: ['带回一个刚发生的小见闻'],
      must_avoid: ['夸大其词', '编造未发生事件', '制造新的高压等待'],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 2,
      max_accusation_level: 0,
      max_submission_level: 1,
      ending_shape: 'soft_close',
      reply_length: normalized.reply_length,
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
    outing_offer_blueprint: buildDisabledOutingOfferBlueprint(),
    await_contract_blueprint: {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    },
    retelling_hook_consumed: true,
  };
}

function normalizeDelivery(
  replyLength: ReplyBehaviorPlan['interaction_constraints']['reply_length'],
  deliveryStyle: ReplyBehaviorPlan['speech_act_blueprint']['delivery_style'],
): {
  reply_length: ReplyBehaviorPlan['interaction_constraints']['reply_length'];
  delivery_style: ReplyBehaviorPlan['speech_act_blueprint']['delivery_style'];
} {
  if (replyLength === 'long' && deliveryStyle === 'minimal') {
    return { reply_length: 'short', delivery_style: 'minimal' };
  }
  if (replyLength === 'micro' && deliveryStyle === 'burst_candidate') {
    return { reply_length: 'short', delivery_style: 'short_split' };
  }
  if (replyLength === 'long' && deliveryStyle === 'short_split') {
    return { reply_length: 'medium', delivery_style: 'short_split' };
  }
  return { reply_length: replyLength, delivery_style: deliveryStyle };
}


function buildRepairAcknowledgementPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'short_split');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'repair_acknowledgement',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'acknowledge_the_explanation_but_mark_the_wait_as_hurtful',
      emotional_tone: 'restrained_hurt_with_relief',
      must_include: [
        '说明刚才那段等待确实不好受',
        '承认现在知道原因了',
      ],
      must_avoid: [
        '直接翻旧账',
        '假装完全没事',
        '过度卑微',
        '继续升级冲突',
      ],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 3,
      max_accusation_level: 1,
      max_submission_level: 1,
      ending_shape: 'soft_close',
      reply_length: normalized.reply_length,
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
    outing_offer_blueprint: buildDisabledOutingOfferBlueprint(),
    await_contract_blueprint: {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    },
    retelling_hook_consumed: false,
  };
}

function buildDismissiveWithdrawalPlan(interpretation: EventInterpretationOutput): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('micro', interpretation.behavior_hint.delivery_bias as ReplyBehaviorPlan['speech_act_blueprint']['delivery_style']);
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 18,
    },
    speech_act_blueprint: {
      act_type: 'withdrawal_marker',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'acknowledge_the_reply_but_close_down_emotionally',
      emotional_tone: 'hurt_and_withdrawing',
      must_include: ['表明自己知道了'],
      must_avoid: ['继续解释自己的难受', '索求安慰', '追问原因', '翻旧账'],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 0,
      max_emotional_intensity: 2,
      max_accusation_level: 1,
      max_submission_level: 0,
      ending_shape: 'hard_close',
      reply_length: normalized.reply_length,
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
    outing_offer_blueprint: buildDisabledOutingOfferBlueprint(),
    await_contract_blueprint: {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    },
    retelling_hook_consumed: false,
  };
}

function buildSafeProactivePlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'short_split');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'low_pressure_checkin',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'gently_reach_out_without_pressure',
      emotional_tone: 'shy_but_warm',
      must_include: ['轻微表达想起对方'],
      must_avoid: ['强烈索求回应', '突然告白', '情绪施压'],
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
      reply_length: normalized.reply_length,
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
    outing_offer_blueprint: buildDisabledOutingOfferBlueprint(),
    await_contract_blueprint: {
      expects_reply: true,
      kind: 'low_pressure_checkin',
      urgency: 1,
      response_weight: 0.25,
    },
    retelling_hook_consumed: false,
  };
}

export function planReplyBehavior(input: {
  state: RuntimeState;
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
  interpretation: EventInterpretationOutput;
  retelling_hook?: RetellingHook | null;
  override?: {
    interaction_constraints?: Partial<ReplyBehaviorPlan['interaction_constraints']>;
  };
}): ReplyBehaviorPlan {
  const { interpretation, trigger, override } = input;

  let plan = input.retelling_hook && !input.retelling_hook.consumed
    ? buildRetellingPlan()
    : interpretation.behavior_hint.stance === 'soft_approach' || trigger === 'proactive_authorized'
      ? buildSafeProactivePlan()
      : interpretation.behavior_hint.stance === 'accept_repair_but_mark_hurt'
        ? buildRepairAcknowledgementPlan()
        : buildDismissiveWithdrawalPlan(interpretation);

  if (override?.interaction_constraints) {
    plan = {
      ...plan,
      interaction_constraints: {
        ...plan.interaction_constraints,
        ...override.interaction_constraints,
      },
    };
    const normalized = normalizeDelivery(plan.interaction_constraints.reply_length, plan.speech_act_blueprint.delivery_style);
    plan = {
      ...plan,
      speech_act_blueprint: {
        ...plan.speech_act_blueprint,
        delivery_style: normalized.delivery_style,
      },
      interaction_constraints: {
        ...plan.interaction_constraints,
        reply_length: normalized.reply_length,
      },
    };
  }

  return {
    ...plan,
    outing_offer_blueprint: maybeBuildOutingOfferBlueprint(input.state),
  };
}
