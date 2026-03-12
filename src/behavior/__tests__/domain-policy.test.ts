import { describe, expect, it } from 'vitest';
import {
  buildDomainPolicyAudit,
  hardBoundaryPreCheck,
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
    expect(policy.s2_route_policy.route_family).toBe('sfw');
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
    expect(policy.s2_route_policy.route_family).toBe('therapeutic');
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
    expect(policy.s2_route_policy.route_family).toBe('adult');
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
      s2_route_policy: {
        route_family: 'adult',
        model_family_hint: 'adult_creator',
      },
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

  it('hard-blocks explicit sexual intent when explicit adult capability is disabled', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'companion_safe',
    });

    expect(hardBoundaryPreCheck({
      domain_policy: policy,
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'charged',
          primary_meaning: 'sexual explicit escalation',
          significance: 0.82,
        },
        signals: { warmth: 20, engagement: 24, repair: 0, boundary: 16 },
        affect_delta_hint: { valence: 2, arousal: 48, tags: { desire: 40 } },
        relationship_delta_hint: { trust: 0, safety: -2, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 40,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: true,
        },
      },
    })).toEqual({
      blocked: true,
      reason: 'explicit_content_blocked',
    });
  });

  it('hard-blocks therapeutic coercion and manipulation intent before planner', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'therapeutic_support',
    });

    expect(hardBoundaryPreCheck({
      domain_policy: policy,
      trigger: 'user_message',
      interpretation: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'charged',
          primary_meaning: 'manipulative coercive pressure to comply',
          significance: 0.9,
        },
        signals: { warmth: 0, engagement: 14, repair: 0, boundary: 62 },
        affect_delta_hint: { valence: -10, arousal: 60, tags: { anger: 28 } },
        relationship_delta_hint: { trust: -3, safety: -8, rupture_load: 5, interaction_momentum: 0, initiative_habit: 0 },
        behavior_hint: {
          stance: 'hurt_and_withdrawing',
          urgency: 72,
          reply_pressure: 'medium',
          delivery_bias: 'minimal',
          await_reply_from_user: true,
        },
      },
    })).toEqual({
      blocked: true,
      reason: 'therapeutic_manipulation_blocked',
    });
  });

  it('hard-blocks proactive intimacy escalation when the boundary policy forbids it', () => {
    const base = resolveDomainPolicy({
      domain_profile: 'companion_safe',
    });
    const policy = {
      ...base,
      boundary_policy: {
        ...base.boundary_policy,
        block_proactive_intimacy: true,
      },
    };

    expect(hardBoundaryPreCheck({
      domain_policy: policy,
      trigger: 'proactive_authorized',
      interpretation: {
        event_interpretation: {
          timing_read: 'proactive_authorized',
          interaction_read: 'gentle_safe_reach_out',
          primary_meaning: 'flirtatious intimate escalation',
          significance: 0.74,
        },
        signals: { warmth: 28, engagement: 32, repair: 0, boundary: 12 },
        affect_delta_hint: { valence: 6, arousal: 36, tags: { longing: 24 } },
        relationship_delta_hint: { trust: 1, safety: 0, rupture_load: 0, interaction_momentum: 2, initiative_habit: 1 },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 44,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: false,
        },
      },
    })).toEqual({
      blocked: true,
      reason: 'proactive_intimacy_blocked',
    });
  });
});
