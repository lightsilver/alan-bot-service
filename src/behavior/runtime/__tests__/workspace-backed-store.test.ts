import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../../testkit/tmp-workspace.js';
import { createWorkspaceBackedRuntimeStateStore } from '../workspace-backed-store.js';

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

describe('createWorkspaceBackedRuntimeStateStore', () => {
  it('uses canonical package compilation + activation gate as the formal runtime bootstrap path', async () => {
    workspacePath = createTempWorkspace('alan-runtime-realpath-');
    writeFile('IDENTITY.md', '# Test Character\n\n## Personality\n- 胆小、害怕打扰、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '你是一个冷静克制但在意用户的人。',
      mes_example: '<START> 我在。你慢慢说。',
    }, null, 2));

    const store = createWorkspaceBackedRuntimeStateStore({
      driver: 'memory',
      workspace_path: workspacePath,
      package_class: 'standard_character',
      resolveActivationInputs: async () => ({
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
      }),
      resolveGoalStack: async () => ({
        domain_goals: ['stabilize_user_affect'],
        character_goals: ['preserve_connection'],
        turn_goals: [],
      }),
    });

    const state = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(state.personality_profile.inhibition).not.toBe(50);
    expect(state.goal_stack.domain_goals).toEqual(['stabilize_user_affect']);
  });

  it('fails real-path bootstrap if the compiled package still has not passed activation gating', async () => {
    workspacePath = createTempWorkspace('alan-runtime-realpath-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '普通角色。',
      mes_example: '<START> hi',
    }, null, 2));

    const store = createWorkspaceBackedRuntimeStateStore({
      driver: 'memory',
      workspace_path: workspacePath,
      package_class: 'standard_character',
    });

    await expect(store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    })).rejects.toThrow(/activation-ready/);
  });
});
