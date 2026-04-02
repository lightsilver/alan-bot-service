import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseDisplaySegments } from '../../../action/adapters/display-segment-parser.js';
import type { RuntimeState } from '../../../behavior/state/types.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
  type AlanConfig,
} from '../../../types/actions.js';

const behaviorStates = new Map<string, RuntimeState>();
const goalConfigs = new Map<string, Record<string, unknown>>();
const goalStates = new Map<string, { users: Record<string, unknown> }>();
const goalUserStates = new Map<string, Record<string, unknown>>();
const hooks = new Map<string, Record<string, unknown>>();
const proactiveUserRuntimeStates = new Map<string, Record<string, unknown>>();
const persistChatTurnMock = vi.fn();
const persistObservabilityMock = vi.fn();
const pipelineRunMock = vi.fn();
const runBehaviorPublicLifeBridgeMock = vi.fn();
const runLimitedS2ExecutionSpy = vi.fn();
const TEST_WORKSPACE_KEY = 'ws-kernel-entry';
let preparedCardProfile: {
  identity: string;
  soul: string;
  cardData: Record<string, unknown>;
  preset: Record<string, unknown> | null;
  domainProfile?: 'companion_safe' | 'therapeutic_support' | 'creator_adult';
  publicProfilePackageClass?: 'standard_character' | 'creator_twin';
  publicProfileExternalAgentIdentity?: {
    did: string;
    handle: string;
    provider: string;
    public_profile_url: string;
    mailbox_address: string;
    verification_method: string;
    status: 'linked' | 'unverified' | 'disabled';
  };
} = {
  identity: '# Test Character\n',
  soul: '# Soul\n',
  cardData: {
    character_name: 'Test Character',
    system_prompt: 'normal character',
    mes_example: '<START> hi',
  },
  preset: null as Record<string, unknown> | null,
  domainProfile: undefined as 'companion_safe' | 'therapeutic_support' | 'creator_adult' | undefined,
  publicProfilePackageClass: undefined,
  publicProfileExternalAgentIdentity: undefined,
};
let capturedWorkspaceMaterialization: null | {
  identity: string;
  soul: string;
  cardData: Record<string, unknown>;
  preset: Record<string, unknown> | null;
} = null;
let capturedEmotionStateMarkdown: string | null = null;
const emotionScopeKeys: string[] = [];
const structuredMemoryScopeKeys: string[] = [];
const faultScopeKeys: string[] = [];
const collectiveSnapshotKeys: string[] = [];
const collectiveEvents: Array<Record<string, unknown>> = [];

