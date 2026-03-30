import type { RuntimeState } from '../behavior/state/types.js';

export interface FullPathContextSnapshot {
  request_overlay: {
    relationship?: Record<string, unknown>;
    installed_skills: string[];
    active_scenario: Record<string, unknown> | null;
    emotion_dials_mode: 'warmth_boost_bundle' | 'none';
  };
  temporal_context: RuntimeState['temporal_context'];
  relationship_profile: RuntimeState['relationship_profile'];
  personality_profile: RuntimeState['personality_profile'];
  goal_stack: RuntimeState['goal_stack'];
  current_emotion_state: RuntimeState['current_emotion_state'];
  threshold_overrides: RuntimeState['threshold_overrides'];
  await_contract: RuntimeState['await_contract'];
}

export interface BuildFullPathContextSnapshotInput {
  requestOverlay?: {
    relationship?: Record<string, unknown>;
    installed_skills?: string[];
    active_scenario?: Record<string, unknown> | null;
    emotion_dials?: Record<string, unknown> | null;
  };
  runtimeState?: Partial<
    Pick<
      RuntimeState,
      | 'temporal_context'
      | 'relationship_profile'
      | 'personality_profile'
      | 'goal_stack'
      | 'current_emotion_state'
      | 'threshold_overrides'
      | 'await_contract'
    >
  >;
}

const DEFAULT_TEMPORAL_CONTEXT: RuntimeState['temporal_context'] = {
  last_user_message_at: null,
  last_character_message_at: null,
  last_state_settled_at: null,
  awaiting_reply_from: 'none',
  turn_count: 0,
  cadence_baseline_hours: 6,
  interaction_momentum: 0,
};

const DEFAULT_RELATIONSHIP_PROFILE: RuntimeState['relationship_profile'] = {
  familiarity_score: 50,
  trust_score: 50,
  attachment_score: 50,
  safety_score: 80,
  initiative_habit: 20,
  rupture_load: 0,
  power_dynamic: 50,
};

const DEFAULT_PERSONALITY_PROFILE: RuntimeState['personality_profile'] = {
  initiative: 50,
  inhibition: 50,
  expressivity: 50,
  attachment_need: 50,
  boundary_sensitivity: 50,
  conflict_reactivity: 50,
};

const DEFAULT_GOAL_STACK: RuntimeState['goal_stack'] = {
  domain_goals: [],
  character_goals: [],
  turn_goals: [],
};

const DEFAULT_EMOTION_STATE: RuntimeState['current_emotion_state'] = {
  valence: 0.5,
  arousal: 0.3,
  sparse_tags: {},
};

/**
 * Format a FullPathContextSnapshot into concise human-readable prompt text.
 * Used by the prompt assembler's L3 layer.
 */
export function buildBehaviorRuntimePromptContext(
  snapshot: FullPathContextSnapshot,
  _language: 'zh' | 'en' | 'ja' = 'en',
): string {
  const lines: string[] = ['## Behavior Runtime Context'];

  // Request overlay
  const rel = snapshot.request_overlay.relationship;
  if (rel) {
    lines.push(`- effective relationship level: ${rel.effective_level ?? 'unknown'}`);
    lines.push(`- warmth boost: ${rel.warmth_boosted ? 'active' : 'inactive'}`);
  }
  const skills = snapshot.request_overlay.installed_skills;
  if (skills.length > 0) {
    lines.push(`- installed skills: ${skills.join(', ')}`);
  }
  const scenario = snapshot.request_overlay.active_scenario;
  if (scenario && typeof scenario === 'object') {
    const slug = (scenario as Record<string, unknown>).slug ?? (scenario as Record<string, unknown>).name ?? 'unknown';
    const remaining = (scenario as Record<string, unknown>).remaining_messages;
    lines.push(`- active scenario: ${slug}${typeof remaining === 'number' ? ` (${remaining} turns left)` : ''}`);
  }

  // Temporal context
  lines.push(`- awaiting reply from: ${snapshot.temporal_context.awaiting_reply_from}`);
  lines.push(`- turn count: ${snapshot.temporal_context.turn_count}`);
  if (snapshot.temporal_context.interaction_momentum > 0) {
    lines.push(`- interaction momentum: ${snapshot.temporal_context.interaction_momentum}`);
  }

  // Relationship profile
  lines.push(`- rupture load: ${snapshot.relationship_profile.rupture_load}`);
  lines.push(`- trust score: ${snapshot.relationship_profile.trust_score}`);

  // Personality profile
  lines.push(`- expressivity: ${snapshot.personality_profile.expressivity}`);

  // Goal stack
  const turnGoals = snapshot.goal_stack.turn_goals;
  if (turnGoals.length > 0) {
    lines.push(`- active turn goals: ${turnGoals.join(', ')}`);
  }

  // Emotion state
  const tags = snapshot.current_emotion_state.sparse_tags;
  const tagEntries = Object.entries(tags).filter(([, v]) => v > 0);
  if (tagEntries.length > 0) {
    lines.push(`- current emotion tags: ${tagEntries.map(([k, v]) => `${k}=${v}`).join(', ')}`);
  }

  // Threshold overrides
  const overrides = Object.entries(snapshot.threshold_overrides);
  if (overrides.length > 0) {
    lines.push(`- threshold overrides: ${overrides.map(([k, v]) => `${k}=${v}`).join(', ')}`);
  }

  // Await contract
  const ac = snapshot.await_contract;
  if (ac.status !== 'none') {
    lines.push(`- await contract: ${ac.status} ${ac.kind} toward ${ac.target}`);
  }

  return lines.join('\n');
}

export function buildFullPathContextSnapshot(
  input: BuildFullPathContextSnapshotInput,
): FullPathContextSnapshot {
  const overlay = input.requestOverlay;
  const state = input.runtimeState;

  return {
    request_overlay: {
      relationship: overlay?.relationship ?? undefined,
      installed_skills: overlay?.installed_skills ?? [],
      active_scenario: overlay?.active_scenario ?? null,
      emotion_dials_mode: overlay?.emotion_dials ? 'warmth_boost_bundle' : 'none',
    },
    temporal_context: state?.temporal_context ?? DEFAULT_TEMPORAL_CONTEXT,
    relationship_profile: state?.relationship_profile ?? DEFAULT_RELATIONSHIP_PROFILE,
    personality_profile: state?.personality_profile ?? DEFAULT_PERSONALITY_PROFILE,
    goal_stack: state?.goal_stack ?? DEFAULT_GOAL_STACK,
    current_emotion_state: state?.current_emotion_state ?? DEFAULT_EMOTION_STATE,
    threshold_overrides: state?.threshold_overrides ?? {},
    await_contract: state?.await_contract ?? { status: 'none' },
  };
}
