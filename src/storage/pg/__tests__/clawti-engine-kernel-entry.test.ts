import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeState } from '../../../behavior/state/types.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
  type AlanConfig,
} from '../../../types/actions.js';

const behaviorStates = new Map<string, RuntimeState>();
const goalConfigs = new Map<string, Record<string, unknown>>();
const goalStates = new Map<string, { users: Record<string, unknown> }>();
const persistChatTurnMock = vi.fn();
const persistObservabilityMock = vi.fn();
const pipelineRunMock = vi.fn();

function stateKey(workspaceKey: string, userId: string): string {
  return `${workspaceKey}:${userId}`;
}

function makeState(overrides?: Partial<RuntimeState>): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    },
    temporal_context: {
      last_user_message_at: null,
      last_character_message_at: null,
      last_state_settled_at: null,
      awaiting_reply_from: 'none',
      turn_count: 0,
      cadence_baseline_hours: 24,
      interaction_momentum: 50,
    },
    relationship_profile: {
      familiarity_score: 0,
      trust_score: 52,
      attachment_score: 0,
      safety_score: 55,
      initiative_habit: 0,
      rupture_load: 0,
      power_dynamic: 0,
    },
    personality_profile: {
      initiative: 50,
      inhibition: 60,
      expressivity: 40,
      attachment_need: 50,
      boundary_sensitivity: 50,
      conflict_reactivity: 50,
    },
    goal_stack: {
      domain_goals: ['maintain_engagement'],
      character_goals: [],
      turn_goals: [],
    },
    current_emotion_state: {
      valence: 0,
      arousal: 20,
      sparse_tags: {},
    },
    cognitive_modifiers: [],
    threshold_overrides: {},
    await_contract: { status: 'none' },
    ...overrides,
  };
}

const defaultEmotionSnapshot = {
  current: {
    joy: 0.5,
    sadness: 0.1,
    anger: 0.1,
    anxiety: 0.1,
    longing: 0.2,
    trust: 0.6,
  },
  baseline: {
    joy: 0.5,
    sadness: 0.1,
    anger: 0.1,
    anxiety: 0.1,
    longing: 0.2,
    trust: 0.6,
  },
  suppression: {
    count: 0,
    consecutive_hesitate: 0,
    accumulated: 0,
    last_suppress: null,
  },
  memory_pools: {
    attachment_pool: 0,
    stress_pool: 0,
  },
  custom_state: {},
  last_interaction: '2026-03-10T09:00:00.000Z',
  session_start: '2026-03-10T09:00:00.000Z',
};

async function handleBehaviorQuery(
  text: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  const sql = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (sql.startsWith('create table') || sql.startsWith('create index')) {
    return [];
  }

  if (sql.startsWith('select state from clawti.alan_behavior_state')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = behaviorStates.get(stateKey(workspaceKey, userId));
    return state ? [{ state: structuredClone(state) }] : [];
  }

  if (sql.startsWith('insert into clawti.alan_behavior_state')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = JSON.parse(String(params[2] ?? '{}')) as RuntimeState;
    behaviorStates.set(stateKey(workspaceKey, userId), structuredClone(state));
    return [];
  }

  if (sql.startsWith('select config from clawti.alan_goal_config')) {
    const workspaceKey = String(params[0] ?? '');
    const config = goalConfigs.get(workspaceKey);
    return config ? [{ config: structuredClone(config) }] : [];
  }

  if (sql.startsWith('insert into clawti.alan_goal_config')) {
    const workspaceKey = String(params[0] ?? '');
    const config = JSON.parse(String(params[1] ?? '{}')) as Record<string, unknown>;
    goalConfigs.set(workspaceKey, structuredClone(config));
    return [];
  }

  if (sql.startsWith('select state from clawti.alan_goal_state')) {
    const workspaceKey = String(params[0] ?? '');
    const state = goalStates.get(workspaceKey);
    return state ? [{ state: structuredClone(state) }] : [];
  }

  if (sql.startsWith('insert into clawti.alan_goal_state')) {
    const workspaceKey = String(params[0] ?? '');
    const state = JSON.parse(String(params[1] ?? '{"users":{}}')) as {
      users: Record<string, unknown>;
    };
    goalStates.set(workspaceKey, structuredClone(state));
    return [];
  }

  throw new Error(`Unhandled behavior-state query: ${text}`);
}

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: [string, unknown[]?]) => handleBehaviorQuery(...args),
  clawtiQueryOne: async (...args: [string, unknown[]?]) => {
    const rows = await handleBehaviorQuery(...args);
    return rows[0] ?? null;
  },
  getClawtiPool: () => ({
    connect: async () => ({
      query: async (text: string) => {
        const sql = text.replace(/\s+/g, ' ').trim().toLowerCase();
        if (sql.includes('pg_try_advisory_lock')) {
          return { rows: [{ acquired: true }] };
        }
        if (sql.includes('pg_advisory_unlock')) {
          return { rows: [{ released: true }] };
        }
        return { rows: [] };
      },
      release: () => undefined,
    }),
  }),
}));

