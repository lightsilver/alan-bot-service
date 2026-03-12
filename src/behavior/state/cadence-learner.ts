import type { RuntimeState } from './types.js';

const MIN_OBSERVED_GAP_HOURS = 0.25;
const MAX_OBSERVED_GAP_HOURS = 168;
const MIN_BASELINE_HOURS = 1;
const MAX_BASELINE_HOURS = 72;
const LEARNING_RATE = 0.15;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function diffHours(from: string | null, to: string): number | null {
  if (!from) return null;
  const ms = new Date(to).getTime() - new Date(from).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return ms / 3_600_000;
}

export function learnCadenceBaseline(
  state: RuntimeState,
  input: {
    actor: 'user' | 'character';
    observed_at: string;
  },
): {
  next_state: RuntimeState;
  debug: {
    learned: boolean;
    anchor_used: string | null;
    observed_gap_hours: number | null;
  };
} {
  const next = structuredClone(state);
  const actorAnchor = input.actor === 'user'
    ? state.temporal_context.last_user_message_at
    : state.temporal_context.last_character_message_at;
  const fallbackAnchor = input.actor === 'user'
    ? state.temporal_context.last_character_message_at
    : state.temporal_context.last_user_message_at;
  const anchor = actorAnchor ?? fallbackAnchor;
  const observedGapHours = diffHours(anchor, input.observed_at);

  if (observedGapHours === null) {
    return {
      next_state: next,
      debug: {
        learned: false,
        anchor_used: anchor,
        observed_gap_hours: null,
      },
    };
  }

  const clampedObservedGap = clamp(
    observedGapHours,
    MIN_OBSERVED_GAP_HOURS,
    MAX_OBSERVED_GAP_HOURS,
  );
  const learnedBaseline = clamp(
    (state.temporal_context.cadence_baseline_hours * (1 - LEARNING_RATE))
      + (clampedObservedGap * LEARNING_RATE),
    MIN_BASELINE_HOURS,
    MAX_BASELINE_HOURS,
  );

  next.temporal_context.cadence_baseline_hours = Number(learnedBaseline.toFixed(3));

  return {
    next_state: next,
    debug: {
      learned: true,
      anchor_used: anchor,
      observed_gap_hours: Number(clampedObservedGap.toFixed(3)),
    },
  };
}
