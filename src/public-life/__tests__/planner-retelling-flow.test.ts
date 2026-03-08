import { describe, expect, it } from 'vitest';
import { planWithPendingRetellingHook } from '../planner-retelling-flow.js';
import { createPublicLifeStore } from '../store.js';
import { createSqlitePublicLifeStore } from '../sqlite-store.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import type { RetellingHook } from '../retelling-hook.js';

function makeState(userId = 'user-a'): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      user_id: userId,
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
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 6,
      arousal: 34,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
  };
}

function makeInterpretation(): EventInterpretationOutput {
  return {
    event_interpretation: { timing_read: 'on_time', interaction_read: 'neutral_reply', primary_meaning: 'neutral_reply', significance: 0.2 },
    signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
    affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
    relationship_delta_hint: { trust: 0, safety: 0, rupture_load: 0, interaction_momentum: 0, initiative_habit: 0 },
    behavior_hint: { stance: 'withdraw_after_injury', urgency: 0, reply_pressure: 'low', delivery_bias: 'single', await_reply_from_user: false },
  };
}

function makeHook(id: string, consumed = false, userId = 'user-a'): RetellingHook {
  return {
    hook_id: id,
    dispatch_instance_id: id.replace('retelling:', ''),
    character_id: 'creator_twin_ella',
    user_id: userId,
    created_at: id.endsWith('002') ? '2026-03-08T10:30:00.000Z' : '2026-03-08T10:20:00.000Z',
    source_type: 'social_echo_return',
    event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
    tellable_summary: 'met a stranger and exchanged a few words',
    retelling_pressure: 'medium',
    consumed,
  };
}

describe('planWithPendingRetellingHook', () => {
  it("does not consume another user's pending hook for the same character", async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook('retelling:dispatch:ella:user-b', false, 'user-b'));

    const result = await planWithPendingRetellingHook({
      store,
      state: makeState(),
      interpretation: makeInterpretation(),
      trigger: 'user_message',
    });

    expect(result.plan.retelling_hook_consumed).toBe(false);
    expect(result.consumed_hook).toBeNull();
  });

  it('loads exactly one pending hook, lets planner consume it, and marks it consumed in store', async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook('retelling:dispatch:ella:001', false));
    await store.saveRetellingHook(makeHook('retelling:dispatch:ella:002', false));

    const result = await planWithPendingRetellingHook({
      store,
      state: makeState(),
      interpretation: makeInterpretation(),
      trigger: 'user_message',
    });

    expect(result.plan.retelling_hook_consumed).toBe(true);
    expect(result.consumed_hook?.hook_id).toBe('retelling:dispatch:ella:001');

    const pending = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pending).toHaveLength(1);
    expect(pending[0].hook_id).toBe('retelling:dispatch:ella:002');
  });

  it('does not mutate store when no pending hook exists', async () => {
    const store = createPublicLifeStore();

    const result = await planWithPendingRetellingHook({
      store,
      state: makeState(),
      interpretation: makeInterpretation(),
      trigger: 'user_message',
    });

    expect(result.plan.retelling_hook_consumed).toBe(false);
    expect(result.consumed_hook).toBeNull();
  });


  it('consumes the oldest pending hook after sqlite store recreation', async () => {
    const workspacePath = createTempWorkspace('alan-public-life-retelling-sqlite-');
    try {
      const storeA = createSqlitePublicLifeStore({ workspacePath });
      await storeA.saveRetellingHook(makeHook('retelling:dispatch:ella:001', false));
      await storeA.saveRetellingHook(makeHook('retelling:dispatch:ella:002', false));

      const storeB = createSqlitePublicLifeStore({ workspacePath });
      const result = await planWithPendingRetellingHook({
        store: storeB,
        state: makeState(),
        interpretation: makeInterpretation(),
        trigger: 'user_message',
      });

      expect(result.plan.retelling_hook_consumed).toBe(true);
      expect(result.consumed_hook?.hook_id).toBe('retelling:dispatch:ella:001');

      const pending = await storeB.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
      expect(pending).toHaveLength(1);
      expect(pending[0]?.hook_id).toBe('retelling:dispatch:ella:002');
    } finally {
      removeTempWorkspace(workspacePath);
    }
  });

});
