import { describe, expect, it } from 'vitest';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import { createRuntimeStateStore } from '../../behavior/state/store.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import { createPublicLifeStore } from '../../public-life/store.js';
import { runBehaviorPublicLifeBridge } from '../behavior-public-life-bridge.js';

function makeState(identity: RuntimeState['identity']): RuntimeState {
  return {
    schema_version: 1,
    identity,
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
      timing_read: 'steady',
      interaction_read: 'open',
      primary_meaning: 'gentle reconnection',
      significance: 72,
    },
    signals: {
      warmth: 76,
      engagement: 68,
      repair: 12,
      boundary: 10,
    },
    affect_delta_hint: {
      valence: 8,
      arousal: 4,
      tags: { curious: 12 },
    },
    relationship_delta_hint: {
      trust: 4,
      safety: 3,
      rupture_load: -2,
      interaction_momentum: 8,
      initiative_habit: 1,
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 24,
      reply_pressure: 'low',
      delivery_bias: 'short_split',
      await_reply_from_user: true,
    },
  };
}

describe('runBehaviorPublicLifeBridge', () => {
  it('returns detailed public-life audit fields that existing trace patch points can persist', async () => {
    const runtimeStore = createRuntimeStateStore({
      driver: 'memory',
      bootstrap: (identity) => makeState(identity),
    });
    const publicLifeStore = createPublicLifeStore();

    const result = await runBehaviorPublicLifeBridge({
      runtimeStore,
      publicLifeStore,
      payload: {
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
        commissioning_state: 'public_ready',
        event: {
          type: 'user_message',
          content: '我们去哪里转转？',
          timestamp: '2026-03-08T12:00:00.000Z',
        },
        s1_output: makeInterpretation(),
      },
    });

    expect(result.public_life.created_offer).toBe(true);
    expect(result.public_life.created_dispatch).toBe(true);
    expect(result.public_life.created_retelling_hook).toBe(true);
    expect(result.public_life.outing_offer).toEqual({
      offer_type: 'public_dispatch',
      dispatch_intent: 'gentle_public_presence',
      intent_summary: '想去广场转转，回来讲给你听',
      candidate_hubs: ['the_midnight_convenience_store'],
      tone_profile: 'share_not_beg',
      shadow_ref: 'shadow:char-a',
    });
    expect(result.public_life.dispatch_instance).toEqual({
      dispatch_type: 'public_dispatch',
      dispatch_intent: 'gentle_public_presence',
      selected_hub: 'the_midnight_convenience_store',
      outcome_level: 'social_echo_return',
      primary_outcome_id: expect.any(String),
    });
    expect(result.public_life.placements).toEqual([
      {
        plaza_id: 'the_midnight_convenience_store',
        visibility_state: 'queued',
      },
    ]);
    expect(result.public_life.outcome_ladder).toEqual(expect.objectContaining({
      outcome_level: 'social_echo_return',
      primary_outcome_eligible: true,
      encounter_type: 'social_echo',
    }));
    expect(result.public_life.significance).toEqual(expect.objectContaining({
      significance: expect.any(Number),
      breakdown: expect.objectContaining({
        source_type: 'ai_audience',
      }),
    }));
    expect(result.public_life.retelling_hook).toEqual({
      source_type: 'social_echo_return',
      retelling_pressure: 'medium',
      tellable_summary: '想去广场转转，回来讲给你听',
    });
  });

  it('fails closed when commissioning state is missing or ineligible', async () => {
    const runtimeStore = createRuntimeStateStore({
      driver: 'memory',
      bootstrap: (identity) => makeState(identity),
    });
    const publicLifeStore = createPublicLifeStore();

    const result = await runBehaviorPublicLifeBridge({
      runtimeStore,
      publicLifeStore,
      payload: {
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
        event: {
          type: 'user_message',
          content: '我们去哪里转转？',
          timestamp: '2026-03-08T12:00:00.000Z',
        },
        s1_output: makeInterpretation(),
        commissioning_state: 'blocked',
      } as any,
    });

    expect(result.public_life.created_offer).toBe(false);
    expect(result.public_life.created_dispatch).toBe(false);
    expect(result.public_life.created_retelling_hook).toBe(false);

    const loaded = await publicLifeStore.loadForScope('char-a', 'user-a');
    expect(loaded.offers).toHaveLength(0);
    expect(loaded.instances).toHaveLength(0);
    expect(loaded.retelling_hooks).toHaveLength(0);
  });

  it('rejects a new public-life offer when the scope already has a pending offer', async () => {
    const runtimeStore = createRuntimeStateStore({
      driver: 'memory',
      bootstrap: (identity) => makeState(identity),
    });
    const publicLifeStore = createPublicLifeStore();

    await publicLifeStore.saveOutingOffer({
      offer_id: 'offer:char-a:user-a:existing',
      character_id: 'char-a',
      user_id: 'user-a',
      offer_type: 'public_dispatch',
      status: 'pending_consent',
      created_at: '2026-03-08T11:00:00.000Z',
      expires_at: '2026-03-08T17:00:00.000Z',
      dispatch_intent: 'gentle_public_presence',
      intent_summary: 'existing pending offer',
      candidate_hubs: ['the_midnight_convenience_store'],
      tone_profile: 'share_not_beg',
      user_visible_pitch: 'existing pending offer',
      shadow_ref: 'shadow:char-a',
      public_identity_handle: null,
    });

    const result = await runBehaviorPublicLifeBridge({
      runtimeStore,
      publicLifeStore,
      payload: {
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'creator_adult',
        event: {
          type: 'user_message',
          content: '我们去哪里转转？',
          timestamp: '2026-03-08T12:00:00.000Z',
        },
        s1_output: makeInterpretation(),
        commissioning_state: 'public_ready',
      } as any,
    });

    expect(result.public_life.created_offer).toBe(false);
    expect(result.public_life.created_dispatch).toBe(false);
    expect(result.public_life.created_retelling_hook).toBe(false);

    const loaded = await publicLifeStore.loadForScope('char-a', 'user-a');
    expect(loaded.offers).toHaveLength(1);
    expect(loaded.offers[0]?.offer_id).toBe('offer:char-a:user-a:existing');
    expect(loaded.instances).toHaveLength(0);
  });
});
