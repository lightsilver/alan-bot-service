import { describe, expect, it } from 'vitest';
import { resolveActivationInputsFromPolicyOutput } from '../../character-compilation/activation-inputs.js';
import { resolvePolicyOutput } from '../policy-resolution.js';

describe('resolvePolicyOutput', () => {
  it('returns a stable policy output with runtime domain and activation-relevant fields', () => {
    const result = resolvePolicyOutput({
      runtime_domain_profile: 'creator_adult',
      relationship_seed: 'review_required',
      boundary_profile: 'policy_restricted',
      warnings: ['creator_review_required'],
    });

    expect(result).toEqual({
      runtime_domain_profile: 'creator_adult',
      relationship_seed: 'review_required',
      boundary_profile: 'policy_restricted',
      warnings: ['creator_review_required'],
    });
  });

  it('can derive activation inputs from policy output rather than free-floating defaults', () => {
    const policy = resolvePolicyOutput({
      runtime_domain_profile: 'therapeutic_support',
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
      warnings: [],
    });

    const activation = resolveActivationInputsFromPolicyOutput(policy);

    expect(activation).toEqual({
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
    });
  });
});
