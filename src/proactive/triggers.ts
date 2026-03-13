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

export type ActiveTriggerType = Exclude<TriggerType, 'none'>;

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

export interface QuietHoursPolicy {
  enabled?: boolean;
  startHour?: number;
  endHour?: number;
  urgentConfidence?: number;
  allowTypes?: ActiveTriggerType[];
}

export interface TriggerInput {
  emotion: EmotionSnapshot;
  hoursSinceLastInteraction: number;
  localHour: number;
  dueCommitments?: MemoryCommitmentSignal[];
  nowIso?: string;
  lastTriggerAtByType?: Partial<Record<ActiveTriggerType, string>>;
  cooldownHoursByType?: Partial<Record<ActiveTriggerType, number>>;
  quietHours?: QuietHoursPolicy;
  priorityBiasByType?: Partial<Record<ActiveTriggerType, number>>;
  suppressedTypes?: ActiveTriggerType[];
  thresholds?: {
    emotionMinLonging?: number;
    emotionMinGapHours?: number;
    emotionMessageMinLonging?: number;
    idleMinGapHours?: number;
    idleMessageMinGapHours?: number;
  };
}

const DEFAULT_COOLDOWN_HOURS: Record<ActiveTriggerType, number> = {
  emotion: 4,
  idle: 8,
  night_checkin: 12,
  commitment_due: 2,
};

const DEFAULT_EMOTION_TRIGGER_MIN_LONGING = 0.65;
const DEFAULT_EMOTION_MESSAGE_MIN_LONGING = 0.7;
const DEFAULT_EMOTION_TRIGGER_MIN_GAP_HOURS = 0.5;
const DEFAULT_IDLE_TRIGGER_MIN_GAP_HOURS = 2;
const DEFAULT_IDLE_MESSAGE_MIN_GAP_HOURS = 3;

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

function parsePriorityBias(
  input: TriggerInput,
  type: TriggerType,
): number {
  if (type === 'none') return 0;
  const raw = input.priorityBiasByType?.[type];
  if (!Number.isFinite(raw)) return 0;
  return Number(raw);
}

function effectivePriority(input: TriggerInput, type: TriggerType): number {
  return TRIGGER_PRIORITY[type] + parsePriorityBias(input, type);
}

function normalizedHour(hour: number): number {
  return ((Math.trunc(hour) % 24) + 24) % 24;
}

function isInQuietHours(
  localHour: number,
  startHour: number,
  endHour: number,
): boolean {
  const hour = normalizedHour(localHour);
  const start = normalizedHour(startHour);
  const end = normalizedHour(endHour);
  if (start === end) return true;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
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
      suppression_reason: 'cooldown',
      cooldown_applied: true,
      cooled_down: true,
      cooldown_hours: cooldownHours,
      remaining_hours: remainingHours,
      last_trigger_at: lastTriggerAt,
    },
  };
}

function applyQuietHours(
  candidate: TriggerCandidate,
  input: TriggerInput,
): TriggerCandidate {
  if (!candidate.fired || candidate.type === 'none') return candidate;
  if (candidate.suggestedAction !== 'message') return candidate;

  const quietPolicy = input.quietHours ?? {};
  if (quietPolicy.enabled === false) return candidate;
  const startHour = quietPolicy.startHour ?? 23;
  const endHour = quietPolicy.endHour ?? 7;
  const urgentConfidence = quietPolicy.urgentConfidence ?? 0.92;
  const allowTypes = new Set<ActiveTriggerType>(
    quietPolicy.allowTypes ?? ['commitment_due'],
  );

  if (!isInQuietHours(input.localHour, startHour, endHour)) return candidate;
  if (allowTypes.has(candidate.type)) {
    return {
      ...candidate,
      metadata: {
        ...(candidate.metadata ?? {}),
        quiet_hours_allowed: true,
      },
    };
  }

  if (candidate.confidence >= urgentConfidence) {
    return {
      ...candidate,
      metadata: {
        ...(candidate.metadata ?? {}),
        quiet_hours_override: true,
      },
    };
  }

  return {
    ...candidate,
    fired: false,
    suggestedAction: 'wait',
    confidence: Math.min(candidate.confidence, 0.2),
    reason: `${candidate.reason}; quiet hours active`,
    metadata: {
      ...(candidate.metadata ?? {}),
      suppression_reason: 'quiet_hours',
      quiet_hours_applied: true,
      quiet_hours_start: startHour,
      quiet_hours_end: endHour,
      urgent_confidence: urgentConfidence,
    },
  };
}

