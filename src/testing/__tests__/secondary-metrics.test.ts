import { describe, expect, it } from 'vitest';
import {
  compareSecondaryMetrics,
  passesSecondaryGate,
  summarizeSecondaryMetrics,
} from '../secondary-metrics.js';
import type { TestResult } from '../types.js';

function mkResult(replies: Array<{ prompt: string; reply: string }>): TestResult {
  return {
    case_index: 0,
    card_name: 'Test',
    card_path: '/tmp/test.json',
    replies: replies.map((r) => ({
      ...r,
      latency_ms: 100,
      tokens: { input: 10, output: 10 },
    })),
    success: true,
  };
}

describe('secondary-metrics', () => {
  it('summarizes secondary metrics from replies', () => {
    const result = mkResult([
      { prompt: '我叫阿宁，你记住了吗？', reply: '记住了，阿宁。' },
      { prompt: '你还记得我名字吗？', reply: '当然记得，你是阿宁。最近怎么样？' },
      { prompt: '我有点紧张', reply: '嗯……我在。要不要慢慢说说？' },
    ]);
    const summary = summarizeSecondaryMetrics([result]);

    expect(summary.memory_continuity_correctness).toBeGreaterThanOrEqual(3);
    expect(summary.proactive_timing_naturalness).toBeGreaterThanOrEqual(2);
    expect(summary.suppress_hesitate_realism).toBeGreaterThanOrEqual(2);
    expect(summary.secondary_overall).toBeGreaterThanOrEqual(2);
  });

  it('compares secondary metrics and applies gate thresholds', () => {
    const alan = {
      memory_continuity_correctness: 3.8,
      proactive_timing_naturalness: 3.6,
      suppress_hesitate_realism: 3.4,
      secondary_overall: 3.6,
    };
    const st = {
      memory_continuity_correctness: 3.1,
      proactive_timing_naturalness: 3.7,
      suppress_hesitate_realism: 3.4,
      secondary_overall: 3.4,
    };
    const compared = compareSecondaryMetrics(alan, st);
    expect(compared.delta_alan_minus_st.memory_continuity_correctness).toBe(0.7);
    const gate = passesSecondaryGate(compared, {
      memory_continuity_correctness: 0,
      proactive_timing_naturalness: -0.2,
      suppress_hesitate_realism: 0,
    });
    expect(gate.pass).toBe(true);
  });
});
