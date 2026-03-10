import type { TriggerType } from '../types/actions.js';
import type { ImplementedActType, ReplyBehaviorPlan } from '../behavior/planner/index.js';

export type BehaviorKernelEntryMode = 'off' | 'canary' | 'primary';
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

export type BehaviorKernelLimitedStabilityBand = 'fragile' | 'warming' | 'settled';

export type BehaviorKernelLimitedReasonFamily =
  | 'retelling_settled'
  | 'retelling'
  | 'repair_warm'
  | 'repair_residual_hurt'
  | 'repair_cooldown'
  | 'repair_cooling'
  | 'repair_recovery_fragile'
  | 'repair_recovery_settled'
  | 'repair_default'
  | 'withdrawal_boundary'
  | 'withdrawal_rupture'
  | 'withdrawal_dismissive'
  | 'withdrawal_fallback'
  | 'soft_contact_settled'
  | 'soft_contact_settled'
  | 'soft_contact_warm'
  | 'soft_contact_reciprocity_wait'
  | 'soft_contact_cooling'
  | 'soft_contact_default';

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


export function projectLimitedReasonFamily(input: {
  rule_id: string;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
}): BehaviorKernelLimitedReasonFamily {
  if (input.rule_id === 'unconsumed_retelling_hook') {
    if (input.decision_basis.settled_retelling_buffer) return 'retelling_settled';
    return 'retelling';
  }
  if (input.rule_id === 'repair_signal_or_marked_hurt') {
    if (input.decision_basis.warm_repair_buffer) return 'repair_warm';
    if (input.decision_basis.residual_hurt_guard) return 'repair_residual_hurt';
    if (input.decision_basis.repair_cooldown_guard) return 'repair_cooldown';
    if (input.decision_basis.cooling_repair_guard) return 'repair_cooling';
    if (input.decision_basis.high_trust_repair_window || input.decision_basis.momentum_repair_window) return 'repair_recovery_settled';
    if (input.decision_basis.repair_window) return 'repair_recovery_fragile';
    return 'repair_default';
  }
  if (input.rule_id === 'boundary_pressure_withdrawal') return 'withdrawal_boundary';
  if (input.rule_id === 'high_rupture_withdrawal') return 'withdrawal_rupture';
  if (input.rule_id === 'dismissive_reply_signal') return 'withdrawal_dismissive';
  if (input.rule_id === 'proactive_or_soft_approach') {
    if (input.decision_basis.settled_soft_contact_buffer) return 'soft_contact_settled';
    if (input.decision_basis.warm_low_pressure_buffer) return 'soft_contact_warm';
    if (input.decision_basis.reciprocity_missing_guard) return 'soft_contact_reciprocity_wait';
    if (input.decision_basis.cooling_momentum_guard) return 'soft_contact_cooling';
    return 'soft_contact_default';
  }
  return 'withdrawal_fallback';
}


export function projectLimitedStabilityBand(input: {
  rule_id: string;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
}): BehaviorKernelLimitedStabilityBand {
  if (input.decision_basis.residual_hurt_guard) return 'fragile';
  if (input.decision_basis.repair_cooldown_guard) return 'warming';
  if (input.decision_basis.cooling_guard_kind) return 'fragile';
  if (input.decision_basis.warm_repair_buffer || input.decision_basis.settled_soft_contact_buffer || input.decision_basis.settled_retelling_buffer || input.decision_basis.bright_retelling_buffer) return 'settled';
  if (input.decision_basis.warm_low_pressure_buffer || input.decision_basis.quiet_retelling_buffer) return 'warming';
  if (input.rule_id === 'boundary_pressure_withdrawal' || input.rule_id === 'high_rupture_withdrawal' || input.rule_id === 'dismissive_reply_signal' || input.rule_id === 'fallback_withdrawal') return 'fragile';
  return 'warming';
}

