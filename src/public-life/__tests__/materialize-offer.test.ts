import { describe, expect, it } from 'vitest';
import { materializeOutingOffer } from '../materialize-offer.js';

describe('materializeOutingOffer', () => {
  it('returns null when the blueprint is disabled', () => {
    const result = materializeOutingOffer({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      created_at: '2026-03-08T10:00:00.000Z',
      expires_at: '2026-03-08T16:00:00.000Z',
      blueprint: {
        enabled: false,
        offer_type: 'public_dispatch',
        dispatch_intent: 'none',
        intent_summary: '',
        candidate_hubs: [],
        tone_profile: 'share_not_beg',
        user_visible_pitch: '',
        shadow_ref: null,
        public_identity_handle: null,
      },
    });

    expect(result).toBeNull();
  });

  it('materializes a pending outing_offer from an enabled planner blueprint', () => {
    const result = materializeOutingOffer({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      created_at: '2026-03-08T10:00:00.000Z',
      expires_at: '2026-03-08T16:00:00.000Z',
      blueprint: {
        enabled: true,
        offer_type: 'public_dispatch',
        dispatch_intent: 'gentle_public_presence',
        intent_summary: '想去广场转转，回来讲给你听',
        candidate_hubs: ['the_midnight_convenience_store'],
        tone_profile: 'share_not_beg',
        user_visible_pitch: '我想去那边转转，回来讲给你听。',
        shadow_ref: 'shadow:creator_twin_ella',
        public_identity_handle: 'cgw.awiki.ai',
      },
    });

    expect(result).not.toBeNull();
    if (!result) throw new Error('expected outing offer');
    expect(result.status).toBe('pending_consent');
    expect(result.offer_type).toBe('public_dispatch');
    expect(result.dispatch_intent).toBe('gentle_public_presence');
    expect(result.intent_summary).toContain('回来讲给你听');
    expect(result.candidate_hubs).toEqual(['the_midnight_convenience_store']);
    expect(result.user_visible_pitch).toContain('转转');
    expect(result.shadow_ref).toBe('shadow:creator_twin_ella');
    expect(result.public_identity_handle).toBe('cgw.awiki.ai');
  });
});
