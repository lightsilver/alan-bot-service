import { describe, expect, it } from 'vitest';
import { runDispatchInstance } from '../dispatch-runner.js';
import type { DispatchInstance } from '../types.js';

function makePrivateOuting(): DispatchInstance {
  return {
    dispatch_instance_id: 'dispatch:ella:001',
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
    source_offer_id: 'offer:ella:001',
    dispatch_type: 'private_outing',
    status: 'draft',
    created_at: '2026-03-08T10:12:00.000Z',
    started_at: null,
    completed_at: null,
    dispatch_intent: 'ambient_observation',
    intent_summary: '想去附近逛逛。',
    candidate_hubs: [],
    selected_hub: null,
    public_shadow_id: null,
    outcome_level: null,
    primary_outcome_id: null,
    created_from: 'accepted_offer',
  };
}

function makePublicDispatch(): DispatchInstance {
  return {
    dispatch_instance_id: 'dispatch:ella:002',
    character_id: 'creator_twin_ella',
    user_id: 'user-a',
    source_offer_id: 'offer:ella:002',
    dispatch_type: 'public_dispatch',
    status: 'draft',
    created_at: '2026-03-08T10:12:00.000Z',
    started_at: null,
    completed_at: null,
    dispatch_intent: 'gentle_public_presence',
    intent_summary: '想去广场转转，回来讲给你听。',
    candidate_hubs: ['the_midnight_convenience_store', 'tea_party_above_the_clouds'],
    selected_hub: null,
    public_shadow_id: 'shadow:creator_twin_ella',
    outcome_level: null,
    primary_outcome_id: null,
    created_from: 'accepted_offer',
  };
}

describe('runDispatchInstance', () => {
  it('settles a private outing into a completed result without creating plaza placements', () => {
    const result = runDispatchInstance({
      instance: makePrivateOuting(),
      settled_at: '2026-03-08T10:20:00.000Z',
    });

    expect(result.instance.status).toBe('completed');
    expect(result.instance.completed_at).toBe('2026-03-08T10:20:00.000Z');
    expect(result.placements).toEqual([]);
    expect(result.primary_outcome).not.toBeNull();
    expect(result.retelling_hook).not.toBeNull();
    expect(result.instance.outcome_level).toBeDefined();
  });

  it('settles a public dispatch into bounded plaza placements with at most one primary outcome', () => {
    const result = runDispatchInstance({
      instance: makePublicDispatch(),
      settled_at: '2026-03-08T10:20:00.000Z',
      placement_cap: 2,
    });

    expect(result.instance.status).toBe('completed');
    expect(result.placements.length).toBeGreaterThanOrEqual(1);
    expect(result.placements.length).toBeLessThanOrEqual(2);
    expect(result.instance.selected_hub).toBeTruthy();
    expect(result.primary_outcome).not.toBeNull();
    expect(result.retelling_hook).not.toBeNull();
    expect(result.instance.primary_outcome_id).toBe(result.primary_outcome?.outcome_id ?? null);
  });

  it('refuses to fabricate a result for a non-draft instance', () => {
    const instance = { ...makePublicDispatch(), status: 'completed' as const };

    expect(() => runDispatchInstance({
      instance,
      settled_at: '2026-03-08T10:20:00.000Z',
    })).toThrow(/draft/);
  });
});
