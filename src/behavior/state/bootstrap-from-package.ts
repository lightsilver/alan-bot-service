import type { CanonicalCharacterPackage } from '../../character-compilation/types.js';
import type { RuntimeStateIdentity } from './store.js';
import type { RuntimeState } from './types.js';

function deriveInitialRelationshipProfile(pkg: CanonicalCharacterPackage): RuntimeState['relationship_profile'] {
  switch (pkg.character_kernel.relationship_seed) {
    case 'safe_default':
      return {
        familiarity_score: 0,
        trust_score: 55,
        attachment_score: 0,
        safety_score: 60,
        initiative_habit: 0,
        rupture_load: 0,
        power_dynamic: 0,
      };
    case 'unknown':
    case 'review_required':
    default:
      return {
        familiarity_score: 0,
        trust_score: 50,
        attachment_score: 0,
        safety_score: 50,
        initiative_habit: 0,
        rupture_load: 0,
        power_dynamic: 0,
      };
  }
}

export function bootstrapRuntimeStateFromPackage(input: {
  identity: RuntimeStateIdentity;
  pkg: CanonicalCharacterPackage;
  goal_stack?: RuntimeState['goal_stack'];
}): RuntimeState {
  if (!input.pkg.activation_state.private_activation_ready || !input.pkg.policy_resolution.activation_ready || input.pkg.activation_state.lifecycle_state !== 'activation_ready') {
    throw new Error('bootstrapRuntimeStateFromPackage requires an activation-ready canonical package');
  }

  const state: RuntimeState = {
    schema_version: 1,
    identity: {
      ...input.identity,
      domain_profile: input.pkg.boundary_and_risk.runtime_domain_profile,
    },
    temporal_context: {
      last_user_message_at: null,
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 0,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: deriveInitialRelationshipProfile(input.pkg),
    personality_profile: { ...input.pkg.character_kernel.personality_profile },
    goal_stack: input.goal_stack ?? {
      domain_goals: [],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 0,
      arousal: 20,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };

  if (input.pkg.boundary_and_risk.runtime_domain_profile === 'creator_adult') {
    state.domain_extensions = {
      creator_adult: {
        intimacy_score: 0,
        sexual_tension: 0,
        intimate_openness: 30,
        erotic_confidence: 20,
      },
    };
  }

  return state;
}
