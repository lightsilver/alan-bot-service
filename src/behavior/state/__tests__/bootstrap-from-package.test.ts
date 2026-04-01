import { describe, expect, it } from 'vitest';
import { bootstrapRuntimeStateFromPackage } from '../bootstrap-from-package.js';
import { createEmptyCharacterPackage } from '../../../character-compilation/types.js';
import { applyActivationReadiness } from '../../../character-compilation/activation.js';
import type { RuntimeStateIdentity } from '../store.js';

describe('bootstrapRuntimeStateFromPackage', () => {

  it('rejects packages that have not passed activation gating', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });

    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    };

    expect(() => bootstrapRuntimeStateFromPackage({ identity, pkg })).toThrow(/activation-ready/);
  });

  it('maps relationship_seed into an explicit Day-0 relationship baseline instead of dropping it', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';

    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    };

    const state = bootstrapRuntimeStateFromPackage({ identity, pkg: applyActivationReadiness(pkg) });

    expect(state.relationship_profile.trust_score).not.toBe(50);
    expect(state.relationship_profile.safety_score).not.toBe(50);
  });

  it('initializes runtime state from canonical package fields', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.personality_profile.initiative = 18;
    pkg.character_kernel.personality_profile.inhibition = 82;
    pkg.boundary_and_risk.runtime_domain_profile = 'creator_adult';
    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';

    const readyPkg = applyActivationReadiness(pkg);

    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    };

    const state = bootstrapRuntimeStateFromPackage({ identity, pkg: readyPkg });

    expect(state.identity.domain_profile).toBe('creator_adult');
    expect(state.personality_profile.initiative).toBe(18);
    expect(state.personality_profile.inhibition).toBe(82);
    expect(state.relationship_profile.initiative_habit).toBeGreaterThan(0);
    expect(state.relationship_profile.power_dynamic).toBeLessThan(50);
  });

  it('does not silently fall back to neutral placeholder personality in package-driven bootstrap', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.personality_profile.boundary_sensitivity = 62;

    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    };

    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';

    const state = bootstrapRuntimeStateFromPackage({ identity, pkg: applyActivationReadiness(pkg) });

    expect(state.personality_profile.boundary_sensitivity).toBe(62);
    expect(state.personality_profile.boundary_sensitivity).not.toBe(50);
  });

  it('derives relationship disposition fields from personality instead of bootstrapping 0/0 placeholders', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.character_kernel.personality_profile.initiative = 72;
    pkg.character_kernel.personality_profile.inhibition = 30;
    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';

    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    };

    const state = bootstrapRuntimeStateFromPackage({ identity, pkg: applyActivationReadiness(pkg) });

    expect(state.relationship_profile.initiative_habit).toBe(29);
    expect(state.relationship_profile.power_dynamic).toBe(71);
  });

  it('hydrates goal and boundary defaults from the canonical package path, not raw workspace assumptions', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });
    pkg.boundary_and_risk.runtime_domain_profile = 'therapeutic_support';

    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'therapeutic_support',
    };

    pkg.character_kernel.relationship_seed = 'safe_default';
    pkg.boundary_and_risk.boundary_profile = 'safe_default';

    const state = bootstrapRuntimeStateFromPackage({
      identity,
      pkg: applyActivationReadiness(pkg),
      goal_stack: {
        domain_goals: ['stabilize_user_affect'],
        character_goals: ['preserve_connection'],
        turn_goals: [],
      },
    });

    expect(state.goal_stack.domain_goals).toEqual(['stabilize_user_affect']);
    expect(state.identity.domain_profile).toBe('therapeutic_support');
  });
});
