import { describe, expect, it } from 'vitest';
import type { RuntimeState } from '../types.js';
import { learnCadenceBaseline } from '../cadence-learner.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: '2026-03-07T10:00:00.000Z',
      last_character_message_at: '2026-03-07T09:00:00.000Z',
      last_state_settled_at: '2026-03-07T10:00:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 50,
      trust_score: 60,
      attachment_score: 40,
      safety_score: 60,
      initiative_habit: 20,
      rupture_load: 10,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 50,
      inhibition: 50,
      expressivity: 50,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 50,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: ['preserve_connection'],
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
}

describe('cadence learner', () => {
  it('learns user cadence slowly from the previous user-message anchor', () => {
    const result = learnCadenceBaseline(makeState(), {
      actor: 'user',
      observed_at: '2026-03-07T16:00:00.000Z',
    });

    expect(result.next_state.temporal_context.cadence_baseline_hours).toBeCloseTo(21.3, 3);
    expect(result.debug.observed_gap_hours).toBe(6);
    expect(result.debug.learned).toBe(true);
  });

  it('learns character cadence from the previous character-message anchor', () => {
    const state = makeState();
    state.temporal_context.cadence_baseline_hours = 8;

    const result = learnCadenceBaseline(state, {
      actor: 'character',
      observed_at: '2026-03-07T13:00:00.000Z',
    });

    expect(result.next_state.temporal_context.cadence_baseline_hours).toBeCloseTo(7.4, 3);
    expect(result.debug.observed_gap_hours).toBe(4);
  });

  it('keeps cadence unchanged when there is no usable anchor', () => {
    const state = makeState();
    state.temporal_context.last_user_message_at = null;
    state.temporal_context.last_character_message_at = null;

    const result = learnCadenceBaseline(state, {
      actor: 'user',
      observed_at: '2026-03-07T16:00:00.000Z',
    });

    expect(result.next_state.temporal_context.cadence_baseline_hours).toBe(24);
    expect(result.debug.learned).toBe(false);
    expect(result.debug.observed_gap_hours).toBeNull();
  });

  it('clamps extreme observed gaps into a bounded learning band', () => {
    const result = learnCadenceBaseline(makeState(), {
      actor: 'user',
      observed_at: '2026-03-21T10:00:00.000Z',
    });

    expect(result.debug.observed_gap_hours).toBe(168);
    expect(result.next_state.temporal_context.cadence_baseline_hours).toBeLessThanOrEqual(72);
  });
});
