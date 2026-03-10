import type { TriggerType } from '../types/actions.js';
import type { ImplementedActType, ReplyBehaviorPlan } from '../behavior/planner/index.js';

export type BehaviorKernelEntryMode = 'off' | 'canary' | 'primary';
export type BehaviorPublicLifeSideEffectsMode = 'inherit' | 'off' | 'on';
export type BehaviorKernelEntryDecisionMode = 'full' | 'limited' | 'reject';
export type BehaviorKernelEntryRejectReason =
  | 'mode_disabled'
  | 'unsupported_trigger'
  | 'runtime_state_unavailable'
  | 'planner_contract_unavailable'
  | 's2_execution_unavailable'
  | 'policy_blocked'
  | 'state_integrity_risk'
  | 'execution_reliability_risk';

export interface BehaviorKernelLimitedContentFrame {
  core_message: ReplyBehaviorPlan['content_strategy']['core_message'];
  emotional_tone: ReplyBehaviorPlan['content_strategy']['emotional_tone'];
  must_avoid: ReplyBehaviorPlan['content_strategy']['must_avoid'];
  question_budget: ReplyBehaviorPlan['interaction_constraints']['question_count_max'];
  may_open_new_topic: ReplyBehaviorPlan['interaction_constraints']['may_open_new_topic'];
  reply_length: ReplyBehaviorPlan['interaction_constraints']['reply_length'];
  delivery_style: ReplyBehaviorPlan['speech_act_blueprint']['delivery_style'];
}


export function projectLimitedContentFrame(plan: ReplyBehaviorPlan): BehaviorKernelLimitedContentFrame {
  return {
    core_message: plan.content_strategy.core_message,
    emotional_tone: plan.content_strategy.emotional_tone,
    must_avoid: [...plan.content_strategy.must_avoid],
    question_budget: plan.interaction_constraints.question_count_max,
    may_open_new_topic: plan.interaction_constraints.may_open_new_topic,
    reply_length: plan.interaction_constraints.reply_length,
    delivery_style: plan.speech_act_blueprint.delivery_style,
  };
}


export interface BehaviorKernelLimitedDecisionBasis {
  interaction_read: string;
  signal_repair: number;
  signal_boundary: number;
  delta_safety: number;
  delta_rupture_load: number;
  state_rupture_load: number;
}

export interface BehaviorKernelEntryAudit {
  accepted: boolean;
  entry_mode: BehaviorKernelEntryDecisionMode;
  reject_reasons: BehaviorKernelEntryRejectReason[];
  capabilities?: {
    state_update_allowed: boolean;
    planner_allowed: boolean;
    s2_execution_allowed: boolean;
    public_life_side_effects_allowed: boolean;
    tool_side_effects_allowed: boolean;
    media_side_effects_allowed: boolean;
  };
  limited_behavior_stance?: string;
  limited_act_type?: ImplementedActType;
  limited_rule_id?: string;
  limited_rule_summary?: string;
  limited_content_frame?: BehaviorKernelLimitedContentFrame;
  limited_decision_basis?: BehaviorKernelLimitedDecisionBasis;
  limited_reply_enforcement?: 'validated_passthrough' | 'safe_fallback';
  limited_reply_validation_errors?: string[];
}

// Keep decision distinct from the shared audit shape so future entry-only fields can diverge
export interface BehaviorKernelEntryDecision extends BehaviorKernelEntryAudit {}

export function decideBehaviorKernelEntry(input: {
  mode: BehaviorKernelEntryMode;
  public_life_side_effects_mode?: BehaviorPublicLifeSideEffectsMode;
  trigger: TriggerType | 'proactive_authorized';
  runtime_state_available: boolean;
  planner_contract_available: boolean;
  s2_execution_available: boolean;
  policy_allows_entry: boolean;
  state_integrity_safe: boolean;
  execution_reliability_safe: boolean;
}): BehaviorKernelEntryDecision {
  const publicLifeMode = input.public_life_side_effects_mode ?? 'inherit';
  if (input.mode === 'off') {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
    };
  }

  if (input.trigger !== 'user_message') {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['unsupported_trigger'],
    };
  }

  const reasons: BehaviorKernelEntryRejectReason[] = [];
  if (!input.runtime_state_available) reasons.push('runtime_state_unavailable');
  if (!input.planner_contract_available) reasons.push('planner_contract_unavailable');
  if (!input.s2_execution_available) reasons.push('s2_execution_unavailable');
  if (!input.policy_allows_entry) reasons.push('policy_blocked');
  if (!input.state_integrity_safe) reasons.push('state_integrity_risk');
  if (!input.execution_reliability_safe) reasons.push('execution_reliability_risk');

  if (reasons.length > 0) {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: reasons,
    };
  }

  if (input.mode === 'canary') {
    const publicLifeAllowed = publicLifeMode === 'on';
    return {
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: publicLifeAllowed,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    };
  }

  const publicLifeAllowed = publicLifeMode !== 'off';
  return {
    accepted: true,
    entry_mode: 'full',
    reject_reasons: [],
    capabilities: {
      state_update_allowed: true,
      planner_allowed: true,
      s2_execution_allowed: true,
      public_life_side_effects_allowed: publicLifeAllowed,
      tool_side_effects_allowed: true,
      media_side_effects_allowed: true,
    },
  };
}
