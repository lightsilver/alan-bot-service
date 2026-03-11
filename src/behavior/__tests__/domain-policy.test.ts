import { describe, expect, it } from 'vitest';
import { resolveDomainPolicy } from '../domain-policy/index.js';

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
  });

  it('returns therapeutic_support defaults with a stricter act whitelist', () => {
    const policy = resolveDomainPolicy({
      domain_profile: 'therapeutic_support',
    });

    expect(policy.domain_profile).toBe('therapeutic_support');
    expect(policy.s1_policy.boundary_bias).toBe('strict');
    expect(policy.capability_profile.planner_allowed_act_types).not.toContain('protest_bid');
    expect(policy.await_contract_policy.max_urgency).toBe(1);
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
    expect(policy.creator_consent).toEqual({
      proactive_intimacy_allowed: true,
      explicit_content_allowed: false,
      allowed_intimacy_modes: ['flirtation'],
      forbidden_tones: ['coercive'],
      persona_fidelity_lock: true,
    });
  });
});
