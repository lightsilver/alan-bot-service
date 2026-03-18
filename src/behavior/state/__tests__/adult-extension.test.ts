import { describe, expect, it } from 'vitest';
import { applyActivationReadiness } from '../../../character-compilation/activation.js';
import {
  createEmptyCharacterPackage,
  type CanonicalCharacterPackage,
} from '../../../character-compilation/types.js';
import { bootstrapRuntimeStateFromPackage } from '../bootstrap-from-package.js';
import {
  assertInvariants,
  assertOwnership,
  type StateOwner,
} from '../ownership.js';
import type { DomainProfile, RuntimeState } from '../types.js';

function makePackage(domain: DomainProfile): CanonicalCharacterPackage {
  const pkg = createEmptyCharacterPackage({
    tenant_id: 'tenant-a',
    character_id: 'char-a',
    source_id: 'source-a',
  });
  pkg.boundary_and_risk.runtime_domain_profile = domain;
  pkg.character_kernel.relationship_seed = 'safe_default';
  pkg.boundary_and_risk.boundary_profile = 'safe_default';
  return applyActivationReadiness(pkg);
}

function makeIdentity(domain: DomainProfile): RuntimeState['identity'] {
  return {
    tenant_id: 'tenant-a',
    character_id: 'char-a',
    user_id: 'user-a',
    session_id: 'session-1',
    domain_profile: domain,
  };
}

function makeState(domain: DomainProfile = 'creator_adult'): RuntimeState {
  return {
    schema_version: 1,
    identity: makeIdentity(domain),
    temporal_context: {
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: '2026-03-07T10:05:00.000Z',
      last_state_settled_at: '2026-03-07T10:05:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 54,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 81,
      attachment_score: 78,
      safety_score: 58,
      initiative_habit: 57,
      rupture_load: 28,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 18,
      inhibition: 82,
      expressivity: 34,
      attachment_need: 68,
      boundary_sensitivity: 62,
      conflict_reactivity: 27,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: -26,
      arousal: 68,
      sparse_tags: { anxiety: 61, hurt: 36 },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
    domain_extensions: domain === 'creator_adult'
      ? {
          creator_adult: {
            intimacy_score: 0,
            sexual_tension: 0,
            intimate_openness: 30,
            erotic_confidence: 20,
          },
        }
      : undefined,
  };
}

function expectValidProtectedTransition(
  owner: StateOwner,
  mutate: (next: RuntimeState) => void,
): void {
  const before = makeState();
  const after = structuredClone(before);
  mutate(after);

  expect(() => {
    assertOwnership(before, after, owner);
    assertInvariants(before, after, owner);
  }).not.toThrow();
}

describe('creator_adult domain extension', () => {
  it('bootstraps creator_adult with safe adult defaults', () => {
    const state = bootstrapRuntimeStateFromPackage({
      identity: makeIdentity('creator_adult'),
      pkg: makePackage('creator_adult'),
    });

    expect(state.domain_extensions).toEqual({
      creator_adult: {
        intimacy_score: 0,
        sexual_tension: 0,
        intimate_openness: 30,
        erotic_confidence: 20,
      },
    });
  });

  it('does not bootstrap adult extension for companion_safe', () => {
    const state = bootstrapRuntimeStateFromPackage({
      identity: makeIdentity('companion_safe'),
      pkg: makePackage('companion_safe'),
    });

    expect(state.domain_extensions).toBeUndefined();
  });

  it('does not bootstrap adult extension for therapeutic_support', () => {
    const state = bootstrapRuntimeStateFromPackage({
      identity: makeIdentity('therapeutic_support'),
      pkg: makePackage('therapeutic_support'),
    });

    expect(state.domain_extensions).toBeUndefined();
  });

  it('allows event_processor to modify adult fields', () => {
    expectValidProtectedTransition('event_processor', (next) => {
      if (!next.domain_extensions?.creator_adult) {
        throw new Error('expected creator_adult extension');
      }
      next.domain_extensions.creator_adult.intimacy_score = 45;
      next.domain_extensions.creator_adult.sexual_tension = 38;
      next.domain_extensions.creator_adult.intimate_openness = 52;
      next.domain_extensions.creator_adult.erotic_confidence = 34;
    });
  });

  it('rejects unauthorized owners mutating adult fields', () => {
    const before = makeState();
    const after = structuredClone(before);
    if (!after.domain_extensions?.creator_adult) {
      throw new Error('expected creator_adult extension');
    }
    after.domain_extensions.creator_adult.intimacy_score = 45;

    expect(() => {
      assertOwnership(before, after, 'goal_manager');
    }).toThrow(/domain_extensions\.creator_adult\.intimacy_score/);
  });

  it('rejects adult scores outside 0..100', () => {
    const before = makeState();
    const after = structuredClone(before);
    if (!after.domain_extensions?.creator_adult) {
      throw new Error('expected creator_adult extension');
    }
    after.domain_extensions.creator_adult.intimacy_score = 101;

    expect(() => {
      assertInvariants(before, after, 'event_processor');
    }).toThrow(/domain_extensions\.creator_adult\.intimacy_score/);
  });

  it('rejects adult extension when domain profile is not creator_adult', () => {
    const before = makeState('companion_safe');
    const after = structuredClone(before);
    after.domain_extensions = {
      creator_adult: {
        intimacy_score: 0,
        sexual_tension: 0,
        intimate_openness: 30,
        erotic_confidence: 20,
      },
    };

    expect(() => {
      assertInvariants(before, after, 'bootstrap');
    }).toThrow(/creator_adult/);
  });

  it('rejects out-of-range role_preference values when present', () => {
    const before = makeState();
    const after = structuredClone(before);
    if (!after.domain_extensions?.creator_adult) {
      throw new Error('expected creator_adult extension');
    }
    after.domain_extensions.creator_adult.role_preference = {
      dominant: 101,
    };

    expect(() => {
      assertInvariants(before, after, 'event_processor');
    }).toThrow(/role_preference\.dominant/);
  });
});
