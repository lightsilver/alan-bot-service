import type { RuntimeState } from '../state/types.js';
import { runTimeSync } from '../time-sync/index.js';

export function advanceSyntheticTime(
  state: RuntimeState,
  checkpoints: string[],
): Array<{
  now: string;
  state: RuntimeState;
  debug: ReturnType<typeof runTimeSync>['debug'];
}> {
  const results: Array<{
    now: string;
    state: RuntimeState;
    debug: ReturnType<typeof runTimeSync>['debug'];
  }> = [];
  let current = structuredClone(state);

  for (const now of checkpoints) {
    const next = runTimeSync(current, { now });
    current = next.next_state;
    results.push({
      now,
      state: current,
      debug: next.debug,
    });
  }

  return results;
}