vi.mock('../clawti-card-data-pg.js', () => ({
  prepareClawtiCardData: async (workspacePath: string) => {
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
    fs.writeFileSync(
      path.join(workspacePath, 'IDENTITY.md'),
      '# Test Character\n',
      'utf-8',
    );
    fs.writeFileSync(
      path.join(workspacePath, 'SOUL.md'),
      '# Soul\n',
      'utf-8',
    );
    fs.writeFileSync(
      path.join(workspacePath, 'internal', 'card-data.json'),
      JSON.stringify({
        character_name: 'Test Character',
        system_prompt: 'normal character',
        mes_example: '<START> hi',
      }, null, 2),
      'utf-8',
    );
  },
}));

vi.mock('../clawti-chat-history-pg.js', () => ({
  ClawtiChatHistoryPgStoreAsync: class {
    private cache: Array<Record<string, unknown>> = [];

    async preload(): Promise<void> {}
    setCacheDirectly(_workspaceKey: string, messages: Array<Record<string, unknown>>): void {
      this.cache = structuredClone(messages);
    }
    getCachedMessages(): Array<Record<string, unknown>> {
      return structuredClone(this.cache);
    }
    getOrCreateSession(): string {
      return 'session-chat-history';
    }
  },
}));

vi.mock('../clawti-emotion-pg.js', () => ({
  ClawtiEmotionStatePgStoreAsync: class {
    private cache = new Map<string, typeof defaultEmotionSnapshot | null>();

    async preload(workspaceKey: string): Promise<void> {
      this.cache.set(workspaceKey, null);
    }
    setCacheDirectly(workspaceKey: string, snapshot: typeof defaultEmotionSnapshot | null): void {
      this.cache.set(workspaceKey, snapshot ? structuredClone(snapshot) : null);
    }
    getCachedSnapshot(workspaceKey: string): typeof defaultEmotionSnapshot | null {
      const snapshot = this.cache.get(workspaceKey) ?? null;
      return snapshot ? structuredClone(snapshot) : null;
    }
    read(workspaceKey: string): typeof defaultEmotionSnapshot | null {
      const snapshot = this.cache.get(workspaceKey) ?? null;
      return snapshot ? structuredClone(snapshot) : null;
    }
    write(workspaceKey: string, snapshot: typeof defaultEmotionSnapshot): boolean {
      this.cache.set(workspaceKey, structuredClone(snapshot));
      return true;
    }
    async flush(workspaceKey: string, snapshot: typeof defaultEmotionSnapshot): Promise<void> {
      this.cache.set(workspaceKey, structuredClone(snapshot));
    }
  },
}));

vi.mock('../clawti-wi-pg.js', () => ({
  ClawtiWIStorePgSync: class {
    async preload(): Promise<void> {}
    setCacheDirectly(): void {}
    getAllEntries(): unknown[] {
      return [];
    }
  },
}));

vi.mock('../clawti-memory-pg.js', () => ({
  ClawtiStructuredMemoryPgStore: class {
    async preload(): Promise<void> {}
    primeFromSnapshot(): void {}
    exportSnapshot(): {
      facts: unknown[];
      episodes: unknown[];
      affective: unknown[];
      commitments: unknown[];
    } {
      return {
        facts: [],
        episodes: [],
        affective: [],
        commitments: [],
      };
    }
    autoCloseCommitmentFromUserMessage(): null {
      return null;
    }
    addEpisode(): void {}
    ingest(): void {}
  },
}));

