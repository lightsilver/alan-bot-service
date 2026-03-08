import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { EventInterpretationOutput } from '../../behavior/event-processor/index.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { createTestAlanEngine } from '../../testkit/engine-factory.js';

let workspacePath = '';

function writeFile(relativePath: string, content: string): void {
  const fullPath = path.join(workspacePath, relativePath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content, 'utf-8');
}

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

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

describe('AlanEngine behavior runtime wiring', () => {
  it('uses the workspace-backed canonical package bootstrap path for runtime state', async () => {
    workspacePath = createTempWorkspace('alan-engine-runtime-');
    writeFile('IDENTITY.md', '# Test Character\n\n## Personality\n- 胆小、害怕打扰、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '你是一个冷静克制但在意用户的人。',
      mes_example: '<START> 我在。你慢慢说。',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(state.personality_profile.inhibition).not.toBe(50);
    expect(state.goal_stack.domain_goals).toEqual(['maintain_engagement']);
  });

  it('bridges behavior runtime into scoped public-life records that surface through profile and plaza reads', async () => {
    workspacePath = createTempWorkspace('alan-engine-behavior-public-life-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const state = await engine.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engine.behaviorRuntimeStore.saveState(state);

    const bridge = engine as unknown as {
      runBehaviorPublicLifeBridge: (input: {
        user_id: string;
        session_id: string;
        domain_profile: 'creator_adult';
        event: {
          type: 'user_message';
          content: string;
          timestamp: string;
        };
        s1_output: EventInterpretationOutput;
      }) => Promise<{
        public_life: {
          created_offer: boolean;
          created_dispatch: boolean;
          created_retelling_hook: boolean;
        };
        retelling: {
          consumed_pending_hook: boolean;
        };
      }>;
    };

    const result = await bridge.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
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

    const profile = await engine.getPublicProfile({ user_id: 'user-a' });
    expect(profile.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });

    const plaza = await engine.getPlazaReadModel({ user_id: 'user-a' });
    expect(plaza.plazas).toHaveLength(1);
    expect(plaza.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    engine.destroy();
  });

  it('persists bridge-written public-life data across engine recreation for the same workspace', async () => {
    workspacePath = createTempWorkspace('alan-engine-public-life-restart-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const makeEngine = () => createTestAlanEngine({
      workspacePath,
      config: ({
        public_profile_package_class: 'creator_twin',
        public_profile_domain_profile: 'creator_adult',
      } as any),
    });

    const engineA = makeEngine();
    const state = await engineA.getBehaviorRuntimeState({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
    });
    state.goal_stack.turn_goals = ['propose_public_dispatch'];
    state.relationship_profile.safety_score = 84;
    state.relationship_profile.rupture_load = 8;
    await engineA.behaviorRuntimeStore.saveState(state);

    await engineA.runBehaviorPublicLifeBridge({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'creator_adult',
      event: {
        type: 'user_message',
        content: '我们去哪里转转？',
        timestamp: '2026-03-08T12:00:00.000Z',
      },
      s1_output: makeInterpretation(),
    });
    engineA.destroy();

    const engineB = makeEngine();
    const profile = await engineB.getPublicProfile({ user_id: 'user-a' });
    const plaza = await engineB.getPlazaReadModel({ user_id: 'user-a' });

    expect(profile.public_presence_summary).toEqual({
      status: 'recent_activity',
      latest_plaza_id: 'the_midnight_convenience_store',
      latest_outcome_level: 'social_echo_return',
      recent_public_activity: {
        activity_count: 1,
        latest_plaza_id: 'the_midnight_convenience_store',
        latest_outcome_level: 'social_echo_return',
      },
    });
    expect(plaza.plazas).toHaveLength(1);
    expect(plaza.plazas[0]?.plaza_id).toBe('the_midnight_convenience_store');

    engineB.destroy();
  });
});
