import type { PolicyResolutionOutput } from './types.js';

export function resolvePolicyOutput(input: PolicyResolutionOutput): PolicyResolutionOutput {
  return {
    runtime_domain_profile: input.runtime_domain_profile,
    relationship_seed: input.relationship_seed,
    boundary_profile: input.boundary_profile,
    warnings: [...input.warnings],
  };
}
