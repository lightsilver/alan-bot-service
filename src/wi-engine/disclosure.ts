/**
 * Progressive Disclosure — controls how many WI entries are revealed per turn.
 * Prevents information overload by prioritizing novel, high-scoring entries.
 */

import type { ActivatedEntry } from './activation.js';

export interface DisclosureState {
  /** entry_id → last turn number it was disclosed */
  lastDisclosed: Map<string, number>;
  /** Current turn count */
  turnCount: number;
}

export interface DisclosureConfig {
  /** Max entries to disclose per turn (default 5) */
  maxPerTurn: number;
  /** Max total WI tokens per turn (default 2000) */
  maxTokensPerTurn: number;
  /** Score multiplier for recently disclosed entries (default 0.3) */
  noveltyDecay: number;
  /** How many turns the decay applies (default 5) */
  noveltyWindow: number;
}

export const DEFAULT_DISCLOSURE_CONFIG: DisclosureConfig = {
  maxPerTurn: 5,
  maxTokensPerTurn: 2000,
  noveltyDecay: 0.3,
  noveltyWindow: 5,
};

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/**
 * Apply progressive disclosure to activated WI entries.
 *
 * 1. Freshness decay: recently disclosed entries get score penalty
 * 2. Priority sort: constant > keyword-triggered > semantic-only, then by score
 * 3. Budget trim: max entries and max tokens per turn
 * 4. Returns the subset to actually inject into the prompt
 */
export function applyDisclosure(
  activated: ActivatedEntry[],
  state: DisclosureState,
  config: DisclosureConfig = DEFAULT_DISCLOSURE_CONFIG,
): ActivatedEntry[] {
  if (activated.length === 0) return [];

  // 1. Apply freshness decay
  const scored = activated.map(entry => {
    let adjustedScore = entry.score;
    const lastTurn = state.lastDisclosed.get(entry.id);
    if (lastTurn !== undefined) {
      const turnsSince = state.turnCount - lastTurn;
      if (turnsSince <= config.noveltyWindow) {
        adjustedScore *= config.noveltyDecay;
      }
    }
    return { entry, adjustedScore };
  });

  // 2. Priority sort: constant first, then keyword-triggered, then semantic-only
  scored.sort((a, b) => {
    // Constant entries always first
    const aConst = a.entry.constant ? 0 : 1;
    const bConst = b.entry.constant ? 0 : 1;
    if (aConst !== bConst) return aConst - bConst;

    // Keyword-triggered (has keys) before semantic-only
    const aHasKeys = a.entry.keys.length > 0 ? 0 : 1;
    const bHasKeys = b.entry.keys.length > 0 ? 0 : 1;
    if (aHasKeys !== bHasKeys) return aHasKeys - bHasKeys;

    // By adjusted score descending
    return b.adjustedScore - a.adjustedScore;
  });

  // 3. Budget trim: max entries and max tokens
  const result: ActivatedEntry[] = [];
  let totalTokens = 0;

  for (const { entry } of scored) {
    if (result.length >= config.maxPerTurn) break;
    const tokens = estimateTokens(entry.content);
    if (totalTokens + tokens > config.maxTokensPerTurn && result.length > 0) break;
    result.push(entry);
    totalTokens += tokens;
  }

  return result;
}

/**
 * Update disclosure state after a turn.
 * Records which entries were disclosed this turn.
 */
export function updateDisclosureState(
  state: DisclosureState,
  disclosed: ActivatedEntry[],
): DisclosureState {
  const newLastDisclosed = new Map(state.lastDisclosed);
  for (const entry of disclosed) {
    newLastDisclosed.set(entry.id, state.turnCount);
  }
  return {
    lastDisclosed: newLastDisclosed,
    turnCount: state.turnCount + 1,
  };
}
