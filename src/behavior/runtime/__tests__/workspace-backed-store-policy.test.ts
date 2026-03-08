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

describe('workspace-backed runtime store activation inputs', () => {
  it('uses a resolver callback instead of relying on engine-side hardcoded defaults', async () => {
    workspacePath = createTempWorkspace('alan-activation-inputs-');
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
      resolveActivationInputs: async () => ({
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
      }),
    });

    const state = await store.getOrCreateState({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(state.relationship_profile.trust_score).toBeGreaterThan(50);
    expect(state.relationship_profile.safety_score).toBeGreaterThan(50);
  });
});
