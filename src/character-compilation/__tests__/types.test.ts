import { describe, expect, it } from 'vitest';
import {
  createEmptyCharacterPackage,
  type CanonicalCharacterPackage,
} from '../types.js';

describe('canonical character package types', () => {
  it('defines the minimum top-level blocks required by the spec', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });

    expect(pkg.identity.character_id).toBe('char-a');
    expect(pkg.character_kernel).toBeDefined();
    expect(pkg.boundary_and_risk).toBeDefined();
    expect(pkg.policy_resolution).toBeDefined();
    expect(pkg.activation_state).toBeDefined();
    expect(pkg.social_extension).toBeDefined();
  });

  it('keeps the package shape stable enough to be used as a runtime bootstrap source', () => {
    const pkg: CanonicalCharacterPackage = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });

    expect(pkg.character_kernel.personality_profile).toBeDefined();
    expect(pkg.boundary_and_risk.runtime_domain_profile).toBeTypeOf('string');
    expect(pkg.activation_state.lifecycle_state).toBeTypeOf('string');
  });
});
