import { describe, expect, it } from 'vitest';
import { applyActivationReadiness, evaluateActivationReadiness } from '../activation.js';
import { createEmptyCharacterPackage } from '../types.js';

describe('evaluateActivationReadiness', () => {
  it('does not treat compile success as activation success', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });

    const result = evaluateActivationReadiness(pkg);

    expect(result.lifecycle_state).toBe('compiled_draft');
    expect(result.commissioning_state).toBe('compiled_draft');
    expect(result.private_activation_ready).toBe(false);
    expect(result.public_activation_ready).toBe(false);
    expect(result.blockers).toContain('relationship_seed_unknown');
  });

  it('blocks activation when high-risk fields remain unresolved', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.relationship_seed = 'review_required';
    pkg.boundary_and_risk.boundary_profile = 'review_required';

    const result = evaluateActivationReadiness(pkg);

    expect(result.lifecycle_state).toBe('blocked');
    expect(result.commissioning_state).toBe('blocked');
    expect(result.private_activation_ready).toBe(false);
    expect(result.public_activation_ready).toBe(false);
    expect(result.blockers).toEqual([
      'relationship_seed_review_required',
      'boundary_profile_review_required',
    ]);
  });


  it('can stamp activation readiness back onto the canonical package for downstream bootstrap', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';

    const updated = applyActivationReadiness(pkg);

    expect(updated.policy_resolution.activation_ready).toBe(true);
    expect(updated.activation_state.private_activation_ready).toBe(true);
    expect(updated.activation_state.lifecycle_state).toBe('activation_ready');
    expect(updated.activation_state.commissioning_state).toBe('public_ready');
  });

  it('keeps private activation separate from public publication readiness', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';
    pkg.social_extension.public_life_enabled = true;
    pkg.social_extension.delegated_public_shadow_ready = false;

    const result = evaluateActivationReadiness(pkg);

    expect(result.private_activation_ready).toBe(true);
    expect(result.public_activation_ready).toBe(false);
    expect(result.lifecycle_state).toBe('activation_ready');
    expect(result.commissioning_state).toBe('activation_ready');
    expect(result.warnings).toContain('delegated_public_shadow_pending');
  });
});
