import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { compileWorkspaceToCharacterPackage, recommendCalibrationPatches } from '../compiler.js';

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

describe('compileWorkspaceToCharacterPackage', () => {
  it('compiles workspace assets into a canonical package draft shell', () => {
    workspacePath = createTempWorkspace('alan-compiler-');
    writeFile('IDENTITY.md', '# Lin Wan\n\n## Personality\n- 冷静、克制、持续关注用户。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 温柔、外露');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Lin Wan',
      system_prompt: '你是一个冷静克制但在意用户的人。',
      mes_example: '<START> 你先说。',
    }, null, 2));

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'lin-wan',
      source_id: 'import-001',
    });

    expect(pkg.identity.character_id).toBe('lin-wan');
    expect(pkg.character_kernel.character_name).toBe('Lin Wan');
    expect(pkg.policy_resolution.lifecycle_state).toBe('compiled_draft');
  });

  it('compiles personality into character_kernel instead of mutating runtime state directly', () => {
    workspacePath = createTempWorkspace('alan-compiler-');
    writeFile('IDENTITY.md', '# Test\n\n## Personality\n- 胆小、害怕打扰。');
    writeFile('SOUL.md', '# Soul\n\n## 说话风格\n- 冷冽、克制');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test',
      system_prompt: '你胆小、克制。',
      mes_example: '<START> 我在。',
    }, null, 2));

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'test',
      source_id: 'import-002',
    });

    expect(pkg.character_kernel.personality_profile.inhibition).not.toBe(50);
    expect(pkg.character_kernel.personality_profile.initiative).not.toBe(50);
  });

  it('resolves runtime_domain_profile from policy input before source hints', () => {
    workspacePath = createTempWorkspace('alan-compiler-');
    writeFile('IDENTITY.md', '# Test');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test',
      system_prompt: '普通角色',
      mes_example: '<START> hi',
    }, null, 2));

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'test',
      source_id: 'import-003',
      policy_runtime_domain_profile: 'creator_adult',
    });

    expect(pkg.boundary_and_risk.runtime_domain_profile).toBe('creator_adult');
  });

  it('derives deterministic calibration patches from unresolved compile-time fields', () => {
    workspacePath = createTempWorkspace('alan-compiler-');
    writeFile('IDENTITY.md', '# Test');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test',
      system_prompt: '普通角色',
      mes_example: '<START> hi',
    }, null, 2));

    const pkg = compileWorkspaceToCharacterPackage({
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'test',
      source_id: 'import-004',
      package_class: 'creator_twin',
    });
    pkg.boundary_and_risk.boundary_profile = 'review_required';

    expect(recommendCalibrationPatches(pkg)).toEqual([
      {
        path: 'character_kernel.relationship_seed',
        recommended_value: 'safe_default',
        reason: 'activation requires an explicit relationship seed',
      },
      {
        path: 'boundary_and_risk.boundary_profile',
        recommended_value: 'safe_default',
        reason: 'review-required boundary profile blocks activation',
      },
      {
        path: 'external_agent_identity',
        recommended_value: 'required_for_creator_twin',
        reason: 'creator_twin public commissioning requires linked external identity',
      },
    ]);
  });
});
