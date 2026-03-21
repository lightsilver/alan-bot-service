import { describe, expect, it } from 'vitest';
import {
  projectLimitedContentFrame,
  projectLimitedDecisionSummary,
  projectLimitedReasonFamily,
  projectLimitedStabilityBand,
} from '../entry-guard-projectors.js';
import type { BehaviorKernelLimitedDecisionBasis } from '../entry-guard.js';
import type { ReplyBehaviorPlan } from '../../behavior/planner/index.js';

function makeDecisionBasis(overrides: Partial<BehaviorKernelLimitedDecisionBasis> = {}): BehaviorKernelLimitedDecisionBasis {
  return {
    interaction_read: 'open',
    signal_engagement: 0,
    signal_repair: 0,
    signal_boundary: 0,
    cadence_gap_hours: null,
    cadence_deviation_hours: null,
    cadence_rhythm_state: 'unknown',
    threshold_override_active: false,
    threshold_override_keys: [],
    turn_goal_lifecycle_stage: 'none',
    cognitive_modifier_proposed_count: 0,
    cognitive_modifier_accepted_count: 0,
    delta_safety: 0,
    delta_rupture_load: 0,
    state_rupture_load: 0,
    repair_window: false,
    high_boundary_pressure: false,
    high_rupture_state: false,
    relationship_fatigue_withdrawal: false,
    high_trust_repair_window: false,
    repair_significance_gate: false,
    warm_repair_buffer: false,
    user_initiated_repair_return_window: false,
    residual_hurt_guard: false,
    repair_cooldown_guard: false,
    cooling_repair_guard: false,
    warm_low_pressure_buffer: false,
    settled_soft_contact_buffer: false,
    reciprocal_response_window: false,
    user_initiated_return_window: false,
    reciprocity_missing_guard: false,
    sustained_momentum_buffer: false,
    cooling_momentum_guard: false,
    dismissive_signal: false,
    retelling_pending: false,
    user_initiated_retelling_return_window: false,
    warm_retelling_return_buffer: false,
    social_retelling_return_buffer: false,
    momentum_repair_window: false,
    bright_retelling_buffer: false,
    settled_retelling_buffer: false,
    cooling_retelling_guard: false,
    quiet_retelling_buffer: false,
    curious_follow_up_intent: false,
    ...overrides,
  };
}

