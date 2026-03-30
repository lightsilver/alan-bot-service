/**
 * Deterministic regression tests for full-path variable consumption.
 *
 * These verify that each in-scope variable from the audit ends up in
 * the prompt context string produced by buildBehaviorRuntimePromptContext.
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
  it('records rupture_load in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('rupture load: 18');
  });

  it('records trust_score in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('trust score: 82');
  });

  it('records active await contract in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('await contract: active open_question toward user');
  });

  it('omits await contract line when status is none', () => {
    const state = makeFullState();
    state.await_contract = { status: 'none' };
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: state,
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).not.toContain('await contract:');
  });

  it('records goal_stack.turn_goals in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('active turn goals: repair_bid');
  });

  it('records temporal_context.turn_count in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('turn count: 12');
  });

  it('records temporal_context.awaiting_reply_from in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('awaiting reply from: user');
  });

  it('records request overlay effective_level in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('effective relationship level: 4');
  });

  it('records request overlay installed_skills in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('installed skills: writing-assistant');
  });

  it('records request overlay active_scenario in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('active scenario: date-together (3 turns left)');
  });

  it('records warmth boost status from overlay relationship', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('warmth boost: active');
  });

  it('records warmth boost bundle mode when emotion_dials present', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    expect(snapshot.request_overlay.emotion_dials_mode).toBe('warmth_boost_bundle');
  });

  it('records current emotion sparse tags in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('current emotion tags: hurt=10');
  });

  it('records threshold overrides in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('threshold overrides: reply_length_soft_cap=2');
  });

  it('records expressivity from personality profile', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('expressivity: 71');
  });

  it('records interaction momentum in prompt context', () => {
    const snapshot = buildFullPathContextSnapshot({
      runtimeState: makeFullState(),
      requestOverlay: makeFullOverlay(),
    });
    const ctx = buildBehaviorRuntimePromptContext(snapshot);
    expect(ctx).toContain('interaction momentum: 42');
  });
});
