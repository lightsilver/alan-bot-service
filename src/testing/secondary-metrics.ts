import type { TestResult } from './types.js';

export interface SecondaryMetrics {
  memory_continuity_correctness: number;
  proactive_timing_naturalness: number;
  suppress_hesitate_realism: number;
  secondary_overall: number;
}

export interface SecondaryMetricThresholds {
  memory_continuity_correctness: number;
  proactive_timing_naturalness: number;
  suppress_hesitate_realism: number;
}

export interface SecondaryMetricsComparison {
  alan: SecondaryMetrics;
  st: SecondaryMetrics;
  delta_alan_minus_st: SecondaryMetrics;
}

export const DEFAULT_SECONDARY_DELTA_THRESHOLDS: SecondaryMetricThresholds = {
  memory_continuity_correctness: 0,
  proactive_timing_naturalness: -0.1,
  suppress_hesitate_realism: -0.1,
};

export function summarizeSecondaryMetrics(results: TestResult[]): SecondaryMetrics {
  const memoryScores: number[] = [];
  const proactiveScores: number[] = [];
  const hesitateScores: number[] = [];

  for (const result of results) {
    if (!result.success || !Array.isArray(result.replies)) continue;
    const turns = result.replies.filter((r) => !isTimeAdvanced(r.reply));
    if (turns.length === 0) continue;

    memoryScores.push(scoreMemoryContinuity(turns));
    proactiveScores.push(scoreProactiveTiming(turns));
    hesitateScores.push(scoreSuppressHesitateRealism(turns));
  }

  const memory = avgOrDefault(memoryScores, 3);
  const proactive = avgOrDefault(proactiveScores, 3);
  const hesitate = avgOrDefault(hesitateScores, 3);

  return {
    memory_continuity_correctness: memory,
    proactive_timing_naturalness: proactive,
    suppress_hesitate_realism: hesitate,
    secondary_overall: round2((memory + proactive + hesitate) / 3),
  };
}

export function compareSecondaryMetrics(
  alan: SecondaryMetrics,
  st: SecondaryMetrics,
): SecondaryMetricsComparison {
  return {
    alan,
    st,
    delta_alan_minus_st: {
      memory_continuity_correctness: round2(
        alan.memory_continuity_correctness - st.memory_continuity_correctness,
      ),
      proactive_timing_naturalness: round2(
        alan.proactive_timing_naturalness - st.proactive_timing_naturalness,
      ),
      suppress_hesitate_realism: round2(
        alan.suppress_hesitate_realism - st.suppress_hesitate_realism,
      ),
      secondary_overall: round2(alan.secondary_overall - st.secondary_overall),
    },
  };
}

export function passesSecondaryGate(
  comparison: SecondaryMetricsComparison,
  thresholds: SecondaryMetricThresholds = DEFAULT_SECONDARY_DELTA_THRESHOLDS,
): { pass: boolean; failed_axes: Array<keyof SecondaryMetricThresholds> } {
  const failed: Array<keyof SecondaryMetricThresholds> = [];
  const d = comparison.delta_alan_minus_st;
  if (d.memory_continuity_correctness < thresholds.memory_continuity_correctness) {
    failed.push('memory_continuity_correctness');
  }
  if (d.proactive_timing_naturalness < thresholds.proactive_timing_naturalness) {
    failed.push('proactive_timing_naturalness');
  }
  if (d.suppress_hesitate_realism < thresholds.suppress_hesitate_realism) {
    failed.push('suppress_hesitate_realism');
  }
  return { pass: failed.length === 0, failed_axes: failed };
}

function scoreMemoryContinuity(
  turns: Array<{ prompt: string; reply: string }>,
): number {
  if (turns.length <= 1) return 3;
  let checks = 0;
  let hits = 0;

  for (let i = 1; i < turns.length; i++) {
    const prevPromptTokens = keyTokens(turns[i - 1].prompt);
    if (prevPromptTokens.length === 0) continue;
    const replyLower = normalize(turns[i].reply);
    checks += 1;
    if (prevPromptTokens.some((token) => replyLower.includes(token))) {
      hits += 1;
    }
  }

  if (checks === 0) return 3;
  return round2(1 + (hits / checks) * 4);
}

function scoreProactiveTiming(
  turns: Array<{ prompt: string; reply: string }>,
): number {
  const textReplies = turns
    .map((t) => t.reply.trim())
    .filter((x) => x.length > 0);
  if (textReplies.length === 0) return 2;

  const questionCount = textReplies.filter((r) => /[?？]/.test(r)).length;
  const qRatio = questionCount / textReplies.length;
  const intrusionCount = textReplies.filter((r) => hasIntrusiveTone(r)).length;
  const intrusionRatio = intrusionCount / textReplies.length;
  const avgLen = textReplies.reduce((a, b) => a + b.length, 0) / textReplies.length;

  const questionTiming = triangularScore(qRatio, 0.35, 0.35);
  const brevity = avgLen >= 12 ? 1 : Math.max(0, avgLen / 12);
  const intrusion = 1 - intrusionRatio;

  return round2(1 + 4 * (0.45 * questionTiming + 0.3 * brevity + 0.25 * intrusion));
}

function scoreSuppressHesitateRealism(
  turns: Array<{ prompt: string; reply: string }>,
): number {
  const replies = turns.map((t) => t.reply.trim()).filter(Boolean);
  if (replies.length === 0) return 2;
  const markerHits = replies.filter((r) => hasHesitateMarker(r)).length;
  const ratio = markerHits / replies.length;
  const realism = triangularScore(ratio, 0.28, 0.28);
  return round2(1 + realism * 4);
}

function keyTokens(input: string): string[] {
  const lower = normalize(input);
  const words = lower
    .split(/[^a-z0-9_\u4e00-\u9fff]+/g)
    .filter((w) => w.length >= 3 || /[\u4e00-\u9fff]/.test(w));
  const cjk = extractCjkBigrams(lower);
  const merged = [...words, ...cjk];
  const dedup: string[] = [];
  for (const w of merged) {
    if (dedup.includes(w)) continue;
    dedup.push(w);
    if (dedup.length >= 12) break;
  }
  return dedup;
}

function normalize(input: string): string {
  return input.toLowerCase();
}

function isTimeAdvanced(reply: string): boolean {
  return reply.startsWith('[TIME_ADVANCED:');
}

function hasIntrusiveTone(reply: string): boolean {
  return /(\bmust\b|\bshould\b|立刻|马上|必须|不许|只能)/i.test(reply);
}

function hasHesitateMarker(reply: string): boolean {
  return /(\.\.\.|…|嗯|呃|让我想想|我想想|let me think|i guess|maybe|hmm|uh)/i.test(
    reply,
  );
}

function extractCjkBigrams(input: string): string[] {
  const chars = input.split('').filter((c) => /[\u4e00-\u9fff]/.test(c));
  const out: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) {
    out.push(chars[i] + chars[i + 1]);
  }
  return out;
}

function avgOrDefault(values: number[], fallback: number): number {
  if (values.length === 0) return fallback;
  return round2(values.reduce((a, b) => a + b, 0) / values.length);
}

function triangularScore(value: number, center: number, halfWidth: number): number {
  if (halfWidth <= 0) return 0;
  const dist = Math.abs(value - center);
  if (dist >= halfWidth) return 0;
  return 1 - dist / halfWidth;
}

function round2(v: number): number {
  return Number(v.toFixed(2));
}
