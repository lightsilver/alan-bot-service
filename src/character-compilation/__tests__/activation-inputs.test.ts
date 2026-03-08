import { describe, expect, it } from 'vitest';
import { resolveActivationInputs } from '../activation-inputs.js';

describe('resolveActivationInputs', () => {
  it('returns explicit activation inputs from a policy-resolution source object', () => {
    const resolved = resolveActivationInputs({
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
    });

    expect(resolved.relationship_seed).toBe('safe_default');
    expect(resolved.boundary_profile).toBe('safe_default');
  });

  it('does not silently invent high-risk activation inputs when they are absent', () => {
    const resolved = resolveActivationInputs(undefined);

    expect(resolved.relationship_seed).toBe('unknown');
    expect(resolved.boundary_profile).toBe('review_required');
  });
});
