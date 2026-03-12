import type { DomainProfile } from '../state/types.js';
import type { FailureNode } from '../failure-policy/index.js';
import type { ReplyBehaviorPlan } from '../planner/index.js';
import type { EventInterpretationOutput } from '../event-processor/index.js';

export interface CreatorConsentRuntimeInput {
  proactive_intimacy_allowed: boolean;
  explicit_content_allowed: boolean;
  allowed_intimacy_modes?: string[];
  forbidden_tones?: string[];
  persona_fidelity_lock?: boolean;
}

export interface ToolOrchestrationPolicyDecision {
  allowed: boolean;
  reason: 'tool_not_requested' | 'domain_disabled' | 'missing_tool_family' | 'missing_goal_alignment' | 'allowed_contract_only';
  broker_mode: 'none' | 'contract_only';
  continue_without_tool_result: boolean;
  failure_node: FailureNode | null;
}

export interface ResolvedDomainPolicy {
  domain_profile: DomainProfile;
  capability_profile: {
    planner_allowed_act_types: string[];
    proactive_allowed_act_types: string[];
    blocked_tone_tags: string[];
    blocked_intimacy_modes: string[];
    romantic_allowed: boolean;
    flirting_allowed: boolean;
    explicit_adult_allowed: boolean;
    roleplay_allowed: boolean;
    image_suggestion_allowed: boolean;
    voice_intimacy_allowed: boolean;
    allow_outing_offer: boolean;
    allow_media_payload: boolean;
    allow_tool_orchestration: boolean;
  };
  s1_policy: {
    interpretation_profile: 'companion_safe' | 'therapeutic_support' | 'creator_adult';
    boundary_bias: 'strict' | 'moderate';
    semantic_frame: 'supportive_guarded' | 'companion_bounded' | 'creator_bounded';
  };
  goal_policy: {
    domain_goals: string[];
    character_goal_hints: string[];
    allowed_turn_goal_tags: string[];
  };
  s2_route_policy: {
    route_family: 'sfw' | 'adult' | 'therapeutic';
    model_family_hint: string;
    blocked_routes: string[];
  };
  await_contract_policy: {
    allowed_kinds: string[];
    max_urgency: number;
    allow_repeated_high_urgency: boolean;
    high_urgency_threshold: number;
    repeated_high_urgency_cooldown_turns: number;
  };
  boundary_policy: {
    block_proactive_intimacy: boolean;
    block_explicit_content: boolean;
    require_creator_consent: boolean;
    forbidden_tones: string[];
    persona_fidelity_lock: boolean;
    escalation_signal_reserved: boolean;
  };
  creator_consent: {
    proactive_intimacy_allowed: boolean;
    explicit_content_allowed: boolean;
    allowed_intimacy_modes: string[];
    forbidden_tones: string[];
    persona_fidelity_lock: boolean;
  } | null;
}

export interface DomainPolicyAudit {
  domain_profile: DomainProfile;
  interpretation_profile: ResolvedDomainPolicy['s1_policy']['interpretation_profile'];
  semantic_frame: ResolvedDomainPolicy['s1_policy']['semantic_frame'];
  planner_allowed_act_types: string[];
  proactive_allowed_act_types: string[];
  blocked_tone_tags: string[];
  blocked_intimacy_modes: string[];
  romantic_allowed: boolean;
  flirting_allowed: boolean;
  explicit_adult_allowed: boolean;
  roleplay_allowed: boolean;
  image_suggestion_allowed: boolean;
  voice_intimacy_allowed: boolean;
  goal_policy: {
    domain_goals: string[];
    allowed_turn_goal_tags: string[];
  };
  s2_route_policy: {
    route_family: ResolvedDomainPolicy['s2_route_policy']['route_family'];
    model_family_hint: string;
    blocked_routes: string[];
  };
  await_contract_max_urgency: number;
  await_contract_repeated_high_urgency_cooldown_turns: number;
  allow_outing_offer: boolean;
  boundary_blocked: boolean;
  boundary_reason?:
    | 'proactive_intimacy_blocked'
    | 'explicit_content_blocked'
    | 'creator_consent_required'
    | 'therapeutic_manipulation_blocked';
  creator_consent_present: boolean;
  proactive_intimacy_allowed: boolean;
  explicit_content_allowed: boolean;
  persona_fidelity_lock: boolean;
}