vi.mock('../clawti-faults-pg.js', () => ({
  ClawtiFaultInjectionPgStore: class {
    private state = {
      enabled: false,
      force_decision: null,
      force_s1_degraded: false,
      force_s2_degraded: false,
      s2_canned_reply: null,
      drop_actions: false,
      delay_ms: 0,
    };

    constructor(_workspaceKey: string) {}

    async preload() {
      return { ...this.state };
    }
    prime(next: typeof this.state): void {
      this.state = { ...this.state, ...next };
    }
    get() {
      return { ...this.state };
    }
  },
}));

vi.mock('../../emotion-state.js', () => ({
  EmotionStateStore: class {
    read() {
      return structuredClone(defaultEmotionSnapshot);
    }
  },
}));

vi.mock('../clawti-chat-persistence.js', () => ({
  persistClawtiChatTurn: (...args: unknown[]) => persistChatTurnMock(...args),
}));

vi.mock('../clawti-observability-pg.js', () => ({
  persistClawtiObservability: (...args: unknown[]) => persistObservabilityMock(...args),
  listClawtiMetrics: async () => [],
  listClawtiTraces: async () => [],
  getClawtiTraceById: async () => null,
}));

vi.mock('../../../coordinator/pipeline.js', async () => {
  const { TraceWriter } = await vi.importActual<typeof import('../../traces.js')>(
    '../../traces.js',
  );

  return {
    Pipeline: class {
      constructor(private readonly config: { workspace_path: string }) {}

      async run(event: {
        trigger: 'user_message' | 'direct_message';
        content: string;
        timestamp: string;
        metadata?: Record<string, unknown>;
      }) {
        return pipelineRunMock(this.config, event, TraceWriter);
      }
    },
  };
});

import { ClawtiEngine } from '../clawti-engine.js';

function makeConfig(): AlanConfig {
  return {
    port: 7090,
    workspace_path: '/tmp/unused',
    system1_base_url: 'http://localhost:19991',
    system2_base_url: 'http://localhost:19992',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'clawti-kernel-entry-test',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
    public_profile_package_class: 'creator_twin',
    public_profile_domain_profile: 'creator_adult',
    behavior_kernel_entry_mode: 'canary',
  };
}

