/**
 * Deterministic regression tests for full-path variable consumption.
 *
 * The formatter is conditional/prose-like: it only emits lines when values
 * cross thresholds. Tests are structured to trigger each condition.
 */
import { describe, expect, it } from 'vitest';
import {
  buildFullPathContextSnapshot,
  buildBehaviorRuntimePromptContext,
} from '../../coordinator/full-path-context.js';
import type { AwaitContract } from '../../behavior/state/types.js';

const validAwaitContract: AwaitContract = {
  status: 'active',
  target: 'user',
  kind: 'open_question',
  urgency: 1,
  response_weight: 0.2,
  temporal_bounds: {
    created_at: '2026-03-31T10:00:00.000Z',
    soft_expires_at: '2026-03-31T16:00:00.000Z',
    hard_expires_at: '2026-04-01T10:00:00.000Z',
    sleep_pause_enabled: true,
  },
  breach_penalty: {
    rupture_weight: 'low',
    safety_weight: 'low',
  },
};

function makeFullState() {
  return {
    temporal_context: {
      last_user_message_at: null as string | null,
      last_character_message_at: null as string | null,
      last_state_settled_at: null as string | null,
      turn_count: 12,
      awaiting_reply_from: 'user' as const,
      cadence_baseline_hours: 6,
      interaction_momentum: 42,
    },
    relationship_profile: {
      trust_score: 30,
      rupture_load: 18,
      familiarity_score: 80,
      safety_score: 80,
      attachment_score: 70,
      initiative_habit: 20,
      power_dynamic: 50,
    },
    personality_profile: {
      expressivity: 71,
      inhibition: 29,
      initiative: 50,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 50,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: [],
      turn_goals: ['repair_bid'],
    },
    current_emotion_state: {
      valence: 0.6,
      arousal: 0.4,
      sparse_tags: { hurt: 20 },
    },
    threshold_overrides: { reply_length_soft_cap: 2 },
    await_contract: validAwaitContract,
    cognitive_modifiers: [] as Array<{ tag: string; intensity: number; ttl_hours: number }>,
    domain_extensions: undefined as undefined | { creator_adult?: { intimacy_score: number; sexual_tension: number; intimate_openness: number; erotic_confidence: number } },
  };
}

describe('full-path variable consumption regressions', () => {
  it('emits high rupture_load when above threshold', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('rupture_load=18');
    expect(ctx).toContain('prioritize repair');
  });

  it('emits low trust when below threshold', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('trust=30');
    expect(ctx).toContain('stay gentle');
  });

  it('omits rupture line when rupture_load is low', () => {
    const state = makeFullState();
    state.relationship_profile.rupture_load = 5;
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('rupture');
  });

  it('omits trust line when trust is adequate', () => {
    const state = makeFullState();
    state.relationship_profile.trust_score = 60;
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Trust is low');
  });

  it('emits active await contract', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Await contract active (open_question)');
  });

  it('omits await contract when status is none', () => {
    const state = makeFullState();
    state.await_contract = { status: 'none' };
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Await contract');
  });

  it('emits turn goals when present', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Turn goals: repair_bid');
  });

  it('omits turn goals when empty', () => {
    const state = makeFullState();
    state.goal_stack.turn_goals = [];
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Turn goals');
  });

  it('emits turn count when > 0', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('turn 12');
  });

  it('omits turn count when 0', () => {
    const state = makeFullState();
    state.temporal_context.turn_count = 0;
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Conversation has reached');
  });

  it('emits expressivity line when above threshold', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Personality leans expressive');
  });

  it('omits expressivity line when below threshold', () => {
    const state = makeFullState();
    state.personality_profile.expressivity = 50;
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('expressive');
  });

  it('emits strong emotion tags when >= 15', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('hurt=20');
  });

  it('omits emotion tags when all below 15', () => {
    const state = makeFullState();
    state.current_emotion_state.sparse_tags = { hurt: 10 };
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('emotion signals');
  });

  it('emits threshold overrides when present', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('reply_length_soft_cap=2');
  });

  it('omits threshold overrides when empty', () => {
    const state = makeFullState();
    state.threshold_overrides = {} as typeof state.threshold_overrides;
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Threshold');
  });

  it('warmth boost bundle mode is captured in snapshot', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: { emotion_dials: { intensity: 75 } },
    });
    expect(snapshot.request_overlay.emotion_dials_mode).toBe('warmth_boost_bundle');
  });

  it('emits explicit emotion dials when present', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: {
        emotion_dials: { intensity: 72, resilience: 35, expressiveness: 81, restraint: 24 },
      },
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Emotion dials: intensity=72, resilience=35, expressiveness=81, restraint=24');
  });

  it('emits installed skills when request overlay includes them', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: { installed_skills: ['writing-assistant', 'cooking'] },
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Installed skills: writing-assistant, cooking');
  });

  it('emits active scenario when request overlay includes it', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: {
        active_scenario: { id: 'date-together', name: 'date-together' },
      },
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Active scenario: date-together');
  });

  it('emits awaiting reply line when temporal context is active', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Awaiting reply from: user');
  });

  it('emits interaction momentum when above threshold', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Interaction momentum: 42');
  });

  it('emits cognitive modifiers when present', () => {
    const state = makeFullState();
    state.cognitive_modifiers = [
      { tag: 'honeymoon_phase', intensity: 65, ttl_hours: 12 },
      { tag: 'feeling_ignored', intensity: 40, ttl_hours: 6 },
    ];
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Cognitive modifiers: honeymoon_phase(65), feeling_ignored(40)');
  });

  it('emits creator_adult domain extension values when present', () => {
    const state = makeFullState();
    state.domain_extensions = {
      creator_adult: {
        intimacy_score: 45,
        sexual_tension: 38,
        intimate_openness: 52,
        erotic_confidence: 34,
      },
    };
    const snapshot = buildFullPathContextSnapshot({ runtimeState: state });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Adult domain state: intimacy=45, tension=38, openness=52, confidence=34');
  });

  it('zh locale produces Chinese output', () => {
    const snapshot = buildFullPathContextSnapshot({ runtimeState: makeFullState() });
    const ctx = buildBehaviorRuntimePromptContext(snapshot, 'zh');
    expect(ctx).toContain('行为运行时补充');
    expect(ctx).toContain('rupture_load=18');
  });
});
