import type { RuntimeState } from '../state/types.js';
import type { MergedUserTurn } from './turn-assembler.js';

export function ingestMergedUserTurn(input: {
  state: RuntimeState;
  turn: MergedUserTurn;
}): {
  next_state: RuntimeState;
  debug: {
    ingestion: {
      first_arrival_at: string;
      last_arrival_at: string;
      fragment_count: number;
      trigger: MergedUserTurn['trigger'];
    };
  };
} {
  const next: RuntimeState = structuredClone(input.state);

  next.temporal_context.last_user_message_at = input.turn.last_arrival_at;
  next.temporal_context.turn_count += 1;

  return {
    next_state: next,
    debug: {
      ingestion: {
        first_arrival_at: input.turn.first_arrival_at,
        last_arrival_at: input.turn.last_arrival_at,
        fragment_count: input.turn.fragments.length,
        trigger: input.turn.trigger,
      },
    },
  };
}
