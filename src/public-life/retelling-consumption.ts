import type { PublicLifeStore } from './store.js';
import type { RetellingHook } from './retelling-hook.js';

export async function recordRetellingConsumption(input: {
  store: PublicLifeStore;
  hook: RetellingHook | null;
  planner_result: {
    retelling_hook_consumed: boolean;
  };
}): Promise<void> {
  if (!input.hook) return;
  if (!input.planner_result.retelling_hook_consumed) return;
  await input.store.markRetellingHookConsumed(input.hook.hook_id);
}
