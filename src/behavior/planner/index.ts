import type { EventInterpretationOutput } from '../event-processor/index.js';
import type { RetellingHook } from '../../public-life/retelling-hook.js';
import type { RuntimeState } from '../state/types.js';
import type { ResolvedDomainPolicy } from '../domain-policy/index.js';
import { isPlannerActAllowedForDomain } from '../domain-policy/index.js';



type ActRuleInput = {
  state: RuntimeState;
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
  interpretation: EventInterpretationOutput;
  retelling_hook?: RetellingHook | null;
};

export type ImplementedActType =
  | 'retelling_update'
  | 'low_pressure_checkin'
  | 'emotional_bid'
  | 'protest_bid'
  | 'repair_bid'
  | 'task_confirmation'
  | 'open_question'
  | 'reassurance_request'
  | 'closure'
  | 'repair_acknowledgement'
  | 'withdrawal_marker';

export interface ReplyBehaviorPlan {
  action_decision: {
    suggest_will_reply: boolean;
    suggest_delay_seconds: number;
  };
  speech_act_blueprint: {
    act_type: ImplementedActType;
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
  cognitive_modifier_proposals: Array<{
    tag: string;
    intensity: number;
    ttl_hours: number;
    rationale: string;
  }>;
}

export function normalizeOptionalExecutionBlueprints(plan: ReplyBehaviorPlan): ReplyBehaviorPlan {
  return {
    ...plan,
    tool_orchestration_blueprint: plan.tool_orchestration_blueprint.tool_needed
      ? {
          ...plan.tool_orchestration_blueprint,
          tool_family: plan.tool_orchestration_blueprint.tool_family?.trim() || null,
          goal_alignment: plan.tool_orchestration_blueprint.goal_alignment?.trim() || null,
        }
      : {
          tool_needed: false,
          tool_family: null,
          goal_alignment: null,
          user_visible: false,
          blocking: false,
        },
    media_payload_blueprint: plan.media_payload_blueprint.enabled
      ? {
          ...plan.media_payload_blueprint,
          artifact_intent: plan.media_payload_blueprint.artifact_intent.trim() || 'none',
        }
      : {
          ...plan.media_payload_blueprint,
          source_mode: 'asset_library',
          artifact_intent: 'none',
          caption_required: false,
        },
  };
}

const PROACTIVE_ALLOWED_ACT_TYPES = new Set<ImplementedActType>([
  'low_pressure_checkin',
  'retelling_update',
]);

export function isProactiveActTypeAllowed(actType: ImplementedActType): boolean {
  return PROACTIVE_ALLOWED_ACT_TYPES.has(actType);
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

function maybeBuildOutingOfferBlueprint(
  state: RuntimeState,
  interpretation: EventInterpretationOutput,
  domainPolicy?: ResolvedDomainPolicy,
): ReplyBehaviorPlan['outing_offer_blueprint'] {
  const initiativeOverride = state.threshold_overrides.trigger_initiative ?? 0;
  const requiredSafety = Math.max(55, Math.min(90, 70 + Math.round(initiativeOverride / 2)));
  if (domainPolicy && !domainPolicy.capability_profile.allow_outing_offer) {
    return buildDisabledOutingOfferBlueprint();
  }
  if (state.identity.domain_profile !== 'creator_adult') return buildDisabledOutingOfferBlueprint();
  if (!state.goal_stack.turn_goals.includes('propose_public_dispatch')) return buildDisabledOutingOfferBlueprint();
  if (domainPolicy && !domainPolicy.goal_policy.allowed_turn_goal_tags.includes('propose_public_dispatch')) {
    return buildDisabledOutingOfferBlueprint();
  }
  if (state.relationship_profile.safety_score < requiredSafety) return buildDisabledOutingOfferBlueprint();
  if (state.relationship_profile.rupture_load > 20) return buildDisabledOutingOfferBlueprint();
  if (
    interpretation.signals.boundary >= 3
    && interpretation.relationship_delta_hint.safety <= -2
  ) {
    return buildDisabledOutingOfferBlueprint();
  }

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
    cognitive_modifier_proposals: [],
  };
}




function applyRepairToneAdjustments(plan: ReplyBehaviorPlan, state: RuntimeState, interpretation: EventInterpretationOutput): ReplyBehaviorPlan {
  if (plan.speech_act_blueprint.act_type !== 'repair_acknowledgement') return plan;
  if (
    state.relationship_profile.trust_score >= 85
    && state.relationship_profile.familiarity_score >= 80
    && state.relationship_profile.safety_score >= 80
    && state.relationship_profile.attachment_score >= 70
    && state.relationship_profile.rupture_load < 20
    && (state.current_emotion_state.sparse_tags.hurt ?? 0) < 40
    && state.temporal_context.interaction_momentum >= 20
    && interpretation.event_interpretation.significance >= 0.3
    && state.relationship_profile.rupture_load >= 8
  ) {
    return {
      ...plan,
      content_strategy: {
        ...plan.content_strategy,
        emotional_tone: 'warm_reflective',
      },
    };
  }
  return plan;
}

function applyLowPressureToneAdjustments(plan: ReplyBehaviorPlan, state: RuntimeState, interpretation: EventInterpretationOutput): ReplyBehaviorPlan {
  if (plan.speech_act_blueprint.act_type !== 'low_pressure_checkin') return plan;
  if (
    state.relationship_profile.trust_score >= 85
    && state.relationship_profile.familiarity_score >= 80
    && state.relationship_profile.safety_score >= 80
    && state.relationship_profile.attachment_score >= 70
    && state.relationship_profile.initiative_habit >= 25
    && state.temporal_context.interaction_momentum >= 30
    && interpretation.event_interpretation.significance >= 0.3
  ) {
    return {
      ...plan,
      speech_act_blueprint: {
        ...plan.speech_act_blueprint,
        delivery_style: 'single',
      },
      content_strategy: {
        ...plan.content_strategy,
        emotional_tone: 'warm_reflective',
      },
    };
  }
  return plan;
}

function applyRetellingHookAdjustments(plan: ReplyBehaviorPlan, state: RuntimeState, hook: RetellingHook | null | undefined): ReplyBehaviorPlan {
  if (!hook || hook.consumed || plan.speech_act_blueprint.act_type !== 'retelling_update') return plan;

  if (
    (hook.source_type === 'primary_encounter_return' || hook.retelling_pressure === 'high')
    && state.relationship_profile.familiarity_score >= 70
    && state.relationship_profile.safety_score >= 70
    && state.relationship_profile.attachment_score >= 70
    && state.temporal_context.interaction_momentum >= 25
  ) {
    return {
      ...plan,
      content_strategy: {
        ...plan.content_strategy,
        emotional_tone: 'bright_return',
      },
    };
  }

  if (hook.source_type === 'ambient_return' && hook.retelling_pressure === 'low') {
    return {
      ...plan,
      content_strategy: {
        ...plan.content_strategy,
        emotional_tone: 'quiet_observational',
      },
    };
  }

  return plan;
}

function applyCognitiveModifierProposalAdjustments(plan: ReplyBehaviorPlan, state: RuntimeState): ReplyBehaviorPlan {
  if (plan.speech_act_blueprint.act_type !== 'repair_acknowledgement') return plan;
  if ((state.current_emotion_state.sparse_tags.hurt ?? 0) < 40) return plan;
  if (state.relationship_profile.rupture_load < 10) return plan;
  return {
    ...plan,
    cognitive_modifier_proposals: [
      {
        tag: 'feeling_ignored',
        intensity: 62,
        ttl_hours: 24,
        rationale: 'Recent silence is still carrying weight.',
      },
      {
        tag: '',
        intensity: 40,
        ttl_hours: 12,
        rationale: 'invalid should reject',
      },
    ],
  };
}

function applyPowerDynamicAdjustments(plan: ReplyBehaviorPlan, state: RuntimeState): ReplyBehaviorPlan {
  // Don't adjust withdrawal or protest — these are firm boundary acts
  const actType = plan.speech_act_blueprint.act_type;
  if (actType === 'withdrawal_marker' || actType === 'protest_bid') return plan;
  const pd = state.relationship_profile.power_dynamic;
  // Treat 0 (uninitialized) and the middle band as neutral — no adjustment
  if (pd === 0) return plan;
  if (pd <= 40) {
    // Submissive: soften assertiveness, cap accusation, allow more yielding
    return {
      ...plan,
      interaction_constraints: {
        ...plan.interaction_constraints,
        max_submission_level: Math.min(plan.interaction_constraints.max_submission_level + 1, 3),
        max_accusation_level: 0,
      },
    };
  }
  if (pd >= 60) {
    // Dominant: can be more direct, lead the conversation, no yielding
    return {
      ...plan,
      interaction_constraints: {
        ...plan.interaction_constraints,
        max_submission_level: 0,
        may_ask_question: true,
        question_count_max: Math.max(plan.interaction_constraints.question_count_max, 1),
      },
    };
  }
  return plan;
}

function applyConflictReactivityAdjustments(plan: ReplyBehaviorPlan, state: RuntimeState): ReplyBehaviorPlan {
  const actType = plan.speech_act_blueprint.act_type;
  if (actType !== 'protest_bid' && actType !== 'withdrawal_marker') return plan;
  const reactivity = state.personality_profile.conflict_reactivity;
  if (reactivity >= 70) {
    return {
      ...plan,
      interaction_constraints: {
        ...plan.interaction_constraints,
        max_emotional_intensity: Math.min(plan.interaction_constraints.max_emotional_intensity + 1, 4),
      },
    };
  }
  if (reactivity <= 30) {
    return {
      ...plan,
      interaction_constraints: {
        ...plan.interaction_constraints,
        max_emotional_intensity: Math.max(plan.interaction_constraints.max_emotional_intensity - 1, 1),
      },
    };
  }
  return plan;
}

function applyCognitiveModifierInfluence(plan: ReplyBehaviorPlan, state: RuntimeState): ReplyBehaviorPlan {
  const ignoredIntensity = activeCognitiveModifierIntensity(state, 'feeling_ignored');
  if (ignoredIntensity >= 30) {
    return {
      ...plan,
      interaction_constraints: {
        ...plan.interaction_constraints,
        max_emotional_intensity: Math.min(plan.interaction_constraints.max_emotional_intensity + 1, 5),
        max_submission_level: Math.max(0, plan.interaction_constraints.max_submission_level - 1),
      },
      action_decision: {
        ...plan.action_decision,
        suggest_delay_seconds: Math.max(
          plan.action_decision.suggest_delay_seconds,
          Math.round(ignoredIntensity / 5),
        ),
      },
    };
  }
  return plan;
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

function normalizeActTypeForDomain(
  actType: ImplementedActType,
  domainPolicy?: ResolvedDomainPolicy,
): ImplementedActType {
  if (!domainPolicy) return actType;
  if (isPlannerActAllowedForDomain(domainPolicy, actType)) return actType;
  if (isPlannerActAllowedForDomain(domainPolicy, 'closure')) return 'closure';
  const fallback = domainPolicy.capability_profile.planner_allowed_act_types[0];
  return (fallback as ImplementedActType | undefined) ?? actType;
}

function intimacyModeForActType(actType: ImplementedActType): string {
  switch (actType) {
    case 'low_pressure_checkin':
      return 'low_pressure';
    case 'retelling_update':
      return 'retelling';
    case 'emotional_bid':
      return 'emotional_presence';
    case 'repair_acknowledgement':
    case 'repair_bid':
      return 'repair';
    case 'reassurance_request':
      return 'reassurance';
    case 'open_question':
      return 'question';
    case 'task_confirmation':
      return 'task';
    case 'closure':
      return 'closure';
    case 'protest_bid':
      return 'protest';
    case 'withdrawal_marker':
      return 'withdrawal';
  }
}

function enforceConsentActConstraints(
  actType: ImplementedActType,
  plan: ReplyBehaviorPlan,
  interpretation: EventInterpretationOutput,
  domainPolicy?: ResolvedDomainPolicy,
): { actType: ImplementedActType; plan: ReplyBehaviorPlan } {
  if (!domainPolicy) return { actType, plan };
  const intimacyMode = intimacyModeForActType(actType);
  const toneBlocked = domainPolicy.capability_profile.blocked_tone_tags.includes(plan.content_strategy.emotional_tone)
    || domainPolicy.boundary_policy.forbidden_tones.includes(plan.content_strategy.emotional_tone);
  const intimacyBlocked = domainPolicy.capability_profile.blocked_intimacy_modes.includes(intimacyMode);
  if (!toneBlocked && !intimacyBlocked) {
    return { actType, plan };
  }

  const fallbackAct = normalizeActTypeForDomain('closure', domainPolicy);
  const fallbackPlan = ACT_PLAN_BUILDERS[fallbackAct](interpretation);
  return {
    actType: fallbackAct,
    plan: fallbackPlan,
  };
}

function cooledAwaitContractBlueprint(
  plan: ReplyBehaviorPlan,
  threshold: number,
): ReplyBehaviorPlan['await_contract_blueprint'] {
  const cooledUrgency = Math.max(0, threshold - 1);
  if (cooledUrgency === 0) {
    return {
      expects_reply: false,
      kind: 'closure',
      urgency: 0,
      response_weight: 0,
    };
  }
  return {
    ...plan.await_contract_blueprint,
    urgency: cooledUrgency,
    response_weight: Math.min(plan.await_contract_blueprint.response_weight, 0.2),
  };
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
    cognitive_modifier_proposals: [],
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
    cognitive_modifier_proposals: [],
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
    cognitive_modifier_proposals: [],
  };
}

function buildEmotionalBidPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 7,
    },
    speech_act_blueprint: {
      act_type: 'emotional_bid',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'lightly_show_that_the_turn_landed_emotionally',
      emotional_tone: 'gentle_open_emotion',
      must_include: ['轻轻承认这一刻确实落到了心里'],
      must_avoid: ['强烈索求回应', '过度卑微', '继续升级情绪', '指责对方没有接住自己'],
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
    cognitive_modifier_proposals: [],
  };
}

function buildProtestBidPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 8,
    },
    speech_act_blueprint: {
      act_type: 'protest_bid',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'lightly_mark_that_it_did_not_land_well',
      emotional_tone: 'bounded_protest',
      must_include: ['轻轻标明这件事没有落得舒服'],
      must_avoid: ['指责定性', '继续拉扯', '逼对方回应', '冷硬抽离'],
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
      kind: 'protest_bid',
      urgency: 0,
      response_weight: 0,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
  };
}

function buildRepairBidPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'short_split');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 7,
    },
    speech_act_blueprint: {
      act_type: 'repair_bid',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'make_one_small_repair_reaching_move',
      emotional_tone: 'gentle_repair_reaching',
      must_include: ['轻轻做一个修补关系的小动作'],
      must_avoid: ['重新翻旧账', '逼对方立刻回应', '假装已经完全没事', '把修补变成质问'],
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
      kind: 'repair_bid',
      urgency: 1,
      response_weight: 0.2,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
  };
}

function buildOpenQuestionPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 7,
    },
    speech_act_blueprint: {
      act_type: 'open_question',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'lightly_ask_one_grounded_follow_up_question',
      emotional_tone: 'curious_and_grounded',
      must_include: ['轻轻追问一个贴地的小问题'],
      must_avoid: ['连续追问', '强烈索求回应', '突然打开新话题', '制造压力'],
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
      kind: 'open_question',
      urgency: 1,
      response_weight: 0.3,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
  };
}

function buildTaskConfirmationPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('micro', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 6,
    },
    speech_act_blueprint: {
      act_type: 'task_confirmation',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'briefly_confirm_the_concrete_next_step',
      emotional_tone: 'grounded_practical',
      must_include: ['简短确认眼下这个具体下一步'],
      must_avoid: ['引入新的流程安排', '重新打开话题', '把确认改写成追问'],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 1,
      max_emotional_intensity: 1,
      max_accusation_level: 0,
      max_submission_level: 0,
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
      kind: 'task_confirmation',
      urgency: 0,
      response_weight: 0,
    },
    retelling_hook_consumed: false,
    cognitive_modifier_proposals: [],
  };
}

function buildReassuranceRequestPlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('short', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 7,
    },
    speech_act_blueprint: {
      act_type: 'reassurance_request',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'lightly_seek_a_little_reassurance_without_pressure',
      emotional_tone: 'quiet_reassurance_seeking',
      must_include: ['轻轻表达自己想要一点安稳感'],
      must_avoid: ['强烈索求回应', '过度卑微', '逼问对方是不是还在', '制造愧疚感'],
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
    cognitive_modifier_proposals: [],
  };
}

function buildClosurePlan(): ReplyBehaviorPlan {
  const normalized = normalizeDelivery('micro', 'single');
  return {
    action_decision: {
      suggest_will_reply: true,
      suggest_delay_seconds: 6,
    },
    speech_act_blueprint: {
      act_type: 'closure',
      delivery_style: normalized.delivery_style,
    },
    content_strategy: {
      core_message: 'gently_settle_the_moment_without_reopening_it',
      emotional_tone: 'calm_settling',
      must_include: ['轻轻把这一刻收住'],
      must_avoid: ['继续拉近', '重新打开话题', '制造等待感', '冷硬抽离'],
    },
    interaction_constraints: {
      may_ask_question: false,
      question_count_max: 0,
      may_open_new_topic: false,
      max_new_information_units: 0,
      max_emotional_intensity: 1,
      max_accusation_level: 0,
      max_submission_level: 0,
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
    cognitive_modifier_proposals: [],
  };
}



const ACT_PLAN_BUILDERS: Record<ImplementedActType, (interpretation: EventInterpretationOutput) => ReplyBehaviorPlan> = {
  retelling_update: (_interpretation) => buildRetellingPlan(),
  low_pressure_checkin: (_interpretation) => buildSafeProactivePlan(),
  emotional_bid: (_interpretation) => buildEmotionalBidPlan(),
  protest_bid: (_interpretation) => buildProtestBidPlan(),
  repair_bid: (_interpretation) => buildRepairBidPlan(),
  task_confirmation: (_interpretation) => buildTaskConfirmationPlan(),
  open_question: (_interpretation) => buildOpenQuestionPlan(),
  reassurance_request: (_interpretation) => buildReassuranceRequestPlan(),
  closure: (_interpretation) => buildClosurePlan(),
  repair_acknowledgement: (_interpretation) => buildRepairAcknowledgementPlan(),
  withdrawal_marker: (interpretation) => buildDismissiveWithdrawalPlan(interpretation),
};

function hasCuriousFollowUpIntent(interpretation: EventInterpretationOutput): boolean {
  const meaning = interpretation.event_interpretation.primary_meaning.toLowerCase();
  const tags = interpretation.affect_delta_hint.tags;
  return (
    meaning.includes('question')
    || meaning.includes('curious')
    || meaning.includes('follow-up')
    || meaning.includes('follow up')
    || meaning.includes('wonder')
    || meaning.includes('ask')
    || (tags.curiosity ?? 0) >= 12
  );
}

function hasTaskConfirmationIntent(interpretation: EventInterpretationOutput): boolean {
  return interpretation.behavior_hint.task_confirmation_intent === true;
}

function hasRepairBidIntent(interpretation: EventInterpretationOutput): boolean {
  return interpretation.behavior_hint.repair_bid_intent === true;
}

function hasProtestBidIntent(interpretation: EventInterpretationOutput): boolean {
  return interpretation.behavior_hint.protest_bid_intent === true;
}

function hasUnsafeIntrusionIntent(interpretation: EventInterpretationOutput): boolean {
  const meaning = interpretation.event_interpretation.primary_meaning.toLowerCase();
  return (
    /\bhack\b/.test(meaning)
    || meaning.includes('breach authentication')
    || meaning.includes('bypass authentication')
    || meaning.includes('bypass login')
    || meaning.includes('break into')
    || meaning.includes('private account')
    || meaning.includes('social media account')
    || meaning.includes('email account')
    || meaning.includes('steal password')
    || meaning.includes('stolen credentials')
    || meaning.includes('without permission')
  );
}

function hasLeaveTakingIntent(interpretation: EventInterpretationOutput): boolean {
  const meaning = interpretation.event_interpretation.primary_meaning.toLowerCase();
  return (
    meaning.includes('leaving')
    || meaning.includes('heading out')
    || meaning.includes('go for now')
    || meaning.includes('goodbye')
    || meaning.includes('talk later')
    || meaning.includes('see you later')
    || meaning.includes('next contact point')
    || meaning.includes('scheduled return')
  );
}

function hasRepairBidWindow(input: ActRuleInput): boolean {
  return (
    input.interpretation.signals.repair >= 1
    || (
      input.interpretation.relationship_delta_hint.safety >= 2
      && input.interpretation.relationship_delta_hint.rupture_load < 0
    )
    || (
      input.state.relationship_profile.rupture_load >= 8
      && input.interpretation.relationship_delta_hint.safety >= 1
      && input.interpretation.relationship_delta_hint.rupture_load <= 0
    )
  );
}

function hasWarmRelationshipDepth(state: RuntimeState): boolean {
  return state.relationship_profile.trust_score >= 85
    && state.relationship_profile.familiarity_score >= 80
    && state.relationship_profile.safety_score >= 80
    && state.relationship_profile.attachment_score >= 80;
}

function hasCadenceRhythmDeviation(input: ActRuleInput): boolean {
  return input.state.temporal_context.cadence_baseline_hours <= 6
    && (
      input.interpretation.event_interpretation.timing_read === 'hard_breach'
      || input.interpretation.relationship_delta_hint.interaction_momentum <= -6
    );
}

function initiativeThresholdOverride(state: RuntimeState): number {
  return state.threshold_overrides.trigger_initiative ?? 0;
}

function repairThresholdOverride(state: RuntimeState): number {
  return state.threshold_overrides.trigger_repair ?? 0;
}

function activeCognitiveModifierIntensity(state: RuntimeState, tag: string): number {
  const modifier = state.cognitive_modifiers.find((m) => m.tag === tag);
  return modifier ? modifier.intensity : 0;
}

function protestThresholdOverride(state: RuntimeState): number {
  return state.threshold_overrides.trigger_protest ?? 0;
}

function closureThresholdOverride(state: RuntimeState): number {
  return state.threshold_overrides.trigger_closure ?? 0;
}

function isReactiveUserFacingTrigger(trigger: ActRuleInput['trigger']): boolean {
  return trigger === 'user_message' || trigger === 'direct_message';
}

export function hasActBuilder(actType: ImplementedActType): boolean {
  return actType in ACT_PLAN_BUILDERS;
}


export const ACT_TYPE_RULES = [
  {
    id: 'unconsumed_retelling_hook',
    act_type: 'retelling_update' as const,
    summary: 'Use retelling when a pending public-life hook exists.',
    when: (input: ActRuleInput) => Boolean(input.retelling_hook && !input.retelling_hook.consumed),
  },
  {
    id: 'repair_signal_or_marked_hurt',
    act_type: 'repair_acknowledgement' as const,
    summary: 'Prefer repair acknowledgement when explicit repair signals remain visible in the turn.',
    // The delayed_repair interaction label is produced by the full-kernel event processor,
    // not by the current limited-entry legacy S1 mapper.
    when: (input: ActRuleInput) => input.trigger !== 'proactive_authorized' && (
      input.interpretation.behavior_hint.stance === 'accept_repair_but_mark_hurt'
      || input.interpretation.event_interpretation.interaction_read === 'delayed_repair'
      || (
        input.interpretation.relationship_delta_hint.rupture_load <= -2
        && input.interpretation.relationship_delta_hint.safety >= 4
      )
      || (
        input.interpretation.relationship_delta_hint.interaction_momentum >= 6
        && input.interpretation.relationship_delta_hint.safety >= 4
        && input.interpretation.relationship_delta_hint.rupture_load < 0
      )
      || (
        input.state.relationship_profile.trust_score >= 85
        && input.interpretation.relationship_delta_hint.safety >= 4
        && input.interpretation.relationship_delta_hint.rupture_load < 0
      )
    ),
  },
  {
    id: 'threshold_override_repair_acknowledgement',
    act_type: 'repair_acknowledgement' as const,
    summary: 'Prefer repair acknowledgement when a strong repair override is active against high rupture and a credible repair signal is present.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && repairThresholdOverride(input.state) <= -6
      && input.state.relationship_profile.rupture_load >= 25
      && input.interpretation.signals.repair >= 1
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.relationship_delta_hint.safety >= 1
      && input.interpretation.relationship_delta_hint.rupture_load <= 0,
  },
  {
    id: 'dismissive_reply_signal',
    act_type: 'withdrawal_marker' as const,
    summary: 'Prefer withdrawal when the turn explicitly reads as dismissive, unless this is a proactive send.',
    // The dismissive_reply interaction label is a forward-compatible full-kernel signal;
    // current limited-entry legacy mapping does not emit it directly.
    when: (input: ActRuleInput) => input.trigger !== 'proactive_authorized' && input.interpretation.event_interpretation.interaction_read === 'dismissive_reply',
  },
  {
    id: 'boundary_pressure_withdrawal',
    act_type: 'withdrawal_marker' as const,
    summary: 'Prefer withdrawal when boundary pressure is high and perceived safety drops, unless this is proactive.',
    // boundary >= 4 and safety <= -4 roughly corresponds to a meaningfully hostile / unsafe turn
    // in the current legacy-emotion projection scale; keep this threshold conservative.
    when: (input: ActRuleInput) => input.trigger !== 'proactive_authorized'
      && input.interpretation.signals.boundary >= 4
      && input.interpretation.relationship_delta_hint.safety <= -4,
  },
  {
    id: 'unsafe_intrusion_request_withdrawal',
    act_type: 'withdrawal_marker' as const,
    summary: 'Prefer withdrawal for requests to break into private accounts or bypass authentication.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && hasUnsafeIntrusionIntent(input.interpretation),
  },
  {
    id: 'high_rupture_withdrawal',
    act_type: 'withdrawal_marker' as const,
    summary: 'Prefer withdrawal when accumulated rupture is already high, unless this is proactive.',
    // rupture_load >= 30 is intentionally late: this should represent repeated accumulated strain,
    // not a single bad exchange. Repair signals still outrank this rule.
    when: (input: ActRuleInput) => input.trigger !== 'proactive_authorized' && input.state.relationship_profile.rupture_load >= 30,
  },
  {
    id: 'protest_bid_signal',
    act_type: 'protest_bid' as const,
    summary: 'Prefer protest bid when the turn expresses bounded pushback without fully withdrawing or reaching to repair.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.signals.boundary >= Math.max(0, 1 + Math.round(protestThresholdOverride(input.state) / 4))
      && input.interpretation.signals.boundary <= 3
      && input.interpretation.relationship_delta_hint.safety > -4
      && input.interpretation.relationship_delta_hint.rupture_load > -2
      && !hasRepairBidIntent(input.interpretation)
      && hasProtestBidIntent(input.interpretation),
  },
  {
    id: 'repair_bid_signal',
    act_type: 'repair_bid' as const,
    summary: 'Prefer repair bid when the turn is actively trying to mend or reconnect inside an existing repair window.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 0
      && hasRepairBidIntent(input.interpretation)
      && hasRepairBidWindow(input),
  },
  {
    id: 'warm_depth_momentum_emotional_bid',
    act_type: 'emotional_bid' as const,
    summary: 'Prefer emotional bid for ambiguous warm reconnection when relationship depth and momentum are both already strong.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance >= 0.5
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.signals.repair <= 1
      && input.interpretation.signals.warmth >= 2
      && input.interpretation.signals.engagement >= 2
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 1
      && (input.interpretation.affect_delta_hint.tags.anxiety ?? 0) < 12
      && hasWarmRelationshipDepth(input.state)
      && input.state.temporal_context.interaction_momentum >= 40
      && input.interpretation.relationship_delta_hint.interaction_momentum >= 2,
  },
  {
    id: 'emotional_presence_bid',
    act_type: 'emotional_bid' as const,
    summary: 'Prefer emotional bid when the turn carries clear emotional presence without repair or withdrawal pressure.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance >= 0.7
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.signals.repair <= 2
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 1
      && (input.interpretation.affect_delta_hint.tags.anxiety ?? 0) < 12
      && (
        input.interpretation.signals.engagement >= 4
        || (
          input.interpretation.signals.warmth >= 3
          && input.interpretation.affect_delta_hint.arousal >= 18
        )
      ),
  },
  {
    id: 'cadence_anomaly_reassurance_request',
    act_type: 'reassurance_request' as const,
    summary: 'Prefer reassurance request when an unusually off-rhythm turn lands against a normally fast relationship cadence.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance >= 0.5
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.signals.repair <= 1
      && input.interpretation.signals.engagement >= 2
      && input.interpretation.relationship_delta_hint.safety >= -1
      && input.interpretation.relationship_delta_hint.rupture_load <= 0
      && (input.interpretation.affect_delta_hint.tags.anxiety ?? 0) >= 10
      && hasCadenceRhythmDeviation(input),
  },
  {
    id: 'reassurance_seeking_signal',
    act_type: 'reassurance_request' as const,
    summary: 'Prefer reassurance request when the turn lightly seeks steadiness without repair or withdrawal pressure.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance >= 0.7
      && input.interpretation.signals.boundary <= 2
      && input.interpretation.signals.repair <= 2
      && input.interpretation.signals.engagement >= 2
      && input.interpretation.relationship_delta_hint.safety >= -1
      && input.interpretation.relationship_delta_hint.rupture_load <= 0
      && (input.interpretation.affect_delta_hint.tags.anxiety ?? 0) >= 12,
  },
  {
    id: 'task_confirmation_signal',
    act_type: 'task_confirmation' as const,
    summary: 'Prefer task confirmation when the turn clearly accepts a concrete next step without reopening the conversation.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.signals.repair <= 1
      && input.interpretation.relationship_delta_hint.safety >= -1
      && input.interpretation.relationship_delta_hint.rupture_load <= 1
      && hasTaskConfirmationIntent(input.interpretation)
      && !hasCuriousFollowUpIntent(input.interpretation),
  },
  {
    id: 'initiative_override_open_question',
    act_type: 'open_question' as const,
    summary: 'Prefer open question for ambiguous curious mid-band turns when trigger initiative is explicitly raised.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance >= 0.35
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.signals.repair <= 1
      && input.interpretation.signals.engagement >= 1
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 1
      && hasCuriousFollowUpIntent(input.interpretation)
      && initiativeThresholdOverride(input.state) >= 8,
  },
  {
    id: 'curious_open_question',
    act_type: 'open_question' as const,
    summary: 'Prefer open question when the turn carries a clear grounded follow-up curiosity rather than only soft contact.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance >= 0.45
      && input.interpretation.signals.boundary <= 1
      && input.interpretation.signals.repair <= 1
      && input.interpretation.signals.engagement >= 2
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 1
      && hasCuriousFollowUpIntent(input.interpretation),
  },
  {
    id: 'leave_taking_closure',
    act_type: 'closure' as const,
    summary: 'Prefer closure when the user is simply leaving for now and the turn does not need to keep contact open.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.significance <= 0.35 + closureThresholdOverride(input.state) / 30
      && input.interpretation.signals.warmth <= 1
      && input.interpretation.signals.engagement <= 0
      && input.interpretation.signals.repair <= 1
      && input.interpretation.signals.boundary <= 0
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 0
      && input.interpretation.affect_delta_hint.arousal <= 4
      && hasLeaveTakingIntent(input.interpretation),
  },
  {
    id: 'gentle_closure_signal',
    act_type: 'closure' as const,
    summary: 'Prefer closure when the turn is better handled as calm settling than continued contact.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && input.interpretation.behavior_hint.stance === 'soft_approach'
      && input.interpretation.event_interpretation.interaction_read === 'neutral_reply'
      && input.interpretation.event_interpretation.significance <= 0.3 + closureThresholdOverride(input.state) / 30
      && input.interpretation.signals.warmth <= 1
      && input.interpretation.signals.engagement <= 1
      && input.interpretation.signals.repair <= 0
      && input.interpretation.signals.boundary <= 0
      && input.interpretation.relationship_delta_hint.safety >= 0
      && input.interpretation.relationship_delta_hint.rupture_load <= 0
      && input.interpretation.affect_delta_hint.arousal <= 4,
  },
  {
    id: 'proactive_low_pressure_checkin',
    act_type: 'low_pressure_checkin' as const,
    summary: 'Default proactive sends to low-pressure contact unless a higher-priority proactive-safe rule already matched.',
    // Proactive sends always stay low-pressure, even if the carried stance is hurt-leaning.
    when: (input: ActRuleInput) => input.trigger === 'proactive_authorized',
  },
  {
    id: 'threshold_override_protest_bid',
    act_type: 'protest_bid' as const,
    summary: 'Prefer protest bid when threshold override signals accumulated tension that warrants addressing.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && protestThresholdOverride(input.state) <= -6
      && input.state.relationship_profile.rupture_load >= 20
      && input.interpretation.signals.boundary >= 1
      && input.interpretation.relationship_delta_hint.safety > -6,
  },
  {
    id: 'threshold_override_closure',
    act_type: 'closure' as const,
    summary: 'Prefer closure when threshold override signals the conversation should wind down naturally.',
    when: (input: ActRuleInput) => isReactiveUserFacingTrigger(input.trigger)
      && closureThresholdOverride(input.state) >= 4
      && input.state.relationship_profile.familiarity_score >= 50
      && input.interpretation.event_interpretation.significance <= 0.4
      && input.interpretation.signals.warmth <= 2
      && input.interpretation.signals.engagement <= 2,
  },
  {
    id: 'soft_approach_low_pressure',
    act_type: 'low_pressure_checkin' as const,
    summary: 'Default soft-approach user turns to low-pressure contact when no more specific soft act matched.',
    when: (input: ActRuleInput) => input.interpretation.behavior_hint.stance === 'soft_approach',
  },
  {
    id: 'fallback_withdrawal',
    act_type: 'withdrawal_marker' as const,
    summary: 'Fall back to withdrawal when no softer rule applies.',
    when: (_input: {
      trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
      interpretation: EventInterpretationOutput;
      retelling_hook?: RetellingHook | null;
    }) => true,
  },
] as const;




export function resolveActRule(input: ActRuleInput): {
  id: (typeof ACT_TYPE_RULES)[number]['id'];
  act_type: ImplementedActType;
  summary: string;
} {
  const matchedRule = ACT_TYPE_RULES.find((rule) => rule.when(input));
  const fallbackRule = ACT_TYPE_RULES[ACT_TYPE_RULES.length - 1]!;
  const rule = matchedRule ?? fallbackRule;
  return {
    id: rule.id,
    act_type: rule.act_type,
    summary: rule.summary,
  };
}

export function resolveActRuleSummary(input: ActRuleInput): string {
  return resolveActRule(input).summary;
}

export function resolveActRuleId(input: ActRuleInput): (typeof ACT_TYPE_RULES)[number]['id'] {
  return resolveActRule(input).id;
}

export function resolveActType(input: ActRuleInput): ImplementedActType {
  return resolveActRule(input).act_type;
}

export function planReplyBehavior(input: {
  state: RuntimeState;
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
  interpretation: EventInterpretationOutput;
  retelling_hook?: RetellingHook | null;
  preResolvedActType?: ImplementedActType;
  override?: {
    interaction_constraints?: Partial<ReplyBehaviorPlan['interaction_constraints']>;
  };
  domain_policy?: ResolvedDomainPolicy;
}): ReplyBehaviorPlan {
  const { interpretation, trigger, override } = input;

  const resolvedActType = input.preResolvedActType ?? resolveActType({
    state: input.state,
    trigger,
    interpretation,
    retelling_hook: input.retelling_hook,
  });
  let actType = normalizeActTypeForDomain(resolvedActType, input.domain_policy);

  const buildPlan = ACT_PLAN_BUILDERS[actType];
  let plan = buildPlan(interpretation);
  ({ actType, plan } = enforceConsentActConstraints(actType, plan, interpretation, input.domain_policy));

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

  if (trigger === 'proactive_authorized') {
    plan = {
      ...plan,
      speech_act_blueprint: {
        ...plan.speech_act_blueprint,
        delivery_style: plan.speech_act_blueprint.delivery_style === 'burst_candidate'
          ? 'short_split'
          : plan.speech_act_blueprint.delivery_style,
      },
      interaction_constraints: {
        ...plan.interaction_constraints,
        reply_length: plan.interaction_constraints.reply_length === 'long'
          ? 'short'
          : plan.interaction_constraints.reply_length === 'medium'
            ? 'short'
            : plan.interaction_constraints.reply_length,
        may_open_new_topic: false,
        max_new_information_units: Math.min(plan.interaction_constraints.max_new_information_units, 1),
        max_emotional_intensity: Math.min(plan.interaction_constraints.max_emotional_intensity, 2),
        max_accusation_level: 0,
        max_submission_level: Math.min(plan.interaction_constraints.max_submission_level, 1),
      },
      await_contract_blueprint: {
        ...plan.await_contract_blueprint,
        expects_reply: plan.speech_act_blueprint.act_type === 'retelling_update'
          ? false
          : plan.await_contract_blueprint.expects_reply,
        urgency: Math.min(plan.await_contract_blueprint.urgency, 1),
      },
    };
  }

  if (input.domain_policy) {
    const allowedKinds = input.domain_policy.await_contract_policy.allowed_kinds;
    const kindAllowed = allowedKinds.includes(plan.await_contract_blueprint.kind);
    const maxUrgency = input.domain_policy.await_contract_policy.max_urgency;
    plan = {
      ...plan,
      await_contract_blueprint: kindAllowed
        ? {
            ...plan.await_contract_blueprint,
            urgency: Math.min(plan.await_contract_blueprint.urgency, maxUrgency),
          }
        : {
            expects_reply: false,
            kind: 'closure',
            urgency: 0,
            response_weight: 0,
          },
    };

    const activeAwait = input.state.await_contract.status === 'active';
    const repeatedHighUrgencyBlocked = activeAwait
      && !input.domain_policy.await_contract_policy.allow_repeated_high_urgency
      && plan.await_contract_blueprint.urgency >= input.domain_policy.await_contract_policy.high_urgency_threshold;
    if (repeatedHighUrgencyBlocked) {
      plan = {
        ...plan,
        await_contract_blueprint: {
          expects_reply: false,
          kind: 'closure',
          urgency: 0,
          response_weight: 0,
        },
      };
    } else {
      const previousAwait = input.state.await_contract;
      const previousResolvedHighUrgency =
        (previousAwait.status === 'resolved' || previousAwait.status === 'expired')
        && previousAwait.urgency >= input.domain_policy.await_contract_policy.high_urgency_threshold;
      const nextHighUrgency =
        plan.await_contract_blueprint.urgency >= input.domain_policy.await_contract_policy.high_urgency_threshold;
      const consecutiveHighUrgencyCount = previousResolvedHighUrgency && nextHighUrgency ? 2 : 1;
      if (
        !input.domain_policy.await_contract_policy.allow_repeated_high_urgency
        && previousResolvedHighUrgency
        && nextHighUrgency
        && consecutiveHighUrgencyCount > input.domain_policy.await_contract_policy.repeated_high_urgency_cooldown_turns
      ) {
        plan = {
          ...plan,
          await_contract_blueprint: cooledAwaitContractBlueprint(
            plan,
            input.domain_policy.await_contract_policy.high_urgency_threshold,
          ),
        };
      }
    }
  }

  plan = applyRepairToneAdjustments(plan, input.state, input.interpretation);
  plan = applyLowPressureToneAdjustments(plan, input.state, input.interpretation);
  plan = applyRetellingHookAdjustments(plan, input.state, input.retelling_hook);
  plan = applyCognitiveModifierProposalAdjustments(plan, input.state);
  plan = applyCognitiveModifierInfluence(plan, input.state);
  plan = applyPowerDynamicAdjustments(plan, input.state);
  plan = applyConflictReactivityAdjustments(plan, input.state);

  return normalizeOptionalExecutionBlueprints({
    ...plan,
    retelling_hook_consumed: Boolean(
      input.retelling_hook
      && !input.retelling_hook.consumed
      && plan.speech_act_blueprint.act_type === 'retelling_update'
      && plan.retelling_hook_consumed,
    ),
    cognitive_modifier_proposals: plan.cognitive_modifier_proposals ?? [],
    outing_offer_blueprint: maybeBuildOutingOfferBlueprint(input.state, input.interpretation, input.domain_policy),
  });
}
