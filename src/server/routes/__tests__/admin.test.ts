import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { adminRoutes } from '../admin.js';
import type { AlanEngine } from '../../engine.js';
import { EmotionStateStore } from '../../../storage/emotion-state.js';
import { makeEmotionState } from '../../../emotion/calculator.js';
import type { GoalUserState, GoalSwapResult } from '../../../goals/runtime.js';

function makeEngineStub(
  workspacePath: string,
  options?: {
    snapshot?: {
      facts: Array<Record<string, unknown>>;
      episodes: Array<Record<string, unknown>>;
      affective: Array<Record<string, unknown>>;
      commitments: Array<Record<string, unknown>>;
    };
    persistStats?: Record<string, unknown>;
    resetPersistStats?: Record<string, unknown>;
  },
) {
  const run = vi.fn(async (event: { content: string; metadata?: Record<string, unknown> }) => ({
    decision: 'reply',
    actions: [{ type: 'reply', content: `echo:${event.content}` }],
    reply: `echo:${event.content}`,
  }));
  const invalidateCardDataCache = vi.fn();
  const structuredMemoryStore: Record<string, unknown> = {
    getStructuredSnapshot: vi.fn(() => (
      options?.snapshot ?? {
        facts: [],
        episodes: [],
        affective: [],
        commitments: [],
      }
    )),
    listCommitments: vi.fn(() => []),
    setCommitmentStatus: vi.fn(() => false),
    getCommitmentById: vi.fn(() => null),
  };
  if (options?.persistStats) {
    structuredMemoryStore.getPersistStats = vi.fn(() => options.persistStats);
  }
  if (options?.resetPersistStats) {
    structuredMemoryStore.resetPersistStats = vi.fn(() => options.resetPersistStats);
  }
  let proactivePolicyState = {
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
  };
  const proactiveTemplates = [
    {
      id: 'companion_default',
      label: 'Companion Default',
      description: 'Balanced companion pacing',
    },
    {
      id: 'quiet_mode',
      label: 'Quiet Mode',
      description: 'Lower disturbance profile',
    },
  ];
  const proactiveAudit: Array<{
    id: string;
    timestamp: string;
    action: string;
    template_id?: string;
    actor?: string;
    reason?: string;
  }> = [];

  return {
    config: {
      agent_id: 'test-agent',
      character_language: 'en',
      workspace_path: workspacePath,
      embedding_url: '',
    },
    run,
    chatHistory: {
      archive: vi.fn(() => 0),
    },
    pipeline: {
      invalidateCardDataCache,
    },
    getProactivePolicyInfo: vi.fn(() => ({
      path: path.join(workspacePath, 'internal', 'proactive-policy.json'),
      file_exists: false,
      policy: proactivePolicyState,
    })),
    updateProactivePolicy: vi.fn((patch: {
      cooldown_hours_by_type?: Record<string, number>;
      quiet_hours?: {
        enabled?: boolean;
        start_hour?: number;
        end_hour?: number;
        urgent_confidence?: number;
        allow_types?: string[];
      };
    }) => {
      proactivePolicyState = {
        ...proactivePolicyState,
        ...(patch.cooldown_hours_by_type
          ? {
              cooldown_hours_by_type: {
                ...proactivePolicyState.cooldown_hours_by_type,
                ...patch.cooldown_hours_by_type,
              },
            }
          : {}),
        ...(patch.quiet_hours
          ? {
              quiet_hours: {
                ...proactivePolicyState.quiet_hours,
                ...patch.quiet_hours,
              },
            }
          : {}),
      };
      return proactivePolicyState;
    }),
    resetProactivePolicy: vi.fn(() => {
      proactivePolicyState = {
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
      };
      return proactivePolicyState;
    }),
    listProactivePolicyTemplates: vi.fn(() => proactiveTemplates),
    applyProactivePolicyTemplate: vi.fn((templateId: string, metadata?: {
      actor?: string;
      reason?: string;
    }) => {
      if (templateId === 'quiet_mode') {
        proactivePolicyState = {
          ...proactivePolicyState,
          quiet_hours: {
            ...proactivePolicyState.quiet_hours,
            enabled: true,
            start_hour: 22,
            end_hour: 8,
            urgent_confidence: 0.97,
            allow_types: ['commitment_due'],
          },
        };
      }
      proactiveAudit.unshift({
        id: `audit-${proactiveAudit.length + 1}`,
        timestamp: new Date().toISOString(),
        action: 'apply_template',
        template_id: templateId,
        actor: metadata?.actor,
        reason: metadata?.reason,
      });
      return proactivePolicyState;
    }),
    getProactivePolicyAudit: vi.fn((limit = 20) => proactiveAudit.slice(0, limit)),
    evaluateProactiveNow: vi.fn(() => ({
      now_iso: '2026-03-05T02:00:00.000Z',
      local_hour: 2,
      hours_since_last_interaction: 4,
      due_commitments_count: 0,
      winner: {
        type: 'idle',
        fired: true,
        confidence: 0.78,
        reason: 'idle gap=4h',
        suggestedAction: 'message',
      },
      candidates: [
        {
          type: 'idle',
          fired: true,
          confidence: 0.78,
          reason: 'idle gap=4h',
          suggestedAction: 'message',
        },
      ],
      suppression_summary: {
        total_suppressed: 0,
        by_reason: {},
        top_reason: null,
      },
      goal_context: {
        user_id: 'default',
        source: 'baseline',
        primary_goal_id: 'user_delight',
        secondary_goal_id: undefined,
        priority_bias_by_type: {},
        suppress_types: [],
      },
      policy: proactivePolicyState,
    })),
    emotionStore: new EmotionStateStore(),
    structuredMemoryStore,
    getMemoryExtractionProfileInfo: vi.fn(() => ({
      loaded: false,
      path: path.join(workspacePath, 'internal', 'memory-extraction.json'),
      profile: null,
    })),
    reloadMemoryExtractionProfile: vi.fn(() => ({
      loaded: false,
      profile: null,
      reason: 'missing',
    })),
  } as unknown as AlanEngine & {
    run: typeof run;
    pipeline: { invalidateCardDataCache: ReturnType<typeof vi.fn> };
  };
}

