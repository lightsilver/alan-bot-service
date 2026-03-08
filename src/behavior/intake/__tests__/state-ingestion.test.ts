import { describe, expect, it } from 'vitest';
import { ingestMergedUserTurn } from '../state-ingestion.js';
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
      last_character_message_at: '2026-03-07T10:05:00.000Z',
      last_state_settled_at: '2026-03-07T10:05:00.000Z',
      awaiting_reply_from: 'user',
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
      sparse_tags: {
        anxiety: 61,
      },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

describe('ingestMergedUserTurn', () => {
  it('updates only ingestion-owned timestamps and turn count while preserving first-arrival debug info', () => {
    const result = ingestMergedUserTurn({
      state: makeState(),
      turn: {
        trigger: 'user_message',
        first_arrival_at: '2026-03-07T15:00:00.000Z',
        last_arrival_at: '2026-03-07T15:00:10.000Z',
        merged_content: '哦\n刚才有事\n别生气',
        fragments: [
          { type: 'user_message', content: '哦', timestamp: '2026-03-07T15:00:00.000Z' },
          { type: 'user_message', content: '刚才有事', timestamp: '2026-03-07T15:00:05.000Z' },
          { type: 'user_message', content: '别生气', timestamp: '2026-03-07T15:00:10.000Z' },
        ],
      },
    });

    expect(result.next_state.temporal_context.last_user_message_at).toBe('2026-03-07T15:00:10.000Z');
    expect(result.next_state.temporal_context.turn_count).toBe(13);
    expect(result.next_state.temporal_context.awaiting_reply_from).toBe('user');
    expect(result.debug.ingestion.first_arrival_at).toBe('2026-03-07T15:00:00.000Z');
    expect(result.debug.ingestion.fragment_count).toBe(3);
  });
});
