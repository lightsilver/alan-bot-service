import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventInterpretationOutput } from '../../../behavior/event-processor/index.js';
import type { RuntimeState } from '../../../behavior/state/types.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
  type AlanConfig,
} from '../../../types/actions.js';

const behaviorStates = new Map<string, RuntimeState>();
const offers = new Map<string, Record<string, unknown>>();
const dispatchInstances = new Map<string, Record<string, unknown>>();
const placements = new Map<string, Record<string, unknown>>();
const hooks = new Map<string, Record<string, unknown>>();
const alanProfiles = new Map<string, {
  identity: string;
  soul: string;
  card_data: Record<string, unknown>;
  preset: Record<string, unknown> | null;
  agent_id?: string | null;
  agent_metadata?: Record<string, unknown> | null;
}>();
const agentMetadataById = new Map<string, Record<string, unknown> | null>();
const applyUnansweredBudgetSuppressionMock = vi.fn();
const enqueueClawtiProactiveMessageMock = vi.fn();
const getClawtiProactivePolicyMock = vi.fn();
const getClawtiProactivePolicyAuditMock = vi.fn();
const getClawtiProactivePolicyInfoMock = vi.fn();
const getClawtiProactiveRuntimeStateMock = vi.fn();
const getClawtiProactiveStatusMock = vi.fn();
const listClawtiProactiveMessagesMock = vi.fn();
const listClawtiProactivePolicyTemplatesMock = vi.fn();
const markClawtiProactiveReadMock = vi.fn();
const muteClawtiProactiveMessageMock = vi.fn();
const recordClawtiProactiveSendStateMock = vi.fn();
const resetClawtiProactivePolicyMock = vi.fn();
const resetClawtiUnansweredProactiveBudgetMock = vi.fn();
const setClawtiProactiveLastTriggerAtMock = vi.fn();
const setClawtiProactiveTypingMock = vi.fn();
const updateClawtiProactivePolicyMock = vi.fn();
const applyClawtiProactivePolicyTemplateMock = vi.fn();

function scopeKey(workspaceKey: string, userId: string): string {
  return `${workspaceKey}:${userId}`;
}