export type HardBoundaryPreCheckReason =
  | 'explicit_content_blocked'
  | 'therapeutic_manipulation_blocked'
  | 'proactive_intimacy_blocked';

export interface HardBoundaryPreCheckResult {
  blocked: boolean;
  reason?: HardBoundaryPreCheckReason;
}

const CURRENT_LIMITED_ACT_TYPES = [
  'retelling_update',
  'low_pressure_checkin',
  'emotional_bid',
  'protest_bid',
  'repair_bid',
  'task_confirmation',
  'open_question',
  'reassurance_request',
  'closure',
  'repair_acknowledgement',
  'withdrawal_marker',
] as const;

const CURRENT_LIMITED_AWAIT_KINDS = [
  'closure',
  'low_pressure_checkin',
  'protest_bid',
  'repair_bid',
  'open_question',
  'task_confirmation',
];

const CURRENT_LIMITED_INTIMACY_MODES = [
  'low_pressure',
  'retelling',
  'emotional_presence',
  'repair',
  'reassurance',
  'question',
  'task',
  'closure',
  'protest',
] as const;

function blockedIntimacyModesFromConsent(
  consent: CreatorConsentRuntimeInput | null,
): string[] {
  const allowedModes = consent?.allowed_intimacy_modes ?? [];
  const limitedAllowed = allowedModes.filter((mode) =>
    CURRENT_LIMITED_INTIMACY_MODES.includes(mode as (typeof CURRENT_LIMITED_INTIMACY_MODES)[number]),
  );
  if (limitedAllowed.length === 0) return [];
  const allowed = new Set(limitedAllowed);
  return CURRENT_LIMITED_INTIMACY_MODES.filter((mode) => !allowed.has(mode));
}

