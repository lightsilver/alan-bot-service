import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { createSqlitePublicLifeStore } from '../sqlite-store.js';
import type { DispatchInstance, OutingOffer } from '../types.js';
import type { RetellingHook } from '../retelling-hook.js';

let workspacePath = '';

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

function makeInstance(userId = 'user-a', dispatchId = 'dispatch:ella:001'): DispatchInstance {
  return {
    dispatch_instance_id: dispatchId,
    character_id: 'creator_twin_ella',
    user_id: userId,
    source_offer_id: dispatchId.replace('dispatch', 'offer'),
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
    primary_outcome_id: `outcome:${dispatchId}`,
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

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('sqlite public-life store', () => {
  it('saves and loads all public-life objects for one scope', async () => {
    workspacePath = createTempWorkspace('alan-public-life-sqlite-');
    const store = createSqlitePublicLifeStore({ workspacePath });

    await store.saveOutingOffer(makeOffer());
    await store.saveDispatchInstance(makeInstance());
    await store.savePlazaPlacement(makePlacement());
    await store.saveRetellingHook(makeHook());

    const loaded = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(loaded.offers).toHaveLength(1);
    expect(loaded.instances).toHaveLength(1);
    expect(loaded.placements).toHaveLength(1);
    expect(loaded.retelling_hooks).toHaveLength(1);
  });

  it('isolates character+user scope across offers, placements, and hooks', async () => {
    workspacePath = createTempWorkspace('alan-public-life-sqlite-');
    const store = createSqlitePublicLifeStore({ workspacePath });

    await store.saveOutingOffer(makeOffer('user-a', 'offer:ella:user-a'));
    await store.saveOutingOffer(makeOffer('user-b', 'offer:ella:user-b'));
    await store.saveDispatchInstance(makeInstance('user-a', 'dispatch:ella:user-a'));
    await store.saveDispatchInstance(makeInstance('user-b', 'dispatch:ella:user-b'));
    await store.savePlazaPlacement(makePlacement('dispatch:ella:user-a', 'the_midnight_convenience_store'));
    await store.savePlazaPlacement(makePlacement('dispatch:ella:user-b', 'tea_party_above_the_clouds'));
    await store.saveRetellingHook(makeHook(false, 'user-a', 'retelling:dispatch:ella:user-a'));
    await store.saveRetellingHook(makeHook(false, 'user-b', 'retelling:dispatch:ella:user-b'));

    const loadedA = await store.loadForScope('creator_twin_ella', 'user-a');
    const loadedB = await store.loadForScope('creator_twin_ella', 'user-b');

    expect(loadedA.offers).toHaveLength(1);
    expect(loadedA.instances).toHaveLength(1);
    expect(loadedA.placements).toHaveLength(1);
    expect(loadedA.retelling_hooks).toHaveLength(1);
    expect(loadedA.placements[0]?.dispatch_instance_id).toBe('dispatch:ella:user-a');
    expect(loadedA.retelling_hooks[0]?.user_id).toBe('user-a');

    expect(loadedB.offers).toHaveLength(1);
    expect(loadedB.instances).toHaveLength(1);
    expect(loadedB.placements).toHaveLength(1);
    expect(loadedB.retelling_hooks).toHaveLength(1);
    expect(loadedB.placements[0]?.dispatch_instance_id).toBe('dispatch:ella:user-b');
    expect(loadedB.retelling_hooks[0]?.user_id).toBe('user-b');
  });

  it('returns pending retelling hooks oldest-first and preserves replay history after consume', async () => {
    workspacePath = createTempWorkspace('alan-public-life-sqlite-');
    const store = createSqlitePublicLifeStore({ workspacePath });

    await store.saveRetellingHook({
      ...makeHook(false, 'user-a', 'retelling:dispatch:ella:002'),
      created_at: '2026-03-08T10:30:00.000Z',
    });
    await store.saveRetellingHook({
      ...makeHook(false, 'user-a', 'retelling:dispatch:ella:001'),
      created_at: '2026-03-08T10:20:00.000Z',
    });

    const pendingBefore = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pendingBefore.map((item) => item.hook_id)).toEqual([
      'retelling:dispatch:ella:001',
      'retelling:dispatch:ella:002',
    ]);

    await store.markRetellingHookConsumed('retelling:dispatch:ella:001');

    const replay = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(replay.retelling_hooks).toHaveLength(2);
    expect(replay.retelling_hooks.find((item) => item.hook_id === 'retelling:dispatch:ella:001')?.consumed).toBe(true);

    const pendingAfter = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pendingAfter.map((item) => item.hook_id)).toEqual([
      'retelling:dispatch:ella:002',
    ]);
  });

  it('reports whether a scoped pending offer already exists', async () => {
    workspacePath = createTempWorkspace('alan-public-life-sqlite-');
    const store = createSqlitePublicLifeStore({ workspacePath });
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
