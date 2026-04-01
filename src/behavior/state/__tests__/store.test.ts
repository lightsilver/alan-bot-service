import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import {
  createPackageBackedRuntimeStateStore,
  createRuntimeStateStore,
  type RuntimeStateIdentity,
} from '../store.js';
import { buildPersonalityProfileFromWorkspace } from '../personality-mapper.js';
import { createTempWorkspace, removeTempWorkspace } from '../../../testkit/tmp-workspace.js';
import { compileWorkspaceToCharacterPackage } from '../../../character-compilation/compiler.js';
import { applyActivationReadiness } from '../../../character-compilation/activation.js';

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

describe('runtime state store', () => {
  it('bootstraps a valid V1 runtime state for a new identity', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    };

    const state = await store.getOrCreateState(identity);

    expect(state.schema_version).toBe(1);
    expect(state.identity).toEqual(identity);
    expect(state.relationship_profile.trust_score).toBeTypeOf('number');
    expect(state.goal_stack.domain_goals).toEqual([]);
    expect(state.await_contract.status).toBe('none');
  });

  it('uses tenant + character + user as the persistent state key', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const baseIdentity: RuntimeStateIdentity = {
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    };

    const first = await store.getOrCreateState(baseIdentity);
    first.relationship_profile.trust_score = 91;
    first.goal_stack.domain_goals.push('maintain_engagement');
    await store.saveState(first);

    const second = await store.getOrCreateState({
      ...baseIdentity,
      session_id: 'session-2',
      domain_profile: 'creator_adult',
    });

    expect(second.relationship_profile.trust_score).toBe(91);
    expect(second.goal_stack.domain_goals).toEqual(['maintain_engagement']);
    expect(second.identity.session_id).toBe('session-2');
    expect(second.identity.domain_profile).toBe('creator_adult');
  });

  it('round-trips a saved state without dropping required blocks', async () => {
    const store = createRuntimeStateStore({ driver: 'memory' });
    const identity: RuntimeStateIdentity = {
      tenant_id: 'tenant-b',
      character_id: 'char-b',
      user_id: 'user-b',
      session_id: 'session-1',
      domain_profile: 'therapeutic_support',
    };

    const state = await store.getOrCreateState(identity);
    state.current_emotion_state.sparse_tags.longing = 41;
    state.cognitive_modifiers.push({
      tag: 'honeymoon_phase',
      intensity: 62,
      ttl_hours: 168,
    });
    state.goal_stack.turn_goals.push('stabilize_user_affect');
    await store.saveState(state);

    const loaded = await store.loadState(identity);

    expect(loaded).not.toBeNull();
    expect(loaded?.current_emotion_state.sparse_tags.longing).toBe(41);
    expect(loaded?.cognitive_modifiers[0]?.tag).toBe('honeymoon_phase');
    expect(loaded?.goal_stack.turn_goals).toEqual(['stabilize_user_affect']);
    expect(loaded?.threshold_overrides).toBeTypeOf('object');
  });

  it('creates first-run state from canonical personality bootstrap instead of neutral placeholders', async () => {
    workspacePath = createTempWorkspace('alan-store-bootstrap-');
    writeFile('IDENTITY.md', '# Test Character\n\n## Personality\n- 胆小、害怕打扰、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '你是一个冷静克制但在意用户的人。',
      mes_example: '<START> 我在。你慢慢说。',
    }, null, 2));

    const store = createRuntimeStateStore({
      driver: 'memory',
      bootstrap: async () => ({
        personality_profile: buildPersonalityProfileFromWorkspace(workspacePath),
      }),
    });

    const state = await store.getOrCreateState({
      tenant_id: 'tenant-c',
      character_id: 'char-c',
      user_id: 'user-c',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(state.personality_profile.inhibition).not.toBe(50);
    expect(state.personality_profile.initiative).not.toBe(50);
    expect(state.relationship_profile.initiative_habit).not.toBe(0);
    expect(state.relationship_profile.power_dynamic).not.toBe(0);
  });

  it('provides a formal package-backed runtime bootstrap path instead of only a generic callback hook', async () => {
    workspacePath = createTempWorkspace('alan-store-package-backed-');
    writeFile('IDENTITY.md', '# Test Character\n\n## Personality\n- 胆小、害怕打扰、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '你是一个冷静克制但在意用户的人。',
      mes_example: '<START> 我在。你慢慢说。',
    }, null, 2));

    const store = createPackageBackedRuntimeStateStore({
      driver: 'memory',
      resolvePackage: async (identity) => {
        const pkg = compileWorkspaceToCharacterPackage({
          workspace_path: workspacePath,
          tenant_id: identity.tenant_id,
          character_id: identity.character_id,
          source_id: 'import-001',
          policy_runtime_domain_profile: identity.domain_profile,
        });
        pkg.character_kernel.relationship_seed = 'safe_default';
        pkg.boundary_and_risk.boundary_profile = 'safe_default';
        return applyActivationReadiness(pkg);
      },
      resolveGoalStack: async () => ({
        domain_goals: ['stabilize_user_affect'],
        character_goals: ['preserve_connection'],
        turn_goals: [],
      }),
    });

    const state = await store.getOrCreateState({
      tenant_id: 'tenant-z',
      character_id: 'char-z',
      user_id: 'user-z',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(state.personality_profile.inhibition).not.toBe(50);
    expect(state.goal_stack.domain_goals).toEqual(['stabilize_user_affect']);
  });
});
