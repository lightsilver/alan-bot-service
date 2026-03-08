import { describe, expect, it } from 'vitest';
import {
  acceptOutingOffer,
  createOutingOffer,
  declineOutingOffer,
  expireOutingOffer,
} from '../offer-manager.js';

describe('outing offer lifecycle', () => {
  it('creates a pending offer and materializes exactly one dispatch instance when accepted', () => {
    const offer = createOutingOffer({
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

    expect(offer.status).toBe('pending_consent');

    const accepted = acceptOutingOffer(offer, {
      accepted_at: '2026-03-08T10:05:00.000Z',
      public_shadow_id: 'shadow:creator_twin_ella',
    });

    expect(accepted.offer.status).toBe('accepted');
    expect(accepted.dispatch_instance.status).toBe('draft');
    expect(accepted.dispatch_instance.source_offer_id).toBe(offer.offer_id);
  });

  it('treats decline and expiry as terminal states without creating a dispatch instance', () => {
    const offer = createOutingOffer({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      offer_type: 'private_outing',
      intent_summary: '想去附近逛逛。',
      dispatch_intent: 'ambient_observation',
      candidate_hubs: [],
      tone_profile: 'share_not_beg',
      created_at: '2026-03-08T10:00:00.000Z',
      expires_at: '2026-03-08T16:00:00.000Z',
      user_visible_pitch: '我想去那边转转，回来讲给你听。',
      shadow_ref: 'shadow:creator_twin_ella',
      public_identity_handle: 'cgw.awiki.ai',
    });

    const declined = declineOutingOffer(offer);
    const expired = expireOutingOffer(offer);

    expect(declined.status).toBe('declined');
    expect(expired.status).toBe('expired');
  });

  it('forbids accepting a non-pending offer', () => {
    const offer = createOutingOffer({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      offer_type: 'public_dispatch',
      intent_summary: '想去那边转转。',
      dispatch_intent: 'gentle_public_presence',
      candidate_hubs: ['the_midnight_convenience_store'],
      tone_profile: 'share_not_beg',
      created_at: '2026-03-08T10:00:00.000Z',
      expires_at: '2026-03-08T16:00:00.000Z',
      user_visible_pitch: '我想去那边转转，回来讲给你听。',
      shadow_ref: 'shadow:creator_twin_ella',
      public_identity_handle: 'cgw.awiki.ai',
    });

    const declined = declineOutingOffer(offer);
    expect(() => acceptOutingOffer(declined, {
      accepted_at: '2026-03-08T10:10:00.000Z',
      public_shadow_id: 'shadow:creator_twin_ella',
    })).toThrow(/pending_consent/);
  });
});