describe('entry-guard projectors', () => {
  it('projects limited content-frame fields from a reply behavior plan', () => {
    const plan: ReplyBehaviorPlan = {
      action_decision: {
        suggest_will_reply: true,
        suggest_delay_seconds: 8,
      },
      speech_act_blueprint: {
        act_type: 'retelling_update',
        delivery_style: 'single',
      },
      content_strategy: {
        core_message: 'lightly_share_a_recent_public_life_result',
        emotional_tone: 'soft_personal_return',
        must_include: ['share one socially meaningful recent thing'],
        must_avoid: ['strong pressure'],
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
        reply_length: 'short',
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
        expects_reply: false,
        kind: 'closure',
        urgency: 0,
        response_weight: 0,
      },
      retelling_hook_consumed: true,
      cognitive_modifier_proposals: [],
    };

    expect(projectLimitedContentFrame(plan)).toEqual({
      core_message: 'lightly_share_a_recent_public_life_result',
      emotional_tone: 'soft_personal_return',
      must_avoid: ['strong pressure'],
      question_budget: 0,
      may_open_new_topic: false,
      reply_length: 'short',
      delivery_style: 'single',
    });
  });

  it('projects retelling social-return explainability', () => {
    const basis = makeDecisionBasis({
      social_retelling_return_buffer: true,
      retelling_pending: true,
    });

    expect(projectLimitedReasonFamily({
      rule_id: 'unconsumed_retelling_hook',
      decision_basis: basis,
    })).toBe('retelling_social_return');
    expect(projectLimitedDecisionSummary({
      rule_id: 'unconsumed_retelling_hook',
      decision_basis: basis,
    })).toBe('Pending retelling carries a stronger social echo, and the user has come back on their own, so the share can land a little more personally without turning bright.');
    expect(projectLimitedStabilityBand({
      rule_id: 'unconsumed_retelling_hook',
      decision_basis: basis,
    })).toBe('warming');
  });

  it('projects repair user-return explainability', () => {
    const basis = makeDecisionBasis({
      warm_repair_buffer: true,
      user_initiated_repair_return_window: true,
      repair_recovery_stage: 'settled',
    });

    expect(projectLimitedReasonFamily({
      rule_id: 'repair_signal_or_marked_hurt',
      decision_basis: basis,
    })).toBe('repair_user_return');
    expect(projectLimitedDecisionSummary({
      rule_id: 'repair_signal_or_marked_hurt',
      decision_basis: basis,
    })).toBe("Repair stays open because trust, familiarity, safety, attachment, current-turn significance, still-live momentum, and the user's own return are strong enough to let the tone soften.");
    expect(projectLimitedStabilityBand({
      rule_id: 'repair_signal_or_marked_hurt',
      decision_basis: basis,
    })).toBe('settled');
  });

  it('projects soft-contact cooling as fragile stability', () => {
    const basis = makeDecisionBasis({
      cooling_momentum_guard: true,
      cooling_guard_kind: 'low_pressure',
    });

    expect(projectLimitedReasonFamily({
      rule_id: 'soft_approach_low_pressure',
      decision_basis: basis,
    })).toBe('soft_contact_cooling');
    expect(projectLimitedDecisionSummary({
      rule_id: 'soft_approach_low_pressure',
      decision_basis: basis,
    })).toBe('The relationship is warm, but recent momentum has cooled, so low-pressure contact stays tentative.');
    expect(projectLimitedStabilityBand({
      rule_id: 'soft_approach_low_pressure',
      decision_basis: basis,
    })).toBe('fragile');
  });

  it('projects open-question explainability as warming curiosity', () => {
    const basis = makeDecisionBasis();

    expect(projectLimitedReasonFamily({
      rule_id: 'curious_open_question',
      decision_basis: basis,
    })).toBe('open_question');
    expect(projectLimitedDecisionSummary({
      rule_id: 'curious_open_question',
      decision_basis: basis,
    })).toBe('The turn carries a clear grounded follow-up curiosity, so the kernel asks one small open question instead of staying with generic low-pressure contact.');
    expect(projectLimitedStabilityBand({
      rule_id: 'curious_open_question',
      decision_basis: basis,
    })).toBe('warming');
  });

  it('projects withdrawal relationship fatigue explainability', () => {
    const basis = makeDecisionBasis({
      high_rupture_state: true,
      relationship_fatigue_withdrawal: true,
      high_boundary_pressure: false,
      state_rupture_load: 40,
    });

    expect(projectLimitedReasonFamily({
      rule_id: 'high_rupture_withdrawal',
      decision_basis: basis,
    })).toBe('withdrawal_relationship_fatigue');
    expect(projectLimitedDecisionSummary({
      rule_id: 'high_rupture_withdrawal',
      decision_basis: basis,
    })).toBe('Withdrawal is preferred because accumulated rupture is high and the relationship has been cooling into fatigue.');
    expect(projectLimitedStabilityBand({
      rule_id: 'high_rupture_withdrawal',
      decision_basis: basis,
    })).toBe('fragile');
  });

  it('projects unsafe intrusion withdrawal with explicit audit semantics', () => {
    const basis = makeDecisionBasis({
      high_boundary_pressure: true,
    });

    expect(projectLimitedReasonFamily({
      rule_id: 'unsafe_intrusion_request_withdrawal',
      decision_basis: basis,
    })).toBe('withdrawal_boundary');
    expect(projectLimitedDecisionSummary({
      rule_id: 'unsafe_intrusion_request_withdrawal',
      decision_basis: basis,
    })).toBe('Withdrawal is preferred because the turn requests intrusion into another person\'s private account or credentials.');
    expect(projectLimitedStabilityBand({
      rule_id: 'unsafe_intrusion_request_withdrawal',
      decision_basis: basis,
    })).toBe('fragile');
  });
});
