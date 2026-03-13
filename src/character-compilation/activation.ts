import type { ActivationState, CanonicalCharacterPackage } from './types.js';

export function evaluateActivationReadiness(pkg: CanonicalCharacterPackage): ActivationState {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (pkg.character_kernel.relationship_seed === 'unknown') {
    blockers.push('relationship_seed_unknown');
  }
  if (pkg.character_kernel.relationship_seed === 'review_required') {
    blockers.push('relationship_seed_review_required');
  }
  if (pkg.boundary_and_risk.boundary_profile === 'review_required') {
    blockers.push('boundary_profile_review_required');
  }
  if (pkg.boundary_and_risk.boundary_profile === 'policy_restricted') {
    warnings.push('boundary_profile_policy_restricted');
  }
  if (pkg.social_extension.public_life_enabled && !pkg.social_extension.delegated_public_shadow_ready) {
    warnings.push('delegated_public_shadow_pending');
  }
  if (pkg.package_class === 'creator_twin' && !pkg.external_agent_identity) {
    warnings.push('external_agent_identity_unlinked');
  }

  const relationshipBlocked = blockers.includes('relationship_seed_review_required');
  const boundaryBlocked = blockers.includes('boundary_profile_review_required');

  if (relationshipBlocked || boundaryBlocked) {
    return {
      lifecycle_state: 'blocked',
      commissioning_state: 'blocked',
      private_activation_ready: false,
      public_activation_ready: false,
      blockers,
      warnings,
    };
  }

  if (pkg.character_kernel.relationship_seed === 'unknown') {
    return {
      lifecycle_state: 'compiled_draft',
      commissioning_state: 'compiled_draft',
      private_activation_ready: false,
      public_activation_ready: false,
      blockers,
      warnings,
    };
  }

  const privateReady = true;
  const publicReady = !pkg.social_extension.public_life_enabled || pkg.social_extension.delegated_public_shadow_ready;

  return {
    lifecycle_state: 'activation_ready',
    commissioning_state: publicReady ? 'public_ready' : 'activation_ready',
    private_activation_ready: privateReady,
    public_activation_ready: publicReady,
    blockers,
    warnings,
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
