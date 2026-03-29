import type {
  MonetizationEventSubtype,
  SocialNotificationDeliveryScope,
  SocialNotificationVisibility,
  SystemEventSubtype,
  TriggerType,
} from '../types/actions.js';
import type { DebugCapabilityLevel, DebugRunKind } from '../types/debug.js';
import type { ImplementedActType, ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { DomainPolicyAudit } from './domain-policy/index.js';
import type { FailureNode, FailureStrategy } from './failure-policy/index.js';
import {
  projectLimitedContentFrame,
  projectLimitedDecisionSummary,
  projectLimitedReasonFamily,
  projectLimitedStabilityBand,
} from './entry-guard-projectors.js';
import type {
  BehaviorKernelLimitedContentFrame,
  BehaviorKernelLimitedReasonFamily,
  BehaviorKernelLimitedStabilityBand,
} from './entry-guard-projectors.js';
export {
  projectLimitedContentFrame,
  projectLimitedDecisionSummary,
  projectLimitedReasonFamily,
  projectLimitedStabilityBand,
} from './entry-guard-projectors.js';
export type {
  BehaviorKernelLimitedContentFrame,
  BehaviorKernelLimitedReasonFamily,
  BehaviorKernelLimitedStabilityBand,
} from './entry-guard-projectors.js';

export type BehaviorKernelEntryMode = 'off' | 'canary' | 'primary';
export type BehaviorPublicLifeSideEffectsMode = 'inherit' | 'off' | 'on';
export type BehaviorKernelEntryDecisionMode = 'full' | 'limited' | 'scheduler_only' | 'state_only' | 's1_only' | 'reject';
export type BehaviorKernelEntryRejectReason =
  | 'mode_disabled'
  | 'unsupported_trigger'
  | 'runtime_state_unavailable'
  | 'planner_contract_unavailable'
  | 's2_execution_unavailable'
  | 'policy_blocked'
  | 'state_integrity_risk'
  | 'execution_reliability_risk';

export interface BehaviorKernelProactiveAudit {
  authorization_present: boolean;
  runtime_policy_authorized: boolean;
  consent_allowed: boolean;
  await_stack_clear: boolean;
}

export interface BehaviorKernelLimitedDecisionBasis {
  interaction_read: string;
  signal_engagement: number;
  signal_repair: number;
  signal_boundary: number;
  cadence_gap_hours: number | null;
  cadence_deviation_hours: number | null;
  cadence_rhythm_state: 'compressed' | 'aligned' | 'stretched' | 'unknown';
  threshold_override_active: boolean;
  threshold_override_keys: string[];
  turn_goal_lifecycle_stage: 'none' | 'created' | 'consumed' | 'expired';
  cognitive_modifier_proposed_count: number;
  cognitive_modifier_accepted_count: number;
  delta_safety: number;
  delta_rupture_load: number;
  state_rupture_load: number;
  repair_window: boolean;
  high_boundary_pressure: boolean;
  high_rupture_state: boolean;
  relationship_fatigue_withdrawal: boolean;
  high_trust_repair_window: boolean;
  repair_significance_gate: boolean;
  warm_repair_buffer: boolean;
  user_initiated_repair_return_window: boolean;
  residual_hurt_guard: boolean;
  repair_cooldown_guard: boolean;
  cooling_repair_guard: boolean;
  warm_low_pressure_buffer: boolean;
  settled_soft_contact_buffer: boolean;
  reciprocal_response_window: boolean;
  user_initiated_return_window: boolean;
  reciprocity_missing_guard: boolean;
  sustained_momentum_buffer: boolean;
  cooling_momentum_guard: boolean;
  dismissive_signal: boolean;
  retelling_pending: boolean;
  user_initiated_retelling_return_window: boolean;
  warm_retelling_return_buffer: boolean;
  social_retelling_return_buffer: boolean;
  momentum_repair_window: boolean;
  repair_recovery_stage?: 'fragile' | 'settled';
  bright_retelling_buffer: boolean;
  settled_retelling_buffer: boolean;
  cooling_retelling_guard: boolean;
  quiet_retelling_buffer: boolean;
  warmth_buffer_kind?: 'repair' | 'low_pressure' | 'retelling_bright' | 'retelling_quiet' | 'retelling_return' | 'retelling_social';
  buffer_origin?: 'repair_depth_momentum' | 'low_pressure_depth_initiative_momentum' | 'retelling_intensity_depth_momentum' | 'retelling_ambient_lightness' | 'retelling_user_return' | 'retelling_social_user_return';
  cooling_guard_kind?: 'repair' | 'low_pressure' | 'retelling';
  retelling_source_type?: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
  retelling_pressure?: 'low' | 'medium' | 'high';
  curious_follow_up_intent: boolean;
  task_confirmation_intent?: boolean;
  repair_bid_intent?: boolean;
  protest_bid_intent?: boolean;
}

export interface BehaviorKernelEntryAudit {
  accepted: boolean;
  entry_mode: BehaviorKernelEntryDecisionMode;
  reject_reasons: BehaviorKernelEntryRejectReason[];
  chat_surface?: 'guest_preview' | 'member_private';
  run_kind?: DebugRunKind;
  debug_capability_level?: DebugCapabilityLevel;
  trigger_class?: 'user_message' | 'direct_message' | 'proactive_authorized' | 'heartbeat' | 'cron' | 'fact_sync' | 'system_event' | 'social_notification' | 'monetization_event';
  system_event_subtype?: SystemEventSubtype;
  social_notification_audit?: {
    visibility: SocialNotificationVisibility;
    promoted: boolean;
    delivery_scope: 'none' | SocialNotificationDeliveryScope;
  };
  monetization_event_subtype?: MonetizationEventSubtype;
  monetization_event_audit?: {
    acknowledgement_eligible: boolean;
    delivery_scope: 'none' | 'single';
  };
  s1_audit?: {
    degraded: boolean;
    interaction_read: string;
    primary_meaning: string;
    significance: number;
    signals: {
      warmth: number;
      engagement: number;
      repair: number;
      boundary: number;
    };
  };
  failure_policy?: {
    failure_node: FailureNode;
    strategy: FailureStrategy;
    origin_stage?: 'precheck' | 'time_sync' | 's1' | 'planner' | 'tool_orchestration' | 'tool_execution' | 's2' | 'delivery';
    audit_reason: string | null;
    mark_degraded: boolean;
    allow_safe_template_fallback: boolean;
    allow_graceful_degraded_continue: boolean;
  } | null;
  delivery_audit?: {
    attempted: boolean;
    committed: boolean;
    outcome: 'not_attempted' | 'committed' | 'dropped_before_delivery' | 'rolled_back' | 'failed';
  };
  ownership_audit?: {
    asserted: boolean;
    passed: boolean;
    stages: Array<'event_ingestion' | 'event_processor' | 'time_sync' | 'event_settlement' | 'delivery_commit'>;
  };
  tool_blueprint_audit?: {
    requested: boolean;
    tool_family: string | null;
    goal_alignment: string | null;
    user_visible: boolean;
    blocking: boolean;
    execution_status: 'not_requested' | 'planned_only_unsupported';
  };
  media_blueprint_audit?: {
    enabled: boolean;
    artifact_type: 'image' | 'voice_note' | 'link' | null;
    source_mode: 'asset_library' | 'tool_result' | 'external_link' | null;
    artifact_intent: string | null;
    caption_required: boolean;
    execution_status: 'disabled' | 'planned_only' | 'artifact_bundle_staged';
  };
  cognitive_modifier_audit?: {
    proposed_count: number;
    accepted_count: number;
    accepted_tags: string[];
    rejected: Array<{ tag: string; rejection_reason?: string }>;
  };
  retelling_audit?: {
    anchor_kind: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
    anchor_summary: string;
    retelling_pressure: 'low' | 'medium' | 'high';
    relationship_rendering: 'quiet' | 'warm_return' | 'soft_personal_return' | 'bright_return' | 'measured_after_cooling' | 'warm_reflective';
    fact_stability_rule: string;
  };
  proactive?: BehaviorKernelProactiveAudit;
  domain_policy?: DomainPolicyAudit;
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
  limited_reply_enforcement?: 'validated_passthrough' | 'safe_fallback' | 'dropped';
  limited_reply_validation_errors?: string[];
  limited_s2_attempted?: boolean;
  limited_s2_act_eligible?: boolean;
  limited_s2_source?: 'generated' | 'fallback_template' | 'dropped';
}

// Keep decision distinct from the shared audit shape so future entry-only fields can diverge
export interface BehaviorKernelEntryDecision extends BehaviorKernelEntryAudit {}

interface TriggerDetailsInput {
  system_event?: {
    subtype?: SystemEventSubtype;
  };
  social_notification?: {
    visibility?: SocialNotificationVisibility;
    delivery_scope?: SocialNotificationDeliveryScope;
  };
  monetization_event?: {
    subtype?: MonetizationEventSubtype;
  };
}

function resolveSystemEventSubtype(input?: TriggerDetailsInput): SystemEventSubtype {
  const subtype = input?.system_event?.subtype;
  if (subtype === 'context_refresh' || subtype === 'admin_command') {
    return subtype;
  }
  return 'state_update';
}

function resolveSocialNotificationAudit(input?: TriggerDetailsInput): NonNullable<BehaviorKernelEntryAudit['social_notification_audit']> {
  const visibility = input?.social_notification?.visibility === 'visible' ? 'visible' : 'internal';
  const deliveryScope = visibility === 'visible'
    ? (input?.social_notification?.delivery_scope === 'minimal' ? 'minimal' : 'single')
    : 'none';
  return {
    visibility,
    promoted: visibility === 'visible',
    delivery_scope: deliveryScope,
  };
}

function resolveMonetizationEventSubtype(input?: TriggerDetailsInput): MonetizationEventSubtype {
  const subtype = input?.monetization_event?.subtype;
  if (
    subtype === 'subscription_change'
    || subtype === 'gift_received'
    || subtype === 'tip_received'
    || subtype === 'purchase_completed'
  ) {
    return subtype;
  }
  return 'purchase_completed';
}

function resolveMonetizationEventAudit(input?: TriggerDetailsInput): NonNullable<BehaviorKernelEntryAudit['monetization_event_audit']> {
  const subtype = resolveMonetizationEventSubtype(input);
  const acknowledgementEligible = subtype === 'gift_received' || subtype === 'tip_received';
  return {
    acknowledgement_eligible: acknowledgementEligible,
    delivery_scope: acknowledgementEligible ? 'single' : 'none',
  };
}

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
  proactive?: Partial<BehaviorKernelProactiveAudit>;
  domain_policy?: DomainPolicyAudit;
  trigger_details?: TriggerDetailsInput;
  chat_surface?: 'guest_preview' | 'member_private';
}): BehaviorKernelEntryDecision {
  const publicLifeMode = input.public_life_side_effects_mode ?? 'inherit';
  const proactiveAudit = input.trigger === 'proactive_authorized'
    ? {
        authorization_present: input.proactive?.authorization_present === true,
        runtime_policy_authorized: input.proactive?.runtime_policy_authorized === true,
        consent_allowed: input.proactive?.consent_allowed === true,
        await_stack_clear: input.proactive?.await_stack_clear === true,
      }
    : undefined;
  if (input.mode === 'off') {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
    };
  }

  if (input.trigger === 'system_event') {
    const subtype = resolveSystemEventSubtype(input.trigger_details);
    if (!input.runtime_state_available || !input.state_integrity_safe) {
      return {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['runtime_state_unavailable'],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        system_event_subtype: subtype,
      };
    }
    return {
      accepted: true,
      entry_mode: subtype === 'state_update' ? 'state_only' : 's1_only',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
      system_event_subtype: subtype,
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    };
  }

  if (input.trigger === 'social_notification') {
    const socialAudit = resolveSocialNotificationAudit(input.trigger_details);
    if (socialAudit.visibility === 'internal') {
      if (!input.runtime_state_available || !input.state_integrity_safe) {
        return {
          accepted: false,
          entry_mode: 'reject',
          reject_reasons: ['runtime_state_unavailable'],
          chat_surface: input.chat_surface,
          domain_policy: input.domain_policy,
          social_notification_audit: socialAudit,
        };
      }
      return {
        accepted: true,
        entry_mode: 'state_only',
        reject_reasons: [],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        social_notification_audit: socialAudit,
        capabilities: {
          state_update_allowed: true,
          planner_allowed: false,
          s2_execution_allowed: false,
          public_life_side_effects_allowed: false,
          tool_side_effects_allowed: false,
          media_side_effects_allowed: false,
        },
      };
    }

    if (input.domain_policy?.boundary_blocked === true) {
      return {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['policy_blocked'],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        social_notification_audit: socialAudit,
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
        reject_reasons: [...new Set(reasons)],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        social_notification_audit: socialAudit,
      };
    }

    return {
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
      social_notification_audit: socialAudit,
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

  if (input.trigger === 'monetization_event') {
    const subtype = resolveMonetizationEventSubtype(input.trigger_details);
    const monetizationAudit = resolveMonetizationEventAudit(input.trigger_details);
    if (!monetizationAudit.acknowledgement_eligible) {
      if (!input.runtime_state_available || !input.state_integrity_safe) {
        return {
          accepted: false,
          entry_mode: 'reject',
          reject_reasons: ['runtime_state_unavailable'],
          chat_surface: input.chat_surface,
          domain_policy: input.domain_policy,
          monetization_event_subtype: subtype,
          monetization_event_audit: monetizationAudit,
        };
      }
      return {
        accepted: true,
        entry_mode: 'state_only',
        reject_reasons: [],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        monetization_event_subtype: subtype,
        monetization_event_audit: monetizationAudit,
        capabilities: {
          state_update_allowed: true,
          planner_allowed: false,
          s2_execution_allowed: false,
          public_life_side_effects_allowed: false,
          tool_side_effects_allowed: false,
          media_side_effects_allowed: false,
        },
      };
    }

    if (input.domain_policy?.boundary_blocked === true) {
      return {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['policy_blocked'],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        monetization_event_subtype: subtype,
        monetization_event_audit: monetizationAudit,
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
        reject_reasons: [...new Set(reasons)],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
        monetization_event_subtype: subtype,
        monetization_event_audit: monetizationAudit,
      };
    }

    return {
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
      monetization_event_subtype: subtype,
      monetization_event_audit: monetizationAudit,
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

  if (input.trigger === 'heartbeat' || input.trigger === 'cron') {
    if (!input.runtime_state_available || !input.state_integrity_safe) {
      return {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['runtime_state_unavailable'],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
      };
    }
    return {
      accepted: true,
      entry_mode: 'scheduler_only',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    };
  }

  if (input.trigger === 'fact_sync') {
    if (!input.runtime_state_available || !input.state_integrity_safe) {
      return {
        accepted: false,
        entry_mode: 'reject',
        reject_reasons: ['runtime_state_unavailable'],
        chat_surface: input.chat_surface,
        domain_policy: input.domain_policy,
      };
    }
    return {
      accepted: true,
      entry_mode: 'state_only',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
      capabilities: {
        state_update_allowed: true,
        planner_allowed: false,
        s2_execution_allowed: false,
        public_life_side_effects_allowed: false,
        tool_side_effects_allowed: false,
        media_side_effects_allowed: false,
      },
    };
  }

  if (input.trigger !== 'user_message' && input.trigger !== 'direct_message' && input.trigger !== 'proactive_authorized') {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['unsupported_trigger'],
      chat_surface: input.chat_surface,
      domain_policy: input.domain_policy,
    };
  }

  if (input.trigger === 'proactive_authorized' && input.mode === 'primary') {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['unsupported_trigger'],
      chat_surface: input.chat_surface,
      proactive: proactiveAudit,
      domain_policy: input.domain_policy,
    };
  }

  if (input.domain_policy?.boundary_blocked === true) {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['policy_blocked'],
      chat_surface: input.chat_surface,
      proactive: proactiveAudit,
      domain_policy: input.domain_policy,
    };
  }

  const reasons: BehaviorKernelEntryRejectReason[] = [];
  if (!input.runtime_state_available) reasons.push('runtime_state_unavailable');
  if (!input.planner_contract_available) reasons.push('planner_contract_unavailable');
  if (!input.s2_execution_available) reasons.push('s2_execution_unavailable');
  if (!input.policy_allows_entry) reasons.push('policy_blocked');
  if (!input.state_integrity_safe) reasons.push('state_integrity_risk');
  if (!input.execution_reliability_safe) reasons.push('execution_reliability_risk');
  if (input.trigger === 'proactive_authorized' && proactiveAudit) {
    if (!proactiveAudit.authorization_present || !proactiveAudit.await_stack_clear) {
      reasons.push('state_integrity_risk');
    }
    if (!proactiveAudit.runtime_policy_authorized || !proactiveAudit.consent_allowed) {
      reasons.push('policy_blocked');
    }
  }

  if (reasons.length > 0) {
    return {
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: [...new Set(reasons)],
      chat_surface: input.chat_surface,
      proactive: proactiveAudit,
      domain_policy: input.domain_policy,
    };
  }

  if (
    input.chat_surface === 'guest_preview'
    && (input.trigger === 'user_message' || input.trigger === 'direct_message')
  ) {
    return {
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      proactive: proactiveAudit,
      domain_policy: input.domain_policy,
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

  if (input.mode === 'canary') {
    const publicLifeAllowed = publicLifeMode === 'on';
    return {
      accepted: true,
      entry_mode: 'limited',
      reject_reasons: [],
      chat_surface: input.chat_surface,
      proactive: proactiveAudit,
      domain_policy: input.domain_policy,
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
    chat_surface: input.chat_surface,
    proactive: proactiveAudit,
    domain_policy: input.domain_policy,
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
