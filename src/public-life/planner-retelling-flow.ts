import { planReplyBehavior } from '../behavior/planner/index.js';
import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type { RetellingHook } from './retelling-hook.js';
import { recordRetellingConsumption } from './retelling-consumption.js';
import type { PublicLifeStore } from './store.js';

export async function planWithPendingRetellingHook(input: {
  store: PublicLifeStore;
  state: RuntimeState;
  interpretation: EventInterpretationOutput;
  trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
}): Promise<{
  plan: ReturnType<typeof planReplyBehavior>;
  consumed_hook: RetellingHook | null;
}> {
  const pendingHooks = await input.store.loadPendingRetellingHooks(
    input.state.identity.character_id,
    input.state.identity.user_id,
  );
  const hook = pendingHooks[0] ?? null;
  const plan = planReplyBehavior({
    state: input.state,
    trigger: input.trigger,
    interpretation: input.interpretation,
    retelling_hook: hook,
  });

  await recordRetellingConsumption({
    store: input.store,
    hook,
    planner_result: { retelling_hook_consumed: plan.retelling_hook_consumed },
  });

  return {
    plan,
    consumed_hook: plan.retelling_hook_consumed ? hook : null,
  };
}
