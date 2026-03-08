import { describe, expect, it } from 'vitest';
import { runTimeSync } from '../index.js';
import type { RuntimeState } from '../../state/types.js';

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
      last_character_message_at: '2026-03-07T10:00:00.000Z',
      last_state_settled_at: '2026-03-07T10:00:00.000Z',
      awaiting_reply_from: 'user',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 76,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 84,
      attachment_score: 78,
      safety_score: 74,
      initiative_habit: 58,
      rupture_load: 12,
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
      valence: -8,
      arousal: 46,
      sparse_tags: {
        anxiety: 32,
        longing: 44,
        hope: 28,
      },
    },
    cognitive_modifiers: [
      { tag: 'medical_stress', intensity: 70, ttl_hours: 12 },
      { tag: 'honeymoon_phase', intensity: 55, ttl_hours: 48 },
    ],
    threshold_overrides: {},
    await_contract: {
      status: 'active',
      target: 'user',
      kind: 'emotional_bid',
      urgency: 4,
      response_weight: 0.8,
      temporal_bounds: {
        created_at: '2026-03-07T10:00:00.000Z',
        soft_expires_at: '2026-03-07T11:30:00.000Z',
        hard_expires_at: '2026-03-07T13:00:00.000Z',
        sleep_pause_enabled: false,
      },
      breach_penalty: {
        rupture_weight: 'high',
        safety_weight: 'medium',
      },
    },
  };
}

describe('runTimeSync', () => {
  it('applies natural drift and modifier TTL decay without emitting behavior', () => {
    const state = makeState();

    const result = runTimeSync(state, {
      now: '2026-03-07T11:00:00.000Z',
    });

    expect(result.next_state.current_emotion_state.arousal).toBeLessThan(state.current_emotion_state.arousal);
    expect(result.next_state.cognitive_modifiers[0]?.ttl_hours).toBeLessThan(12);
    expect(result.next_state.temporal_context.last_state_settled_at).toBe('2026-03-07T11:00:00.000Z');
    expect(result.debug.dt_hours).toBe(1);
    expect(result.debug.await_contract_effect.breach_level).toBe('none');
  });

  it('uses soft/hard windows to separate safety pressure from trust collapse', () => {
    const state = makeState();

    const result = runTimeSync(state, {
      now: '2026-03-07T15:00:00.000Z',
    });

    expect(result.debug.await_contract_effect.breach_level).toBe('hard');
    expect(result.next_state.relationship_profile.safety_score).toBeLessThan(state.relationship_profile.safety_score);
    expect(result.next_state.relationship_profile.trust_score).toBeGreaterThanOrEqual(state.relationship_profile.trust_score - 5);
    expect(result.next_state.relationship_profile.rupture_load).toBeGreaterThan(state.relationship_profile.rupture_load);
  });

  it('expires modifiers whose ttl reaches zero', () => {
    const state = makeState();
    state.cognitive_modifiers = [
      { tag: 'feeling_ignored', intensity: 50, ttl_hours: 1 },
    ];

    const result = runTimeSync(state, {
      now: '2026-03-07T12:30:00.000Z',
    });

    expect(result.next_state.cognitive_modifiers).toEqual([]);
  });

  it('does not reapply the same elapsed time twice after state has already been settled', () => {
    const state = makeState();
    const first = runTimeSync(state, {
      now: '2026-03-07T15:00:00.000Z',
    });
    const second = runTimeSync(first.next_state, {
      now: '2026-03-07T15:00:00.000Z',
    });

    expect(second.debug.dt_hours).toBe(0);
    expect(second.next_state.relationship_profile.rupture_load).toBe(first.next_state.relationship_profile.rupture_load);
    expect(second.next_state.current_emotion_state.sparse_tags.anxiety).toBe(first.next_state.current_emotion_state.sparse_tags.anxiety);
  });
});
