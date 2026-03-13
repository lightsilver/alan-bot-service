import { describe, expect, it } from 'vitest';
import { createPublicLifeStore } from '../store.js';
import type { DispatchInstance, OutingOffer } from '../types.js';
import type { RetellingHook } from '../retelling-hook.js';

function makeOffer(userId = 'user-a', offerId = 'offer:ella:001'): OutingOffer {
  return {
    offer_id: offerId,
    character_id: 'creator_twin_ella',
    user_id: userId,
    offer_type: 'public_dispatch',
    status: 'pending_consent',
    created_at: '2026-03-08T10:00:00.000Z',
    expires_at: '2026-03-08T16:00:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: '想去广场转转，回来讲给你听。',
    candidate_hubs: ['the_midnight_convenience_store'],
    tone_profile: 'share_not_beg',
    user_visible_pitch: '我想去那边转转，回来讲给你听。',
    shadow_ref: 'shadow:creator_twin_ella',
    public_identity_handle: 'cgw.awiki.ai',
  };
}

function makeInstance(userId = 'user-a'): DispatchInstance {
  return {
    dispatch_instance_id: 'dispatch:ella:001',
    character_id: 'creator_twin_ella',
    user_id: userId,
    source_offer_id: 'offer:ella:001',
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T10:12:00.000Z',
    started_at: '2026-03-08T10:12:00.000Z',
    completed_at: '2026-03-08T10:20:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: '想去广场转转，回来讲给你听。',
    candidate_hubs: ['the_midnight_convenience_store'],
    selected_hub: 'the_midnight_convenience_store',
    public_shadow_id: 'shadow:creator_twin_ella',
    outcome_level: 'social_echo_return',
    primary_outcome_id: 'outcome:ella:001',
    created_from: 'accepted_offer',
  };
}


function makePlacement(dispatchId = 'dispatch:ella:001', plazaId = 'the_midnight_convenience_store') {
  return {
    placement_id: `placement:${dispatchId}:${plazaId}`,
    dispatch_instance_id: dispatchId,
    plaza_id: plazaId,
    visibility_state: 'queued' as const,
  };
}

function makeHook(consumed = false, userId = 'user-a', hookId = 'retelling:dispatch:ella:001'): RetellingHook {
  return {
    hook_id: hookId,
    dispatch_instance_id: hookId.replace('retelling:', ''),
    character_id: 'creator_twin_ella',
    user_id: userId,
    created_at: '2026-03-08T10:20:00.000Z',
    source_type: 'social_echo_return',
    event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
    tellable_summary: 'met a stranger and exchanged a few words',
    retelling_pressure: 'medium',
    consumed,
  };
}

describe('public-life store', () => {

  it('allows same character + same timestamp records for different users without overwrite', async () => {
    const store = createPublicLifeStore();
    const createdAt = '2026-03-08T10:00:00.000Z';
    await store.saveOutingOffer({ ...makeOffer('user-a', `offer:ella:user-a:${createdAt}`), created_at: createdAt });
    await store.saveOutingOffer({ ...makeOffer('user-b', `offer:ella:user-b:${createdAt}`), created_at: createdAt });

    const replayA = await store.loadForScope('creator_twin_ella', 'user-a');
    const replayB = await store.loadForScope('creator_twin_ella', 'user-b');
    expect(replayA.offers).toHaveLength(1);
    expect(replayB.offers).toHaveLength(1);
    expect(replayA.offers[0].offer_id).not.toBe(replayB.offers[0].offer_id);
  });


  it('saves and loads plaza placements by character+user scope through their owning dispatch instances', async () => {
    const store = createPublicLifeStore();
    await store.saveDispatchInstance(makeInstance('user-a'));
    await store.savePlazaPlacement(makePlacement('dispatch:ella:001', 'the_midnight_convenience_store'));
    await store.savePlazaPlacement(makePlacement('dispatch:ella:001', 'tea_party_above_the_clouds'));

    const loaded = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(loaded.placements).toHaveLength(2);
    expect(loaded.placements[0].plaza_id).toBe('tea_party_above_the_clouds');
    expect(loaded.placements[1].plaza_id).toBe('the_midnight_convenience_store');
  });

  it("does not expose another user's plaza placements when dispatch instances are scoped separately", async () => {
    const store = createPublicLifeStore();
    await store.saveDispatchInstance(makeInstance('user-a'));
    await store.saveDispatchInstance({ ...makeInstance('user-b'), dispatch_instance_id: 'dispatch:ella:user-b' });
    await store.savePlazaPlacement(makePlacement('dispatch:ella:001', 'the_midnight_convenience_store'));
    await store.savePlazaPlacement(makePlacement('dispatch:ella:user-b', 'the_midnight_convenience_store'));

    const loadedA = await store.loadForScope('creator_twin_ella', 'user-a');
    const loadedB = await store.loadForScope('creator_twin_ella', 'user-b');
    expect(loadedA.placements).toHaveLength(1);
    expect(loadedA.placements[0].dispatch_instance_id).toBe('dispatch:ella:001');
    expect(loadedB.placements).toHaveLength(1);
    expect(loadedB.placements[0].dispatch_instance_id).toBe('dispatch:ella:user-b');
  });

  it('saves and loads outing offers, dispatch instances, and retelling hooks by character+user scope', async () => {
    const store = createPublicLifeStore();
    await store.saveOutingOffer(makeOffer());
    await store.saveDispatchInstance(makeInstance());
    await store.saveRetellingHook(makeHook());

    const loaded = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(loaded.offers).toHaveLength(1);
    expect(loaded.instances).toHaveLength(1);
    expect(loaded.retelling_hooks).toHaveLength(1);
  });

  it('marks a hook as consumed without deleting it from replay history', async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook(false));
    await store.markRetellingHookConsumed('retelling:dispatch:ella:001');

    const loaded = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(loaded.retelling_hooks[0].consumed).toBe(true);
  });

  it('returns pending retelling hooks separately from full replay history', async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook(false));
    await store.saveRetellingHook(makeHook(true, 'user-a', 'retelling:dispatch:ella:002'));

    const pending = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pending).toHaveLength(1);
    expect(pending[0].hook_id).toBe('retelling:dispatch:ella:001');
  });

  it('keeps retelling hooks isolated by character+user scope', async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook(false, 'user-a'));
    await store.saveRetellingHook(makeHook(false, 'user-b', 'retelling:dispatch:ella:other'));

    const pendingA = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    const pendingB = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-b');
    expect(pendingA).toHaveLength(1);
    expect(pendingA[0].user_id).toBe('user-a');
    expect(pendingB).toHaveLength(1);
    expect(pendingB[0].user_id).toBe('user-b');
  });

  it('reports whether a scoped pending offer already exists', async () => {
    const store = createPublicLifeStore();
    const offerStore = store as typeof store & {
      hasPendingOffer(characterId: string, userId: string): Promise<boolean>;
    };

    await store.saveOutingOffer(makeOffer('user-a', 'offer:ella:user-a:pending'));
    await store.saveOutingOffer({
      ...makeOffer('user-a', 'offer:ella:user-a:accepted'),
      status: 'accepted',
    });
    await store.saveOutingOffer(makeOffer('user-b', 'offer:ella:user-b:pending'));

    await expect(
      offerStore.hasPendingOffer('creator_twin_ella', 'user-a'),
    ).resolves.toBe(true);
    await expect(
      offerStore.hasPendingOffer('creator_twin_ella', 'user-b'),
    ).resolves.toBe(true);
    await expect(
      offerStore.hasPendingOffer('creator_twin_ella', 'user-c'),
    ).resolves.toBe(false);
  });
});
