import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoordinatorMetrics } from '../../../types/actions.js';
import type { PipelineTraceRecord } from '../../traces.js';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import {
  getClawtiTraceById,
  listClawtiMetrics,
  listClawtiTraces,
  persistClawtiObservability,
  resetClawtiObservabilityPgForTest,
} from '../clawti-observability-pg.js';

function makeMetrics(): CoordinatorMetrics {
  return {
    timestamp: '2026-03-09T12:00:00.000Z',
    trigger: 'user_message',
    duration_ms: 321,
    system1_ms: 123,
    system2_ms: 98,
    emotion_delta: { joy: 0.1 },
    wi_activated: 2,
    wi_total: 8,
    actions: ['reply'],
    token_usage: {
      s1_in: 12,
      s1_out: 4,
      s2_in: 55,
      s2_out: 21,
    },
    degraded: false,
  };
}

function makeTrace(): PipelineTraceRecord {
  return {
    trace_id: 'trace-1',
    timestamp: '2026-03-09T12:00:00.000Z',
    event: {
      trigger: 'user_message',
      content: 'hello trace',
    },
    decision: 'reply',
    actions: [{ type: 'reply', content: 'hi back' }],
    action_types: ['reply'],
    impulse: {
      value: 0.8,
      components: {
        base_impulse: 0.3,
        emotion_urgency: 0.2,
        suppression_pressure: 0,
        memory_pressure: 0.1,
        time_pressure: 0,
        event_importance: 0.2,
        user_message_increment: 0.2,
      },
      fire_threshold: 0.35,
      fired: true,
    },
    emotion_before: {
      current: { joy: 0.3, sadness: 0.1, anger: 0, anxiety: 0.2, longing: 0.1, trust: 0.5 },
      baseline: { joy: 0.3, sadness: 0.1, anger: 0, anxiety: 0.2, longing: 0.1, trust: 0.5 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      memory_pools: { attachment_pool: 0, stress_pool: 0 },
      custom_state: {},
      last_interaction: '2026-03-09T11:59:00.000Z',
      session_start: '2026-03-09T11:00:00.000Z',
    },
    emotion_after: {
      current: { joy: 0.4, sadness: 0.1, anger: 0, anxiety: 0.1, longing: 0.1, trust: 0.6 },
      baseline: { joy: 0.3, sadness: 0.1, anger: 0, anxiety: 0.2, longing: 0.1, trust: 0.5 },
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      memory_pools: { attachment_pool: 0, stress_pool: 0 },
      custom_state: {},
      last_interaction: '2026-03-09T12:00:00.000Z',
      session_start: '2026-03-09T11:00:00.000Z',
    },
    system1_output_raw: {
      event_classification: {
        type: 'user_message',
        importance: 0.6,
      },
      emotional_interpretation: { joy: 0.1, trust: 0.1 },
      cognitive_projection: 'friendly',
      wi_expansion: ['wi-1'],
      impulse_narrative: 'friendly intent',
      memory_consolidation: {
        should_save: true,
        summary: 'user greeted warmly',
      },
    },
    wi: {
      total_entries: 8,
      candidate_ids: ['wi-1'],
      activated_ids: ['wi-1'],
      candidate_scores: [{
        id: 'wi-1',
        text: 0.4,
        semantic: 0.2,
        state: 0.1,
        temporal: 0,
        combined: 0.7,
      }],
    },
    fault_injection: {
      enabled: false,
      applied: [],
    },
    metrics: makeMetrics(),
    reply: 'hi back',
  };
}

describe('clawti-observability-pg', () => {
  beforeEach(() => {
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    resetClawtiObservabilityPgForTest();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  it('persists metrics and traces into clawti PG tables', async () => {
    await persistClawtiObservability({
      workspaceKey: 'ws-1',
      traceId: 'trace-1',
      metrics: makeMetrics(),
      traceRecord: makeTrace(),
    });

    const sqlCalls = clawtiQueryMock.mock.calls.map((call) => String(call[0]));
    expect(sqlCalls.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS clawti.alan_metrics'))).toBe(true);
    expect(sqlCalls.some((sql) => sql.includes('CREATE TABLE IF NOT EXISTS clawti.alan_traces'))).toBe(true);
    expect(sqlCalls.some((sql) => sql.includes('INSERT INTO clawti.alan_metrics'))).toBe(true);
    expect(sqlCalls.some((sql) => sql.includes('INSERT INTO clawti.alan_traces'))).toBe(true);
  });

  it('lists metrics and traces from PG rows', async () => {
    clawtiQueryMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ metrics: makeMetrics() }])
      .mockResolvedValueOnce([{ record: makeTrace() }]);

    const metrics = await listClawtiMetrics({ workspaceKey: 'ws-1', limit: 5 });
    const traces = await listClawtiTraces({ workspaceKey: 'ws-1', limit: 5 });

    expect(metrics).toHaveLength(1);
    expect(metrics[0]?.duration_ms).toBe(321);
    expect(traces).toHaveLength(1);
    expect(traces[0]?.trace_id).toBe('trace-1');
  });

  it('loads a single trace by id', async () => {
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue({ record: makeTrace() });

    const trace = await getClawtiTraceById({
      workspaceKey: 'ws-1',
      traceId: 'trace-1',
    });

    expect(trace?.trace_id).toBe('trace-1');
    expect(trace?.event.content).toBe('hello trace');
  });
});
