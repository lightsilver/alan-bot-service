import { describe, expect, it } from 'vitest';
import { createInMemoryPublicLifeStore } from '../../public-life/store.js';
import {
  loadLimitedPendingRetellingHook,
  recordLimitedRetellingHookConsumption,
} from '../behavior-kernel-limited-retelling-hook-flow.js';

describe('behavior-kernel limited retelling hook flow', () => {
  it('loads the first pending retelling hook for the scoped character and user', async () => {
    const store = createInMemoryPublicLifeStore();
    await store.saveRetellingHook({
      hook_id: 'hook-1',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-1',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed',
      tellable_summary: 'small return',
      retelling_pressure: 'low',
      created_at: '2026-03-11T10:00:00.000Z',
      consumed: false,
    });

    const hook = await loadLimitedPendingRetellingHook({
      store,
      character_id: 'char-a',
      user_id: 'user-a',
    });

    expect(hook?.hook_id).toBe('hook-1');
  });

  it('marks the hook consumed when the planner consumes it', async () => {
    const store = createInMemoryPublicLifeStore();
    await store.saveRetellingHook({
      hook_id: 'hook-2',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-2',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed',
      tellable_summary: 'small return',
      retelling_pressure: 'low',
      created_at: '2026-03-11T10:00:00.000Z',
      consumed: false,
    });
    const hook = await loadLimitedPendingRetellingHook({
      store,
      character_id: 'char-a',
      user_id: 'user-a',
    });

    await recordLimitedRetellingHookConsumption({
      store,
      hook,
      retelling_hook_consumed: true,
    });

    const pending = await store.loadPendingRetellingHooks('char-a', 'user-a');
    expect(pending).toHaveLength(0);
  });

  it('leaves the hook pending when the planner does not consume it', async () => {
    const store = createInMemoryPublicLifeStore();
    await store.saveRetellingHook({
      hook_id: 'hook-3',
      character_id: 'char-a',
      user_id: 'user-a',
      dispatch_instance_id: 'dispatch-3',
      source_type: 'ambient_return',
      event_anchor_summary: 'dispatch completed',
      tellable_summary: 'small return',
      retelling_pressure: 'low',
      created_at: '2026-03-11T10:00:00.000Z',
      consumed: false,
    });
    const hook = await loadLimitedPendingRetellingHook({
      store,
      character_id: 'char-a',
      user_id: 'user-a',
    });

    await recordLimitedRetellingHookConsumption({
      store,
      hook,
      retelling_hook_consumed: false,
    });

    const pending = await store.loadPendingRetellingHooks('char-a', 'user-a');
    expect(pending).toHaveLength(1);
    expect(pending[0]?.hook_id).toBe('hook-3');
  });
});
