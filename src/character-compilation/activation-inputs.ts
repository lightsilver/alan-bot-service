import type { PolicyResolutionOutput } from '../control-plane/types.js';

export interface ActivationInputSource {
  relationship_seed: 'unknown' | 'safe_default' | 'review_required';
  boundary_profile: 'safe_default' | 'review_required' | 'policy_restricted';
}

export function resolveActivationInputs(input?: Partial<ActivationInputSource>): ActivationInputSource {
  return {
    relationship_seed: input?.relationship_seed ?? 'unknown',
    boundary_profile: input?.boundary_profile ?? 'review_required',
  };
}

export function resolveActivationInputsFromPolicyOutput(
  input: Pick<PolicyResolutionOutput, 'relationship_seed' | 'boundary_profile'>,
): ActivationInputSource {
  return {
    relationship_seed: input.relationship_seed,
    boundary_profile: input.boundary_profile,
  };
}