function makeOpenAIStreamingResponse(chunks: string[], usage = { prompt_tokens: 12, completion_tokens: 6 }): Response {
  const body = chunks
    .map((text) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`)
    .join('')
    + `data: ${JSON.stringify({ choices: [{ finish_reason: 'stop' }], usage })}\n\n`;
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
    },
  });
}

function stateKey(workspaceKey: string, userId: string): string {
  return `${workspaceKey}:${userId}`;
}

function sortByCreatedAt<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

function makeState(overrides?: Partial<RuntimeState>): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: TEST_WORKSPACE_KEY,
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

  if (sql.startsWith('select user_id, state from clawti.alan_goal_user_state')) {
    const workspaceKey = String(params[0] ?? '');
    return Array.from(goalUserStates.entries())
      .filter(([key]) => key.startsWith(`${workspaceKey}:`))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, state]) => ({
        user_id: key.slice(workspaceKey.length + 1),
        state: structuredClone(state),
      }));
  }

  if (sql.startsWith('delete from clawti.alan_goal_user_state')) {
    const workspaceKey = String(params[0] ?? '');
    for (const key of Array.from(goalUserStates.keys())) {
      if (key.startsWith(`${workspaceKey}:`)) {
        goalUserStates.delete(key);
      }
    }
    return [];
  }

  if (sql.startsWith('insert into clawti.alan_goal_user_state')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = JSON.parse(String(params[2] ?? '{}')) as Record<string, unknown>;
    goalUserStates.set(`${workspaceKey}:${userId}`, structuredClone(state));
    return [];
  }

  if (sql.startsWith('insert into clawti.public_life_retelling_hooks')) {
    hooks.set(String(params[0] ?? ''), {
      hook_id: String(params[0] ?? ''),
      dispatch_instance_id: String(params[1] ?? ''),
      workspace_key: String(params[2] ?? ''),
      character_id: String(params[3] ?? ''),
      user_id: String(params[4] ?? ''),
      created_at: String(params[5] ?? ''),
      source_type: params[6],
      event_anchor_summary: String(params[7] ?? ''),
      tellable_summary: String(params[8] ?? ''),
      retelling_pressure: params[9],
      consumed: Boolean(params[10]),
    });
    return [];
  }

  if (sql.startsWith('update clawti.public_life_retelling_hooks')) {
    const hookId = String(params[0] ?? '');
    const existing = hooks.get(hookId);
    if (existing) {
      hooks.set(hookId, { ...existing, consumed: true });
    }
    return [];
  }

  if (sql.includes('from clawti.public_life_retelling_hooks')) {
    const workspaceKey = String(params[0] ?? '');
    const characterId = String(params[1] ?? '');
    const userId = String(params[2] ?? '');
    const pendingOnly = sql.includes('consumed = false');
    return sortByCreatedAt(
      [...hooks.values()].filter(
        (row) => row.workspace_key === workspaceKey
          && row.character_id === characterId
          && row.user_id === userId
          && (!pendingOnly || row.consumed === false),
      ) as Array<Record<string, unknown> & { created_at: string }>,
    );
  }

  if (sql.includes('create table if not exists clawti.alan_proactive_user_runtime')) {
    return [];
  }

  if (sql.startsWith('insert into clawti.alan_proactive_user_runtime')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = JSON.parse(String(params[2] ?? '{}')) as Record<string, unknown>;
    proactiveUserRuntimeStates.set(`${workspaceKey}:${userId}`, structuredClone(state));
    return [];
  }

  if (sql.includes('from clawti.alan_proactive_user_runtime')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = proactiveUserRuntimeStates.get(`${workspaceKey}:${userId}`);
    return state ? [{ state: structuredClone(state) }] : [];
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
      preparedCardProfile.identity,
      'utf-8',
    );
    fs.writeFileSync(
      path.join(workspacePath, 'SOUL.md'),
      preparedCardProfile.soul,
      'utf-8',
    );
    fs.writeFileSync(
      path.join(workspacePath, 'internal', 'card-data.json'),
      JSON.stringify(preparedCardProfile.cardData, null, 2),
      'utf-8',
    );
    if (preparedCardProfile.preset) {
      fs.writeFileSync(
        path.join(workspacePath, 'internal', 'preset.json'),
        JSON.stringify(preparedCardProfile.preset, null, 2),
        'utf-8',
      );
    }
    return {
      identity: preparedCardProfile.identity,
      soul: preparedCardProfile.soul,
      cardData: structuredClone(preparedCardProfile.cardData),
      preset: preparedCardProfile.preset
        ? structuredClone(preparedCardProfile.preset)
        : null,
      domainProfile: preparedCardProfile.domainProfile,
      publicProfilePackageClass: preparedCardProfile.publicProfilePackageClass,
      publicProfileExternalAgentIdentity: preparedCardProfile.publicProfileExternalAgentIdentity
        ? structuredClone(preparedCardProfile.publicProfileExternalAgentIdentity)
        : undefined,
    };
  },
}));

vi.mock('../../../server/behavior-public-life-bridge.js', () => ({
  runBehaviorPublicLifeBridge: (...args: unknown[]) => runBehaviorPublicLifeBridgeMock(...args),
}));

vi.mock('../../../server/behavior-kernel-limited-s2-execution.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../server/behavior-kernel-limited-s2-execution.js')>();
  return {
    ...actual,
    runLimitedS2Execution: async (...args: Parameters<typeof actual.runLimitedS2Execution>) => {
      runLimitedS2ExecutionSpy(...args);
      return actual.runLimitedS2Execution(...args);
    },
  };
});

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
      emotionScopeKeys.push(workspaceKey);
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
    constructor(workspaceKey: string) {
      structuredMemoryScopeKeys.push(workspaceKey);
    }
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

    constructor(workspaceKey: string) {
      faultScopeKeys.push(workspaceKey);
    }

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

vi.mock('../collective-state-pg.js', () => ({
  appendCollectiveEvent: async (input: Record<string, unknown>) => {
    collectiveEvents.push(structuredClone(input));
  },
  loadCollectiveSnapshot: async (workspaceKey: string) => {
    collectiveSnapshotKeys.push(workspaceKey);
    return {
      snapshot: {
        shared_milestones: ['first_call'],
      },
      version: 1,
      updated_at: '2026-03-11T04:00:00.000Z',
    };
  },
  saveCollectiveSnapshot: async () => {},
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
      }, runtimeHooks?: { onSystem2Chunk?: (chunk: unknown) => Promise<void> | void }) {
        return pipelineRunMock(this.config, event, TraceWriter, runtimeHooks);
      }
    },
  };
});

import { AlanBotEngine as CanonicalAlanBotEngine, ClawtiEngine } from '../alan-bot-engine.js';
import { AlanBotEngine } from '../clawti-engine.js';

function makeConfig(overrides: Partial<AlanConfig> = {}): AlanConfig {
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
    behavior_public_life_side_effects_mode: 'inherit',
    field_audit_mode: 'off',
    field_audit_log_to_stdout: false,
    ...overrides,
  };
}

function makePrimaryConfig(): AlanConfig {
  return {
    ...makeConfig(),
    behavior_kernel_entry_mode: 'primary',
  };
}

describe('ClawtiEngine kernel-entry convergence', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    behaviorStates.clear();
    goalConfigs.clear();
    goalStates.clear();
    goalUserStates.clear();
    hooks.clear();
    behaviorStates.set(stateKey(TEST_WORKSPACE_KEY, 'user-a'), makeState());
    persistChatTurnMock.mockReset();
    persistObservabilityMock.mockReset();
    pipelineRunMock.mockReset();
    runBehaviorPublicLifeBridgeMock.mockReset();
    runLimitedS2ExecutionSpy.mockReset();
    preparedCardProfile = {
      identity: '# Test Character\n',
      soul: '# Soul\n',
      cardData: {
        character_name: 'Test Character',
        system_prompt: 'normal character',
        mes_example: '<START> hi',
      },
      preset: null,
      domainProfile: undefined,
      publicProfilePackageClass: undefined,
      publicProfileExternalAgentIdentity: undefined,
    };
    capturedWorkspaceMaterialization = null;
    capturedEmotionStateMarkdown = null;
    emotionScopeKeys.length = 0;
    structuredMemoryScopeKeys.length = 0;
    faultScopeKeys.length = 0;
    collectiveSnapshotKeys.length = 0;
    collectiveEvents.length = 0;
    proactiveUserRuntimeStates.clear();
    persistChatTurnMock.mockImplementation(async (_client, input: {
      sessionId: string;
      assistantMessage?: string | null;
    }) => input.sessionId);
    runBehaviorPublicLifeBridgeMock.mockResolvedValue({
      public_life: {
        created_offer: true,
        created_dispatch: true,
        created_retelling_hook: true,
      },
      retelling: {
        consumed_pending_hook: false,
      },
    });
    pipelineRunMock.mockImplementation(async (
      config: { workspace_path: string; explicit_segment_contract?: boolean },
      event: {
        trigger: 'user_message' | 'direct_message';
        content: string;
        timestamp: string;
        metadata?: Record<string, unknown>;
      },
      TraceWriterClass: typeof import('../../traces.js').TraceWriter,
      _runtimeHooks?: { onSystem2Chunk?: (chunk: unknown) => Promise<void> | void },
    ) => {
      const presetPath = path.join(config.workspace_path, 'internal', 'preset.json');
      capturedWorkspaceMaterialization = {
        identity: fs.readFileSync(path.join(config.workspace_path, 'IDENTITY.md'), 'utf-8'),
        soul: fs.readFileSync(path.join(config.workspace_path, 'SOUL.md'), 'utf-8'),
        cardData: JSON.parse(
          fs.readFileSync(path.join(config.workspace_path, 'internal', 'card-data.json'), 'utf-8'),
        ) as Record<string, unknown>,
        preset: fs.existsSync(presetPath)
          ? JSON.parse(fs.readFileSync(presetPath, 'utf-8')) as Record<string, unknown>
          : null,
      };
      capturedEmotionStateMarkdown = fs.readFileSync(
        path.join(config.workspace_path, 'emotion_state.md'),
        'utf-8',
      );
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

      const reply = 'Stay with me.';
      const displaySegments = config.explicit_segment_contract
        ? parseDisplaySegments(reply)
        : undefined;

      return {
        trace_id: 'trace-limited-1',
        decision: 'reply',
        actions: [{ type: 'reply', content: reply, delivery_mode: 'single' }],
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
        reply,
        display_segments: displaySegments,
        display_segment_source: displaySegments ? 'explicit' : undefined,
      };
    });
  });

  it('runs limited kernel entry and persists the final guarded reply into observability', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['Stay with me.', '[SPLIT]', 'Please answer me.']),
    );

    const engine = new ClawtiEngine({
      ...makeConfig(),
      system2_api_format: 'openai',
    });

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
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
    expect(result.kernel_entry?.tool_blueprint_audit).toEqual({
      requested: false,
      tool_family: null,
      goal_alignment: null,
      user_visible: false,
      blocking: false,
      execution_status: 'not_requested',
    });
    expect(result.kernel_entry?.media_blueprint_audit).toEqual({
      enabled: false,
      artifact_type: null,
      source_mode: null,
      artifact_intent: null,
      caption_required: false,
      execution_status: 'disabled',
    });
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
        stage_envelope?: {
          t0_state?: RuntimeState;
          t1_time_sync?: {
            dt_hours?: number;
          };
          t2_event_context?: {
            event?: {
              type?: string;
              content?: string;
              timestamp?: string;
            };
          };
          t3_s1_output?: {
            raw?: {
              cognitive_projection?: string;
            };
            interpretation?: {
              event_interpretation?: {
                primary_meaning?: string;
              };
            };
          };
        };
        kernel_entry?: {
          entry_mode: string;
          limited_reply_enforcement?: string;
          limited_reply_validation_errors?: string[];
          limited_s2_attempted?: boolean;
          limited_s2_act_eligible?: boolean;
          limited_s2_source?: string;
          trigger_class?: string;
          s1_audit?: {
            interaction_read?: string;
          };
          failure_policy?: {
            strategy?: string;
          };
          tool_blueprint_audit?: {
            execution_status?: string;
          };
          media_blueprint_audit?: {
            execution_status?: string;
          };
          delivery_audit?: {
            outcome?: string;
          };
          ownership_audit?: {
            stages?: string[];
          };
        };
      } | null;
    };
    expect(persisted.traceRecord?.reply).toBe(result.reply);
    expect(persisted.traceRecord?.stage_envelope?.t0_state?.temporal_context.turn_count).toBe(0);
    expect(persisted.traceRecord?.stage_envelope?.t1_time_sync?.dt_hours).toBe(0);
    expect(persisted.traceRecord?.stage_envelope?.t2_event_context?.event).toEqual({
      type: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-10T10:00:00.000Z',
    });
    expect(persisted.traceRecord?.stage_envelope?.t3_s1_output?.raw?.cognitive_projection).toBe('gentle reconnection');
    expect(persisted.traceRecord?.stage_envelope?.t3_s1_output?.interpretation?.event_interpretation?.primary_meaning).toBe('gentle reconnection');
    expect(persisted.traceRecord?.kernel_entry?.entry_mode).toBe('limited');
    expect(persisted.traceRecord?.kernel_entry?.limited_reply_enforcement).toBe('safe_fallback');
    expect(persisted.traceRecord?.kernel_entry?.limited_reply_validation_errors).toContain('SEMANTIC_RISK_BLOCKED');
    expect(persisted.traceRecord?.kernel_entry?.trigger_class).toBe('user_message');
    expect(persisted.traceRecord?.kernel_entry?.s1_audit?.interaction_read).toBeTypeOf('string');
    expect(persisted.traceRecord?.kernel_entry?.failure_policy?.strategy).toBe('FALLBACK_SAFE_TEMPLATE');
    expect(persisted.traceRecord?.kernel_entry?.tool_blueprint_audit?.execution_status).toBe('not_requested');
    expect(persisted.traceRecord?.kernel_entry?.media_blueprint_audit?.execution_status).toBe('disabled');
    expect(persisted.traceRecord?.kernel_entry?.delivery_audit?.outcome).toBe('committed');
    expect(persisted.traceRecord?.kernel_entry?.ownership_audit?.stages).toEqual([
      'event_ingestion',
      'event_processor',
      'event_settlement',
      'delivery_commit',
    ]);
    expect(typeof persisted.traceRecord?.kernel_entry?.limited_s2_attempted).toBe('boolean');
    expect(typeof persisted.traceRecord?.kernel_entry?.limited_s2_act_eligible).toBe('boolean');
    expect(persisted.traceRecord?.kernel_entry?.limited_s2_source).toBe('fallback_template');

    const persistedState = behaviorStates.get(stateKey(TEST_WORKSPACE_KEY, 'user-a'));
    expect(persistedState?.temporal_context.last_state_settled_at).toBe('2026-03-10T10:00:00.000Z');
    expect(persistedState?.await_contract.status).not.toBe('none');
  });

  it('threads behavior_profile and cognitive_projection into PG limited S2 execution', async () => {
    preparedCardProfile.cardData = {
      ...preparedCardProfile.cardData,
      behavior_profile: {
        speech_style: 'dry_builder',
        attachment_style: 'steady_guarded',
        boundary_style: 'firm_soft',
        need_excavation_style: 'light_probe',
      },
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['You crossed my mind.']),
    );

    const engine = new ClawtiEngine({
      ...makeConfig(),
      system2_api_format: 'openai',
    });

    await engine.run(
      TEST_WORKSPACE_KEY,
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

    expect(runLimitedS2ExecutionSpy).toHaveBeenCalled();
    const lastCall = runLimitedS2ExecutionSpy.mock.calls.at(-1)?.[0] as {
      behavior_profile?: Record<string, unknown>;
      cognitive_projection?: string;
    };
    expect(lastCall.behavior_profile).toEqual(expect.objectContaining({
      speech_style: 'dry_builder',
      attachment_style: 'steady_guarded',
    }));
    expect(lastCall.cognitive_projection).toBe('gentle reconnection');
  });

  it('does not leak raw System2 stream chunks before limited reply enforcement for user chat', async () => {
    const streamedChunks: unknown[] = [];

    pipelineRunMock.mockImplementationOnce(async (
      config: { workspace_path: string },
      event: {
        trigger: 'user_message' | 'direct_message';
        content: string;
        timestamp: string;
        metadata?: Record<string, unknown>;
      },
      TraceWriterClass: typeof import('../../traces.js').TraceWriter,
      runtimeHooks?: { onSystem2Chunk?: (chunk: unknown) => Promise<void> | void },
    ) => {
      if (runtimeHooks?.onSystem2Chunk) {
        await runtimeHooks.onSystem2Chunk({
          type: 'text_delta',
          text: 'A long raw draft that should never reach the client first.',
        });
      }

      const traceWriter = new TraceWriterClass(config.workspace_path);
      traceWriter.write({
        trace_id: 'trace-limited-hook-1',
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
        trace_id: 'trace-limited-hook-1',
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

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeOpenAIStreamingResponse(['Stay with me.', '[SPLIT]', 'Please answer me.']),
    );

    const engine = new ClawtiEngine({
      ...makeConfig(),
      system2_api_format: 'openai',
    });

    await engine.run(
      TEST_WORKSPACE_KEY,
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
      {
        onSystem2Chunk(chunk) {
          streamedChunks.push(chunk);
        },
      },
    );

    expect(streamedChunks).toEqual([]);
  });

  it('initializes first-run PG emotion state from card baseline instead of flat 0.5', async () => {
    preparedCardProfile.cardData = {
      ...preparedCardProfile.cardData,
      behavioral_engine: {
        schema_version: '1.0',
        emotion_baseline: {
          joy: 0.32,
          sadness: 0.46,
          anger: 0.12,
          anxiety: 0.58,
          longing: 0.41,
          trust: 0.27,
        },
      },
    };

    const engine = new ClawtiEngine({
      ...makePrimaryConfig(),
      system2_api_format: 'openai',
    });

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-10T10:00:00.000Z',
      },
      {
        userId: 'user-fresh',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(capturedEmotionStateMarkdown).toContain('- joy: 0.320');
    expect(capturedEmotionStateMarkdown).toContain('- sadness: 0.460');
    expect(capturedEmotionStateMarkdown).toContain('- anxiety: 0.580');
    expect(capturedEmotionStateMarkdown).toContain('- trust: 0.270');
    expect(capturedEmotionStateMarkdown).not.toContain('- joy: 0.500');
  });

  it('persists the explicit runtime domain profile into behavior state identity', async () => {
    const engine = new ClawtiEngine(makeConfig());

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello creator mode',
        timestamp: '2026-03-10T10:02:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-creator',
        domainProfile: 'creator_adult',
      },
    );

    const persistedState = behaviorStates.get(stateKey(TEST_WORKSPACE_KEY, 'user-a'));
    expect(persistedState?.identity.domain_profile).toBe('creator_adult');
    expect(persistedState?.identity.session_id).toBe('session-creator');
  });

  it('routes heartbeat through scheduler-only handling without invoking the conversational pipeline', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'heartbeat',
        content: 'tick',
        timestamp: '2026-03-10T10:05:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(pipelineRunMock).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry?.accepted).toBe(true);
    expect(result.kernel_entry?.entry_mode).toBe('scheduler_only');
  });

  it('routes system_event admin_command through s1-only handling without invoking the conversational pipeline', async () => {
    const engine = new ClawtiEngine(makeConfig({
      system1_api_format: 'openai',
    }));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          role: 'assistant',
          tool_calls: [{
            id: 'tool-1',
            type: 'function',
            function: {
              name: 'process_event',
              arguments: JSON.stringify({
                event_classification: { type: 'admin_command', importance: 0.3 },
                emotional_interpretation: { trust: 0.1 },
                cognitive_projection: 'admin command requests an internal context refresh',
                wi_expansion: [],
                impulse_narrative: 'steady',
                memory_consolidation: { should_save: false, summary: '' },
              }),
            },
          }],
        },
        finish_reason: 'tool_calls',
      }],
      usage: { prompt_tokens: 10, completion_tokens: 6 },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })));

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'system_event',
        content: 'apply admin override',
        timestamp: '2026-03-10T10:05:00.000Z',
        metadata: {
          system_event_subtype: 'admin_command',
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(pipelineRunMock).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 's1_only',
      trigger_class: 'system_event',
      system_event_subtype: 'admin_command',
      s1_audit: expect.objectContaining({
        interaction_read: 'admin_command',
      }),
    }));
  });

  it('keeps social_notification internal by default in the PG adapter', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'social_notification',
        content: '[Social] quiet signal',
        timestamp: '2026-03-10T10:05:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(pipelineRunMock).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'state_only',
      trigger_class: 'social_notification',
      social_notification_audit: {
        visibility: 'internal',
        promoted: false,
        delivery_scope: 'none',
      },
    }));
  });

  it('promotes social_notification into constrained visible delivery in the PG adapter', async () => {
    pipelineRunMock.mockImplementationOnce(async () => ({
      trace_id: 'trace-social-visible',
      decision: 'reply',
      actions: [
        { type: 'reply', content: 'first visible ping', delivery_mode: 'burst' },
        { type: 'reply', content: 'second visible ping', delivery_mode: 'burst' },
        { type: 'update_memory', content: 'social echo' },
      ],
      metrics: {
        timestamp: '2026-03-10T10:05:00.000Z',
        trigger: 'social_notification',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply', 'reply', 'update_memory'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: {
        value: 0.8,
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
        event_classification: { type: 'social_notification', importance: 0.6 },
        emotional_interpretation: { joy: 0.1, trust: 0.1 },
        cognitive_projection: 'social update feels worth acknowledging',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy social reply',
      delivery_mode: 'burst',
    }));

    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'social_notification',
        content: '[Social] promoted signal',
        timestamp: '2026-03-10T10:05:00.000Z',
        metadata: {
          social_notification_visibility: 'visible',
          social_notification_delivery_scope: 'minimal',
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(pipelineRunMock).toHaveBeenCalledTimes(1);
    expect(result.actions).toEqual([
      { type: 'reply', content: 'first visible ping', delivery_mode: 'minimal' },
      { type: 'update_memory', content: 'social echo' },
    ]);
    expect(result.delivery_mode).toBe('minimal');
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
      trigger_class: 'social_notification',
      social_notification_audit: {
        visibility: 'visible',
        promoted: true,
        delivery_scope: 'minimal',
      },
    }));
  });

  it('keeps monetization_event subscription_change internal by default in the PG adapter', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'monetization_event',
        content: '[Commerce] subscription changed',
        timestamp: '2026-03-10T10:05:00.000Z',
        metadata: {
          monetization_event_subtype: 'subscription_change',
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(pipelineRunMock).not.toHaveBeenCalled();
    expect(result.actions).toEqual([]);
    expect(result.reply).toBeUndefined();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'state_only',
      trigger_class: 'monetization_event',
      monetization_event_subtype: 'subscription_change',
      monetization_event_audit: {
        acknowledgement_eligible: false,
        delivery_scope: 'none',
      },
    }));
  });

  it('constrains monetization_event tip_received to a single visible acknowledgement in the PG adapter', async () => {
    pipelineRunMock.mockImplementationOnce(async () => ({
      trace_id: 'trace-monetization-tip',
      decision: 'reply',
      actions: [
        { type: 'reply', content: 'first thanks', delivery_mode: 'burst' },
        { type: 'reply', content: 'second thanks', delivery_mode: 'burst' },
        { type: 'update_memory', content: 'tip acknowledged' },
      ],
      metrics: {
        timestamp: '2026-03-10T10:05:00.000Z',
        trigger: 'monetization_event',
        duration_ms: 1,
        system1_ms: 1,
        system2_ms: 1,
        emotion_delta: {},
        wi_activated: 0,
        wi_total: 0,
        actions: ['reply', 'reply', 'update_memory'],
        token_usage: { s1_in: 0, s1_out: 0, s2_in: 0, s2_out: 0 },
        degraded: false,
      },
      impulse: {
        value: 0.8,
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
        event_classification: { type: 'tip_received', importance: 0.6 },
        emotional_interpretation: { joy: 0.1, trust: 0.1 },
        cognitive_projection: 'a small thank-you is enough here',
        wi_expansion: [],
        impulse_narrative: 'warm',
        memory_consolidation: { should_save: false, summary: '' },
      },
      reply: 'legacy monetization reply',
      delivery_mode: 'burst',
    }));

    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'monetization_event',
        content: '[Commerce] tip received',
        timestamp: '2026-03-10T10:05:00.000Z',
        metadata: {
          monetization_event_subtype: 'tip_received',
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'companion_safe',
      },
    );

    expect(pipelineRunMock).toHaveBeenCalledTimes(1);
    expect(result.actions).toEqual([
      { type: 'reply', content: 'first thanks', delivery_mode: 'single' },
      { type: 'update_memory', content: 'tip acknowledged' },
    ]);
    expect(result.delivery_mode).toBe('single');
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
      trigger_class: 'monetization_event',
      monetization_event_subtype: 'tip_received',
      monetization_event_audit: {
        acknowledgement_eligible: true,
        delivery_scope: 'single',
      },
    }));
  });

  it('uses the prepared workspace domain profile when the caller omits one', async () => {
    preparedCardProfile.domainProfile = 'creator_adult';
    const engine = new ClawtiEngine(makeConfig());

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello from inferred domain',
        timestamp: '2026-03-10T10:03:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-inferred',
      },
    );

    const persistedState = behaviorStates.get(stateKey(TEST_WORKSPACE_KEY, 'user-a'));
    expect(persistedState?.identity.domain_profile).toBe('creator_adult');
  });

  it('routes direct_message through the PG limited kernel path with the same audit surface as user_message', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'direct_message',
        content: 'hello there',
        timestamp: '2026-03-10T10:05:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-dm',
        domainProfile: 'companion_safe',
      },
    );

    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: true,
      entry_mode: 'limited',
    }));
    expect(result.kernel_entry?.limited_reply_enforcement).toBeTruthy();
  });

  it('isolates private emotion, memory, and fault scopes by workspace and user', async () => {
    const engine = new ClawtiEngine(makeConfig());

    await engine.run(
      TEST_WORKSPACE_KEY,
      { trigger: 'user_message', content: 'hi from user a', timestamp: new Date().toISOString() },
      { userId: 'user-a', characterId: 'char-a', domainProfile: 'companion_safe' },
    );
    await engine.run(
      TEST_WORKSPACE_KEY,
      { trigger: 'user_message', content: 'hi from user b', timestamp: new Date().toISOString() },
      { userId: 'user-b', characterId: 'char-a', domainProfile: 'companion_safe' },
    );

    expect(new Set(emotionScopeKeys)).toEqual(
      new Set([
        `${TEST_WORKSPACE_KEY}::user:user-a`,
        `${TEST_WORKSPACE_KEY}::user:user-b`,
      ]),
    );
    expect(new Set(structuredMemoryScopeKeys)).toEqual(
      new Set([
        `${TEST_WORKSPACE_KEY}::user:user-a`,
        `${TEST_WORKSPACE_KEY}::user:user-b`,
      ]),
    );
    expect(new Set(faultScopeKeys)).toEqual(
      new Set([
        `${TEST_WORKSPACE_KEY}::user:user-a`,
        `${TEST_WORKSPACE_KEY}::user:user-b`,
      ]),
    );
  });

  it('materializes identity, soul, card_data, and preset into the runtime workspace before pipeline execution', async () => {
    preparedCardProfile = {
      identity: '# Identity: Soulvai2 Regression Persona\n',
      soul: '# Soul: speaks carefully\n',
      cardData: {
        character_name: 'Soulvai2 Regression Persona',
        system_prompt: 'Use imported persona data.',
        mes_example: '<START> hi there',
        scenario: 'Test imported scenario',
      },
      preset: {
        source_name: 'db-preset',
        system_prefix: 'preset-prefix',
      },
      domainProfile: 'creator_adult',
    };
    const engine = new ClawtiEngine(makeConfig());

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello materialization',
        timestamp: '2026-03-10T10:04:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-materialization',
      },
    );

    expect(capturedWorkspaceMaterialization).toEqual({
      identity: '# Identity: Soulvai2 Regression Persona\n',
      soul: '# Soul: speaks carefully\n',
      cardData: {
        character_name: 'Soulvai2 Regression Persona',
        system_prompt: 'Use imported persona data.',
        mes_example: '<START> hi there',
        scenario: 'Test imported scenario',
      },
      preset: {
        source_name: 'db-preset',
        system_prefix: 'preset-prefix',
      },
    });
  });

  it('reads the collective snapshot and appends bounded collective events without raw private chat content', async () => {
    const engine = new ClawtiEngine(makeConfig());

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'this raw private message must not leak',
        timestamp: '2026-03-11T04:05:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-collective',
        domainProfile: 'companion_safe',
      },
    );

    expect(collectiveSnapshotKeys).toEqual([TEST_WORKSPACE_KEY]);
    expect(collectiveEvents).toHaveLength(1);
    expect(collectiveEvents[0]).toEqual(expect.objectContaining({
      workspace_key: TEST_WORKSPACE_KEY,
      actor_user_id: 'user-a',
      event_type: 'chat_turn_summary',
      visibility: 'workspace',
    }));
    expect(JSON.stringify(collectiveEvents[0]?.payload ?? {})).not.toContain(
      'this raw private message must not leak',
    );
  });

  it('runs the public-life bridge during normal chat when kernel entry allows side effects', async () => {
    const engine = new ClawtiEngine(makePrimaryConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello public life',
        timestamp: '2026-03-10T10:06:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-public-life',
        domainProfile: 'creator_adult',
      },
    );

    expect(result.kernel_entry?.entry_mode).toBe('full');
    expect(result.public_life_bridge).toEqual({
      public_life: {
        created_offer: true,
        created_dispatch: true,
        created_retelling_hook: true,
      },
      retelling: {
        consumed_pending_hook: false,
      },
    });
    expect(runBehaviorPublicLifeBridgeMock).toHaveBeenCalledTimes(1);
    expect(runBehaviorPublicLifeBridgeMock.mock.calls[0]?.[0]).toEqual({
      runtimeStore: expect.any(Object),
      publicLifeStore: expect.any(Object),
      payload: {
        tenant_id: TEST_WORKSPACE_KEY,
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-chat-history',
        domain_profile: 'creator_adult',
        commissioning_state: 'provisional_active',
        event: {
          type: 'user_message',
          content: 'hello public life',
          timestamp: '2026-03-10T10:06:00.000Z',
        },
        s1_output: expect.objectContaining({
          event_interpretation: expect.objectContaining({
            primary_meaning: 'gentle reconnection',
          }),
          behavior_hint: expect.objectContaining({
            stance: 'soft_approach',
          }),
        }),
      },
    });
    const persisted = persistObservabilityMock.mock.calls[0]?.[0] as {
      traceRecord?: {
        public_life_bridge?: unknown;
      } | null;
    };
    expect(persisted.traceRecord?.public_life_bridge).toEqual(result.public_life_bridge);
  });

  it('persists full_path_evidence for PG full-path chat', async () => {
    const engine = new ClawtiEngine({
      ...makePrimaryConfig(),
      full_path_behavior_context_view: true,
      explicit_segment_contract: true,
    });

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'stay with me for a bit',
        timestamp: '2026-03-31T10:00:00.000Z',
        metadata: {
          request_behavior_overlay: {
            relationship: {
              effective_level: 4,
              warmth_boosted: true,
              xp: 120,
              level: 2,
            },
            installed_skills: ['writing-assistant'],
            active_scenario: { id: 'date-together', name: 'date-together' },
          },
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-full-path-evidence',
        domainProfile: 'companion_safe',
      },
    );

    const persisted = persistObservabilityMock.mock.calls[0]?.[0] as {
      traceRecord?: {
        stage_envelope?: {
          full_path_evidence?: {
            delivery_projection?: { segment_source?: string | null };
          };
        };
      } | null;
    };

    expect(result.kernel_entry?.entry_mode).toBe('full');
    expect(persisted.traceRecord?.stage_envelope?.full_path_evidence).toBeDefined();
    expect(persisted.traceRecord?.stage_envelope?.full_path_evidence?.delivery_projection?.segment_source).toBe('explicit');
  });

  it('records behavior_runtime_context in PG full_path_evidence prompt context', async () => {
    const engine = new ClawtiEngine({
      ...makePrimaryConfig(),
      full_path_behavior_context_view: true,
    });

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'stay with me for a bit',
        timestamp: '2026-03-31T10:00:00.000Z',
        metadata: {
          request_behavior_overlay: {
            relationship: {
              effective_level: 4,
              warmth_boosted: true,
              xp: 120,
              level: 2,
            },
          },
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-full-path-context',
        domainProfile: 'companion_safe',
      },
    );

    const persisted = persistObservabilityMock.mock.calls[0]?.[0] as {
      traceRecord?: {
        stage_envelope?: {
          full_path_evidence?: {
            prompt_context?: { behavior_runtime_context?: string | null };
          };
        };
      } | null;
    };

    expect(
      persisted.traceRecord?.stage_envelope?.full_path_evidence?.prompt_context?.behavior_runtime_context,
    ).toContain('Behavior runtime supplement');
  });

  it('persists verbose per-field audit witnesses for PG full-path chat when enabled', async () => {
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const engine = new ClawtiEngine({
      ...makePrimaryConfig(),
      full_path_behavior_context_view: true,
      field_audit_mode: 'verbose',
      field_audit_log_to_stdout: true,
    });

    await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'stay with me for a bit',
        timestamp: '2026-03-31T10:00:00.000Z',
        metadata: {
          request_behavior_overlay: {
            relationship: {
              effective_level: 4,
              warmth_boosted: true,
              xp: 120,
              level: 2,
            },
            installed_skills: ['writing-assistant'],
            active_scenario: { id: 'date-together', name: 'date-together' },
          },
        },
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-field-audit',
        domainProfile: 'companion_safe',
      },
    );

    const persisted = persistObservabilityMock.mock.calls[0]?.[0] as {
      traceRecord?: {
        stage_envelope?: {
          full_path_evidence?: {
            field_audit?: {
              mode: string;
              summary: { total_fields: number };
              witnesses: Array<{
                field: string;
                verdict: string;
                consumed_by: string[];
                observations: Array<{ phase: string }>;
              }>;
            };
          };
        };
      } | null;
    };

    expect(
      persisted.traceRecord?.stage_envelope?.full_path_evidence?.field_audit?.mode,
    ).toBe('verbose');
    expect(
      persisted.traceRecord?.stage_envelope?.full_path_evidence?.field_audit?.summary.total_fields,
    ).toBeGreaterThan(20);
    expect(
      persisted.traceRecord?.stage_envelope?.full_path_evidence?.field_audit?.witnesses,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          field: 'relationship_profile.power_dynamic',
          verdict: 'verified',
          consumed_by: expect.arrayContaining(['prompt_context.behavior_runtime_context']),
        }),
        expect.objectContaining({
          field: 'transport.first_visible_token',
          verdict: 'verified',
        }),
        expect.objectContaining({
          field: 'threshold_overrides.trigger_closure',
          verdict: 'expected_empty',
          observations: expect.arrayContaining([
            expect.objectContaining({ phase: 'compute' }),
          ]),
        }),
      ]),
    );
    expect(
      infoSpy.mock.calls.some(([message]) =>
        typeof message === 'string' && message.includes('[field-audit]')
      ),
    ).toBe(true);
  });

  it('can run the public-life bridge from canary mode when explicitly enabled', async () => {
    const engine = new AlanBotEngine({
      ...makeConfig(),
      behavior_public_life_side_effects_mode: 'on',
    });

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello canary public life',
        timestamp: '2026-03-10T10:07:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-public-life-canary',
        domainProfile: 'creator_adult',
      },
    );

    expect(result.kernel_entry?.entry_mode).toBe('limited');
    expect(result.kernel_entry?.capabilities?.public_life_side_effects_allowed).toBe(true);
    expect(result.public_life_bridge).toEqual({
      public_life: {
        created_offer: true,
        created_dispatch: true,
        created_retelling_hook: true,
      },
      retelling: {
        consumed_pending_hook: false,
      },
    });
    expect(runBehaviorPublicLifeBridgeMock).toHaveBeenCalledTimes(1);
  });

  it('exports AlanBotEngine as the canonical soulvai2 adapter name', () => {
    expect(AlanBotEngine).toBe(ClawtiEngine);
    expect(CanonicalAlanBotEngine).toBe(AlanBotEngine);
  });

  it('keeps runtime control-plane debug aligned with workspace-backed bootstrap metadata', async () => {
    preparedCardProfile.domainProfile = 'companion_safe';
    preparedCardProfile.publicProfilePackageClass = 'creator_twin';
    preparedCardProfile.publicProfileExternalAgentIdentity = {
      did: 'did:wba:soulvai2.ai:debug',
      handle: 'debug.soulvai2.ai',
      provider: 'soulvai2',
      public_profile_url: 'https://debug.soulvai2.ai',
      mailbox_address: 'debug@soulvai2.ai',
      verification_method: 'did-wba',
      status: 'linked',
    };
    const engine = new ClawtiEngine(makeConfig());

    const debug = await engine.getBehaviorRuntimeControlPlaneDebug({
      workspace_key: TEST_WORKSPACE_KEY,
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-debug',
      domain_profile: 'companion_safe',
    });

    expect(debug.package_source.package_class).toBe('creator_twin');
    expect(debug.package_source.runtime_domain_profile).toBe('companion_safe');
    expect(debug.package_source.external_agent_identity?.handle).toBe('debug.soulvai2.ai');
    expect(debug.policy_resolution.runtime_domain_profile).toBe('companion_safe');
  });

  it('rejects limited entry when product scope does not provide a character identity', async () => {
    const engine = new ClawtiEngine(makeConfig());

    const result = await engine.run(
      TEST_WORKSPACE_KEY,
      {
        trigger: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-10T10:05:00.000Z',
      },
      {
        userId: 'user-a',
      },
    );

    expect(pipelineRunMock).not.toHaveBeenCalled();
    expect(runBehaviorPublicLifeBridgeMock).not.toHaveBeenCalled();
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['runtime_state_unavailable'],
      delivery_audit: expect.objectContaining({
        outcome: 'dropped_before_delivery',
      }),
      domain_policy: expect.objectContaining({
        domain_profile: 'companion_safe',
        boundary_blocked: false,
      }),
    }));
    expect(result.decision).toBe('suppress');
    expect(result.reply).toBeUndefined();
    expect(result.actions).toEqual([]);
    expect(result.segments).toEqual([]);
    expect(persistChatTurnMock).not.toHaveBeenCalled();
    expect(persistObservabilityMock).not.toHaveBeenCalled();
  });
});
