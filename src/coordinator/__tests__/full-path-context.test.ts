import { describe, expect, it } from 'vitest';
import { buildFullPathContextSnapshot } from '../full-path-context.js';

const validAwaitContract = {
  status: 'active' as const,
  target: 'user' as const,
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
    rupture_weight: 'low' as const,
    safety_weight: 'low' as const,
  },
};

describe('buildFullPathContextSnapshot', () => {
  it('builds a minimal snapshot from request overlay and runtime state', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        relationship: { effective_level: 4, warmth_boosted: true },
        installed_skills: ['writing-assistant'],
        active_scenario: { slug: 'date-together', remaining_messages: 3 },
      },
      runtimeState: {
        temporal_context: {
          last_user_message_at: null,
          last_character_message_at: null,
          last_state_settled_at: null,
          turn_count: 12,
          awaiting_reply_from: 'user',
          cadence_baseline_hours: 6,
          interaction_momentum: 42,
        },
        relationship_profile: {
          trust_score: 82,
          rupture_load: 6,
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
        goal_stack: { domain_goals: [], character_goals: [], turn_goals: ['repair_bid'] },
        current_emotion_state: { valence: 0.6, arousal: 0.4, sparse_tags: { hurt: 10 } },
        threshold_overrides: { reply_length_soft_cap: 2 },
        await_contract: validAwaitContract,
      },
    });

    expect(snapshot.temporal_context.turn_count).toBe(12);
    expect(snapshot.request_overlay.active_scenario?.slug).toBe('date-together');
    expect(snapshot.relationship_profile.trust_score).toBe(82);
    expect(snapshot.await_contract).toEqual(validAwaitContract);
  });

  it('uses defaults when runtime state is empty', () => {
    const snapshot = buildFullPathContextSnapshot({});

    expect(snapshot.temporal_context.turn_count).toBe(0);
    expect(snapshot.request_overlay.installed_skills).toEqual([]);
    expect(snapshot.request_overlay.emotion_dials_mode).toBe('none');
    expect(snapshot.await_contract).toEqual({ status: 'none' });
  });

  it('detects warmth boost bundle from emotion_dials presence', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        emotion_dials: { intensity: 75, resilience: 40, expressiveness: 80, restraint: 20 },
      },
    });

    expect(snapshot.request_overlay.emotion_dials_mode).toBe('warmth_boost_bundle');
  });

  it('preserves explicit emotion dials in the request overlay snapshot', () => {
    const snapshot = buildFullPathContextSnapshot({
      requestOverlay: {
        emotion_dials: { intensity: 72, resilience: 35, expressiveness: 81, restraint: 24 },
      },
    });

    expect(snapshot.request_overlay.emotion_dials).toEqual({
      intensity: 72,
      resilience: 35,
      expressiveness: 81,
      restraint: 24,
    });
  });
});
