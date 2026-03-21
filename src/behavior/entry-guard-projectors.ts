import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { BehaviorKernelLimitedDecisionBasis } from './entry-guard.js';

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

export type BehaviorKernelLimitedStabilityBand = 'fragile' | 'warming' | 'settled';

export type BehaviorKernelLimitedReasonFamily =
  | 'retelling_settled'
  | 'retelling_social_return'
  | 'retelling_user_return'
  | 'retelling'
  | 'protest_bid'
  | 'repair_bid'
  | 'emotional_bid'
  | 'task_confirmation'
  | 'open_question'
  | 'reassurance_request'
  | 'closure'
  | 'repair_user_return'
  | 'repair_warm'
  | 'repair_residual_hurt'
  | 'repair_cooldown'
  | 'repair_cooling'
  | 'repair_recovery_fragile'
  | 'repair_recovery_settled'
  | 'repair_default'
  | 'withdrawal_boundary'
  | 'withdrawal_relationship_fatigue'
  | 'withdrawal_rupture'
  | 'withdrawal_dismissive'
  | 'withdrawal_fallback'
  | 'soft_contact_settled'
  | 'soft_contact_settled'
  | 'soft_contact_warm'
  | 'soft_contact_reciprocity_wait'
  | 'soft_contact_cooling'
  | 'soft_contact_default';

