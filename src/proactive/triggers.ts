/**
 * Proactive trigger evaluator.
 * Produces a single winner trigger used by engine heartbeat ticks.
 */

import type { EmotionSnapshot } from '../types/index.js';

export type TriggerType =
  | 'emotion'
  | 'idle'
  | 'night_checkin'
  | 'commitment_due'
  | 'none';

export interface MemoryCommitmentSignal {
  id: number;
  content: string;
  due_at: string | null;
}

export interface TriggerCandidate {
  type: TriggerType;
  fired: boolean;
  confidence: number;
  reason: string;
  suggestedAction: 'message' | 'wait';
  metadata?: Record<string, unknown>;
}

export interface TriggerEvaluation {
  winner: TriggerCandidate;
  candidates: TriggerCandidate[];
}

export interface TriggerInput {
  emotion: EmotionSnapshot;
  hoursSinceLastInteraction: number;
  localHour: number;
  dueCommitments?: MemoryCommitmentSignal[];
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
}

function noneCandidate(): TriggerCandidate {
  return {
    type: 'none',
    fired: false,
    confidence: 0,
    reason: 'No proactive trigger fired',
    suggestedAction: 'wait',
  };
}

export function evaluateTriggers(input: TriggerInput): TriggerEvaluation {
  const candidates: TriggerCandidate[] = [];
  const longing = clamp01(input.emotion.current.longing);
  const trust = clamp01(input.emotion.current.trust);
  const hours = Math.max(0, input.hoursSinceLastInteraction);
  const localHour = ((Math.trunc(input.localHour) % 24) + 24) % 24;
  const dueCommitments = input.dueCommitments ?? [];

  const emotionConfidence = clamp01((longing - 0.6) / 0.4 + (hours - 2) / 8);
  candidates.push({
    type: 'emotion',
    fired: longing >= 0.7 && hours >= 2,
    confidence: emotionConfidence,
    reason: `longing=${longing.toFixed(2)}, gap=${hours.toFixed(1)}h`,
    suggestedAction: longing >= 0.8 ? 'message' : 'wait',
  });

  const idleConfidence = clamp01((hours - 4) / 10);
  candidates.push({
    type: 'idle',
    fired: hours >= 6,
    confidence: idleConfidence,
    reason: `idle gap=${hours.toFixed(1)}h`,
    suggestedAction: hours >= 8 ? 'message' : 'wait',
  });

  const isNight = localHour >= 0 && localHour <= 5;
  const nightConfidence = clamp01((trust - 0.5) / 0.5 + (hours - 1) / 4);
  candidates.push({
    type: 'night_checkin',
    fired: isNight && trust >= 0.55 && hours >= 1,
    confidence: nightConfidence,
    reason: `night hour=${localHour}, trust=${trust.toFixed(2)}, gap=${hours.toFixed(1)}h`,
    suggestedAction: 'message',
  });

  const due = dueCommitments[0];
  const commitmentConfidence = clamp01(0.7 + (hours - 1) / 8);
  candidates.push({
    type: 'commitment_due',
    fired: Boolean(due),
    confidence: commitmentConfidence,
    reason: due
      ? `commitment due: ${due.content.slice(0, 60)}`
      : 'no due commitment',
    suggestedAction: due ? 'message' : 'wait',
    metadata: due ? { commitment_id: due.id, due_at: due.due_at } : undefined,
  });

  const fired = candidates
    .filter((c) => c.fired)
    .sort((a, b) => b.confidence - a.confidence);

  return {
    winner: fired[0] ?? noneCandidate(),
    candidates,
  };
}