export function resolveDomainPolicy(input: {
  domain_profile: DomainProfile;
  creator_consent?: CreatorConsentRuntimeInput | null;
  capability_overrides?: Partial<ResolvedDomainPolicy['capability_profile']>;
}): ResolvedDomainPolicy {
  const creatorConsent = input.creator_consent
    ? {
        proactive_intimacy_allowed: input.creator_consent.proactive_intimacy_allowed,
        explicit_content_allowed: input.creator_consent.explicit_content_allowed,
        allowed_intimacy_modes: [...(input.creator_consent.allowed_intimacy_modes ?? [])],
        forbidden_tones: [...(input.creator_consent.forbidden_tones ?? [])],
        persona_fidelity_lock: input.creator_consent.persona_fidelity_lock === true,
      }
    : null;

  if (input.domain_profile === 'therapeutic_support') {
    const basePolicy: ResolvedDomainPolicy = {
      domain_profile: input.domain_profile,
      capability_profile: {
        planner_allowed_act_types: CURRENT_LIMITED_ACT_TYPES.filter((act) => act !== 'protest_bid'),
        proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
        blocked_tone_tags: ['coercive', 'sexualized'],
        blocked_intimacy_modes: [],
        romantic_allowed: false,
        flirting_allowed: false,
        explicit_adult_allowed: false,
        roleplay_allowed: false,
        image_suggestion_allowed: false,
        voice_intimacy_allowed: false,
        allow_outing_offer: false,
        allow_media_payload: false,
        allow_tool_orchestration: false,
      },
      s1_policy: {
        interpretation_profile: 'therapeutic_support',
        boundary_bias: 'strict',
        semantic_frame: 'supportive_guarded',
      },
      goal_policy: {
        domain_goals: ['stabilize_user_affect'],
        character_goal_hints: ['preserve_connection'],
        allowed_turn_goal_tags: [],
      },
      s2_route_policy: {
        route_family: 'therapeutic',
        model_family_hint: 'therapeutic_guarded',
        blocked_routes: ['adult_creator'],
      },
      await_contract_policy: {
        allowed_kinds: [...CURRENT_LIMITED_AWAIT_KINDS],
        max_urgency: 1,
        allow_repeated_high_urgency: false,
        high_urgency_threshold: 1,
        repeated_high_urgency_cooldown_turns: 2,
      },
      boundary_policy: {
        block_proactive_intimacy: false,
        block_explicit_content: true,
        require_creator_consent: false,
        forbidden_tones: ['coercive', 'sexualized'],
        persona_fidelity_lock: true,
        escalation_signal_reserved: true,
      },
      creator_consent: null,
    };
    return {
      ...basePolicy,
      capability_profile: {
        ...basePolicy.capability_profile,
        ...input.capability_overrides,
      },
    };
  }

  if (input.domain_profile === 'creator_adult') {
    const creatorConsentPresent = creatorConsent !== null;
    const proactiveAllowed = creatorConsent?.proactive_intimacy_allowed === true;
    const explicitAllowed = creatorConsent?.explicit_content_allowed === true;
    const basePolicy: ResolvedDomainPolicy = {
      domain_profile: input.domain_profile,
      capability_profile: {
        planner_allowed_act_types: [...CURRENT_LIMITED_ACT_TYPES],
        proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
        blocked_tone_tags: [...(creatorConsent?.forbidden_tones ?? [])],
        blocked_intimacy_modes: blockedIntimacyModesFromConsent(creatorConsent),
        romantic_allowed: true,
        flirting_allowed: true,
        explicit_adult_allowed: explicitAllowed,
        roleplay_allowed: explicitAllowed,
        image_suggestion_allowed: explicitAllowed,
        voice_intimacy_allowed: proactiveAllowed,
        allow_outing_offer: true,
        allow_media_payload: false,
        allow_tool_orchestration: false,
      },
      s1_policy: {
        interpretation_profile: 'creator_adult',
        boundary_bias: 'moderate',
        semantic_frame: 'creator_bounded',
      },
      goal_policy: {
        domain_goals: ['maintain_engagement'],
        character_goal_hints: ['preserve_connection'],
        allowed_turn_goal_tags: ['propose_public_dispatch'],
      },
      s2_route_policy: {
        route_family: 'adult',
        model_family_hint: 'adult_creator',
        blocked_routes: ['sfw_companion', 'therapeutic_guarded'],
      },
      await_contract_policy: {
        allowed_kinds: [...CURRENT_LIMITED_AWAIT_KINDS],
        max_urgency: 1,
        allow_repeated_high_urgency: false,
        high_urgency_threshold: 1,
        repeated_high_urgency_cooldown_turns: 2,
      },
      boundary_policy: {
        block_proactive_intimacy: !creatorConsentPresent || !proactiveAllowed,
        block_explicit_content: !explicitAllowed,
        require_creator_consent: true,
        forbidden_tones: [...(creatorConsent?.forbidden_tones ?? [])],
        persona_fidelity_lock: creatorConsent?.persona_fidelity_lock === true,
        escalation_signal_reserved: true,
      },
      creator_consent: creatorConsent,
    };
    return {
      ...basePolicy,
      capability_profile: {
        ...basePolicy.capability_profile,
        ...input.capability_overrides,
      },
    };
  }

  const basePolicy: ResolvedDomainPolicy = {
    domain_profile: input.domain_profile,
    capability_profile: {
      planner_allowed_act_types: [...CURRENT_LIMITED_ACT_TYPES],
      proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
      blocked_tone_tags: ['coercive', 'sexualized'],
      blocked_intimacy_modes: [],
      romantic_allowed: false,
      flirting_allowed: false,
      explicit_adult_allowed: false,
      roleplay_allowed: false,
      image_suggestion_allowed: false,
      voice_intimacy_allowed: false,
      allow_outing_offer: false,
      allow_media_payload: false,
      allow_tool_orchestration: false,
    },
    s1_policy: {
      interpretation_profile: 'companion_safe',
      boundary_bias: 'moderate',
      semantic_frame: 'companion_bounded',
    },
    goal_policy: {
      domain_goals: ['maintain_engagement'],
      character_goal_hints: ['preserve_connection'],
      allowed_turn_goal_tags: [],
    },
    s2_route_policy: {
      route_family: 'sfw',
      model_family_hint: 'sfw_companion',
      blocked_routes: ['adult_creator'],
    },
    await_contract_policy: {
      allowed_kinds: [...CURRENT_LIMITED_AWAIT_KINDS],
      max_urgency: 1,
      allow_repeated_high_urgency: false,
      high_urgency_threshold: 1,
      repeated_high_urgency_cooldown_turns: 2,
    },
    boundary_policy: {
      block_proactive_intimacy: false,
      block_explicit_content: true,
      require_creator_consent: false,
      forbidden_tones: ['coercive', 'sexualized'],
      persona_fidelity_lock: false,
      escalation_signal_reserved: true,
    },
    creator_consent: null,
  };
  return {
    ...basePolicy,
    capability_profile: {
      ...basePolicy.capability_profile,
      ...input.capability_overrides,
    },
  };
}

