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

type ActiveTriggerType = Exclude<TriggerType, 'none'>;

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
  nowIso?: string;
  lastTriggerAtByType?: Partial<Record<ActiveTriggerType, string>>;
  cooldownHoursByType?: Partial<Record<ActiveTriggerType, number>>;
}

const DEFAULT_COOLDOWN_HOURS: Record<ActiveTriggerType, number> = {
  emotion: 4,
  idle: 8,
  night_checkin: 12,
  commitment_due: 2,
};

const TRIGGER_PRIORITY: Record<TriggerType, number> = {
  commitment_due: 4,
  emotion: 3,
  idle: 2,
  night_checkin: 1,
  none: 0,
};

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

function applyCooldown(
  candidate: TriggerCandidate,
  input: TriggerInput,
): TriggerCandidate {
  if (!candidate.fired || candidate.type === 'none') return candidate;
  if (candidate.suggestedAction !== 'message') return candidate;

  const lastTriggerAt = input.lastTriggerAtByType?.[candidate.type];
  if (!lastTriggerAt) return candidate;

  const nowIso = input.nowIso ?? new Date().toISOString();
  const nowMs = new Date(nowIso).getTime();
  const lastMs = new Date(lastTriggerAt).getTime();
  if (!Number.isFinite(nowMs) || !Number.isFinite(lastMs) || lastMs > nowMs) {
    return candidate;
  }

  const cooldownHours =
    input.cooldownHoursByType?.[candidate.type]
    ?? DEFAULT_COOLDOWN_HOURS[candidate.type];

  if (!(cooldownHours > 0)) return candidate;

  const elapsedHours = (nowMs - lastMs) / 3_600_000;
  if (elapsedHours >= cooldownHours) return candidate;

  const remainingHours = Number((cooldownHours - elapsedHours).toFixed(3));
  return {
    ...candidate,
    fired: false,
    suggestedAction: 'wait',
    confidence: Math.min(candidate.confidence, 0.2),
    reason: `${candidate.reason}; cooldown active (${remainingHours}h left)`,
    metadata: {
      ...(candidate.metadata ?? {}),
      cooled_down: true,
      cooldown_hours: cooldownHours,
      remaining_hours: remainingHours,
      last_trigger_at: lastTriggerAt,
    },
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

  const cooledCandidates = candidates.map((candidate) =>
    applyCooldown(candidate, input),
  );

  const fired = cooledCandidates
    .filter((c) => c.fired)
    .sort((a, b) => {
      const priorityDiff = TRIGGER_PRIORITY[b.type] - TRIGGER_PRIORITY[a.type];
      if (priorityDiff !== 0) return priorityDiff;
      return b.confidence - a.confidence;
    });

  return {
    winner: fired[0] ?? noneCandidate(),
    candidates: cooledCandidates,
  };
}