function sortByCreatedAt<T extends { created_at: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

async function handleQuery(
  text: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  const sql = text.replace(/\s+/g, ' ').trim().toLowerCase();

  if (
    sql === 'begin'
    || sql === 'commit'
    || sql === 'rollback'
    || sql.startsWith('create table')
    || sql.startsWith('create index')
  ) {
    return [];
  }

  if (
    sql.startsWith('create table')
    || sql.startsWith('create index')
  ) {
    return [];
  }

  if (sql.includes('from clawti.alan_profile')) {
    const workspaceKey = String(params[0] ?? '');
    const row = alanProfiles.get(workspaceKey);
    return row ? [structuredClone(row)] : [];
  }

  if (sql.startsWith('update clawti.alan_profile')) {
    const workspaceKey = String(params[0] ?? '');
    const preset = JSON.parse(String(params[1] ?? '{}')) as Record<string, unknown>;
    const existing = alanProfiles.get(workspaceKey);
    if (existing) {
      alanProfiles.set(workspaceKey, {
        ...existing,
        preset,
      });
    }
    return [];
  }

  if (sql.startsWith('update clawti.vibe_agent')) {
    const agentId = String(params[0] ?? '');
    const metadata = JSON.parse(String(params[1] ?? '{}')) as Record<string, unknown>;
    agentMetadataById.set(agentId, metadata);
    for (const [workspaceKey, profile] of alanProfiles.entries()) {
      if (profile.agent_id === agentId) {
        alanProfiles.set(workspaceKey, {
          ...profile,
          agent_metadata: metadata,
        });
      }
    }
    return [];
  }

  if (sql.startsWith('select id::text as id from clawti.vibe_agent')) {
    const workspaceKey = String(params[0] ?? '');
    const row = alanProfiles.get(workspaceKey);
    return row?.agent_id ? [{ id: row.agent_id }] : [];
  }

  if (sql.startsWith('select state from clawti.alan_behavior_state')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = behaviorStates.get(scopeKey(workspaceKey, userId));
    return state ? [{ state: structuredClone(state) }] : [];
  }

  if (sql.startsWith('insert into clawti.alan_behavior_state')) {
    const workspaceKey = String(params[0] ?? '');
    const userId = String(params[1] ?? '');
    const state = JSON.parse(String(params[2] ?? '{}')) as RuntimeState;
    behaviorStates.set(scopeKey(workspaceKey, userId), state);
    return [];
  }

  if (sql.startsWith('select id::text as id, last_message_at, updated_at from clawti.vibe_conversation')) {
    return [];
  }

  if (sql.startsWith('insert into clawti.vibe_conversation')) {
    return [];
  }

  if (sql.startsWith('insert into clawti.vibe_message')) {
    return [];
  }

  if (sql.startsWith('insert into clawti.public_life_offers')) {
    offers.set(String(params[0] ?? ''), {
      offer_id: String(params[0] ?? ''),
      workspace_key: String(params[1] ?? ''),
      character_id: String(params[2] ?? ''),
      user_id: String(params[3] ?? ''),
      offer_type: params[4],
      status: params[5],
      created_at: String(params[6] ?? ''),
      expires_at: String(params[7] ?? ''),
      dispatch_intent: String(params[8] ?? ''),
      intent_summary: String(params[9] ?? ''),
      candidate_hubs: JSON.parse(String(params[10] ?? '[]')) as unknown,
      tone_profile: params[11],
      user_visible_pitch: String(params[12] ?? ''),
      shadow_ref: params[13],
      public_identity_handle: params[14],
    });
    return [];
  }

  if (sql.startsWith('insert into clawti.public_life_dispatch_instances')) {
    dispatchInstances.set(String(params[0] ?? ''), {
      dispatch_instance_id: String(params[0] ?? ''),
      workspace_key: String(params[1] ?? ''),
      character_id: String(params[2] ?? ''),
      user_id: String(params[3] ?? ''),
      source_offer_id: String(params[4] ?? ''),
      dispatch_type: params[5],
      status: params[6],
      created_at: String(params[7] ?? ''),
      started_at: params[8],
      completed_at: params[9],
      dispatch_intent: String(params[10] ?? ''),
      intent_summary: String(params[11] ?? ''),
      candidate_hubs: JSON.parse(String(params[12] ?? '[]')) as unknown,
      selected_hub: params[13],
      public_shadow_id: params[14],
      outcome_level: params[15],
      primary_outcome_id: params[16],
      created_from: params[17],
    });
    return [];
  }

  if (sql.startsWith('select workspace_key, character_id, user_id from clawti.public_life_dispatch_instances')) {
    const instance = dispatchInstances.get(String(params[0] ?? ''));
    if (!instance) return [];
    return [{
      workspace_key: instance.workspace_key,
      character_id: instance.character_id,
      user_id: instance.user_id,
    }];
  }

  if (sql.startsWith('insert into clawti.public_life_plaza_placements')) {
    placements.set(String(params[0] ?? ''), {
      placement_id: String(params[0] ?? ''),
      dispatch_instance_id: String(params[1] ?? ''),
      workspace_key: String(params[2] ?? ''),
      character_id: String(params[3] ?? ''),
      user_id: String(params[4] ?? ''),
      plaza_id: String(params[5] ?? ''),
      visibility_state: params[6],
    });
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
    const existing = hooks.get(String(params[0] ?? ''));
    if (existing) {
      hooks.set(String(params[0] ?? ''), {
        ...existing,
        consumed: true,
      });
    }
    return [];
  }

  if (sql.includes('from clawti.public_life_offers')) {
    const workspaceKey = String(params[0] ?? '');
    const characterId = String(params[1] ?? '');
    const userId = String(params[2] ?? '');
    return sortByCreatedAt(
      [...offers.values()].filter(
        (row) => row.workspace_key === workspaceKey
          && row.character_id === characterId
          && row.user_id === userId,
      ) as Array<Record<string, unknown> & { created_at: string }>,
    );
  }

  if (sql.includes('from clawti.public_life_dispatch_instances')) {
    const workspaceKey = String(params[0] ?? '');
    const characterId = String(params[1] ?? '');
    const userId = String(params[2] ?? '');
    return sortByCreatedAt(
      [...dispatchInstances.values()].filter(
        (row) => row.workspace_key === workspaceKey
          && row.character_id === characterId
          && row.user_id === userId,
      ) as Array<Record<string, unknown> & { created_at: string }>,
    );
  }

  if (sql.includes('from clawti.public_life_plaza_placements')) {
    const workspaceKey = String(params[0] ?? '');
    const characterId = String(params[1] ?? '');
    const userId = String(params[2] ?? '');
    return [...placements.values()]
      .filter(
        (row) => row.workspace_key === workspaceKey
          && row.character_id === characterId
          && row.user_id === userId,
      )
      .sort((a, b) => String(a.placement_id).localeCompare(String(b.placement_id)));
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

  if (sql.includes('alan_goal_config') || sql.includes('alan_goal_user_state') || sql.includes('alan_goal_state')) {
    return [];
  }

  // Catch-all for queries that don't need specific mock data in this test scope
  if (sql.startsWith('select') || sql.startsWith('insert into clawti.alan_private_emotion') || sql.startsWith('insert into clawti.alan_goal')) {
    return [];
  }

  throw new Error(`Unhandled query in clawti-engine behavior test: ${text}`);
}

const clawtiQueryMock = vi.fn(
  async (text: string, params?: unknown[]) => handleQuery(text, params),
);
const clawtiQueryOneMock = vi.fn(
  async (text: string, params?: unknown[]) => {
    const rows = await handleQuery(text, params);
    return rows[0] ?? null;
  },
);

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args as Parameters<typeof clawtiQueryMock>),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args as Parameters<typeof clawtiQueryOneMock>),
  getClawtiPool: () => ({
    connect: async () => ({
      query: async (text: string, params?: unknown[]) => {
        const sql = text.replace(/\s+/g, ' ').trim().toLowerCase();
        if (sql.includes('pg_try_advisory_lock')) {
          return { rows: [{ acquired: true }] };
        }
        if (sql.includes('pg_advisory_unlock')) {
          return { rows: [{ released: true }] };
        }
        return { rows: await handleQuery(text, params) };
      },
      release: () => undefined,
    }),
  }),
}));

