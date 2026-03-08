import { describe, expect, it } from 'vitest';
import { deriveRetellingHook } from '../retelling-hook.js';
import type { DispatchInstance, EncounterOutcome } from '../types.js';

function makeCompletedInstance(): DispatchInstance {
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
    primary_outcome_id: 'outcome:dispatch:ella:001',
    created_from: 'accepted_offer',
  };
}

function makeOutcome(): EncounterOutcome {
  return {
    outcome_id: 'outcome:dispatch:ella:001',
    dispatch_instance_id: 'dispatch:ella:001',
    significance: 0.4,
    summary: 'met a stranger and exchanged a few words',
  };
}

describe('deriveRetellingHook', () => {
  it('creates a retelling hook for a completed dispatch result', () => {
    const hook = deriveRetellingHook({
      instance: makeCompletedInstance(),
      primary_outcome: makeOutcome(),
      created_at: '2026-03-08T10:20:00.000Z',
    });

    expect(hook).not.toBeNull();
    if (!hook) throw new Error('expected retelling hook');
    expect(hook.dispatch_instance_id).toBe('dispatch:ella:001');
    expect(hook.source_type).toBe('social_echo_return');
    expect(hook.event_anchor_summary).toContain('midnight');
    expect(hook.tellable_summary).toContain('stranger');
    expect(hook.consumed).toBe(false);
  });

  it('returns null for non-completed dispatch instances', () => {
    const hook = deriveRetellingHook({
      instance: {
        ...makeCompletedInstance(),
        status: 'draft',
        completed_at: null,
        outcome_level: null,
      },
      primary_outcome: null,
      created_at: '2026-03-08T10:20:00.000Z',
    });

    expect(hook).toBeNull();
  });

  it('can still create a low-pressure hook from ambient returns without a primary outcome', () => {
    const hook = deriveRetellingHook({
      instance: {
        ...makeCompletedInstance(),
        dispatch_type: 'private_outing',
        outcome_level: 'ambient_return',
        selected_hub: null,
      },
      primary_outcome: null,
      created_at: '2026-03-08T10:20:00.000Z',
    });

    expect(hook).not.toBeNull();
    if (!hook) throw new Error('expected retelling hook');
    expect(hook.retelling_pressure).toBe('low');
  });
});
