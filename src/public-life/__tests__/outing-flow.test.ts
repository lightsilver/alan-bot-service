import { describe, expect, it } from 'vitest';
import { planReplyBehavior } from '../../behavior/planner/index.js';
import type { RuntimeState } from '../../behavior/state/types.js';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import { acceptOutingOffer } from '../offer-manager.js';
import { runDispatchInstance } from '../dispatch-runner.js';
import { materializeOutingOffer } from '../materialize-offer.js';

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
      sparse_tags: {
        longing: 41,
        anticipation: 16,
      },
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

describe('outing offer integration flow', () => {
  it('flows from planner blueprint -> outing offer -> exactly one dispatch instance without touching await_contract', () => {
    const state = makeState();
    const plan = planReplyBehavior({
      state,
      trigger: 'proactive_authorized',
      interpretation: makeInterpretation(),
    });

    expect(plan.outing_offer_blueprint.enabled).toBe(true);

    const offer = materializeOutingOffer({
      character_id: state.identity.character_id,
      user_id: state.identity.user_id,
      created_at: '2026-03-08T10:10:00.000Z',
      expires_at: '2026-03-08T16:10:00.000Z',
      blueprint: plan.outing_offer_blueprint,
    });

    expect(offer).not.toBeNull();
    if (!offer) throw new Error('expected outing offer');
    expect(offer.status).toBe('pending_consent');
    expect(state.await_contract.status).toBe('none');

    const accepted = acceptOutingOffer(offer, {
      accepted_at: '2026-03-08T10:12:00.000Z',
      public_shadow_id: plan.outing_offer_blueprint.shadow_ref,
    });

    expect(accepted.offer.status).toBe('accepted');
    expect(accepted.dispatch_instance.source_offer_id).toBe(offer.offer_id);
    expect(accepted.dispatch_instance.status).toBe('draft');

    const settled = runDispatchInstance({
      instance: accepted.dispatch_instance,
      settled_at: '2026-03-08T10:20:00.000Z',
      placement_cap: 2,
    });

    expect(settled.instance.status).toBe('completed');
    expect(settled.placements.length).toBeGreaterThanOrEqual(1);
    expect(settled.primary_outcome).not.toBeNull();
    expect(settled.retelling_hook).not.toBeNull();
    expect(state.await_contract.status).toBe('none');
  });
});
