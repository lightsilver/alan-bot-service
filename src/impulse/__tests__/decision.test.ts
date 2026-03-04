import { describe, it, expect } from 'vitest';
import { decideBehavior } from '../decision.js';
import type { ImpulseResult, SuppressionFatigue } from '../../types/index.js';

function makeImpulse(value: number, threshold = 0.6): ImpulseResult {
  return {
    value,
    fire_threshold: threshold,
    fired: value >= threshold,
    components: {
      base_impulse: value,
      emotion_urgency: 0,
      suppression_pressure: 0,
      memory_pressure: 0,
      time_pressure: 0,
      event_importance: 0,
      user_message_increment: 0,
    },
  };
}

function makeSuppression(consecutive = 0): SuppressionFatigue {
  return { count: 0, consecutive_hesitate: consecutive, accumulated: 0, last_suppress: null };
}

describe('decideBehavior', () => {
  describe('heartbeat/cron triggers (binary)', () => {
    it('replies when impulse >= threshold', () => {
      expect(decideBehavior(makeImpulse(0.7), 'heartbeat', makeSuppression())).toBe('reply');
      expect(decideBehavior(makeImpulse(0.6), 'cron', makeSuppression())).toBe('reply');
    });

    it('suppresses when impulse < threshold', () => {
      expect(decideBehavior(makeImpulse(0.5), 'heartbeat', makeSuppression())).toBe('suppress');
      expect(decideBehavior(makeImpulse(0.3), 'cron', makeSuppression())).toBe('suppress');
    });

    it('suppresses for other non-interactive triggers', () => {
      expect(decideBehavior(makeImpulse(0.3), 'social_notification', makeSuppression())).toBe('suppress');
      expect(decideBehavior(makeImpulse(0.3), 'fact_sync', makeSuppression())).toBe('suppress');
      expect(decideBehavior(makeImpulse(0.3), 'system_event', makeSuppression())).toBe('suppress');
    });
  });

  describe('user_message trigger (3-stage)', () => {
    it('replies when impulse >= threshold', () => {
      expect(decideBehavior(makeImpulse(0.7), 'user_message', makeSuppression())).toBe('reply');
    });

    it('hesitates in middle band', () => {
      expect(decideBehavior(makeImpulse(0.5), 'user_message', makeSuppression())).toBe('hesitate');
    });

    it('suppresses when impulse is below lower threshold', () => {
      expect(decideBehavior(makeImpulse(0.2), 'user_message', makeSuppression())).toBe('suppress');
      expect(decideBehavior(makeImpulse(0.39), 'user_message', makeSuppression())).toBe('suppress');
    });

    it('does not keep hesitating forever', () => {
      expect(decideBehavior(makeImpulse(0.5), 'user_message', makeSuppression(2))).toBe('reply');
      expect(decideBehavior(makeImpulse(0.42), 'user_message', makeSuppression(3))).toBe('suppress');
    });
  });

  describe('direct_message trigger (3-stage with reply bias)', () => {
    it('replies with a small positive bias', () => {
      expect(decideBehavior(makeImpulse(0.56), 'direct_message', makeSuppression())).toBe('reply');
    });

    it('still hesitates/suppresses on lower impulse', () => {
      expect(decideBehavior(makeImpulse(0.38), 'direct_message', makeSuppression())).toBe('hesitate');
      expect(decideBehavior(makeImpulse(0.2), 'direct_message', makeSuppression())).toBe('suppress');
    });

    it('obeys consecutive hesitate cap', () => {
      expect(decideBehavior(makeImpulse(0.45), 'direct_message', makeSuppression(2))).toBe('reply');
    });
  });
});