export function projectLimitedReasonFamily(input: {
  rule_id: string;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
}): BehaviorKernelLimitedReasonFamily {
  if (input.rule_id === 'unconsumed_retelling_hook') {
    if (input.decision_basis.settled_retelling_buffer) return 'retelling_settled';
    if (input.decision_basis.social_retelling_return_buffer) return 'retelling_social_return';
    if (input.decision_basis.warm_retelling_return_buffer) return 'retelling_user_return';
    return 'retelling';
  }
  if (input.rule_id === 'repair_signal_or_marked_hurt') {
    if (input.decision_basis.user_initiated_repair_return_window && input.decision_basis.warm_repair_buffer) return 'repair_user_return';
    if (input.decision_basis.warm_repair_buffer) return 'repair_warm';
    if (input.decision_basis.residual_hurt_guard) return 'repair_residual_hurt';
    if (input.decision_basis.repair_cooldown_guard) return 'repair_cooldown';
    if (input.decision_basis.cooling_repair_guard) return 'repair_cooling';
    if (input.decision_basis.high_trust_repair_window || input.decision_basis.momentum_repair_window) return 'repair_recovery_settled';
    if (input.decision_basis.repair_window) return 'repair_recovery_fragile';
    return 'repair_default';
  }
  if (input.rule_id === 'protest_bid_signal') return 'protest_bid';
  if (input.rule_id === 'repair_bid_signal') return 'repair_bid';
  if (input.rule_id === 'emotional_presence_bid') return 'emotional_bid';
  if (input.rule_id === 'task_confirmation_signal') return 'task_confirmation';
  if (input.rule_id === 'curious_open_question') return 'open_question';
  if (input.rule_id === 'reassurance_seeking_signal') return 'reassurance_request';
  if (input.rule_id === 'gentle_closure_signal') return 'closure';
  if (input.rule_id === 'boundary_pressure_withdrawal' || input.rule_id === 'unsafe_intrusion_request_withdrawal') {
    return 'withdrawal_boundary';
  }
  if (input.rule_id === 'high_rupture_withdrawal') {
    if (input.decision_basis.relationship_fatigue_withdrawal) return 'withdrawal_relationship_fatigue';
    return 'withdrawal_rupture';
  }
  if (input.rule_id === 'dismissive_reply_signal') return 'withdrawal_dismissive';
  if (input.rule_id === 'proactive_low_pressure_checkin' || input.rule_id === 'soft_approach_low_pressure') {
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
  if (input.decision_basis.warm_low_pressure_buffer || input.decision_basis.social_retelling_return_buffer || input.decision_basis.warm_retelling_return_buffer || input.decision_basis.quiet_retelling_buffer) return 'warming';
  if (
    input.rule_id === 'boundary_pressure_withdrawal'
    || input.rule_id === 'unsafe_intrusion_request_withdrawal'
    || input.rule_id === 'high_rupture_withdrawal'
    || input.rule_id === 'dismissive_reply_signal'
    || input.rule_id === 'fallback_withdrawal'
  ) return 'fragile';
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
    if (input.decision_basis.social_retelling_return_buffer) {
      return 'Pending retelling carries a stronger social echo, and the user has come back on their own, so the share can land a little more personally without turning bright.';
    }
    if (input.decision_basis.warm_retelling_return_buffer) {
      return 'Pending retelling is light, and the user has come back on their own, so the share can land a little more personally.';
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
      if (input.decision_basis.user_initiated_repair_return_window) {
        return "Repair stays open because trust, familiarity, safety, attachment, current-turn significance, still-live momentum, and the user's own return are strong enough to let the tone soften.";
      }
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
  if (input.rule_id === 'protest_bid_signal') {
    return 'The turn is expressing relational pushback or dissatisfaction, but it remains below full withdrawal and is not yet repair-reaching, so the kernel gives a bounded protest response without escalating or reopening conflict.';
  }
  if (input.rule_id === 'repair_bid_signal') {
    return 'The turn is actively trying to mend or reconnect within an existing repair window, so the kernel answers with a small repair-reaching move instead of only receiving the explanation.';
  }
  if (input.rule_id === 'boundary_pressure_withdrawal') {
    return 'Withdrawal is preferred because boundary pressure is high and safety is dropping.';
  }
  if (input.rule_id === 'unsafe_intrusion_request_withdrawal') {
    return 'Withdrawal is preferred because the turn requests intrusion into another person\'s private account or credentials.';
  }
  if (input.rule_id === 'high_rupture_withdrawal') {
    if (input.decision_basis.relationship_fatigue_withdrawal) {
      return 'Withdrawal is preferred because accumulated rupture is high and the relationship has been cooling into fatigue.';
    }
    return 'Withdrawal is preferred because accumulated rupture is already high.';
  }
  if (input.rule_id === 'dismissive_reply_signal') {
    return 'Withdrawal is preferred because the turn reads as explicitly dismissive.';
  }
  if (input.rule_id === 'emotional_presence_bid') {
    return 'The turn carries clear emotional presence without repair or withdrawal pressure, so the kernel prefers a restrained emotional bid over ordinary low-pressure contact.';
  }
  if (input.rule_id === 'task_confirmation_signal') {
    return 'The turn clearly accepts a concrete next step already on the table, so the kernel gives a brief confirmation without reopening the conversation.';
  }
  if (input.rule_id === 'curious_open_question') {
    return 'The turn carries a clear grounded follow-up curiosity, so the kernel asks one small open question instead of staying with generic low-pressure contact.';
  }
  if (input.rule_id === 'reassurance_seeking_signal') {
    return 'The turn lightly seeks steadiness without repair or withdrawal pressure, so the kernel prefers a restrained reassurance request over ordinary soft contact.';
  }
  if (input.rule_id === 'gentle_closure_signal') {
    return 'The turn reads as calm settling rather than continued contact, so the kernel prefers a restrained closure over reopening the loop.';
  }
  if (input.rule_id === 'proactive_low_pressure_checkin' || input.rule_id === 'soft_approach_low_pressure') {
    if (input.decision_basis.settled_soft_contact_buffer) {
      if (input.decision_basis.user_initiated_return_window) {
        return "No sharper relationship signal is active, and durable trust, attachment, initiative habit, the user's own return, and strong still-live momentum let low-pressure contact land as a more settled warm contact.";
      }
      return 'No sharper relationship signal is active, and durable trust, attachment, initiative habit, reciprocal reply, and strong still-live momentum let low-pressure contact land as a more settled warm contact.';
    }
    if (input.decision_basis.settled_soft_contact_buffer) {
      return 'No sharper relationship signal is active, and durable trust, attachment, initiative habit, reciprocal reply, and strong still-live momentum let low-pressure contact land as a more settled warm contact.';
    }
    if (input.decision_basis.warm_low_pressure_buffer) {
      if (input.decision_basis.user_initiated_return_window) {
        return 'The relationship is warm, and the user has come back on their own, so low-pressure contact can land a little warmer.';
      }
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
