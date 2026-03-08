import { describe, expect, it } from 'vitest';
import { buildPlazaReadModel } from '../plaza-read-model.js';
import type { DispatchInstance, PlazaPlacement } from '../types.js';

function makeInstance(id: string, userId: string, selectedHub: string): DispatchInstance {
  return {
    dispatch_instance_id: id,
    character_id: 'creator_twin_ella',
    user_id: userId,
    source_offer_id: `offer:${id}`,
    dispatch_type: 'public_dispatch',
    status: 'completed',
    created_at: '2026-03-08T10:12:00.000Z',
    started_at: '2026-03-08T10:12:00.000Z',
    completed_at: '2026-03-08T10:20:00.000Z',
    dispatch_intent: 'gentle_public_presence',
    intent_summary: `summary:${id}`,
    candidate_hubs: [selectedHub],
    selected_hub: selectedHub,
    public_shadow_id: 'shadow:creator_twin_ella',
    outcome_level: 'social_echo_return',
    primary_outcome_id: `outcome:${id}`,
    created_from: 'accepted_offer',
  };
}

function makePlacement(id: string, plazaId: string): PlazaPlacement {
  return {
    placement_id: `placement:${id}`,
    dispatch_instance_id: id,
    plaza_id: plazaId,
    visibility_state: 'queued',
  };
}

describe('buildPlazaReadModel', () => {
  it('groups placements by plaza_id into a stable read model', () => {
    const result = buildPlazaReadModel({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      instances: [
        makeInstance('dispatch:1', 'user-a', 'the_midnight_convenience_store'),
        makeInstance('dispatch:2', 'user-a', 'tea_party_above_the_clouds'),
      ],
      placements: [
        makePlacement('dispatch:1', 'the_midnight_convenience_store'),
        makePlacement('dispatch:2', 'tea_party_above_the_clouds'),
      ],
    });

    expect(result.plazas).toHaveLength(2);
    expect(result.plazas[0].plaza_id).toBe('tea_party_above_the_clouds');
    expect(result.plazas[1].plaza_id).toBe('the_midnight_convenience_store');
  });

  it('includes only minimal public-facing projection fields and excludes private reply semantics', () => {
    const result = buildPlazaReadModel({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      instances: [makeInstance('dispatch:1', 'user-a', 'the_midnight_convenience_store')],
      placements: [makePlacement('dispatch:1', 'the_midnight_convenience_store')],
    });

    const item = result.plazas[0].items[0] as unknown as Record<string, unknown>;
    expect(item.dispatch_instance_id).toBe('dispatch:1');
    expect(item.public_shadow_id).toBe('shadow:creator_twin_ella');
    expect(item.intent_summary).toBe('summary:dispatch:1');
    expect(item).not.toHaveProperty('await_contract');
    expect(item).not.toHaveProperty('reply');
  });

  it('filters out placements belonging to other users in the same character scope', () => {
    const result = buildPlazaReadModel({
      character_id: 'creator_twin_ella',
      user_id: 'user-a',
      instances: [
        makeInstance('dispatch:1', 'user-a', 'the_midnight_convenience_store'),
        makeInstance('dispatch:2', 'user-b', 'the_midnight_convenience_store'),
      ],
      placements: [
        makePlacement('dispatch:1', 'the_midnight_convenience_store'),
        makePlacement('dispatch:2', 'the_midnight_convenience_store'),
      ],
    });

    expect(result.plazas).toHaveLength(1);
    expect(result.plazas[0].items).toHaveLength(1);
    expect(result.plazas[0].items[0].dispatch_instance_id).toBe('dispatch:1');
  });
});
