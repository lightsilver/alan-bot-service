import { describe, expect, it } from 'vitest';
import { createPublicShadow, type DelegatedPublicShadow, type DispatchInstance, type EncounterOutcome, type OutingOffer, type PlazaPlacement } from '../types.js';
import { createDispatchInstance, createOutingOffer } from '../offer-manager.js';

describe('public life object model', () => {
  it('defines delegated_public_shadow', () => {
    const shadow: DelegatedPublicShadow = createPublicShadow({
      character_id: 'creator_twin_ella',
      public_identity_handle: 'cgw.awiki.ai',
    });

    expect(shadow.character_id).toBe('creator_twin_ella');
    expect(shadow.public_identity_handle).toBe('cgw.awiki.ai');
  });

  it('defines outing_offer and dispatch_instance', () => {
    const offer: OutingOffer = createOutingOffer({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      offer_type: 'public_dispatch',
      intent_summary: '想去那边转转，回来讲给你听。',
      dispatch_intent: 'gentle_public_presence',
      candidate_hubs: ['the_midnight_convenience_store'],
      tone_profile: 'share_not_beg',
      created_at: '2026-03-08T10:00:00.000Z',
      expires_at: '2026-03-08T16:00:00.000Z',
      user_visible_pitch: '我想去那边转转，回来讲给你听。',
      shadow_ref: 'shadow:creator_twin_ella',
      public_identity_handle: 'cgw.awiki.ai',
    });
    const instance: DispatchInstance = createDispatchInstance({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      dispatch_type: 'public_dispatch',
      offer_id: offer.offer_id,
      created_at: '2026-03-08T10:05:00.000Z',
      dispatch_intent: offer.dispatch_intent,
      intent_summary: offer.intent_summary,
      candidate_hubs: offer.candidate_hubs,
      public_shadow_id: 'shadow:creator_twin_ella',
    });

    expect(offer.status).toBe('pending_consent');
    expect(instance.status).toBe('draft');
  });

  it('defines plaza_placement and encounter_outcome as separate objects', () => {
    const placement: PlazaPlacement = {
      placement_id: 'placement-001',
      dispatch_instance_id: 'dispatch-001',
      plaza_id: 'the_midnight_convenience_store',
      visibility_state: 'queued',
    };
    const outcome: EncounterOutcome = {
      outcome_id: 'outcome-001',
      dispatch_instance_id: 'dispatch-001',
      significance: 0.4,
      summary: 'met a stranger and exchanged a few words',
    };

    expect(placement.plaza_id).toContain('midnight');
    expect(outcome.summary).toContain('stranger');
  });
});
