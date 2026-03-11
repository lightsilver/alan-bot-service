import type { RetellingHook } from '../public-life/retelling-hook.js';
import { recordRetellingConsumption } from '../public-life/retelling-consumption.js';
import type { PublicLifeStore } from '../public-life/store.js';

export async function loadLimitedPendingRetellingHook(input: {
  store: PublicLifeStore;
  character_id: string;
  user_id: string;
}): Promise<RetellingHook | null> {
  const pendingRetellingHooks = await input.store.loadPendingRetellingHooks(
    input.character_id,
    input.user_id,
  );
  return pendingRetellingHooks[0] ?? null;
}

export async function recordLimitedRetellingHookConsumption(input: {
  store: PublicLifeStore;
  hook: RetellingHook | null;
  retelling_hook_consumed: boolean;
}): Promise<void> {
  await recordRetellingConsumption({
    store: input.store,
    hook: input.hook,
    planner_result: {
      retelling_hook_consumed: input.retelling_hook_consumed,
    },
  });
}
