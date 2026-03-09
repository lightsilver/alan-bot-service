import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import type { RetellingHook } from '../retelling-hook.js';
import type { PublicLifeStore } from '../store.js';
import { createSqlitePublicLifeStore } from '../sqlite-store.js';
import type { DispatchInstance, OutingOffer, PlazaPlacement } from '../types.js';

type StoreScope = 'primary' | 'secondary';

export interface PublicLifeConformanceHarness {
  createStore(scope: StoreScope): PublicLifeStore;
  cleanup?: () => void | Promise<void>;
}

export function makeOffer(input?: Partial<OutingOffer>): OutingOffer {
  return {
    offer_id: 'offer:ella:001',
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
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
    ...input,
  };
}

export function makeInstance(input?: Partial<DispatchInstance>): DispatchInstance {
  return {
    dispatch_instance_id: 'dispatch:ella:001',
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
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
    ...input,
  };
}

export function makePlacement(input?: Partial<PlazaPlacement>): PlazaPlacement {
  const dispatchId = input?.dispatch_instance_id ?? 'dispatch:ella:001';
  const plazaId = input?.plaza_id ?? 'the_midnight_convenience_store';
  return {
    placement_id: `placement:${dispatchId}:${plazaId}`,
    dispatch_instance_id: dispatchId,
    plaza_id: plazaId,
    visibility_state: 'queued',
    ...input,
  };
}

export function makeHook(input?: Partial<RetellingHook>): RetellingHook {
  const dispatchId = input?.dispatch_instance_id ?? 'dispatch:ella:001';
  return {
    hook_id: `retelling:${dispatchId}`,
    dispatch_instance_id: dispatchId,
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
    created_at: '2026-03-08T10:20:00.000Z',
    source_type: 'social_echo_return',
    event_anchor_summary: 'dispatch completed in the_midnight_convenience_store',
    tellable_summary: 'met a stranger and exchanged a few words',
    retelling_pressure: 'medium',
    consumed: false,
    ...input,
  };
}

