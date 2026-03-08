import { describe, expect, it } from 'vitest';
import { createPublicLifeStore } from '../store.js';
import { runOutingOrchestration } from '../orchestration.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';

function makeState(): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    },
    temporal_context: {
      last_user_message_at: '2026-03-08T10:00:00.000Z',
      last_character_message_at: '2026-03-08T10:00:00.000Z',
      last_state_settled_at: '2026-03-08T10:00:00.000Z',
      awaiting_reply_from: 'none',
      turn_count: 12,
      cadence_baseline_hours: 4,
      interaction_momentum: 54,
    },
    relationship_profile: {
      familiarity_score: 72,
      trust_score: 87,
      attachment_score: 78,
      safety_score: 84,
      initiative_habit: 38,
      rupture_load: 6,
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
      turn_goals: ['propose_public_dispatch'],
    },
    current_emotion_state: {
      valence: 6,
      arousal: 34,
      sparse_tags: { longing: 41, anticipation: 16 },
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makeInterpretation(): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'on_time',
      interaction_read: 'gentle_safe_reach_out',
      primary_meaning: 'gentle_safe_reach_out',
      significance: 0.58,
    },
    signals: { warmth: 2, engagement: 1, repair: 0, boundary: 1 },
    affect_delta_hint: {
      valence: 4,
      arousal: 2,
      tags: { anticipation: 6 },
    },
    relationship_delta_hint: {
      trust: 0,
      safety: 2,
      rupture_load: 0,
      interaction_momentum: 5,
      initiative_habit: 1,
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 28,
      reply_pressure: 'low',
      delivery_bias: 'short_split',
      await_reply_from_user: true,
    },
  };
}

describe('runOutingOrchestration', () => {
  it('persists offer, accepted instance, settled result, and retelling hook in one deterministic flow', async () => {
    const store = createPublicLifeStore();

    const result = await runOutingOrchestration({
      store,
      state: makeState(),
      interpretation: makeInterpretation(),
      created_at: '2026-03-08T10:10:00.000Z',
      accepted_at: '2026-03-08T10:12:00.000Z',
      settled_at: '2026-03-08T10:20:00.000Z',
      expires_at: '2026-03-08T16:10:00.000Z',
    });

    expect(result.offer.status).toBe('accepted');
    expect(result.dispatch.instance.status).toBe('completed');
    expect(result.dispatch.retelling_hook).not.toBeNull();

    const replay = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(replay.offers).toHaveLength(1);
    expect(replay.instances).toHaveLength(1);
    expect(replay.placements.length).toBeGreaterThanOrEqual(1);
    expect(replay.retelling_hooks).toHaveLength(1);
  });
});
