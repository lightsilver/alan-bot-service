import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  computeNextInterval,
  getTimeOfDayFactor,
  getRecencyFactor,
  ProactiveScheduler,
} from '../scheduler.js';
import type { ImpulseResult, EmotionSnapshot } from '../../types/index.js';

function makeImpulse(value: number): ImpulseResult {
  return {
    value,
    components: {
      base_impulse: value,
      emotion_urgency: 0,
      suppression_pressure: 0,
      time_pressure: 0,
      event_importance: 0,
      user_message_increment: 0,
    },
    fire_threshold: 0.6,
    fired: value >= 0.6,
  };
}

function makeEmotion(overrides: Partial<{
  joy: number; sadness: number; anger: number;
  anxiety: number; longing: number; trust: number;
  last_interaction: string;
}> = {}): EmotionSnapshot {
  return {
    current: {
      joy: overrides.joy ?? 0.5,
      sadness: overrides.sadness ?? 0.1,
      anger: overrides.anger ?? 0.1,
      anxiety: overrides.anxiety ?? 0.1,
      longing: overrides.longing ?? 0.1,
      trust: overrides.trust ?? 0.5,
    },
    baseline: { joy: 0.5, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.5 },
    suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
    last_interaction: overrides.last_interaction ?? new Date().toISOString(),
    session_start: new Date().toISOString(),
  };
}

describe('getTimeOfDayFactor', () => {
  it('night hours (23-7) return 10x', () => {
    expect(getTimeOfDayFactor(0)).toBe(10);
    expect(getTimeOfDayFactor(3)).toBe(10);
    expect(getTimeOfDayFactor(6)).toBe(10);
    expect(getTimeOfDayFactor(23)).toBe(10);
  });

  it('morning hours (7-9) return 0.5x', () => {
    expect(getTimeOfDayFactor(7)).toBe(0.5);
    expect(getTimeOfDayFactor(8)).toBe(0.5);
  });

  it('active hours (9-23) return 1x', () => {
    expect(getTimeOfDayFactor(9)).toBe(1);
    expect(getTimeOfDayFactor(12)).toBe(1);
    expect(getTimeOfDayFactor(22)).toBe(1);
  });
});

describe('getRecencyFactor', () => {
  it('very recent conversation (<10min) returns low factor', () => {
    expect(getRecencyFactor(0.05)).toBe(0.3);
  });

  it('10min-1h returns 1', () => {
    expect(getRecencyFactor(0.5)).toBe(1);
  });

  it('1h-4h returns 3', () => {
    expect(getRecencyFactor(2)).toBe(3);
  });

  it('4h+ returns 8', () => {
    expect(getRecencyFactor(5)).toBe(8);
  });
});

