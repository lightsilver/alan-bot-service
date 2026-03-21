import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeState } from '../../../behavior/state/types.js';

const clawtiQueryMock = vi.fn();
const clawtiQueryOneMock = vi.fn();

vi.mock('../clawti-pool.js', () => ({
  clawtiQuery: (...args: unknown[]) => clawtiQueryMock(...args),
  clawtiQueryOne: (...args: unknown[]) => clawtiQueryOneMock(...args),
}));

import {
  createPgBackedRuntimeStateStore,
  resetBehaviorStatePgForTest,
} from '../behavior-state-pg.js';

let workspacePath: string;

function makeState(overrides?: Partial<RuntimeState>): RuntimeState {
  return {
    schema_version: 1,
    identity: {
      tenant_id: 'ws-1',
      character_id: 'char-1',
      user_id: 'user-a',
      session_id: 'session-a',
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
      trust_score: 50,
      attachment_score: 0,
      safety_score: 50,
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

describe('behavior-state-pg', () => {
  beforeEach(() => {
    workspacePath = fs.mkdtempSync(
      path.join(os.tmpdir(), 'alan-behavior-state-pg-'),
    );
    clawtiQueryMock.mockReset();
    clawtiQueryOneMock.mockReset();
    resetBehaviorStatePgForTest();
    clawtiQueryMock.mockResolvedValue([]);
    clawtiQueryOneMock.mockResolvedValue(null);
  });

  afterEach(() => {
    fs.rmSync(workspacePath, { recursive: true, force: true });
  });

  it('bootstraps a new state, persists it to PG, and mirrors it into the workspace cache', async () => {
    const bootstrap = vi.fn().mockResolvedValue(makeState());
    const store = createPgBackedRuntimeStateStore({
      workspaceKey: 'ws-1',
      workspacePath,
      bootstrap,
    });

    const state = await store.getOrCreateState({
      tenant_id: 'ws-1',
      character_id: 'char-1',
      user_id: 'user-a',
      session_id: 'session-a',
      domain_profile: 'companion_safe',
    });

    expect(bootstrap).toHaveBeenCalledTimes(1);
    expect(state.identity.user_id).toBe('user-a');
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_behavior_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_behavior_state'),
      ),
    ).toBe(false);

    const cached = JSON.parse(
      fs.readFileSync(
        path.join(
          workspacePath,
          'internal',
          'runtime-state',
          `${encodeURIComponent('user-a')}.json`,
        ),
        'utf-8',
      ),
    ) as RuntimeState;
    expect(cached.identity.user_id).toBe('user-a');
  });

  it('loads persisted state and refreshes session/domain from the incoming identity', async () => {
    clawtiQueryOneMock.mockResolvedValue({
      state: makeState({
        identity: {
          tenant_id: 'ws-1',
          character_id: 'char-1',
          user_id: 'user-a',
          session_id: 'old-session',
          domain_profile: 'companion_safe',
        },
        relationship_profile: {
          familiarity_score: 0,
          trust_score: 77,
          attachment_score: 0,
          safety_score: 50,
          initiative_habit: 0,
          rupture_load: 0,
          power_dynamic: 0,
        },
      }),
    });

    const store = createPgBackedRuntimeStateStore({
      workspaceKey: 'ws-1',
      workspacePath,
      bootstrap: () => {
        throw new Error('bootstrap should not run');
      },
    });

    const state = await store.getOrCreateState({
      tenant_id: 'ws-1',
      character_id: 'char-1',
      user_id: 'user-a',
      session_id: 'session-new',
      domain_profile: 'creator_adult',
    });

    expect(state.relationship_profile.trust_score).toBe(77);
    expect(state.identity.session_id).toBe('session-new');
    expect(state.identity.domain_profile).toBe('creator_adult');
  });

  it('promotes file-backed runtime state into PG when no row exists yet', async () => {
    const fileState = makeState({
      relationship_profile: {
        familiarity_score: 0,
        trust_score: 88,
        attachment_score: 0,
        safety_score: 50,
        initiative_habit: 0,
        rupture_load: 0,
        power_dynamic: 0,
      },
    });
    fs.mkdirSync(
      path.join(workspacePath, 'internal', 'runtime-state'),
      { recursive: true },
    );
    fs.writeFileSync(
      path.join(
        workspacePath,
        'internal',
        'runtime-state',
        `${encodeURIComponent('user-a')}.json`,
      ),
      JSON.stringify(fileState, null, 2),
      'utf-8',
    );

    const store = createPgBackedRuntimeStateStore({
      workspaceKey: 'ws-1',
      workspacePath,
      bootstrap: () => {
        throw new Error('bootstrap should not run');
      },
    });

    const loaded = await store.loadState({
      tenant_id: 'ws-1',
      character_id: 'char-1',
      user_id: 'user-a',
    });

    expect(loaded?.relationship_profile.trust_score).toBe(88);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('INSERT INTO clawti.alan_behavior_state'),
      ),
    ).toBe(true);
    expect(
      clawtiQueryMock.mock.calls.some((call) =>
        String(call[0]).includes('CREATE TABLE IF NOT EXISTS clawti.alan_behavior_state'),
      ),
    ).toBe(false);
  });
});
