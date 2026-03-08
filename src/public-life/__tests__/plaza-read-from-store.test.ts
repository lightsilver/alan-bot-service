import { describe, expect, it } from 'vitest';
import { buildPlazaReadModelFromStore } from '../plaza-read-from-store.js';
import { createPublicLifeStore } from '../store.js';
import type { DispatchInstance } from '../types.js';

function makeInstance(dispatchId: string, userId: string, selectedHub: string): DispatchInstance {
  return {
    dispatch_instance_id: dispatchId,
    character_id: 'creator_twin_ella',
    user_id: userId,
    source_offer_id: `offer:${dispatchId}`,
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T10:12:00.000Z',
    started_at: '2026-03-08T10:12:00.000Z',
    completed_at: '2026-03-08T10:20:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: `summary:${dispatchId}`,
    candidate_hubs: [selectedHub],
    selected_hub: selectedHub,
    public_shadow_id: 'shadow:creator_twin_ella',
    outcome_level: 'social_echo_return',
    primary_outcome_id: `outcome:${dispatchId}`,
    created_from: 'accepted_offer',
  };
}

describe('buildPlazaReadModelFromStore', () => {
  it('builds a scoped plaza view from persisted placements and dispatch instances', async () => {
    const store = createPublicLifeStore();
    await store.saveDispatchInstance(makeInstance('dispatch:a', 'user-a', 'the_midnight_convenience_store'));
    await store.saveDispatchInstance(makeInstance('dispatch:b', 'user-a', 'tea_party_above_the_clouds'));
    await store.savePlazaPlacement({
      placement_id: 'placement:a:midnight',
      dispatch_instance_id: 'dispatch:a',
      plaza_id: 'the_midnight_convenience_store',
      visibility_state: 'queued',
    });
    await store.savePlazaPlacement({
      placement_id: 'placement:b:tea',
      dispatch_instance_id: 'dispatch:b',
      plaza_id: 'tea_party_above_the_clouds',
      visibility_state: 'queued',
    });

    const result = await buildPlazaReadModelFromStore({
      store,
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
    });

    expect(result.plazas).toHaveLength(2);
    expect(result.plazas[0].items.length).toBe(1);
  });
});