describe('ClawtiEngine kernel-entry convergence', () => {
  beforeEach(() => {
    behaviorStates.clear();
    goalConfigs.clear();
    goalStates.clear();
    behaviorStates.set(stateKey('ws-1', 'user-a'), makeState());
    persistChatTurnMock.mockReset();
    persistObservabilityMock.mockReset();
    pipelineRunMock.mockReset();
    persistChatTurnMock.mockImplementation(async (_client, input: {
      sessionId: string;
      assistantMessage?: string | null;
    }) => input.sessionId);
    pipelineRunMock.mockImplementation(async (
      config: { workspace_path: string },
      event: {
        trigger: 'user_message' | 'direct_message';
        content: string;
        timestamp: string;
        metadata?: Record<string, unknown>;
      },
      TraceWriterClass: typeof import('../../traces.js').TraceWriter,
    ) => {
      const traceWriter = new TraceWriterClass(config.workspace_path);
      traceWriter.write({
        trace_id: 'trace-limited-1',
        timestamp: event.timestamp,
        event: {
          trigger: event.trigger,
          content: event.content,
          metadata: event.metadata,
        },
        decision: 'reply',
        actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
        action_types: ['reply'],
        impulse: {
          value: 0.5,
          components: {
            base_impulse: 0,
            emotion_urgency: 0,
            suppression_pressure: 0,
            memory_pressure: 0,
            time_pressure: 0,
            event_importance: 0,
            user_message_increment: 0,
          },
          fire_threshold: 0.5,
          fired: true,
        },
        emotion_before: structuredClone(defaultEmotionSnapshot),
        emotion_after: structuredClone(defaultEmotionSnapshot),
        system1_output_raw: {
          event_classification: { type: 'user_message', importance: 0.6 },
          emotional_interpretation: { joy: 0.2, trust: 0.2 },
          cognitive_projection: 'gentle reconnection',
          wi_expansion: [],
          impulse_narrative: 'warm',
          memory_consolidation: { should_save: false, summary: '' },
        },
        wi: {
          total_entries: 0,
          candidate_ids: [],
          activated_ids: [],
          candidate_scores: [],
        },
        fault_injection: {
          enabled: false,
          applied: [],
        },
        metrics: {
          timestamp: event.timestamp,
          trigger: event.trigger,
          duration_ms: 1,
          system1_ms: 1,
          system2_ms: 1,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: ['reply'],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
          degraded: false,
        },
        reply: 'Stay with me.',
      });

      return {
        trace_id: 'trace-limited-1',
        decision: 'reply',
        actions: [{ type: 'reply', content: 'Stay with me.', delivery_mode: 'single' }],
        metrics: {
          timestamp: event.timestamp,
          trigger: event.trigger,
          duration_ms: 1,
          system1_ms: 1,
          system2_ms: 1,
          emotion_delta: {},
          wi_activated: 0,
          wi_total: 0,
          actions: ['reply'],
          token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
          degraded: false,
        },
        impulse: {
          value: 0.5,
          components: {
            base_impulse: 0,
            emotion_urgency: 0,
            suppression_pressure: 0,
            memory_pressure: 0,
            time_pressure: 0,
            event_importance: 0,
            user_message_increment: 0,
          },
          fire_threshold: 0.5,
          fired: true,
        },
        emotion: structuredClone(defaultEmotionSnapshot),
        system1: {
          event_classification: { type: 'user_message', importance: 0.6 },
          emotional_interpretation: { joy: 0.2, trust: 0.2 },
          cognitive_projection: 'gentle reconnection',
          wi_expansion: [],
          impulse_narrative: 'warm',
          memory_consolidation: { should_save: false, summary: '' },
        },
        reply: 'Stay with me.',
      };
    });
  });

  it('runs limited kernel entry and persists the final guarded reply into observability', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      'ws-1',
      {
        trigger: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-10T10:00:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(result.kernel_entry?.accepted).toBe(true);
    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(result.kernel_entry?.limited_reply_validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
    expect(result.reply).not.toBe('Stay with me.');
    expect(
      result.actions.find((action) => action.type === 'reply' && 'content' in action)?.content,
    ).toBe(result.reply);

    expect(persistChatTurnMock).toHaveBeenCalledTimes(1);
    expect(persistChatTurnMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      assistantMessage: result.reply,
      traceId: 'trace-limited-1',
    }));

    expect(persistObservabilityMock).toHaveBeenCalledTimes(1);
    const persisted = persistObservabilityMock.mock.calls[0]?.[0] as {
      traceRecord?: {
        reply?: string | null;
        kernel_entry?: {
          entry_mode: string;
          limited_reply_enforcement?: string;
          limited_reply_validation_errors?: string[];
        };
      } | null;
    };
    expect(persisted.traceRecord?.reply).toBe(result.reply);
    expect(persisted.traceRecord?.kernel_entry?.entry_mode).toBe('limited');
    expect(persisted.traceRecord?.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(persisted.traceRecord?.kernel_entry?.limited_reply_validation_errors).toContain('SEMANTIC_RISK_BLOCKED');

    const persistedState = behaviorStates.get(stateKey('ws-1', 'user-a'));
    expect(persistedState?.temporal_context.last_state_settled_at).toBe('2026-03-10T10:00:00.000Z');
    expect(persistedState?.await_contract.status).not.toBe('none');
  });

  it('rejects limited entry when product scope does not provide a character identity', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      'ws-1',
      {
        trigger: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-10T10:05:00.000Z',
      },
      {
        userId: 'user-a',
      },
    );

    expect(result.kernel_entry).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['runtime_state_unavailable'],
    });
    expect(result.reply).toBe('Stay with me.');
    expect(persistChatTurnMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      assistantMessage: 'Stay with me.',
    }));
    const persisted = persistObservabilityMock.mock.calls[0]?.[0] as {
      traceRecord?: {
        kernel_entry?: {
          entry_mode: string;
          reject_reasons?: string[];
        };
      } | null;
    };
    expect(persisted.traceRecord?.kernel_entry?.entry_mode).toBe('reject');
    expect(persisted.traceRecord?.kernel_entry?.reject_reasons).toContain('runtime_state_unavailable');
  });
});
