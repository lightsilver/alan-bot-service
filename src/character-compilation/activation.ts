import type { ActivationState, CanonicalCharacterPackage } from './types.js';

export function evaluateActivationReadiness(pkg: CanonicalCharacterPackage): ActivationState {
  const relationshipBlocked = pkg.character_kernel.relationship_seed === 'review_required';
  const boundaryBlocked = pkg.boundary_and_risk.boundary_profile === 'review_required';

  if (relationshipBlocked || boundaryBlocked) {
    return {
      lifecycle_state: 'blocked',
      private_activation_ready: false,
      public_activation_ready: false,
    };
  }

  if (pkg.character_kernel.relationship_seed === 'unknown') {
    return {
      lifecycle_state: 'compiled_draft',
      private_activation_ready: false,
      public_activation_ready: false,
    };
  }

  const privateReady = true;
  const publicReady = !pkg.social_extension.public_life_enabled || pkg.social_extension.delegated_public_shadow_ready;

  return {
    lifecycle_state: 'activation_ready',
    private_activation_ready: privateReady,
    public_activation_ready: publicReady,
  };
}

export function applyActivationReadiness(pkg: CanonicalCharacterPackage): CanonicalCharacterPackage {
  const next = structuredClone(pkg);
  const readiness = evaluateActivationReadiness(next);

  next.activation_state = readiness;
  next.policy_resolution.activation_ready = readiness.private_activation_ready;
  next.policy_resolution.lifecycle_state = readiness.lifecycle_state === 'blocked'
    ? 'compiled_draft'
    : readiness.private_activation_ready
      ? 'policy_resolved'
      : next.policy_resolution.lifecycle_state;

  return next;
}
