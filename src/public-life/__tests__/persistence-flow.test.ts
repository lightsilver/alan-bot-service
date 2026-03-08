import { describe, expect, it } from 'vitest';
import { planReplyBehavior } from '../../behavior/planner/index.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import { acceptOutingOffer } from '../offer-manager.js';
import { runDispatchInstance } from '../dispatch-runner.js';
import { materializeOutingOffer } from '../materialize-offer.js';
import { recordRetellingConsumption } from '../retelling-consumption.js';
import { createPublicLifeStore } from '../store.js';
import { createSqlitePublicLifeStore } from '../sqlite-store.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';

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

function makeOffer() {
  return {
    offer_id: 'offer:ella:001',
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
    offer_type: 'public_dispatch' as const,
    status: 'pending_consent' as const,
    created_at: '2026-03-08T10:00:00.000Z',
    expires_at: '2026-03-08T16:00:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: '想去广场转转，回来讲给你听。',
    candidate_hubs: ['the_midnight_convenience_store'],
    tone_profile: 'share_not_beg' as const,
    user_visible_pitch: '我想去那边转转，回来讲给你听。',
    shadow_ref: 'shadow:creator_twin_ella',
    public_identity_handle: 'cgw.awiki.ai',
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

describe('public-life persistence flow', () => {
  it('sorts replay output by created_at regardless of insertion order', async () => {
    const store = createPublicLifeStore();
    await store.saveOutingOffer({ ...makeOffer(), offer_id: 'offer:late', created_at: '2026-03-08T10:30:00.000Z' });
    await store.saveOutingOffer({ ...makeOffer(), offer_id: 'offer:early', created_at: '2026-03-08T10:05:00.000Z' });

    const replay = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(replay.offers.map((offer) => offer.offer_id)).toEqual(['offer:early', 'offer:late']);
  });

  it('persists offer, dispatch result, and retelling consumption with stable replay order', async () => {
    const store = createPublicLifeStore();
    const state = makeState();
    const plan = planReplyBehavior({
      state,
      trigger: 'proactive_authorized',
      interpretation: makeInterpretation(),
    });

    const offer = materializeOutingOffer({
      character_id: state.identity.character_id,
      user_id: state.identity.user_id,
      created_at: '2026-03-08T10:10:00.000Z',
      expires_at: '2026-03-08T16:10:00.000Z',
      blueprint: plan.outing_offer_blueprint,
    });
    if (!offer) throw new Error('expected outing offer');

    await store.saveOutingOffer({ ...offer, created_at: '2026-03-08T10:30:00.000Z' });

    const accepted = acceptOutingOffer(offer, {
      accepted_at: '2026-03-08T10:12:00.000Z',
      public_shadow_id: plan.outing_offer_blueprint.shadow_ref,
    });
    const settled = runDispatchInstance({
      instance: accepted.dispatch_instance,
      settled_at: '2026-03-08T10:20:00.000Z',
      placement_cap: 2,
    });

    await store.saveDispatchInstance({ ...settled.instance, created_at: '2026-03-08T10:10:00.000Z' });
    if (settled.retelling_hook) {
      await store.saveRetellingHook({ ...settled.retelling_hook, created_at: '2026-03-08T10:20:00.000Z' });
      await recordRetellingConsumption({
        store,
        hook: settled.retelling_hook,
        planner_result: { retelling_hook_consumed: true },
      });
    }

    const replay = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(replay.offers[0].created_at).toBe('2026-03-08T10:30:00.000Z');
    expect(replay.instances[0].created_at).toBe('2026-03-08T10:10:00.000Z');
    expect(replay.retelling_hooks[0].created_at).toBe('2026-03-08T10:20:00.000Z');
    expect(replay.retelling_hooks[0].consumed).toBe(true);

    const pending = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pending).toHaveLength(0);
  });

  it('replays persisted offers, dispatches, placements, and hooks after sqlite store recreation', async () => {
    const workspacePath = createTempWorkspace('alan-public-life-persistence-flow-');
    try {
      const storeA = createSqlitePublicLifeStore({ workspacePath });
      const state = makeState();
      const plan = planReplyBehavior({
        state,
        trigger: 'proactive_authorized',
        interpretation: makeInterpretation(),
      });

      const offer = materializeOutingOffer({
        character_id: state.identity.character_id,
        user_id: state.identity.user_id,
        created_at: '2026-03-08T10:10:00.000Z',
        expires_at: '2026-03-08T16:10:00.000Z',
        blueprint: plan.outing_offer_blueprint,
      });
      if (!offer) throw new Error('expected outing offer');

      await storeA.saveOutingOffer(offer);
      const accepted = acceptOutingOffer(offer, {
        accepted_at: '2026-03-08T10:12:00.000Z',
        public_shadow_id: plan.outing_offer_blueprint.shadow_ref,
      });
      const settled = runDispatchInstance({
        instance: accepted.dispatch_instance,
        settled_at: '2026-03-08T10:20:00.000Z',
        placement_cap: 1,
      });
      await storeA.saveDispatchInstance(settled.instance);
      await storeA.savePlazaPlacement({
        placement_id: 'placement:dispatch:ella:001:midnight',
        dispatch_instance_id: settled.instance.dispatch_instance_id,
        plaza_id: 'the_midnight_convenience_store',
        visibility_state: 'queued',
      });
      if (settled.retelling_hook) {
        await storeA.saveRetellingHook(settled.retelling_hook);
      }

      const storeB = createSqlitePublicLifeStore({ workspacePath });
      const replay = await storeB.loadForScope('creator_twin_ella', 'user-a');
      expect(replay.offers).toHaveLength(1);
      expect(replay.instances).toHaveLength(1);
      expect(replay.placements).toHaveLength(1);
      expect(replay.retelling_hooks).toHaveLength(1);
    } finally {
      removeTempWorkspace(workspacePath);
    }
  });
});