describe('computeNextInterval', () => {
  beforeEach(() => {
    // Remove ±30% jitter randomness so relational assertions stay deterministic.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('high impulse → shorter interval', () => {
    const emotion = makeEmotion({ last_interaction: new Date().toISOString() });
    // Use timezone_offset_hours to force active daytime hours
    const config = { timezone_offset_hours: 0 };

    const highImpulse = computeNextInterval(makeImpulse(0.8), emotion, 'reply', config);
    const lowImpulse = computeNextInterval(makeImpulse(0.2), emotion, 'reply', config);

    // High impulse should produce shorter interval
    // Average across jitter: highImpulse < lowImpulse
    expect(highImpulse).toBeLessThan(lowImpulse);
  });

  it('strong emotions → shorter interval', () => {
    const config = { timezone_offset_hours: 0 };
    const impulse = makeImpulse(0.5);

    const highEmotion = computeNextInterval(
      impulse,
      makeEmotion({ joy: 0.9, last_interaction: new Date().toISOString() }),
      'reply',
      config,
    );
    const lowEmotion = computeNextInterval(
      impulse,
      makeEmotion({ joy: 0.1, sadness: 0.1, anger: 0.1, anxiety: 0.1, longing: 0.1, trust: 0.1, last_interaction: new Date().toISOString() }),
      'reply',
      config,
    );

    expect(highEmotion).toBeLessThan(lowEmotion);
  });

  it('night hours → much longer interval', () => {
    const impulse = makeImpulse(0.5);
    const emotion = makeEmotion({ last_interaction: new Date().toISOString() });

    // Force night: offset that makes local hour 2am
    const now = new Date();
    const currentUTCHour = now.getUTCHours();
    const nightOffset = (2 - currentUTCHour + 24) % 24;
    const dayOffset = (12 - currentUTCHour + 24) % 24;

    const nightInterval = computeNextInterval(impulse, emotion, 'suppress', { timezone_offset_hours: nightOffset });
    const dayInterval = computeNextInterval(impulse, emotion, 'suppress', { timezone_offset_hours: dayOffset });

    expect(nightInterval).toBeGreaterThan(dayInterval);
  });

  it('long gap since conversation → longer interval', () => {
    const config = { timezone_offset_hours: 0 };
    const impulse = makeImpulse(0.5);

    const recentEmotion = makeEmotion({ last_interaction: new Date().toISOString() });
    const oldEmotion = makeEmotion({
      last_interaction: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
    });

    const recentInterval = computeNextInterval(impulse, recentEmotion, 'reply', config);
    const oldInterval = computeNextInterval(impulse, oldEmotion, 'reply', config);

    expect(oldInterval).toBeGreaterThan(recentInterval);
  });

  it('result is clamped to [1min, 8h]', () => {
    const config = { timezone_offset_hours: 0 };
    const result = computeNextInterval(makeImpulse(0.5), makeEmotion(), 'reply', config);
    const resultMinutes = result / 60_000;
    // With jitter (0.7–1.3), the clamped range [1, 480] becomes [0.7, 624] in ms
    expect(resultMinutes).toBeGreaterThanOrEqual(0.7);
    expect(resultMinutes).toBeLessThanOrEqual(624);
  });

  it('suppression after intense conversation → short interval (pressure)', () => {
    // Force to active daytime hour (12 noon UTC)
    const now = new Date();
    const currentUTCHour = now.getUTCHours();
    const noonOffset = (12 - currentUTCHour + 24) % 24;
    const config = { timezone_offset_hours: noonOffset };

    const highImpulse = makeImpulse(0.9);
    const intenseEmotion = makeEmotion({ joy: 0.8, longing: 0.7, last_interaction: new Date().toISOString() });

    const result = computeNextInterval(highImpulse, intenseEmotion, 'suppress', config);
    const resultMinutes = result / 60_000;

    // Should be quite short — lingering high impulse + strong emotion + recent conversation + daytime
    expect(resultMinutes).toBeLessThan(10);
  });
});

describe('ProactiveScheduler', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reschedule sets a timer and tracks lastScheduledMs', () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    const scheduler = new ProactiveScheduler(callback);

    scheduler.reschedule(makeImpulse(0.5), makeEmotion(), 'reply');

    expect(scheduler.lastScheduledMs).toBeGreaterThan(0);
    scheduler.destroy();
    vi.useRealTimers();
  });

  it('callback fires after scheduled time', async () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    const scheduler = new ProactiveScheduler(callback);

    scheduler.reschedule(makeImpulse(0.5), makeEmotion(), 'reply');

    const ms = scheduler.lastScheduledMs!;
    await vi.advanceTimersByTimeAsync(ms + 1);

    expect(callback).toHaveBeenCalledOnce();
    scheduler.destroy();
    vi.useRealTimers();
  });

  it('reschedule clears previous timer', () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    const scheduler = new ProactiveScheduler(callback);

    scheduler.reschedule(makeImpulse(0.5), makeEmotion(), 'reply');
    scheduler.reschedule(makeImpulse(0.8), makeEmotion(), 'reply');

    // Only one timer should be active
    const ms = scheduler.lastScheduledMs!;
    vi.advanceTimersByTime(ms + 1);

    // Only the second schedule should fire
    expect(callback).toHaveBeenCalledOnce();
    scheduler.destroy();
    vi.useRealTimers();
  });

  it('destroy prevents callback from firing', () => {
    vi.useFakeTimers();
    const callback = vi.fn();
    const scheduler = new ProactiveScheduler(callback);

    scheduler.reschedule(makeImpulse(0.5), makeEmotion(), 'reply');
    scheduler.destroy();

    vi.advanceTimersByTime(600_000);
    expect(callback).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
