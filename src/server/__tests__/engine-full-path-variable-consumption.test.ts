/**
 * Deterministic regression tests for full-path variable consumption.
 *
 * These verify that each in-scope variable from the audit ends up in
 * the prompt context string produced by buildBehaviorRuntimePromptContext
 * as actionable prose lines. Variables are only surfaced when they
 * cross thresholds that should change behavior.
 *
 * Assertions are on prompt evidence, not on stochastic LLM replies.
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
      trust_score: 82,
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
      sparse_tags: { hurt: 10 },
    },
    threshold_overrides: { reply_length_soft_cap: 2 },
    await_contract: validAwaitContract,
  };
}

function makeFullOverlay() {
  return {
    relationship: { effective_level: 4, warmth_boosted: true },
    installed_skills: ['writing-assistant'],
    active_scenario: { slug: 'date-together', remaining_messages: 3 },
    emotion_dials: { intensity: 75, resilience: 40, expressiveness: 80, restraint: 20 },
  };
}

describe('full-path variable consumption regressions', () => {
  it('surfaces high rupture_load as actionable repair guidance', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('rupture_load=18');
    expect(ctx).toContain('prioritize repair');
  });

  it('omits rupture guidance when rupture_load is low', () => {
    const state = makeFullState();
    state.relationship_profile.rupture_load = 4;
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('rupture_load');
  });

  it('surfaces low trust_score as gentle-mode guidance', () => {
    const state = makeFullState();
    state.relationship_profile.trust_score = 30;
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('trust=30');
    expect(ctx).toContain('stay gentle');
  });

  it('omits trust guidance when trust is healthy', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Trust is low');
  });

  it('surfaces active await contract in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Await contract active');
    expect(ctx).toContain('open_question');
  });

  it('omits await contract line when status is none', () => {
    const state = makeFullState();
    state.await_contract = { status: 'none' };
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Await contract');
  });

  it('surfaces goal_stack.turn_goals as actionable turn goals', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Turn goals: repair_bid');
  });

  it('omits turn goals line when turn_goals is empty', () => {
    const state = makeFullState();
    state.goal_stack.turn_goals = [];
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('Turn goals');
  });

  it('surfaces turn_count in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('turn 12');
  });

  it('does not surface installed_skills or active_scenario in prompt', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('installed skills');
    expect(ctx).not.toContain('writing-assistant');
    expect(ctx).not.toContain('active scenario');
    expect(ctx).not.toContain('date-together');
  });

  it('preserves installed_skills and active_scenario in snapshot for trace', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    expect(snapshot.request_overlay.installed_skills).toEqual(['writing-assistant']);
    expect(snapshot.request_overlay.active_scenario).toEqual({ slug: 'date-together', remaining_messages: 3 });
  });

  it('records warmth boost bundle mode in snapshot when emotion_dials present', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    expect(snapshot.request_overlay.emotion_dials_mode).toBe('warmth_boost_bundle');
  });

  it('surfaces strong emotion sparse tags', () => {
    const state = makeFullState();
    state.current_emotion_state.sparse_tags = { hurt: 20 };
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('hurt=20');
  });

  it('surfaces threshold overrides in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('reply_length_soft_cap=2');
  });

  it('surfaces high expressivity as narration allowance', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('Personality leans expressive');
  });

  it('omits expressivity line when expressivity is moderate', () => {
    const state = makeFullState();
    state.personality_profile.expressivity = 45;
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('expressive');
  });
});
