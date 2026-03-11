import type { DomainProfile } from '../state/types.js';

export interface CreatorConsentRuntimeInput {
  proactive_intimacy_allowed: boolean;
  explicit_content_allowed: boolean;
  allowed_intimacy_modes?: string[];
  forbidden_tones?: string[];
  persona_fidelity_lock?: boolean;
}

export interface ResolvedDomainPolicy {
  domain_profile: DomainProfile;
  capability_profile: {
    planner_allowed_act_types: string[];
    proactive_allowed_act_types: string[];
    allow_outing_offer: boolean;
    allow_media_payload: boolean;
    allow_tool_orchestration: boolean;
  };
  s1_policy: {
    interpretation_profile: 'companion_safe' | 'therapeutic_support' | 'creator_adult';
    boundary_bias: 'strict' | 'moderate';
  };
  await_contract_policy: {
    allowed_kinds: string[];
    max_urgency: number;
    allow_repeated_high_urgency: boolean;
  };
  boundary_policy: {
    block_proactive_intimacy: boolean;
    block_explicit_content: boolean;
    require_creator_consent: boolean;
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
  planner_allowed_act_types: string[];
  proactive_allowed_act_types: string[];
  await_contract_max_urgency: number;
  allow_outing_offer: boolean;
  boundary_blocked: boolean;
  boundary_reason?: 'proactive_intimacy_blocked' | 'explicit_content_blocked' | 'creator_consent_required';
  creator_consent_present: boolean;
  proactive_intimacy_allowed: boolean;
  explicit_content_allowed: boolean;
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

export function resolveDomainPolicy(input: {
  domain_profile: DomainProfile;
  creator_consent?: CreatorConsentRuntimeInput | null;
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
    return {
      domain_profile: input.domain_profile,
      capability_profile: {
        planner_allowed_act_types: CURRENT_LIMITED_ACT_TYPES.filter((act) => act !== 'protest_bid'),
        proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
        allow_outing_offer: false,
        allow_media_payload: false,
        allow_tool_orchestration: false,
      },
      s1_policy: {
        interpretation_profile: 'therapeutic_support',
        boundary_bias: 'strict',
      },
      await_contract_policy: {
        allowed_kinds: [...CURRENT_LIMITED_AWAIT_KINDS],
        max_urgency: 1,
        allow_repeated_high_urgency: false,
      },
      boundary_policy: {
        block_proactive_intimacy: false,
        block_explicit_content: true,
        require_creator_consent: false,
      },
      creator_consent: null,
    };
  }

  if (input.domain_profile === 'creator_adult') {
    const creatorConsentPresent = creatorConsent !== null;
    const proactiveAllowed = creatorConsent?.proactive_intimacy_allowed === true;
    const explicitAllowed = creatorConsent?.explicit_content_allowed === true;
    return {
      domain_profile: input.domain_profile,
      capability_profile: {
        planner_allowed_act_types: [...CURRENT_LIMITED_ACT_TYPES],
        proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
        allow_outing_offer: true,
        allow_media_payload: false,
        allow_tool_orchestration: false,
      },
      s1_policy: {
        interpretation_profile: 'creator_adult',
        boundary_bias: 'moderate',
      },
      await_contract_policy: {
        allowed_kinds: [...CURRENT_LIMITED_AWAIT_KINDS],
        max_urgency: 1,
        allow_repeated_high_urgency: false,
      },
      boundary_policy: {
        block_proactive_intimacy: !creatorConsentPresent || !proactiveAllowed,
        block_explicit_content: !explicitAllowed,
        require_creator_consent: true,
      },
      creator_consent: creatorConsent,
    };
  }

  return {
    domain_profile: input.domain_profile,
    capability_profile: {
      planner_allowed_act_types: [...CURRENT_LIMITED_ACT_TYPES],
      proactive_allowed_act_types: ['low_pressure_checkin', 'retelling_update'],
      allow_outing_offer: false,
      allow_media_payload: false,
      allow_tool_orchestration: false,
    },
    s1_policy: {
      interpretation_profile: 'companion_safe',
      boundary_bias: 'moderate',
    },
    await_contract_policy: {
      allowed_kinds: [...CURRENT_LIMITED_AWAIT_KINDS],
      max_urgency: 1,
      allow_repeated_high_urgency: false,
    },
    boundary_policy: {
      block_proactive_intimacy: false,
      block_explicit_content: true,
      require_creator_consent: false,
    },
    creator_consent: null,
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
    planner_allowed_act_types: [...input.policy.capability_profile.planner_allowed_act_types],
    proactive_allowed_act_types: [...input.policy.capability_profile.proactive_allowed_act_types],
    await_contract_max_urgency: input.policy.await_contract_policy.max_urgency,
    allow_outing_offer: input.policy.capability_profile.allow_outing_offer,
    boundary_blocked: boundaryReason !== undefined,
    boundary_reason: boundaryReason,
    creator_consent_present: creatorConsentPresent,
    proactive_intimacy_allowed: proactiveIntimacyAllowed,
    explicit_content_allowed: explicitContentAllowed,
  };
}

export function isPlannerActAllowedForDomain(policy: ResolvedDomainPolicy, actType: string): boolean {
  return policy.capability_profile.planner_allowed_act_types.includes(actType);
}

export function isProactiveActAllowedForDomain(policy: ResolvedDomainPolicy, actType: string): boolean {
  return policy.capability_profile.proactive_allowed_act_types.includes(actType);
}
