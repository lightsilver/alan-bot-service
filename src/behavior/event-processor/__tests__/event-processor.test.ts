import { describe, expect, it } from 'vitest';
import { processIncomingEvent } from '../index.js';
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
        hurt: 36,
        disappointment: 22,
      },
    },
    cognitive_modifiers: [
      { tag: 'feeling_ignored', intensity: 64, ttl_hours: 24 },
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

describe('processIncomingEvent', () => {
  it('mechanically resolves the active await contract before semantic interpretation', () => {
    const state = makeState();
    const result = processIncomingEvent({
      state,
      event: {
        type: 'user_message',
        content: '抱歉，刚开完会。',
        timestamp: '2026-03-07T15:00:00.000Z',
      },
      s1Output: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'delayed_repair',
          primary_meaning: 'repair_attempt_after_significant_delay',
          significance: 0.78,
        },
        signals: { warmth: 0, engagement: 0, repair: 2, boundary: 1 },
        affect_delta_hint: {
          valence: 6,
          arousal: -10,
          tags: { anxiety: -14, hurt: -5, relief: 16 },
        },
        relationship_delta_hint: {
          trust: 1,
          safety: 6,
          rupture_load: -8,
          interaction_momentum: 5,
          initiative_habit: 0,
        },
        behavior_hint: {
          stance: 'accept_repair_but_mark_hurt',
          urgency: 34,
          reply_pressure: 'medium',
          delivery_bias: 'short_split',
          await_reply_from_user: false,
        },
      },
    });

    expect(result.next_state.await_contract.status).toBe('resolved');
    expect(result.debug.mechanical.await_contract_resolved).toBe(true);
    expect(result.next_state.temporal_context.last_user_message_at).toBe(state.temporal_context.last_user_message_at);
    expect(result.next_state.temporal_context.turn_count).toBe(state.temporal_context.turn_count);
    expect(result.next_state.temporal_context.awaiting_reply_from).toBe('none');
    expect(result.next_state.relationship_profile.rupture_load).toBeLessThan(28);
    expect(result.next_state.relationship_profile.safety_score).toBeGreaterThan(58);
  });

  it('applies delayed dismissive replies as rupture escalation rather than repair', () => {
    const result = processIncomingEvent({
      state: makeState(),
      event: {
        type: 'user_message',
        content: '哦',
        timestamp: '2026-03-07T15:00:00.000Z',
      },
      s1Output: {
        event_interpretation: {
          timing_read: 'hard_breach',
          interaction_read: 'dismissive_reply',
          primary_meaning: 'low_warmth_no_repair_after_significant_delay',
          significance: 0.91,
        },
        signals: { warmth: -2, engagement: -2, repair: -2, boundary: -1 },
        affect_delta_hint: {
          valence: -12,
          arousal: 8,
          tags: { hurt: 18, resentment: 14, anger: 8 },
        },
        relationship_delta_hint: {
          trust: -7,
          safety: -15,
          rupture_load: 18,
          interaction_momentum: -14,
          initiative_habit: -4,
        },
        behavior_hint: {
          stance: 'withdraw_after_injury',
          urgency: 22,
          reply_pressure: 'low',
          delivery_bias: 'minimal',
          await_reply_from_user: false,
        },
      },
    });

    expect(result.next_state.relationship_profile.rupture_load).toBeGreaterThan(28);
    expect(result.next_state.relationship_profile.safety_score).toBeLessThan(58);
    expect(result.next_state.relationship_profile.trust_score).toBeLessThan(81);
  });
});
