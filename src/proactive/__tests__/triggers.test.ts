import { describe, expect, it } from 'vitest';
import { evaluateTriggers } from '../triggers.js';
import type { EmotionSnapshot } from '../../types/index.js';

function makeEmotion(overrides?: Partial<EmotionSnapshot['current']>): EmotionSnapshot {
  const now = new Date().toISOString();
  return {
    current: {
      joy: 0.5,
      sadness: 0.2,
      anger: 0.1,
      anxiety: 0.2,
      longing: 0.4,
      trust: 0.6,
      ...overrides,
    },
    baseline: {
      joy: 0.5,
      sadness: 0.2,
      anger: 0.1,
      anxiety: 0.2,
      longing: 0.3,
      trust: 0.5,
    },
    suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
    last_interaction: now,
    session_start: now,
  };
}

describe('evaluateTriggers', () => {
  it('fires emotion sooner after a short gap when thresholds are configured for QA', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.66, trust: 0.7 }),
      hoursSinceLastInteraction: 0.004,
      localHour: 14,
      dueCommitments: [],
      thresholds: {
        emotionMinLonging: 0.65,
        emotionMinGapHours: 0.003,
        emotionMessageMinLonging: 0.7,
      },
    });

    expect(result.winner.type).toBe('emotion');
    expect(result.winner.fired).toBe(true);
    expect(result.winner.reason).toContain('gap=0.0h');
  });

  it('uses the default production thresholds when no override is provided', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.66, trust: 0.7 }),
      hoursSinceLastInteraction: 0.004,
      localHour: 14,
      dueCommitments: [],
    });

    expect(result.winner.type).toBe('none');
    expect(result.winner.fired).toBe(false);
  });

  it('starts surfacing idle as a real trigger before a full workday passes', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.2, trust: 0.5 }),
      hoursSinceLastInteraction: 2,
      localHour: 14,
      dueCommitments: [],
    });

    expect(result.winner.type).toBe('idle');
    expect(result.winner.fired).toBe(true);
    expect(result.winner.suggestedAction).toBe('wait');
  });

  it('prefers commitment_due over emotional triggers when both fire', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.9, trust: 0.8 }),
      hoursSinceLastInteraction: 8,
      localHour: 14,
      dueCommitments: [
        { id: 7, content: '提醒用户吃药', due_at: '2026-03-03T09:00:00.000Z' },
      ],
    });
    expect(result.winner.type).toBe('commitment_due');
    expect(result.winner.fired).toBe(true);
  });

  it('fires commitment_due when due commitments exist', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion(),
      hoursSinceLastInteraction: 3,
      localHour: 14,
      dueCommitments: [
        { id: 1, content: '提醒用户明天面试', due_at: '2026-03-03T09:00:00.000Z' },
      ],
    });
    expect(result.winner.type).toBe('commitment_due');
    expect(result.winner.fired).toBe(true);
    expect(result.winner.reason).toContain('commitment due');
    expect(result.winner.metadata?.commitment_id).toBe(1);
  });

  it('applies cooldown and blocks repeat emotional trigger', () => {
    const nowIso = '2026-03-04T10:00:00.000Z';
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.9 }),
      hoursSinceLastInteraction: 1,
      localHour: 14,
      dueCommitments: [],
      nowIso,
      lastTriggerAtByType: {
        emotion: '2026-03-04T08:30:00.000Z',
      },
    });
    expect(result.winner.type).toBe('none');
    const emotion = result.candidates.find((c) => c.type === 'emotion');
    expect(emotion?.fired).toBe(false);
    expect(emotion?.reason).toContain('cooldown active');
  });

  it('allows emotional trigger after cooldown window expires', () => {
    const nowIso = '2026-03-04T10:00:00.000Z';
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.9 }),
      hoursSinceLastInteraction: 3,
      localHour: 14,
      dueCommitments: [],
      nowIso,
      lastTriggerAtByType: {
        emotion: '2026-03-04T04:00:00.000Z',
      },
    });
    expect(result.winner.type).toBe('emotion');
    expect(result.winner.fired).toBe(true);
  });

  it('falls back to none when no candidate fires', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.2, trust: 0.2 }),
      hoursSinceLastInteraction: 0.2,
      localHour: 13,
      dueCommitments: [],
    });
    expect(result.winner.type).toBe('none');
    expect(result.winner.fired).toBe(false);
  });

  it('suppresses non-urgent emotional trigger during quiet hours', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.82, trust: 0.6 }),
      hoursSinceLastInteraction: 3,
      localHour: 2,
      dueCommitments: [],
      quietHours: {
        startHour: 23,
        endHour: 7,
        urgentConfidence: 0.92,
      },
    });
    expect(result.winner.type).toBe('none');
    const emotion = result.candidates.find((c) => c.type === 'emotion');
    expect(emotion?.fired).toBe(false);
    expect(emotion?.metadata?.suppression_reason).toBe('quiet_hours');
  });

  it('allows urgent emotional trigger during quiet hours', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 1, trust: 0.6 }),
      hoursSinceLastInteraction: 12,
      localHour: 2,
      dueCommitments: [],
      quietHours: {
        startHour: 23,
        endHour: 7,
        urgentConfidence: 0.92,
      },
    });
    expect(result.winner.type).toBe('emotion');
    expect(result.winner.fired).toBe(true);
    expect(result.winner.metadata?.quiet_hours_override).toBe(true);
  });

  it('respects cooldown override from input config', () => {
    const nowIso = '2026-03-04T10:00:00.000Z';
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.9 }),
      hoursSinceLastInteraction: 3,
      localHour: 14,
      dueCommitments: [],
      nowIso,
      cooldownHoursByType: {
        emotion: 1,
      },
      lastTriggerAtByType: {
        emotion: '2026-03-04T08:30:00.000Z',
      },
    });
    expect(result.winner.type).toBe('emotion');
    expect(result.winner.fired).toBe(true);
  });

  it('attaches trigger rank metadata by priority ordering', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.95, trust: 0.9 }),
      hoursSinceLastInteraction: 8,
      localHour: 14,
      dueCommitments: [
        { id: 3, content: '提醒用户喝水', due_at: '2026-03-03T09:00:00.000Z' },
      ],
    });
    const commitment = result.candidates.find((c) => c.type === 'commitment_due');
    const emotion = result.candidates.find((c) => c.type === 'emotion');
    expect(commitment?.metadata?.trigger_rank).toBe(1);
    expect(emotion?.metadata?.trigger_rank).toBeGreaterThan(1);
  });

  it('suppresses configured trigger types by goal policy', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.9, trust: 0.7 }),
      hoursSinceLastInteraction: 10,
      localHour: 14,
      dueCommitments: [
        { id: 9, content: '提醒用户支付账单', due_at: '2026-03-03T09:00:00.000Z' },
      ],
      suppressedTypes: ['commitment_due'],
    });

    expect(result.winner.type).toBe('emotion');
    const commitment = result.candidates.find((c) => c.type === 'commitment_due');
    expect(commitment?.fired).toBe(false);
    expect(commitment?.metadata?.suppression_reason).toBe('goal_policy');
  });

  it('applies priority bias to change winner ordering', () => {
    const result = evaluateTriggers({
      emotion: makeEmotion({ longing: 0.92, trust: 0.7 }),
      hoursSinceLastInteraction: 9,
      localHour: 14,
      dueCommitments: [
        { id: 5, content: '提醒用户准备明天会议', due_at: '2026-03-03T09:00:00.000Z' },
      ],
      priorityBiasByType: {
        emotion: 2,
      },
    });

    expect(result.winner.type).toBe('emotion');
    expect(result.winner.metadata?.effective_priority).toBeGreaterThan(4);
  });
});
