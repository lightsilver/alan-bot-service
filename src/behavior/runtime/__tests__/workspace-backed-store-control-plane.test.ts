import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../../testkit/tmp-workspace.js';
import { createWorkspaceBackedRuntimeStateStore, resolveWorkspaceBackedRuntimeBootstrapSource } from '../workspace-backed-store.js';
import { createPolicyResolutionOutput, createResolvedPackageSource } from '../../../control-plane/types.js';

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

describe('workspace-backed runtime store control-plane convergence', () => {
  it('can bootstrap from resolved package source + policy output without free-floating activation defaults', async () => {
    workspacePath = createTempWorkspace('alan-runtime-control-plane-');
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
      resolvePackageSource: async (identity) => createResolvedPackageSource({
        source_id: `workspace:${identity.character_id}`,
        workspace_path: workspacePath,
        tenant_id: identity.tenant_id,
        character_id: identity.character_id,
        package_class: 'standard_character',
        runtime_domain_profile: 'therapeutic_support',
      }),
      resolvePolicyOutput: async () => createPolicyResolutionOutput({
        runtime_domain_profile: 'therapeutic_support',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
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

    expect(state.identity.domain_profile).toBe('therapeutic_support');
    expect(state.relationship_profile.trust_score).toBeGreaterThan(50);
    expect(state.goal_stack.domain_goals).toEqual(['stabilize_user_affect']);
  });


  it('exposes the shared RuntimeBootstrapSource before compiling the runtime package', async () => {
    workspacePath = createTempWorkspace('alan-runtime-bootstrap-source-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '普通角色。',
      mes_example: '<START> hi',
    }, null, 2));

    const bootstrap = await resolveWorkspaceBackedRuntimeBootstrapSource({
      identity: {
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        user_id: 'user-a',
        session_id: 'session-1',
        domain_profile: 'companion_safe',
      },
      workspace_path: workspacePath,
      resolvePackageSource: async (identity) => createResolvedPackageSource({
        source_id: `workspace:${identity.character_id}`,
        workspace_path: workspacePath,
        tenant_id: identity.tenant_id,
        character_id: identity.character_id,
        package_class: 'standard_character',
        runtime_domain_profile: 'therapeutic_support',
      }),
      resolvePolicyOutput: async () => createPolicyResolutionOutput({
        runtime_domain_profile: 'therapeutic_support',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
      }),
    });

    expect(bootstrap.package_source.runtime_domain_profile).toBe('therapeutic_support');
    expect(bootstrap.policy_resolution).toEqual({
      runtime_domain_profile: 'therapeutic_support',
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
      warnings: [],
    });
    expect(bootstrap.activation_inputs).toEqual({
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
    });
  });

});