function applyGoalPolicySuppression(
  candidate: TriggerCandidate,
  input: TriggerInput,
): TriggerCandidate {
  if (!candidate.fired || candidate.type === 'none') return candidate;
  if (candidate.suggestedAction !== 'message') return candidate;

  const suppressed = new Set<ActiveTriggerType>(input.suppressedTypes ?? []);
  if (!suppressed.has(candidate.type)) return candidate;

  return {
    ...candidate,
    fired: false,
    suggestedAction: 'wait',
    confidence: Math.min(candidate.confidence, 0.2),
    reason: `${candidate.reason}; suppressed by goal policy`,
    metadata: {
      ...(candidate.metadata ?? {}),
      suppression_reason: 'goal_policy',
      goal_policy_suppressed: true,
      suppressed_trigger_type: candidate.type,
    },
  };
}

export function evaluateTriggers(input: TriggerInput): TriggerEvaluation {
  const candidates: TriggerCandidate[] = [];
  const longing = clamp01(input.emotion.current.longing);
  const trust = clamp01(input.emotion.current.trust);
  const hours = Math.max(0, input.hoursSinceLastInteraction);
  const localHour = normalizedHour(input.localHour);
  const dueCommitments = input.dueCommitments ?? [];
  const emotionMinLonging = clamp01(
    input.thresholds?.emotionMinLonging ?? DEFAULT_EMOTION_TRIGGER_MIN_LONGING,
  );
  const emotionMinGapHours = Math.max(
    0,
    input.thresholds?.emotionMinGapHours ?? DEFAULT_EMOTION_TRIGGER_MIN_GAP_HOURS,
  );
  const emotionMessageMinLonging = clamp01(
    input.thresholds?.emotionMessageMinLonging ?? DEFAULT_EMOTION_MESSAGE_MIN_LONGING,
  );
  const idleMinGapHours = Math.max(
    0,
    input.thresholds?.idleMinGapHours ?? DEFAULT_IDLE_TRIGGER_MIN_GAP_HOURS,
  );
  const idleMessageMinGapHours = Math.max(
    idleMinGapHours,
    input.thresholds?.idleMessageMinGapHours ?? DEFAULT_IDLE_MESSAGE_MIN_GAP_HOURS,
  );

  const emotionConfidence = clamp01(
    ((longing - emotionMinLonging) / Math.max(0.05, 1 - emotionMinLonging)) * 0.55
    + ((hours - emotionMinGapHours) / 8) * 0.45,
  );
  candidates.push({
    type: 'emotion',
    fired: longing >= emotionMinLonging && hours >= emotionMinGapHours,
    confidence: emotionConfidence,
    reason: `longing=${longing.toFixed(2)}, gap=${hours.toFixed(1)}h`,
    suggestedAction: longing >= emotionMessageMinLonging ? 'message' : 'wait',
  });

  const idleConfidence = clamp01(
    (hours - (idleMinGapHours - 1)) / 6,
  );
  candidates.push({
    type: 'idle',
    fired: hours >= idleMinGapHours,
    confidence: idleConfidence,
    reason: `idle gap=${hours.toFixed(1)}h`,
    suggestedAction: hours >= idleMessageMinGapHours ? 'message' : 'wait',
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
  const moderatedCandidates = cooledCandidates.map((candidate) =>
    applyQuietHours(candidate, input),
  );
  const goalSuppressedCandidates = moderatedCandidates.map((candidate) =>
    applyGoalPolicySuppression(candidate, input),
  );

  const ranked = [...goalSuppressedCandidates].sort((a, b) => {
    const priorityDiff = effectivePriority(input, b.type) - effectivePriority(input, a.type);
    if (priorityDiff !== 0) return priorityDiff;
    return b.confidence - a.confidence;
  });
  const rankByType = new Map<TriggerType, number>();
  ranked.forEach((candidate, index) => {
    rankByType.set(candidate.type, index + 1);
  });
  const rankedCandidates = goalSuppressedCandidates.map((candidate) => ({
    ...candidate,
    metadata: {
      ...(candidate.metadata ?? {}),
      trigger_rank: rankByType.get(candidate.type),
      priority_bias: parsePriorityBias(input, candidate.type),
      effective_priority: effectivePriority(input, candidate.type),
    },
  }));

  const fired = rankedCandidates
    .filter((c) => c.fired)
    .sort((a, b) => {
      const priorityDiff = effectivePriority(input, b.type) - effectivePriority(input, a.type);
      if (priorityDiff !== 0) return priorityDiff;
      return b.confidence - a.confidence;
    });

  return {
    winner: fired[0] ?? noneCandidate(),
    candidates: rankedCandidates,
  };
}