function makeGoalState(
  source: 'baseline' | 'mission',
  primary: string,
  secondary?: string,
): GoalUserState {
  return {
    active: {
      source,
      primary_goal_id: primary,
      secondary_goal_id: secondary,
    },
    mission: source === 'mission'
      ? {
          primary_goal_id: primary,
          secondary_goal_id: secondary,
        }
      : undefined,
    progress: {},
    audit_log: [],
  };
}

function makeGoalEngineStub(workspacePath: string) {
  const getGoalState = vi.fn(() => makeGoalState('baseline', 'school_crush'));
  const getGoalAudit = vi.fn(() => ([
    {
      id: 'audit-2',
      timestamp: new Date('2026-03-04T12:10:00.000Z').toISOString(),
      user_id: 'user-1',
      reason: 'mission_swapped',
      before: {
        source: 'mission',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      after: {
        source: 'mission',
        primary_goal_id: 'upsell_gift',
        secondary_goal_id: 'pet_bonding',
      },
    },
  ]));
  const setMissionGoals = vi.fn(() => makeGoalState('mission', 'pet_bonding', 'upsell_gift'));
  const clearMissionGoals = vi.fn(() => makeGoalState('baseline', 'school_crush'));
  const swapMissionGoals = vi.fn<(...args: [string]) => GoalSwapResult>(() => ({
    state: makeGoalState('mission', 'upsell_gift', 'pet_bonding'),
    swapped: true,
    transition: {
      id: 'audit-1',
      timestamp: new Date('2026-03-04T12:00:00.000Z').toISOString(),
      user_id: 'user-1',
      reason: 'mission_swapped',
      before: {
        source: 'mission',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      },
      after: {
        source: 'mission',
        primary_goal_id: 'upsell_gift',
        secondary_goal_id: 'pet_bonding',
      },
    },
  }));

  return {
    ...makeEngineStub(workspacePath),
    getGoalAudit,
    getGoalState,
    setMissionGoals,
    clearMissionGoals,
    swapMissionGoals,
  } as unknown as AlanEngine & {
    getGoalAudit: typeof getGoalAudit;
    getGoalState: typeof getGoalState;
    setMissionGoals: typeof setMissionGoals;
    clearMissionGoals: typeof clearMissionGoals;
    swapMissionGoals: typeof swapMissionGoals;
  };
}

describe('adminRoutes quick eval', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function mkTemp(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-admin-routes-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'internal'), { recursive: true });
    return dir;
  }

  it('returns 400 when prompts missing', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws));
    const res = await app.request('/admin/eval/quick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('runs alan quick eval with prompts', async () => {
    const ws = mkTemp();
    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);
    const res = await app.request('/admin/eval/quick', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompts: ['hello', 'how are you'],
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      alan: { replies: Array<{ prompt: string; reply: string }> };
      st: null;
    };
    expect(body.status).toBe('ok');
    expect(body.alan.replies).toHaveLength(2);
    expect(body.alan.replies[0].reply).toBe('echo:hello');
    expect(body.st).toBeNull();
    expect(engine.run.mock.calls.length).toBe(2);
    expect(engine.run.mock.calls[0]?.[0]?.metadata?.client_id).toBe('admin-eval:quick');
    expect(engine.run.mock.calls[1]?.[0]?.metadata?.client_id).toBe('admin-eval:quick');
  });

  it('injects x-alan-client-id into /admin/simulate metadata', async () => {
    const ws = mkTemp();
    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);

    const res = await app.request('/admin/simulate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-alan-client-id': 'admin-client-7',
      },
      body: JSON.stringify({
        content: 'hello simulate',
      }),
    });

    expect(res.status).toBe(200);
    expect(engine.run).toHaveBeenCalledTimes(1);
    expect(engine.run.mock.calls[0]?.[0]?.metadata?.client_id).toBe('admin-client-7');
  });

  it('rejects attachments on /admin/simulate', async () => {
    const ws = mkTemp();
    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);

    const res = await app.request('/admin/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: 'hello simulate',
        attachments: [{ type: 'image', mime_type: 'image/png', url: 'https://example.com/a.png' }],
      }),
    });

    expect(res.status).toBe(400);
    expect(engine.run).not.toHaveBeenCalled();
  });

  it('runs batch eval and writes report file', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws));

    const res = await app.request('/admin/eval/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cases: [
          { id: 'c1', prompts: ['hello'] },
          { id: 'c2', prompts: ['world'] },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { report_id: string };
    expect(body.report_id).toBeDefined();

    const reportPath = path.join(ws, 'internal', 'eval-reports', `${body.report_id}.json`);
    expect(fs.existsSync(reportPath)).toBe(true);

    const listRes = await app.request('/admin/eval/reports');
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as {
      reports: Array<{ report_id: string; case_count: number }>;
    };
    expect(listBody.reports.length).toBeGreaterThan(0);
    expect(listBody.reports[0].report_id).toBe(body.report_id);
    expect(listBody.reports[0].case_count).toBe(2);

    const detailRes = await app.request(`/admin/eval/reports/${body.report_id}`);
    expect(detailRes.status).toBe(200);
    const detailBody = await detailRes.json() as {
      report_id: string;
      case_count: number;
    };
    expect(detailBody.report_id).toBe(body.report_id);
    expect(detailBody.case_count).toBe(2);
  });

  it('supports save_report=false in batch eval', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws));

    const res = await app.request('/admin/eval/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cases: [{ prompts: ['hello'] }],
        save_report: false,
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as { report_id: string };
    expect(body.report_id).toBeDefined();

    const reportsDir = path.join(ws, 'internal', 'eval-reports');
    expect(fs.existsSync(reportsDir)).toBe(false);
  });

  it('reads and updates custom emotion config', async () => {
    const ws = mkTemp();
    fs.writeFileSync(
      path.join(ws, 'internal', 'card-data.json'),
      JSON.stringify({
        character_name: 'Test',
        behavioral_engine: {
          schema_version: '1.0',
          custom_emotions: {
            hello_kitty: { range: [0, 1], baseline: 0.2 },
          },
        },
      }),
      'utf-8',
    );
    const store = new EmotionStateStore();
    const now = new Date().toISOString();
    store.write(ws, {
      current: makeEmotionState(0.5),
      baseline: makeEmotionState(0.5),
      suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
      memory_pools: { attachment_pool: 0, stress_pool: 0 },
      custom_state: { hello_kitty: 0.3 },
      last_interaction: now,
      session_start: now,
    });

    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);

    const getRes = await app.request('/admin/custom-emotions');
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json() as {
      status: string;
      custom_emotions: Record<string, unknown>;
      current_state: Record<string, number>;
    };
    expect(getBody.status).toBe('ok');
    expect(getBody.custom_emotions.hello_kitty).toBeDefined();
    expect(getBody.current_state.hello_kitty).toBe(0.3);

    const postRes = await app.request('/admin/custom-emotions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        custom_emotions: {
          focus_mode: {
            range: [0, 1],
            baseline: 0.4,
            projection: { joy: -0.2, anger: 0.8 },
          },
        },
        profile_gains: {
          focus_mode: 1.3,
        },
      }),
    });
    expect(postRes.status).toBe(200);
    expect(engine.pipeline.invalidateCardDataCache).toHaveBeenCalledTimes(1);

    const cardData = JSON.parse(
      fs.readFileSync(path.join(ws, 'internal', 'card-data.json'), 'utf-8'),
    ) as {
      behavioral_engine: { custom_emotions: Record<string, unknown> };
    };
    expect(cardData.behavioral_engine.custom_emotions.focus_mode).toBeDefined();

    const profile = JSON.parse(
      fs.readFileSync(path.join(ws, 'internal', 'custom-emotion-profile.json'), 'utf-8'),
    ) as {
      emotions: Record<string, { delta_gain: number }>;
    };
    expect(profile.emotions.focus_mode.delta_gain).toBe(1.3);

    const getAfterRes = await app.request('/admin/custom-emotions');
    expect(getAfterRes.status).toBe(200);
    const getAfterBody = await getAfterRes.json() as {
      custom_emotions: Record<string, { baseline: number }>;
      current_state: Record<string, number>;
      profile: { emotions: Record<string, { delta_gain: number }> };
    };
    expect(getAfterBody.custom_emotions.focus_mode.baseline).toBe(0.4);
    expect(getAfterBody.current_state.focus_mode).toBe(0.4);
    expect(getAfterBody.profile.emotions.focus_mode.delta_gain).toBe(1.3);
  });

  it('returns memory snapshot persist stats when requested', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws, {
      persistStats: {
        flushRuns: 3,
        noOpSkips: 1,
        factsUpserts: 5,
        factsDeletes: 1,
        episodesUpserts: 2,
        episodesDeletes: 0,
        affectiveUpserts: 1,
        affectiveDeletes: 0,
        commitmentsUpserts: 2,
        commitmentsDeletes: 1,
      },
    }));

    const res = await app.request('/admin/memory/snapshot?include_persist_stats=1');
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      persist_stats: {
        flushRuns: number;
        noOpSkips: number;
        factsUpserts: number;
      };
    };
    expect(body.status).toBe('ok');
    expect(body.persist_stats.flushRuns).toBe(3);
    expect(body.persist_stats.noOpSkips).toBe(1);
    expect(body.persist_stats.factsUpserts).toBe(5);
  });

  it('returns memory persist stats endpoint payload', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws, {
      persistStats: {
        flushRuns: 2,
        noOpSkips: 0,
      },
    }));

    const res = await app.request('/admin/memory/persist-stats');
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      persist_stats: { flushRuns: number; noOpSkips: number };
    };
    expect(body.status).toBe('ok');
    expect(body.persist_stats.flushRuns).toBe(2);
    expect(body.persist_stats.noOpSkips).toBe(0);
  });

  it('returns null memory persist stats when store does not support it', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws));

    const res = await app.request('/admin/memory/persist-stats');
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      persist_stats: null;
    };
    expect(body.status).toBe('ok');
    expect(body.persist_stats).toBeNull();
  });

  it('resets memory persist stats when store supports reset', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws, {
      persistStats: {
        flushRuns: 9,
      },
      resetPersistStats: {
        flushAttempts: 0,
        flushSuccesses: 0,
        flushRuns: 0,
        noOpSkips: 0,
        flushErrors: 0,
        lastErrorAt: null,
        lastErrorMessage: null,
      },
    }));

    const res = await app.request('/admin/memory/persist-stats/reset', {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      reset: boolean;
      persist_stats: {
        flushAttempts: number;
        flushSuccesses: number;
        flushRuns: number;
      };
    };
    expect(body.status).toBe('ok');
    expect(body.reset).toBe(true);
    expect(body.persist_stats.flushAttempts).toBe(0);
    expect(body.persist_stats.flushSuccesses).toBe(0);
    expect(body.persist_stats.flushRuns).toBe(0);
  });

  it('returns reset=false when memory store does not support stats reset', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws));

    const res = await app.request('/admin/memory/persist-stats/reset', {
      method: 'POST',
    });
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      reset: boolean;
      persist_stats: null;
    };
    expect(body.status).toBe('ok');
    expect(body.reset).toBe(false);
    expect(body.persist_stats).toBeNull();
  });

  it('reads, updates, and resets proactive policy', async () => {
    const ws = mkTemp();
    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);

    const getRes = await app.request('/admin/proactive/policy');
    expect(getRes.status).toBe(200);
    const getBody = await getRes.json() as {
      status: string;
      policy: {
        quiet_hours: { enabled: boolean };
      };
    };
    expect(getBody.status).toBe('ok');
    expect(getBody.policy.quiet_hours.enabled).toBe(true);

    const postRes = await app.request('/admin/proactive/policy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cooldown_hours_by_type: { emotion: 1.5 },
        quiet_hours: { enabled: false },
      }),
    });
    expect(postRes.status).toBe(200);
    const postBody = await postRes.json() as {
      status: string;
      policy: {
        cooldown_hours_by_type: { emotion: number };
        quiet_hours: { enabled: boolean };
      };
    };
    expect(postBody.status).toBe('ok');
    expect(postBody.policy.cooldown_hours_by_type.emotion).toBe(1.5);
    expect(postBody.policy.quiet_hours.enabled).toBe(false);

    const resetRes = await app.request('/admin/proactive/policy/reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(resetRes.status).toBe(200);
    const resetBody = await resetRes.json() as {
      status: string;
      policy: {
        quiet_hours: { enabled: boolean };
      };
    };
    expect(resetBody.status).toBe('ok');
    expect(resetBody.policy.quiet_hours.enabled).toBe(true);
  });

  it('lists templates, applies template, and reads proactive policy audit', async () => {
    const ws = mkTemp();
    const app = adminRoutes(makeEngineStub(ws));

    const listRes = await app.request('/admin/proactive/policy/templates');
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as {
      status: string;
      templates: Array<{ id: string }>;
    };
    expect(listBody.status).toBe('ok');
    expect(listBody.templates.some((t) => t.id === 'quiet_mode')).toBe(true);

    const applyRes = await app.request('/admin/proactive/policy/templates/quiet_mode/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        actor: 'ops',
        reason: 'night safety',
      }),
    });
    expect(applyRes.status).toBe(200);
    const applyBody = await applyRes.json() as {
      status: string;
      template_id: string;
      policy: {
        quiet_hours: { start_hour: number };
      };
    };
    expect(applyBody.status).toBe('ok');
    expect(applyBody.template_id).toBe('quiet_mode');
    expect(applyBody.policy.quiet_hours.start_hour).toBe(22);

    const auditRes = await app.request('/admin/proactive/policy/audit?limit=5');
    expect(auditRes.status).toBe(200);
    const auditBody = await auditRes.json() as {
      status: string;
      entries: Array<{ template_id?: string; actor?: string }>;
    };
    expect(auditBody.status).toBe('ok');
    expect(auditBody.entries[0]?.template_id).toBe('quiet_mode');
    expect(auditBody.entries[0]?.actor).toBe('ops');
  });

  it('evaluates proactive trigger candidates via admin endpoint', async () => {
    const ws = mkTemp();
    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);

    const res = await app.request('/admin/proactive/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        now_iso: '2026-03-05T02:00:00.000Z',
        local_hour: 2,
        hours_since_last_interaction: 4,
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      winner: { type: string };
      candidates: unknown[];
    };
    expect(body.status).toBe('ok');
    expect(typeof body.winner.type).toBe('string');
    expect(body.candidates.length).toBeGreaterThan(0);
  });

  it('evaluates proactive trigger candidates via admin GET endpoint', async () => {
    const ws = mkTemp();
    const engine = makeEngineStub(ws);
    const app = adminRoutes(engine);

    const res = await app.request(
      '/admin/proactive/evaluate?local_hour=2&hours_since_last_interaction=4&emotion_longing=0.82',
    );
    expect(res.status).toBe(200);
    const body = await res.json() as {
      status: string;
      winner: { type: string };
      candidates: unknown[];
      suppression_summary: {
        total_suppressed: number;
      };
    };
    expect(body.status).toBe('ok');
    expect(typeof body.winner.type).toBe('string');
    expect(body.candidates.length).toBeGreaterThan(0);
    expect(typeof body.suppression_summary.total_suppressed).toBe('number');
  });
});