vi.mock('../proactive-pg.js', () => ({
  applyUnansweredBudgetSuppression: (...args: unknown[]) =>
    applyUnansweredBudgetSuppressionMock(...args),
  enqueueClawtiProactiveMessage: (...args: unknown[]) =>
    enqueueClawtiProactiveMessageMock(...args),
  evaluateClawtiProactiveNow: vi.fn(),
  getClawtiProactivePolicy: (...args: unknown[]) =>
    getClawtiProactivePolicyMock(...args),
  getClawtiProactivePolicyAudit: (...args: unknown[]) =>
    getClawtiProactivePolicyAuditMock(...args),
  getClawtiProactivePolicyInfo: (...args: unknown[]) =>
    getClawtiProactivePolicyInfoMock(...args),
  getClawtiProactiveRuntimeState: (...args: unknown[]) =>
    getClawtiProactiveRuntimeStateMock(...args),
  getClawtiProactiveStatus: (...args: unknown[]) =>
    getClawtiProactiveStatusMock(...args),
  listClawtiProactiveMessages: (...args: unknown[]) =>
    listClawtiProactiveMessagesMock(...args),
  listClawtiProactivePolicyTemplates: (...args: unknown[]) =>
    listClawtiProactivePolicyTemplatesMock(...args),
  markClawtiProactiveRead: (...args: unknown[]) =>
    markClawtiProactiveReadMock(...args),
  muteClawtiProactiveMessage: (...args: unknown[]) =>
    muteClawtiProactiveMessageMock(...args),
  recordClawtiProactiveSendState: (...args: unknown[]) =>
    recordClawtiProactiveSendStateMock(...args),
  resetClawtiProactivePolicy: (...args: unknown[]) =>
    resetClawtiProactivePolicyMock(...args),
  resetClawtiUnansweredProactiveBudget: (...args: unknown[]) =>
    resetClawtiUnansweredProactiveBudgetMock(...args),
  setClawtiProactiveLastTriggerAt: (...args: unknown[]) =>
    setClawtiProactiveLastTriggerAtMock(...args),
  setClawtiProactiveTyping: (...args: unknown[]) =>
    setClawtiProactiveTypingMock(...args),
  updateClawtiProactivePolicy: (...args: unknown[]) =>
    updateClawtiProactivePolicyMock(...args),
  applyClawtiProactivePolicyTemplate: (...args: unknown[]) =>
    applyClawtiProactivePolicyTemplateMock(...args),
}));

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
    agent_id: 'clawti-engine-test',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
    public_profile_package_class: 'creator_twin',
    public_profile_domain_profile: 'creator_adult',
  };
}

