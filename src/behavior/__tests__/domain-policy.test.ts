import { describe, expect, it } from 'vitest';
import {
  buildDomainPolicyAudit,
  resolveDomainPolicy,
  resolveToolOrchestrationPolicy,
} from '../domain-policy/index.js';

describe('resolveDomainPolicy', () => {
  it('returns companion_safe limited defaults', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'companion_safe',
    });

    expect(policy.domain_profile).toBe('companion_safe');
    expect(policy.s1_policy.interpretation_profile).toBe('companion_safe');
    expect(policy.capability_profile.allow_outing_offer).toBe(false);
    expect(policy.boundary_policy.block_proactive_intimacy).toBe(false);
    expect(policy.creator_consent).toBeNull();
    expect(policy.capability_profile.proactive_allowed_act_types).toEqual([
      'low_pressure_checkin',
      'retelling_update',
    ]);
    expect(policy.goal_policy.domain_goals).toContain('maintain_engagement');
    expect(policy.goal_policy.allowed_turn_goal_tags).not.toContain('propose_public_dispatch');
    expect(policy.await_contract_policy.high_urgency_threshold).toBeTypeOf('number');
    expect(policy.await_contract_policy.repeated_high_urgency_cooldown_turns).toBeTypeOf('number');
    expect(policy.capability_profile.romantic_allowed).toBe(false);
    expect(policy.capability_profile.flirting_allowed).toBe(false);
    expect(policy.capability_profile.explicit_adult_allowed).toBe(false);
    expect(policy.capability_profile.roleplay_allowed).toBe(false);
    expect(policy.capability_profile.image_suggestion_allowed).toBe(false);
    expect(policy.capability_profile.voice_intimacy_allowed).toBe(false);
  });

  it('returns therapeutic_support defaults with a stricter act whitelist', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'therapeutic_support',
    });

    expect(policy.domain_profile).toBe('therapeutic_support');
    expect(policy.s1_policy.boundary_bias).toBe('strict');
    expect(policy.capability_profile.planner_allowed_act_types).not.toContain('protest_bid');
    expect(policy.await_contract_policy.max_urgency).toBe(1);
    expect(policy.goal_policy.domain_goals).toContain('stabilize_user_affect');
    expect(policy.s1_policy.semantic_frame).toBe('supportive_guarded');
  });

  it('returns creator_adult defaults and binds explicit creator consent runtime input', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'creator_adult',
      creator_consent: {
        proactive_intimacy_allowed: true,
        explicit_content_allowed: false,
        allowed_intimacy_modes: ['flirtation'],
        forbidden_tones: ['coercive'],
        persona_fidelity_lock: true,
      },
    });

    expect(policy.domain_profile).toBe('creator_adult');
    expect(policy.capability_profile.allow_outing_offer).toBe(true);
    expect(policy.boundary_policy.require_creator_consent).toBe(true);
    expect(policy.boundary_policy.block_proactive_intimacy).toBe(false);
    expect(policy.capability_profile.blocked_intimacy_modes).toEqual([]);
    expect(policy.capability_profile.blocked_tone_tags).toEqual(['coercive']);
    expect(policy.capability_profile.romantic_allowed).toBe(true);
    expect(policy.capability_profile.flirting_allowed).toBe(true);
    expect(policy.capability_profile.explicit_adult_allowed).toBe(false);
    expect(policy.capability_profile.roleplay_allowed).toBe(false);
    expect(policy.capability_profile.image_suggestion_allowed).toBe(false);
    expect(policy.capability_profile.voice_intimacy_allowed).toBe(true);
    expect(policy.boundary_policy.forbidden_tones).toEqual(['coercive']);
    expect(policy.boundary_policy.persona_fidelity_lock).toBe(true);
    expect(policy.creator_consent).toEqual({
      proactive_intimacy_allowed: true,
      explicit_content_allowed: false,
      allowed_intimacy_modes: ['flirtation'],
      forbidden_tones: ['coercive'],
      persona_fidelity_lock: true,
    });
  });

  it('reduces creator_adult capability when allowed intimacy modes are restricted', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'creator_adult',
      creator_consent: {
        proactive_intimacy_allowed: true,
        explicit_content_allowed: true,
        allowed_intimacy_modes: ['retelling'],
        forbidden_tones: [],
        persona_fidelity_lock: false,
      },
    });

    expect(policy.capability_profile.blocked_intimacy_modes).toContain('emotional_presence');
    expect(policy.capability_profile.blocked_intimacy_modes).not.toContain('retelling');
  });

  it('requires cooldown on repeated high-urgency await behavior in creator_adult', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'creator_adult',
      creator_consent: {
        proactive_intimacy_allowed: true,
        explicit_content_allowed: true,
      },
    });

    expect(policy.await_contract_policy.allow_repeated_high_urgency).toBe(false);
    expect(policy.await_contract_policy.high_urgency_threshold).toBeGreaterThanOrEqual(1);
    expect(policy.await_contract_policy.repeated_high_urgency_cooldown_turns).toBeGreaterThan(0);
  });

  it('exposes the V1 capability flags in the domain-policy audit', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'creator_adult',
      creator_consent: {
        proactive_intimacy_allowed: true,
        explicit_content_allowed: true,
      },
    });

    expect(buildDomainPolicyAudit({
      policy,
      trigger: 'user_message',
    })).toMatchObject({
      romantic_allowed: true,
      flirting_allowed: true,
      explicit_adult_allowed: true,
      roleplay_allowed: true,
      image_suggestion_allowed: true,
      voice_intimacy_allowed: true,
    });
  });

  it('blocks tool orchestration when the domain capability profile disables it', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'companion_safe',
    });

    expect(resolveToolOrchestrationPolicy(policy, {
      tool_needed: true,
      tool_family: 'calendar',
      goal_alignment: 'schedule_reconnect',
      user_visible: false,
      blocking: true,
    })).toEqual({
      allowed: false,
      reason: 'domain_disabled',
      broker_mode: 'none',
      continue_without_tool_result: false,
      failure_node: 'TOOL_ORCHESTRATION_FAILED',
    });
  });

  it('allows contract-only tool orchestration when capability is enabled and blueprint is well formed', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'companion_safe',
      capability_overrides: {
        allow_tool_orchestration: true,
      },
    });

    expect(resolveToolOrchestrationPolicy(policy, {
      tool_needed: true,
      tool_family: 'calendar',
      goal_alignment: 'schedule_reconnect',
      user_visible: false,
      blocking: false,
    })).toEqual({
      allowed: true,
      reason: 'allowed_contract_only',
      broker_mode: 'contract_only',
      continue_without_tool_result: true,
      failure_node: null,
    });
  });
});