describe('adminRoutes goals', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  function mkTemp(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-admin-goals-'));
    tempDirs.push(dir);
    fs.mkdirSync(path.join(dir, 'internal'), { recursive: true });
    return dir;
  }

  it('sets, swaps, and clears mission goals via admin routes', async () => {
    const ws = mkTemp();
    const engine = makeGoalEngineStub(ws);
    const app = adminRoutes(engine);

    const setRes = await app.request('/admin/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'user-1',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'upsell_gift',
      }),
    });
    expect(setRes.status).toBe(200);
    expect(engine.setMissionGoals).toHaveBeenCalledWith('user-1', {
      primary_goal_id: 'pet_bonding',
      secondary_goal_id: 'upsell_gift',
    });

    const swapRes = await app.request('/admin/goals/mission/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: 'user-1' }),
    });
    expect(swapRes.status).toBe(200);
    const swapBody = await swapRes.json() as {
      status: string;
      swapped: boolean;
      transition?: { reason: string };
      active: { primary_goal_id: string; secondary_goal_id?: string };
    };
    expect(swapBody.status).toBe('ok');
    expect(swapBody.swapped).toBe(true);
    expect(swapBody.transition?.reason).toBe('mission_swapped');
    expect(swapBody.active.primary_goal_id).toBe('upsell_gift');
    expect(swapBody.active.secondary_goal_id).toBe('pet_bonding');
    expect(engine.swapMissionGoals).toHaveBeenCalledWith('user-1');

    const clearRes = await app.request('/admin/goals/mission/clear', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: 'user-1' }),
    });
    expect(clearRes.status).toBe(200);
    expect(engine.clearMissionGoals).toHaveBeenCalledWith('user-1');

    const auditRes = await app.request('/admin/goals/audit?user_id=user-1&limit=10&reason=mission_swapped');
    expect(auditRes.status).toBe(200);
    const auditBody = await auditRes.json() as {
      status: string;
      count: number;
      audit: Array<{ reason: string }>;
    };
    expect(auditBody.status).toBe('ok');
    expect(auditBody.count).toBe(1);
    expect(auditBody.audit[0]?.reason).toBe('mission_swapped');
    expect(engine.getGoalAudit).toHaveBeenCalledWith('user-1', {
      limit: 10,
      reason: 'mission_swapped',
    });
  });

  it('returns 400 when mission primary and secondary are identical', async () => {
    const ws = mkTemp();
    const engine = makeGoalEngineStub(ws);
    const app = adminRoutes(engine);

    const res = await app.request('/admin/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'user-1',
        primary_goal_id: 'pet_bonding',
        secondary_goal_id: 'pet_bonding',
      }),
    });
    const body = await res.json() as { status: string; message: string };

    expect(res.status).toBe(400);
    expect(body.status).toBe('error');
    expect(body.message).toContain('secondary_goal_id must differ');
    expect(engine.setMissionGoals).not.toHaveBeenCalled();
  });

  it('returns 400 when runtime rejects mission goal ids', async () => {
    const ws = mkTemp();
    const engine = makeGoalEngineStub(ws);
    engine.setMissionGoals.mockImplementation(() => {
      throw new Error('primary_goal_id "unknown_goal" is not defined in goals config');
    });
    const app = adminRoutes(engine);

    const res = await app.request('/admin/goals/mission', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: 'user-1',
        primary_goal_id: 'unknown_goal',
      }),
    });
    const body = await res.json() as { status: string; message: string };

    expect(res.status).toBe(400);
    expect(body.status).toBe('error');
    expect(body.message).toContain('unknown_goal');
  });

  it('returns 400 when audit reason query is invalid', async () => {
    const ws = mkTemp();
    const engine = makeGoalEngineStub(ws);
    const app = adminRoutes(engine);

    const res = await app.request('/admin/goals/audit?reason=unknown_reason');
    expect(res.status).toBe(400);
    expect(engine.getGoalAudit).not.toHaveBeenCalled();
  });
});