export function projectLimitedDecisionSummary(input: {
  rule_id: string;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
}): string {
  if (input.rule_id === 'unconsumed_retelling_hook') {
    if (input.decision_basis.settled_retelling_buffer) {
      return 'Pending retelling comes from a stronger public-life return, and the relationship is steady enough for the share to land as a more settled bright return.';
    }
    if (input.decision_basis.bright_retelling_buffer) {
      return 'Pending retelling comes from a stronger public-life return, and the relationship is steady enough to let the share brighten.';
    }
    if (input.decision_basis.cooling_retelling_guard) {
      return 'Pending retelling is strong, but recent momentum has cooled, so the share stays measured.';
    }
    if (input.decision_basis.quiet_retelling_buffer) {
      return 'Pending retelling is only a light ambient return, so the kernel keeps the share understated.';
    }
    return 'Pending public-life retelling hook takes priority for this turn.';
  }
  if (input.rule_id === 'repair_signal_or_marked_hurt') {
    if (input.decision_basis.warm_repair_buffer) {
      if (input.decision_basis.reciprocal_response_window) {
        return "Repair stays open because trust, familiarity, safety, attachment, current-turn significance, still-live momentum, and the user's returned reply are strong enough to let the tone soften.";
      }
      return 'Repair stays open because trust, familiarity, safety, attachment, current-turn significance, and still-live momentum are strong enough to let the tone soften.';
    }
    if (input.decision_basis.residual_hurt_guard) {
      return 'Repair stays open, but residual hurt is still high, so the tone stays more careful.';
    }
    if (input.decision_basis.repair_cooldown_guard) {
      return 'Repair stays open, but the relationship has mostly settled, so the tone no longer leans warmer.';
    }
    if (input.decision_basis.cooling_repair_guard) {
      return 'Repair stays open, but recent momentum is still cool, so the tone stays more careful.';
    }
    if (input.decision_basis.repair_recovery_stage === 'settled') {
      return 'Repair stays open in a more settled recovery phase because trust remains high and the relationship is visibly recovering.';
    }
    if (input.decision_basis.repair_recovery_stage === 'fragile') {
      return 'Repair stays open because the turn still carries a visible repair window, but the relationship is only beginning to recover.';
    }
    return 'Repair acknowledgement is preferred because the relationship still reads as hurt-but-repairable.';
  }
  if (input.rule_id === 'boundary_pressure_withdrawal') {
    return 'Withdrawal is preferred because boundary pressure is high and safety is dropping.';
  }
  if (input.rule_id === 'high_rupture_withdrawal') {
    return 'Withdrawal is preferred because accumulated rupture is already high.';
  }
  if (input.rule_id === 'dismissive_reply_signal') {
    return 'Withdrawal is preferred because the turn reads as explicitly dismissive.';
  }
  if (input.rule_id === 'proactive_or_soft_approach') {
    if (input.decision_basis.settled_soft_contact_buffer) {
      return 'No sharper relationship signal is active, and durable trust, attachment, initiative habit, reciprocal reply, and strong still-live momentum let low-pressure contact land as a more settled warm contact.';
    }
    if (input.decision_basis.settled_soft_contact_buffer) {
      return 'No sharper relationship signal is active, and durable trust, attachment, initiative habit, reciprocal reply, and strong still-live momentum let low-pressure contact land as a more settled warm contact.';
    }
    if (input.decision_basis.warm_low_pressure_buffer) {
      return 'No sharper relationship signal is active, and durable trust, familiarity, safety, attachment, initiative habit, still-live momentum, and a returned reply let low-pressure contact land in a warmer reflective tone.';
    }
    if (input.decision_basis.reciprocity_missing_guard) {
      return 'The relationship is warm, but the user has not yet actually stepped back into the rhythm, so low-pressure contact stays tentative.';
    }
    if (input.decision_basis.cooling_momentum_guard) {
      return 'The relationship is warm, but recent momentum has cooled, so low-pressure contact stays tentative.';
    }
    return 'No sharper relationship signal is active, so the kernel stays with low-pressure contact.';
  }
  return 'No softer rule matched, so the kernel falls back to withdrawal.';
}


export interface BehaviorKernelLimitedDecisionBasis {
  interaction_read: string;
  signal_repair: number;
  signal_boundary: number;
  delta_safety: number;
  delta_rupture_load: number;
  state_rupture_load: number;
  repair_window: boolean;
  high_boundary_pressure: boolean;
  high_rupture_state: boolean;
  high_trust_repair_window: boolean;
  repair_significance_gate: boolean;
  warm_repair_buffer: boolean;
  residual_hurt_guard: boolean;
  repair_cooldown_guard: boolean;
  cooling_repair_guard: boolean;
  warm_low_pressure_buffer: boolean;
  settled_soft_contact_buffer: boolean;
  reciprocal_response_window: boolean;
  reciprocity_missing_guard: boolean;
  sustained_momentum_buffer: boolean;
  cooling_momentum_guard: boolean;
  dismissive_signal: boolean;
  retelling_pending: boolean;
  momentum_repair_window: boolean;
  repair_recovery_stage?: 'fragile' | 'settled';
  bright_retelling_buffer: boolean;
  settled_retelling_buffer: boolean;
  cooling_retelling_guard: boolean;
  quiet_retelling_buffer: boolean;
  warmth_buffer_kind?: 'repair' | 'low_pressure' | 'retelling_bright' | 'retelling_quiet';
  buffer_origin?: 'repair_depth_momentum' | 'low_pressure_depth_initiative_momentum' | 'retelling_intensity_depth_momentum' | 'retelling_ambient_lightness';
  cooling_guard_kind?: 'repair' | 'low_pressure' | 'retelling';
  retelling_source_type?: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
  retelling_pressure?: 'low' | 'medium' | 'high';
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
  limited_decision_summary?: string;
  limited_reason_family?: BehaviorKernelLimitedReasonFamily;
  limited_stability_band?: BehaviorKernelLimitedStabilityBand;
  limited_content_frame?: BehaviorKernelLimitedContentFrame;
  limited_decision_basis?: BehaviorKernelLimitedDecisionBasis;
  limited_reply_enforcement?: 'validated_passthrough' | 'safe_fallback';
  limited_reply_validation_errors?: string[];
}

// Keep decision distinct from the shared audit shape so future entry-only fields can diverge
export interface BehaviorKernelEntryDecision extends BehaviorKernelEntryAudit {}

export function decideBehaviorKernelEntry(input: {
  mode: BehaviorKernelEntryMode;
  trigger: TriggerType | 'proactive_authorized';
  runtime_state_available: boolean;
  planner_contract_available: boolean;
  s2_execution_available: boolean;
  policy_allows_entry: boolean;
  state_integrity_safe: boolean;
  execution_reliability_safe: boolean;
}): BehaviorKernelEntryDecision {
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
    return {
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      capabilities: {
        state_update_allowed: true,
        planner_allowed: true,
        s2_execution_allowed: true,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    };
  }

  return {
    accepted: true,
    entry_mode: 'full',
    reject_reasons: [],
    capabilities: {
      state_update_allowed: true,
      planner_allowed: true,
      s2_execution_allowed: true,
      public_life_side_effects_allowed: true,
      tool_side_effects_allowed: true,
      media_side_effects_allowed: true,
    },
  };
}