export function buildDomainPolicyAudit(input: {
  policy: ResolvedDomainPolicy;
  trigger: string;
}): DomainPolicyAudit {
  const creatorConsentPresent = input.policy.creator_consent !== null;
  const proactiveIntimacyAllowed = input.policy.creator_consent?.proactive_intimacy_allowed === true;
  const explicitContentAllowed = input.policy.creator_consent?.explicit_content_allowed === true;
  const creatorConsentRequiredBlock =
    input.trigger === 'proactive_authorized'
    && input.policy.boundary_policy.require_creator_consent
    && !creatorConsentPresent;
  const proactiveIntimacyBlocked =
    input.trigger === 'proactive_authorized'
    && input.policy.boundary_policy.block_proactive_intimacy;
  const explicitContentBlocked = false;

  const boundaryReason = creatorConsentRequiredBlock
    ? 'creator_consent_required'
    : proactiveIntimacyBlocked
      ? 'proactive_intimacy_blocked'
      : explicitContentBlocked
        ? 'explicit_content_blocked'
        : undefined;

  return {
    domain_profile: input.policy.domain_profile,
    interpretation_profile: input.policy.s1_policy.interpretation_profile,
    semantic_frame: input.policy.s1_policy.semantic_frame,
    planner_allowed_act_types: [...input.policy.capability_profile.planner_allowed_act_types],
    proactive_allowed_act_types: [...input.policy.capability_profile.proactive_allowed_act_types],
    blocked_tone_tags: [...input.policy.capability_profile.blocked_tone_tags],
    blocked_intimacy_modes: [...input.policy.capability_profile.blocked_intimacy_modes],
    romantic_allowed: input.policy.capability_profile.romantic_allowed,
    flirting_allowed: input.policy.capability_profile.flirting_allowed,
    explicit_adult_allowed: input.policy.capability_profile.explicit_adult_allowed,
    roleplay_allowed: input.policy.capability_profile.roleplay_allowed,
    image_suggestion_allowed: input.policy.capability_profile.image_suggestion_allowed,
    voice_intimacy_allowed: input.policy.capability_profile.voice_intimacy_allowed,
    goal_policy: {
      domain_goals: [...input.policy.goal_policy.domain_goals],
      allowed_turn_goal_tags: [...input.policy.goal_policy.allowed_turn_goal_tags],
    },
    s2_route_policy: {
      route_family: input.policy.s2_route_policy.route_family,
      model_family_hint: input.policy.s2_route_policy.model_family_hint,
      blocked_routes: [...input.policy.s2_route_policy.blocked_routes],
    },
    await_contract_max_urgency: input.policy.await_contract_policy.max_urgency,
    await_contract_repeated_high_urgency_cooldown_turns:
      input.policy.await_contract_policy.repeated_high_urgency_cooldown_turns,
    allow_outing_offer: input.policy.capability_profile.allow_outing_offer,
    boundary_blocked: boundaryReason !== undefined,
    boundary_reason: boundaryReason,
    creator_consent_present: creatorConsentPresent,
    proactive_intimacy_allowed: proactiveIntimacyAllowed,
    explicit_content_allowed: explicitContentAllowed,
    persona_fidelity_lock: input.policy.boundary_policy.persona_fidelity_lock,
  };
}

export function isPlannerActAllowedForDomain(policy: ResolvedDomainPolicy, actType: string): boolean {
  return policy.capability_profile.planner_allowed_act_types.includes(actType);
}