function makeInterpretation(): EventInterpretationOutput {
  return {
    event_interpretation: {
      timing_read: 'steady',
      interaction_read: 'open',
      primary_meaning: 'gentle reconnection',
      significance: 72,
    },
    signals: {
      warmth: 76,
      engagement: 68,
      repair: 12,
      boundary: 10,
    },
    affect_delta_hint: {
      valence: 8,
      arousal: 4,
      tags: { curious: 12 },
    },
    relationship_delta_hint: {
      trust: 4,
      safety: 3,
      rupture_load: -2,
      interaction_momentum: 8,
      initiative_habit: 1,
    },
    behavior_hint: {
      stance: 'soft_approach',
      urgency: 24,
      reply_pressure: 'low',
      delivery_bias: 'short_split',
      await_reply_from_user: true,
    },
  };
}

describe('ClawtiEngine behavior/runtime integration', () => {
  beforeEach(() => {
    behaviorStates.clear();
    offers.clear();
    dispatchInstances.clear();
    placements.clear();
    hooks.clear();
    alanProfiles.clear();
    agentMetadataById.clear();
    clawtiQueryMock.mockClear();
    clawtiQueryOneMock.mockClear();
    applyUnansweredBudgetSuppressionMock.mockReset();
    enqueueClawtiProactiveMessageMock.mockReset();
    getClawtiProactivePolicyMock.mockReset();
    getClawtiProactivePolicyAuditMock.mockReset();
    getClawtiProactivePolicyInfoMock.mockReset();
    getClawtiProactiveRuntimeStateMock.mockReset();
    getClawtiProactiveStatusMock.mockReset();
    listClawtiProactiveMessagesMock.mockReset();
    listClawtiProactivePolicyTemplatesMock.mockReset();
    markClawtiProactiveReadMock.mockReset();
    muteClawtiProactiveMessageMock.mockReset();
    recordClawtiProactiveSendStateMock.mockReset();
    resetClawtiProactivePolicyMock.mockReset();
    resetClawtiUnansweredProactiveBudgetMock.mockReset();
    setClawtiProactiveLastTriggerAtMock.mockReset();
    setClawtiProactiveTypingMock.mockReset();
    updateClawtiProactivePolicyMock.mockReset();
    applyClawtiProactivePolicyTemplateMock.mockReset();
    applyUnansweredBudgetSuppressionMock.mockImplementation(({ runtimeState, nowIso, bootstrapMode }) => {
      if (bootstrapMode === 'guest_light') {
        return { allowed: true, updatedState: {}, consumesBudget: false };
      }
      const unansweredCount = runtimeState?.unanswered_proactive_count ?? 0;
      const lastReplyAt = runtimeState?.last_user_reply_at;
      if (unansweredCount >= 2 && lastReplyAt === '2026-03-20T00:00:00.000Z' && nowIso === '2026-03-20T12:00:00.000Z') {
        return { allowed: false, reason: 'backoff_pending (12.0h / 24h)', updatedState: {}, consumesBudget: false };
      }
      return {
        allowed: true,
        updatedState: {
          unanswered_proactive_count: unansweredCount + 1,
          last_proactive_sent_at: nowIso,
          unanswered_window_start_at: runtimeState?.unanswered_window_start_at ?? nowIso,
        },
        consumesBudget: bootstrapMode !== 'guest_light',
      };
    });
    recordClawtiProactiveSendStateMock.mockResolvedValue(undefined);
    resetClawtiUnansweredProactiveBudgetMock.mockResolvedValue(undefined);
    alanProfiles.set('ws-1', {
      agent_id: 'agent-ws-1',
      identity: '# Creator Twin',
      soul: '# Soul',
      card_data: {
        character_name: 'Ella',
        system_prompt: 'creator twin',
        mes_example: '<START> hi',
      },
      preset: null,
      agent_metadata: null,
    });
  });


  it('does not reset unanswered proactive budget when kernel entry rejects user_message', async () => {
    const engine = new ClawtiEngine({
      ...makeConfig(),
      behavior_kernel_entry_mode: 'off',
    });

    const result = await engine.run(
      'ws-1',
      {
        trigger: 'user_message',
        content: 'hello there',
        timestamp: '2026-03-20T12:00:00.000Z',
      },
      {
        userId: 'user-a',
        characterId: 'char-a',
        sessionId: 'session-1',
        domainProfile: 'creator_adult',
      },
    );

    expect(result.decision).toBe('suppress');
    expect(result.reply).toBeUndefined();
    expect(result.actions).toEqual([]);
    expect(result.segments).toEqual([]);
    expect(result.kernel_entry).toEqual(expect.objectContaining({
      accepted: false,
      entry_mode: 'reject',
      reject_reasons: ['mode_disabled'],
    }));
    expect(resetClawtiUnansweredProactiveBudgetMock).not.toHaveBeenCalled();
  });

  it('persists runtime state and public-life records across engine recreation', async () => {
    const engineA = new ClawtiEngine(makeConfig());
    const state = await engineA.getBehaviorRuntimeState({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    const initialTrust = state.relationship_profile.trust_score;

    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engineA.saveBehaviorRuntimeState({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      state,
    });

    const result = await engineA.runBehaviorPublicLifeBridge({
      workspace_key: 'ws-1',
      tenant_id: 'ignored-by-clawti-engine',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      commissioning_state: 'validated_active',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });
    expect(result.public_life.created_offer).toBe(true);
    expect(result.public_life.created_dispatch).toBe(true);
    expect(result.public_life.created_retelling_hook).toBe(true);
    expect(result.retelling.consumed_pending_hook).toBe(false);

    const profileA = await engineA.getPublicProfile({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
    });
    const plazaA = await engineA.getPlazaReadModel({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
    });

    expect(profileA.public_presence_summary).toEqual(expect.objectContaining({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    }));
    expect(plazaA.plazas).toHaveLength(1);
    expect(plazaA.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    const engineB = new ClawtiEngine(makeConfig());
    const stateB = await engineB.getBehaviorRuntimeState({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-2',
      domain_profile: 'creator_adult',
    });
    const profileB = await engineB.getPublicProfile({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
    });
    const plazaB = await engineB.getPlazaReadModel({
      workspace_key: 'ws-1',
      character_id: 'char-a',
      user_id: 'user-a',
    });

    expect(stateB.identity.session_id).toBe('session-2');
    expect(stateB.relationship_profile.trust_score).toBe(initialTrust + 4);
    expect(stateB.relationship_profile.safety_score).toBe(87);
    expect(stateB.relationship_profile.rupture_load).toBe(6);
    expect(stateB.goal_stack.turn_goals).toEqual(['propose_public_dispatch']);
    expect(profileB.public_presence_summary).toEqual(profileA.public_presence_summary);
    expect(plazaB.plazas).toHaveLength(1);
    expect(plazaB.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');
  });

  it('prefers workspace-backed public-profile bootstrap metadata over static config defaults', async () => {
    alanProfiles.set('ws-profile-bootstrap', {
      agent_id: 'agent-ws-profile-bootstrap',
      identity: '# Companion Identity',
      soul: '# Companion Soul',
      card_data: {
        character_name: 'Mina',
        system_prompt: 'companion profile',
        mes_example: '<START> hello',
      },
      preset: {
        runtime_domain_profile: 'companion_safe',
        public_profile_package_class: 'creator_twin',
        public_profile_external_agent_identity: {
          did: 'did:wba:soulvai2.ai:mina',
          handle: 'mina.soulvai2.ai',
          provider: 'soulvai2',
          public_profile_url: 'https://mina.soulvai2.ai',
          mailbox_address: 'mina@soulvai2.ai',
          verification_method: 'did-wba',
          status: 'linked',
        },
      },
      agent_metadata: null,
    });

    const engine = new ClawtiEngine({
      ...makeConfig(),
      public_profile_package_class: 'standard_character',
      public_profile_domain_profile: 'creator_adult',
      public_profile_external_agent_identity: undefined,
    });
    const debug = await engine.getPublicProfileControlPlaneDebug({
      workspace_key: 'ws-profile-bootstrap',
      character_id: 'char-profile',
    });

    expect(debug.package_source.package_class).toBe('creator_twin');
    expect(debug.package_source.runtime_domain_profile).toBe('companion_safe');
    expect(debug.package_source.external_agent_identity?.handle).toBe('mina.soulvai2.ai');
    expect(debug.policy_resolution.runtime_domain_profile).toBe('companion_safe');
  });

  it('runs generated proactive sends through proactive_authorized instead of heartbeat', async () => {
    const engine = new ClawtiEngine(makeConfig());
    getClawtiProactivePolicyMock.mockResolvedValue({
      template_id: 'companion_default',
      cooldown_hours_by_type: {
        emotion: 4,
        idle: 8,
        night_checkin: 12,
        commitment_due: 2,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
      updated_at: '2026-03-14T14:05:00.000Z',
    });
    getClawtiProactiveRuntimeStateMock.mockResolvedValue({});
    setClawtiProactiveTypingMock.mockResolvedValue(undefined);
    setClawtiProactiveLastTriggerAtMock.mockResolvedValue(undefined);
    enqueueClawtiProactiveMessageMock.mockImplementation(async ({ message }) => ({
      id: 'msg-proactive-1',
      createdAt: '2026-03-14T14:05:00.000Z',
      isRead: false,
      isMuted: false,
      ...message,
    }));

    vi.spyOn(engine as any, 'getProactiveCharacterSettings').mockResolvedValue({
      enabled: true,
      expressiveness: 50,
    });
    vi.spyOn(engine, 'evaluateProactiveNow').mockResolvedValue({
      now_iso: '2026-03-14T14:05:00.000Z',
      local_hour: 20,
      hours_since_last_interaction: 3,
      due_commitments_count: 0,
      winner: {
        type: 'idle',
        fired: true,
        confidence: 0.5,
        reason: 'idle gap=3.0h',
        suggestedAction: 'message',
        metadata: { trigger_rank: 2 },
      },
      candidates: [],
      suppression_summary: {
        total_suppressed: 0,
        by_reason: {},
        top_reason: null,
      },
      goal_context: {
        user_id: 'guest-a',
        source: 'baseline',
        primary_goal_id: 'user_delight',
        priority_bias_by_type: {},
        suppress_types: [],
      },
      policy: {
        template_id: 'companion_default',
        cooldown_hours_by_type: {
          emotion: 4,
          idle: 8,
          night_checkin: 12,
          commitment_due: 2,
        },
        quiet_hours: {
          enabled: true,
          start_hour: 23,
          end_hour: 7,
          urgent_confidence: 0.92,
          allow_types: ['commitment_due'],
        },
        updated_at: '2026-03-14T14:05:00.000Z',
      },
    });

    const runSpy = vi.spyOn(engine, 'run').mockImplementation(async (_workspaceKey, event) => {
      expect(event.trigger).toBe('proactive_authorized');
      return {
        reply: 'You crossed my mind.',
        actions: [],
      } as any;
    });

    const result = await engine.runProactiveCheck({
      workspace_key: 'ws-1',
      user_id: 'guest-a',
      character_id: 'char-a',
      request: {
        response_locale: 'en',
      },
    });

    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(result.status).toBe('generated');
    expect(result.message?.content).toBe('You crossed my mind.');
  });

  it('retries proactive generation when the engine returns empty replies', async () => {
    const engine = new ClawtiEngine(makeConfig());
    getClawtiProactivePolicyMock.mockResolvedValue({
      template_id: 'companion_default',
      cooldown_hours_by_type: {
        emotion: 4,
        idle: 8,
        night_checkin: 12,
        commitment_due: 2,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
      updated_at: '2026-03-14T14:05:00.000Z',
    });
    getClawtiProactiveRuntimeStateMock.mockResolvedValue({});
    setClawtiProactiveTypingMock.mockResolvedValue(undefined);
    setClawtiProactiveLastTriggerAtMock.mockResolvedValue(undefined);
    enqueueClawtiProactiveMessageMock.mockImplementation(async ({ message }) => ({
      id: 'msg-proactive-2',
      createdAt: '2026-03-14T14:05:00.000Z',
      isRead: false,
      isMuted: false,
      ...message,
    }));

    vi.spyOn(engine as any, 'getProactiveCharacterSettings').mockResolvedValue({
      enabled: true,
      expressiveness: 50,
    });
    vi.spyOn(engine, 'evaluateProactiveNow').mockResolvedValue({
      now_iso: '2026-03-14T14:05:00.000Z',
      local_hour: 20,
      hours_since_last_interaction: 3,
      due_commitments_count: 0,
      winner: {
        type: 'idle',
        fired: true,
        confidence: 0.5,
        reason: 'idle gap=3.0h',
        suggestedAction: 'message',
        metadata: { trigger_rank: 2 },
      },
      candidates: [],
      suppression_summary: {
        total_suppressed: 0,
        by_reason: {},
        top_reason: null,
      },
      goal_context: {
        user_id: 'guest-a',
        source: 'baseline',
        primary_goal_id: 'user_delight',
        priority_bias_by_type: {},
        suppress_types: [],
      },
      policy: {
        template_id: 'companion_default',
        cooldown_hours_by_type: {
          emotion: 4,
          idle: 8,
          night_checkin: 12,
          commitment_due: 2,
        },
        quiet_hours: {
          enabled: true,
          start_hour: 23,
          end_hour: 7,
          urgent_confidence: 0.92,
          allow_types: ['commitment_due'],
        },
        updated_at: '2026-03-14T14:05:00.000Z',
      },
    });

    const runSpy = vi
      .spyOn(engine, 'run')
      .mockResolvedValueOnce({ reply: '   ', actions: [] } as any)
      .mockResolvedValueOnce({ reply: '', actions: [] } as any)
      .mockResolvedValueOnce({
        reply: 'Third attempt lands.',
        actions: [],
      } as any);

    const result = await engine.runProactiveCheck({
      workspace_key: 'ws-1',
      user_id: 'guest-a',
      character_id: 'char-a',
      request: {
        response_locale: 'en',
      },
    });

    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(result.status).toBe('generated');
    expect(result.message?.content).toBe('Third attempt lands.');
  });

  it('converts guest bootstrap empty proactive replies into a generated low-pressure message', async () => {
    const engine = new ClawtiEngine(makeConfig());
    getClawtiProactivePolicyMock.mockResolvedValue({
      template_id: 'companion_default',
      cooldown_hours_by_type: {
        emotion: 4,
        idle: 8,
        night_checkin: 12,
        commitment_due: 2,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
      updated_at: '2026-03-14T14:05:00.000Z',
    });
    getClawtiProactiveRuntimeStateMock.mockResolvedValue({});
    setClawtiProactiveTypingMock.mockResolvedValue(undefined);
    setClawtiProactiveLastTriggerAtMock.mockResolvedValue(undefined);
    enqueueClawtiProactiveMessageMock.mockImplementation(async ({ message }) => ({
      id: 'msg-proactive-bootstrap',
      createdAt: '2026-03-14T14:05:00.000Z',
      isRead: false,
      isMuted: false,
      ...message,
    }));

    vi.spyOn(engine as any, 'getProactiveCharacterSettings').mockResolvedValue({
      enabled: true,
      expressiveness: 50,
    });
    vi.spyOn(engine, 'evaluateProactiveNow').mockResolvedValue({
      now_iso: '2026-03-14T14:05:00.000Z',
      local_hour: 20,
      hours_since_last_interaction: 3,
      due_commitments_count: 0,
      winner: {
        type: 'idle',
        fired: true,
        confidence: 0.5,
        reason: 'idle gap=3.0h',
        suggestedAction: 'message',
        metadata: { trigger_rank: 2 },
      },
      candidates: [],
      suppression_summary: {
        total_suppressed: 0,
        by_reason: {},
        top_reason: null,
      },
      goal_context: {
        user_id: 'guest-a',
        source: 'baseline',
        primary_goal_id: 'user_delight',
        priority_bias_by_type: {},
        suppress_types: [],
      },
      policy: {
        template_id: 'companion_default',
        cooldown_hours_by_type: {
          emotion: 4,
          idle: 8,
          night_checkin: 12,
          commitment_due: 2,
        },
        quiet_hours: {
          enabled: true,
          start_hour: 23,
          end_hour: 7,
          urgent_confidence: 0.92,
          allow_types: ['commitment_due'],
        },
        updated_at: '2026-03-14T14:05:00.000Z',
      },
    });

    const runSpy = vi
      .spyOn(engine, 'run')
      .mockResolvedValueOnce({ reply: '   ', actions: [] } as any)
      .mockResolvedValueOnce({ reply: '', actions: [] } as any)
      .mockResolvedValueOnce({ reply: '', actions: [] } as any);

    const result = await engine.runProactiveCheck({
      workspace_key: 'ws-1',
      user_id: 'guest-a',
      character_id: 'char-a',
      request: {
        response_locale: 'en',
        bootstrap_mode: 'guest_light',
      },
    });

    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(result.status).toBe('generated');
    expect(result.reason).toBeUndefined();
    expect(result.message?.content).toBe('You crossed my mind.');
    expect(enqueueClawtiProactiveMessageMock).toHaveBeenCalled();
    expect(recordClawtiProactiveSendStateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        workspace_key: 'ws-1',
        user_id: 'guest-a',
        bootstrap_mode: 'guest_light',
      }),
    );
  });

  it('keeps non-guest proactive empty replies skipped', async () => {
    const engine = new ClawtiEngine(makeConfig());
    getClawtiProactivePolicyMock.mockResolvedValue({
      template_id: 'companion_default',
      cooldown_hours_by_type: {
        emotion: 4,
        idle: 8,
        night_checkin: 12,
        commitment_due: 2,
      },
      quiet_hours: {
        enabled: true,
        start_hour: 23,
        end_hour: 7,
        urgent_confidence: 0.92,
        allow_types: ['commitment_due'],
      },
      updated_at: '2026-03-14T14:05:00.000Z',
    });
    getClawtiProactiveRuntimeStateMock.mockResolvedValue({});
    setClawtiProactiveTypingMock.mockResolvedValue(undefined);
    setClawtiProactiveLastTriggerAtMock.mockResolvedValue(undefined);

    vi.spyOn(engine as any, 'getProactiveCharacterSettings').mockResolvedValue({
      enabled: true,
      expressiveness: 50,
    });
    vi.spyOn(engine, 'evaluateProactiveNow').mockResolvedValue({
      now_iso: '2026-03-14T14:05:00.000Z',
      local_hour: 20,
      hours_since_last_interaction: 3,
      due_commitments_count: 0,
      winner: {
        type: 'idle',
        fired: true,
        confidence: 0.5,
        reason: 'idle gap=3.0h',
        suggestedAction: 'message',
        metadata: { trigger_rank: 2 },
      },
      candidates: [],
      suppression_summary: {
        total_suppressed: 0,
        by_reason: {},
        top_reason: null,
      },
      goal_context: {
        user_id: 'user-a',
        source: 'baseline',
        primary_goal_id: 'user_delight',
        priority_bias_by_type: {},
        suppress_types: [],
      },
      policy: {
        template_id: 'companion_default',
        cooldown_hours_by_type: {
          emotion: 4,
          idle: 8,
          night_checkin: 12,
          commitment_due: 2,
        },
        quiet_hours: {
          enabled: true,
          start_hour: 23,
          end_hour: 7,
          urgent_confidence: 0.92,
          allow_types: ['commitment_due'],
        },
        updated_at: '2026-03-14T14:05:00.000Z',
      },
    });

    const runSpy = vi
      .spyOn(engine, 'run')
      .mockResolvedValueOnce({ reply: '   ', actions: [] } as any)
      .mockResolvedValueOnce({ reply: '', actions: [] } as any)
      .mockResolvedValueOnce({ reply: '', actions: [] } as any);

    const result = await engine.runProactiveCheck({
      workspace_key: 'ws-1',
      user_id: 'user-a',
      character_id: 'char-a',
      request: {
        response_locale: 'en',
      },
    });

    expect(runSpy).toHaveBeenCalledTimes(3);
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('empty_reply');
    expect(enqueueClawtiProactiveMessageMock).not.toHaveBeenCalled();
  });
});
