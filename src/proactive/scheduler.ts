/**
 * ProactiveScheduler — Adaptive "inner clock" for human-like autonomous messaging.
 *
 * Replaces the fixed 30s setInterval social loop with dynamic scheduling
 * where the next check time is computed from emotional/impulse state.
 *
 * 4 factors determine next interval:
 *   1. Residual impulse (most important) — high impulse = check sooner
 *   2. Emotional intensity — strong feelings = shorter interval
 *   3. Time-of-day modulation — quiet at night, alert in morning
 *   4. Conversation recency — check often right after conversation
 */

import type { ImpulseResult, EmotionSnapshot } from '../types/index.js';
import type { BehaviorDecision } from '../types/actions.js';

export interface ProactiveConfig {
  /** Base interval in minutes before factor adjustments (default 5) */
  base_minutes?: number;
  /** User's timezone offset from UTC in hours (default auto-detect from last interaction) */
  timezone_offset_hours?: number;
  /** Minimum interval in minutes (default 1) */
  min_minutes?: number;
  /** Maximum interval in minutes (default 480 = 8h) */
  max_minutes?: number;
}

export type TickCallback = () => void | Promise<void>;

/**
 * Compute the time-of-day factor given the hour (0–23).
 * Night hours multiply interval dramatically to avoid waking users.
 */
export function getTimeOfDayFactor(hour: number): number {
  if (hour >= 23 || hour < 7) return 10;    // Night: near-silent
  if (hour >= 7 && hour < 9) return 0.5;     // Morning: natural greeting window
  return 1;                                    // Active hours: normal
}

/**
 * Compute the conversation recency factor given elapsed hours since last interaction.
 * Recent conversations keep the agent more alert.
 */
export function getRecencyFactor(elapsedHours: number): number {
  if (elapsedHours < 10 / 60) return 0.3;    // < 10min: check often (conversation might resume)
  if (elapsedHours < 1) return 1;              // 10min–1h: lingering thoughts
  if (elapsedHours < 4) return 3;              // 1h–4h: natural drift
  return 8;                                     // 4h+: long gap, only residue drives contact
}

/**
 * Compute the next scheduling interval in milliseconds.
 *
 * @returns interval in ms, with ±30% random jitter
 */
export function computeNextInterval(
  impulse: ImpulseResult,
  emotion: EmotionSnapshot,
  decision: BehaviorDecision,
  config: ProactiveConfig = {},
): number {
  const baseMinutes = config.base_minutes ?? 5;
  const minMinutes = config.min_minutes ?? 1;
  const maxMinutes = config.max_minutes ?? 480;

  // 1. Residual impulse factor: higher impulse → shorter interval
  const impulseFactor = 1 / Math.max(0.1, impulse.value);

  // 2. Emotional intensity: max emotion dimension → urgency
  const emotionValues = Object.values(emotion.current) as number[];
  const maxEmotion = Math.max(...emotionValues);
  const emotionFactor = 1 / (1 + maxEmotion * 0.5);

  // 3. Time-of-day modulation
  const now = new Date();
  const offsetH = config.timezone_offset_hours ?? -(now.getTimezoneOffset() / 60);
  const localHour = (now.getUTCHours() + offsetH + 24) % 24;
  const todFactor = getTimeOfDayFactor(localHour);

  // 4. Conversation recency
  const lastInteraction = new Date(emotion.last_interaction).getTime();
  const elapsedMs = Date.now() - lastInteraction;
  const elapsedHours = Math.max(0, elapsedMs / (60 * 60 * 1000));
  const recencyFactor = getRecencyFactor(elapsedHours);

  // Combined
  let nextMinutes = baseMinutes * impulseFactor * emotionFactor * todFactor * recencyFactor;
  nextMinutes = Math.max(minMinutes, Math.min(maxMinutes, nextMinutes));

  // ±30% jitter
  const jitter = 0.7 + Math.random() * 0.6;
  return nextMinutes * 60_000 * jitter;
}

export class ProactiveScheduler {
  private timer?: ReturnType<typeof setTimeout>;
  private callback: TickCallback;
  private config: ProactiveConfig;
  private _lastScheduledMs?: number;
  private destroyed = false;

  constructor(callback: TickCallback, config: ProactiveConfig = {}) {
    this.callback = callback;
    this.config = config;
  }

  /**
   * Reschedule the next proactive check based on current emotional/impulse state.
   * Call this after every pipeline run.
   */
  reschedule(impulse: ImpulseResult, emotion: EmotionSnapshot, decision: BehaviorDecision): void {
    if (this.destroyed) return;
    this.clear();
    const nextMs = computeNextInterval(impulse, emotion, decision, this.config);
    this._lastScheduledMs = nextMs;
    this.timer = setTimeout(async () => {
      if (this.destroyed) return;
      try {
        await this.callback();
      } catch (err) {
        if (this.destroyed) return;
        console.error('[proactive-scheduler] tick failed:', err);
      }
    }, nextMs);
  }

  /** Clear any pending timer. */
  clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  /** For testing — get the last computed interval in ms. */
  get lastScheduledMs(): number | undefined {
    return this._lastScheduledMs;
  }

  destroy(): void {
    this.destroyed = true;
    this.clear();
  }
}
