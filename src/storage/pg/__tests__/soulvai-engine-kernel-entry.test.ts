import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
  type AlanConfig,
} from '../../../types/actions.js';

const pipelineRunMock = vi.fn();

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

vi.mock('../emotion-state-pg.js', () => ({
  EmotionStatePgStoreAsync: class {
    private cache = new Map<string, typeof defaultEmotionSnapshot | null>();

    async preload(workspaceKey: string): Promise<void> {
      this.cache.set(workspaceKey, null);
    }
    read(workspaceKey: string) {
      return this.cache.get(workspaceKey) ?? null;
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

vi.mock('../chat-history-pg.js', () => ({
  ChatHistoryPgStoreAsync: class {
    async preload(): Promise<void> {}
  },
}));

vi.mock('../wi-store-pg.js', () => ({
  WIStorePgSync: class {
    async preload(): Promise<void> {}
  },
}));

vi.mock('../memory-pg.js', () => ({
  StructuredMemoryPgStore: class {
    constructor(_workspaceKey: string) {}
    async preload(): Promise<void> {}
    autoCloseCommitmentFromUserMessage(): null {
      return null;
    }
    addEpisode(): void {}
    ingest(): void {}
  },
}));

vi.mock('../card-data-pg.js', () => ({
  prepareCardDataFromPg: async (workspacePath: string) => {
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
    fs.writeFileSync(path.join(workspacePath, 'IDENTITY.md'), '# Soulvai\n', 'utf-8');
    fs.writeFileSync(path.join(workspacePath, 'SOUL.md'), '# Soul\n', 'utf-8');
    fs.writeFileSync(
      path.join(workspacePath, 'internal', 'card-data.json'),
      JSON.stringify({
        character_name: 'Soulvai',
        system_prompt: 'normal character',
        mes_example: '<START> hi',
      }, null, 2),
      'utf-8',
    );
  },
}));

vi.mock('../../emotion-state.js', () => ({
  EmotionStateStore: class {
    read() {
      return structuredClone(defaultEmotionSnapshot);
    }
  },
}));

vi.mock('../../../coordinator/pipeline.js', () => ({
  Pipeline: class {
    constructor(private readonly config: { workspace_path: string }) {}

    async run(event: {
      trigger: 'user_message' | 'direct_message';
      content: string;
      timestamp: string;
      metadata?: Record<string, unknown>;
    }) {
      return pipelineRunMock(this.config, event);
    }
  },
}));

import { SoulvaiEngine } from '../soulvai-engine.js';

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
    agent_id: 'soulvai-kernel-entry-test',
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

describe('SoulvaiEngine kernel-entry audit', () => {
  beforeEach(() => {
    pipelineRunMock.mockReset();
    pipelineRunMock.mockImplementation(async (_config, event) => ({
      trace_id: 'trace-soulvai-1',
      decision: 'reply',
      actions: [{ type: 'reply', content: 'hello', delivery_mode: 'single' }],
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
      reply: 'hello',
    }));
  });

  it('attaches a reject kernel-entry audit to compatibility runs', async () => {
    const engine = new SoulvaiEngine(makeConfig());

    const result = await engine.run('ws-1', {
      trigger: 'user_message',
      content: 'hello there',
      timestamp: '2026-03-10T10:20:00.000Z',
    });

    expect(result.kernel_entry).toEqual({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['runtime_state_unavailable', 'planner_contract_unavailable'],
    });
    expect(pipelineRunMock).toHaveBeenCalledTimes(1);
    expect(pipelineRunMock.mock.calls[0]?.[1]?.metadata?.kernel_entry).toEqual(result.kernel_entry);
  });
});
