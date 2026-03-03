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
});