export function definePublicLifeStoreConformanceSuite(
  label: string,
  createHarness: () => PublicLifeConformanceHarness,
): void {
  describe(label, () => {
    let harness: PublicLifeConformanceHarness | null = null;

    afterEach(async () => {
      await harness?.cleanup?.();
      harness = null;
    });

    it('saves and reloads all public-life objects for one scope', async () => {
      harness = createHarness();
      const store = harness.createStore('primary');

      await store.saveOutingOffer(makeOffer());
      await store.saveDispatchInstance(makeInstance());
      await store.savePlazaPlacement(makePlacement());
      await store.saveRetellingHook(makeHook());

      const replay = await store.loadForScope('creator_twin_ella', 'user-a');
      expect(replay.offers).toEqual([makeOffer()]);
      expect(replay.instances).toEqual([makeInstance()]);
      expect(replay.placements).toEqual([makePlacement()]);
      expect(replay.retelling_hooks).toEqual([makeHook()]);
    });

    it('isolates replay state across backing scopes while preserving same scope recreation', async () => {
      harness = createHarness();
      const storeA = harness.createStore('primary');
      const storeB = harness.createStore('secondary');

      await storeA.saveOutingOffer(makeOffer({
        offer_id: 'offer:ella:primary',
        created_at: '2026-03-08T10:00:00.000Z',
      }));
      await storeA.saveDispatchInstance(makeInstance({
        dispatch_instance_id: 'dispatch:ella:primary',
        source_offer_id: 'offer:ella:primary',
      }));
      await storeA.savePlazaPlacement(makePlacement({
        dispatch_instance_id: 'dispatch:ella:primary',
        plaza_id: 'the_midnight_convenience_store',
      }));
      await storeA.saveRetellingHook(makeHook({
        hook_id: 'retelling:dispatch:ella:primary',
        dispatch_instance_id: 'dispatch:ella:primary',
      }));

      await storeB.saveOutingOffer(makeOffer({
        offer_id: 'offer:ella:secondary',
        created_at: '2026-03-08T11:00:00.000Z',
      }));

      const replayPrimary = await harness.createStore('primary').loadForScope('creator_twin_ella', 'user-a');
      const replaySecondary = await harness.createStore('secondary').loadForScope('creator_twin_ella', 'user-a');

      expect(replayPrimary.offers.map((item) => item.offer_id)).toEqual(['offer:ella:primary']);
      expect(replayPrimary.instances.map((item) => item.dispatch_instance_id)).toEqual(['dispatch:ella:primary']);
      expect(replayPrimary.placements.map((item) => item.dispatch_instance_id)).toEqual(['dispatch:ella:primary']);
      expect(replayPrimary.retelling_hooks.map((item) => item.hook_id)).toEqual(['retelling:dispatch:ella:primary']);

      expect(replaySecondary.offers.map((item) => item.offer_id)).toEqual(['offer:ella:secondary']);
      expect(replaySecondary.instances).toEqual([]);
      expect(replaySecondary.placements).toEqual([]);
      expect(replaySecondary.retelling_hooks).toEqual([]);
    });

    it('keeps pending retelling hooks oldest-first and preserves consumed hooks in replay', async () => {
      harness = createHarness();
      const store = harness.createStore('primary');

      await store.saveRetellingHook(makeHook({
        hook_id: 'retelling:dispatch:ella:002',
        dispatch_instance_id: 'dispatch:ella:002',
        created_at: '2026-03-08T10:30:00.000Z',
      }));
      await store.saveRetellingHook(makeHook({
        hook_id: 'retelling:dispatch:ella:001',
        dispatch_instance_id: 'dispatch:ella:001',
        created_at: '2026-03-08T10:20:00.000Z',
      }));

      const pendingBefore = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
      expect(pendingBefore.map((item) => item.hook_id)).toEqual([
        'retelling:dispatch:ella:001',
        'retelling:dispatch:ella:002',
      ]);

      await store.markRetellingHookConsumed('retelling:dispatch:ella:001');

      const replay = await harness.createStore('primary').loadForScope('creator_twin_ella', 'user-a');
      expect(replay.retelling_hooks).toHaveLength(2);
      expect(
        replay.retelling_hooks.find((item) => item.hook_id === 'retelling:dispatch:ella:001')?.consumed,
      ).toBe(true);

      const pendingAfter = await harness.createStore('primary').loadPendingRetellingHooks('creator_twin_ella', 'user-a');
      expect(pendingAfter.map((item) => item.hook_id)).toEqual([
        'retelling:dispatch:ella:002',
      ]);
    });

    it('sorts offers by created_at and placements by placement_id on replay', async () => {
      harness = createHarness();
      const store = harness.createStore('primary');

      await store.saveOutingOffer(makeOffer({
        offer_id: 'offer:late',
        created_at: '2026-03-08T10:30:00.000Z',
      }));
      await store.saveOutingOffer(makeOffer({
        offer_id: 'offer:early',
        created_at: '2026-03-08T10:05:00.000Z',
      }));
      await store.saveDispatchInstance(makeInstance({
        dispatch_instance_id: 'dispatch:scope',
        source_offer_id: 'offer:early',
      }));
      await store.savePlazaPlacement(makePlacement({
        placement_id: 'placement:z',
        dispatch_instance_id: 'dispatch:scope',
        plaza_id: 'tea_party_above_the_clouds',
      }));
      await store.savePlazaPlacement(makePlacement({
        placement_id: 'placement:a',
        dispatch_instance_id: 'dispatch:scope',
        plaza_id: 'the_midnight_convenience_store',
      }));

      const replay = await harness.createStore('primary').loadForScope('creator_twin_ella', 'user-a');
      expect(replay.offers.map((item) => item.offer_id)).toEqual(['offer:early', 'offer:late']);
      expect(replay.placements.map((item) => item.placement_id)).toEqual(['placement:a', 'placement:z']);
    });
  });
}

export function createSqliteConformanceHarness(): PublicLifeConformanceHarness {
  const root = createTempWorkspace('alan-public-life-conformance-root-');
  return {
    createStore(scope) {
      const workspacePath = path.join(root, scope);
      fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
      return createSqlitePublicLifeStore({ workspacePath });
    },
    cleanup() {
      removeTempWorkspace(root);
    },
  };
}
