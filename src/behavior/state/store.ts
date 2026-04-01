import {
  bootstrapRuntimeStateFromPackage,
  deriveInitialRelationshipDisposition,
} from './bootstrap-from-package.js';
import type { CanonicalCharacterPackage } from '../../character-compilation/types.js';
import type { RuntimeState, RuntimeStateIdentity } from './types.js';

export type { RuntimeStateIdentity, RuntimeState } from './types.js';

export interface RuntimeStateBootstrap {
  personality_profile?: RuntimeState['personality_profile'];
  goal_stack?: RuntimeState['goal_stack'];
  relationship_profile?: Partial<RuntimeState['relationship_profile']>;
  current_emotion_state?: Partial<RuntimeState['current_emotion_state']> & {
    sparse_tags?: Record<string, number>;
  };
  cognitive_modifiers?: RuntimeState['cognitive_modifiers'];
  threshold_overrides?: RuntimeState['threshold_overrides'];
}

function keyOf(identity: Pick<RuntimeStateIdentity, 'tenant_id' | 'character_id' | 'user_id'>): string {
  return `${identity.tenant_id}::${identity.character_id}::${identity.user_id}`;
}

function makeDefaultState(identity: RuntimeStateIdentity, bootstrap?: RuntimeState | RuntimeStateBootstrap): RuntimeState {
  const bootstrapPersonality = bootstrap?.personality_profile ?? {
    initiative: 50,
    inhibition: 50,
    expressivity: 50,
    attachment_need: 50,
    boundary_sensitivity: 50,
    conflict_reactivity: 50,
  };
  const bootstrapDisposition = deriveInitialRelationshipDisposition(bootstrapPersonality);
  return {
    schema_version: 1,
    identity: { ...identity },
    temporal_context: {
      last_user_message_at: null,
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 0,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 0,
      trust_score: 50,
      attachment_score: 0,
      safety_score: 50,
      initiative_habit: bootstrapDisposition.initiative_habit,
      rupture_load: 0,
      power_dynamic: bootstrapDisposition.power_dynamic,
      ...bootstrap?.relationship_profile,
    },
    personality_profile: bootstrapPersonality,
    goal_stack: bootstrap?.goal_stack ?? {
      domain_goals: [],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: bootstrap?.current_emotion_state?.valence ?? 0,
      arousal: bootstrap?.current_emotion_state?.arousal ?? 20,
      sparse_tags: { ...(bootstrap?.current_emotion_state?.sparse_tags ?? {}) },
    },
    cognitive_modifiers: [...(bootstrap?.cognitive_modifiers ?? [])],
    threshold_overrides: { ...(bootstrap?.threshold_overrides ?? {}) },
    await_contract: { status: 'none' },
  };
}


export function createPackageBackedRuntimeStateStore(options: {
  driver?: 'memory';
  resolvePackage: (identity: RuntimeStateIdentity) => Promise<CanonicalCharacterPackage> | CanonicalCharacterPackage;
  resolveGoalStack?: (identity: RuntimeStateIdentity, pkg: CanonicalCharacterPackage) => Promise<RuntimeState['goal_stack'] | undefined> | RuntimeState['goal_stack'] | undefined;
}): RuntimeStateStore {
  return createRuntimeStateStore({
    driver: options.driver,
    bootstrap: async (identity) => {
      const pkg = await options.resolvePackage(identity);
      const goal_stack = await options.resolveGoalStack?.(identity, pkg);
      return bootstrapRuntimeStateFromPackage({ identity, pkg, goal_stack });
    },
  });
}

export interface RuntimeStateStore {
  getOrCreateState(identity: RuntimeStateIdentity): Promise<RuntimeState>;
  loadState(identity: Pick<RuntimeStateIdentity, 'tenant_id' | 'character_id' | 'user_id'>): Promise<RuntimeState | null>;
  saveState(state: RuntimeState): Promise<void>;
}

export function createRuntimeStateStore(options?: {
  driver?: 'memory';
  bootstrap?: (identity: RuntimeStateIdentity) => Promise<RuntimeState | RuntimeStateBootstrap | undefined> | RuntimeState | RuntimeStateBootstrap | undefined;
}): RuntimeStateStore {
  const driver = options?.driver ?? 'memory';
  if (driver !== 'memory') {
    throw new Error(`Unsupported runtime state store driver: ${driver}`);
  }

  const backing = new Map<string, RuntimeState>();

  return {
    async getOrCreateState(identity) {
      const key = keyOf(identity);
      const existing = backing.get(key);
      if (existing) {
        const updated = {
          ...existing,
          identity: {
            ...existing.identity,
            session_id: identity.session_id,
            domain_profile: identity.domain_profile,
          },
        } satisfies RuntimeState;
        backing.set(key, structuredClone(updated));
        return structuredClone(updated);
      }

      const bootstrap = await options?.bootstrap?.(identity);
      const created = bootstrap && 'schema_version' in bootstrap ? structuredClone(bootstrap) : makeDefaultState(identity, bootstrap);
      backing.set(key, structuredClone(created));
      return structuredClone(created);
    },

    async loadState(identity) {
      const existing = backing.get(keyOf(identity));
      return existing ? structuredClone(existing) : null;
    },

    async saveState(state) {
      backing.set(keyOf(state.identity), structuredClone(state));
    },
  };
}
