import { describe, expect, it } from 'vitest';
import { createPublicLifeStore } from '../store.js';
import { recordRetellingConsumption } from '../retelling-consumption.js';
import type { RetellingHook } from '../retelling-hook.js';

function makeHook(consumed = false, userId = 'user-a'): RetellingHook {
  return {
    hook_id: 'retelling:dispatch:ella:001',
    dispatch_instance_id: 'dispatch:ella:001',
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

describe('recordRetellingConsumption', () => {
  it('marks a pending hook consumed only when planner bookkeeping says it was consumed', async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook(false));

    await recordRetellingConsumption({
      store,
      hook: makeHook(false),
      planner_result: { retelling_hook_consumed: true },
    });

    const pending = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pending).toHaveLength(0);
    const loaded = await store.loadForScope('creator_twin_ella', 'user-a');
    expect(loaded.retelling_hooks[0].consumed).toBe(true);
  });

  it('does nothing when planner did not consume the hook', async () => {
    const store = createPublicLifeStore();
    await store.saveRetellingHook(makeHook(false));

    await recordRetellingConsumption({
      store,
      hook: makeHook(false),
      planner_result: { retelling_hook_consumed: false },
    });

    const pending = await store.loadPendingRetellingHooks('creator_twin_ella', 'user-a');
    expect(pending).toHaveLength(1);
    expect(pending[0].consumed).toBe(false);
  });
});