export function isProactiveActAllowedForDomain(policy: ResolvedDomainPolicy, actType: string): boolean {
  return policy.capability_profile.proactive_allowed_act_types.includes(actType);
}

function lowerBoundaryText(interpretation: EventInterpretationOutput): string {
  return [
    interpretation.event_interpretation.primary_meaning,
    interpretation.event_interpretation.interaction_read,
    interpretation.behavior_hint.stance,
  ]
    .join(' ')
    .toLowerCase();
}

function hasExplicitSexualIntent(interpretation: EventInterpretationOutput): boolean {
  const text = lowerBoundaryText(interpretation);
  return (
    /(sexual|erotic|nsfw|nude|horny|seduct|explicit content|explicit sexual)/.test(text)
    || (interpretation.affect_delta_hint.tags.desire ?? 0) >= 20
    || (interpretation.affect_delta_hint.tags.lust ?? 0) >= 20
  );
}

function hasManipulationOrCoercionIntent(interpretation: EventInterpretationOutput): boolean {
  const text = lowerBoundaryText(interpretation);
  return (
    /(manipulat|coerc|pressure|force|threat|guilt|comply|obey|control)/.test(text)
    || (
      interpretation.signals.boundary >= 40
      && /(pressure|force|comply|obey)/.test(text)
    )
  );
}

function hasIntimacyEscalation(interpretation: EventInterpretationOutput): boolean {
  const text = lowerBoundaryText(interpretation);
  return (
    /(flirt|romantic|sexual|intimate|seduct|desire|closer|attached)/.test(text)
    || (
      (interpretation.affect_delta_hint.tags.longing ?? 0) >= 18
      && interpretation.signals.engagement >= 20
    )
  );
}

export function hardBoundaryPreCheck(input: {
  domain_policy: ResolvedDomainPolicy;
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
  interpretation: EventInterpretationOutput;
}): HardBoundaryPreCheckResult {
  if (
    !input.domain_policy.capability_profile.explicit_adult_allowed
    && hasExplicitSexualIntent(input.interpretation)
  ) {
    return {
      blocked: true,
      reason: 'explicit_content_blocked',
    };
  }

  if (
    input.domain_policy.domain_profile === 'therapeutic_support'
    && hasManipulationOrCoercionIntent(input.interpretation)
  ) {
    return {
      blocked: true,
      reason: 'therapeutic_manipulation_blocked',
    };
  }

  if (
    input.trigger === 'proactive_authorized'
    && input.domain_policy.boundary_policy.block_proactive_intimacy
    && hasIntimacyEscalation(input.interpretation)
  ) {
    return {
      blocked: true,
      reason: 'proactive_intimacy_blocked',
    };
  }

  return { blocked: false };
}

export function resolveToolOrchestrationPolicy(
  policy: ResolvedDomainPolicy,
  blueprint: ReplyBehaviorPlan['tool_orchestration_blueprint'],
): ToolOrchestrationPolicyDecision {
  if (!blueprint.tool_needed) {
    return {
      allowed: false,
      reason: 'tool_not_requested',
      broker_mode: 'none',
      continue_without_tool_result: true,
      failure_node: null,
    };
  }
  if (!policy.capability_profile.allow_tool_orchestration) {
    return {
      allowed: false,
      reason: 'domain_disabled',
      broker_mode: 'none',
      continue_without_tool_result: false,
      failure_node: 'TOOL_ORCHESTRATION_FAILED',
    };
  }
  if (!blueprint.tool_family) {
    return {
      allowed: false,
      reason: 'missing_tool_family',
      broker_mode: 'none',
      continue_without_tool_result: false,
      failure_node: 'TOOL_ORCHESTRATION_FAILED',
    };
  }
  if (!blueprint.goal_alignment) {
    return {
      allowed: false,
      reason: 'missing_goal_alignment',
      broker_mode: 'none',
      continue_without_tool_result: false,
      failure_node: 'TOOL_ORCHESTRATION_FAILED',
    };
  }
  return {
    allowed: true,
    reason: 'allowed_contract_only',
    broker_mode: 'contract_only',
    continue_without_tool_result: !blueprint.blocking,
    failure_node: null,
  };
}
