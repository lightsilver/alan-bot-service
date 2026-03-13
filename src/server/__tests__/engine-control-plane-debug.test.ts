import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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

describe('AlanEngine control-plane debug accessors', () => {
  it('exposes runtime bootstrap control-plane summary from the real path', async () => {
    workspacePath = createTempWorkspace('alan-engine-control-plane-');
    writeFile('IDENTITY.md', '# Test Character');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Test Character',
      system_prompt: '普通角色。',
      mes_example: '<START> hi',
    }, null, 2));

    const engine = createTestAlanEngine({ workspacePath });
    const debug = await engine.getBehaviorRuntimeControlPlaneDebug({
      user_id: 'user-a',
      session_id: 'session-1',
      domain_profile: 'companion_safe',
    });

    expect(debug.package_source.source_id.startsWith('workspace:')).toBe(true);
    expect(debug.package_source.package_class).toBe('standard_character');
    expect(debug.policy_resolution.runtime_domain_profile).toBe('companion_safe');
    expect(debug.activation_readiness.lifecycle_state).toBe('activation_ready');
    expect(debug.activation_readiness.commissioning_state).toBe('public_ready');
    if (!debug.artifacts) throw new Error('expected runtime artifacts');
    expect(debug.artifacts.import_recipe_version).toBe('alan_control_plane_v1');
    expect(Array.isArray(debug.artifacts.recommended_calibration_patches)).toBe(true);

    engine.destroy();
  });

  it('exposes creator-twin-aware public-profile control-plane summary', async () => {
    workspacePath = createTempWorkspace('alan-engine-public-profile-control-plane-');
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
        public_profile_external_agent_identity: {
          did: 'did:wba:awiki.ai:cgw:abc',
          handle: 'cgw.awiki.ai',
          provider: 'awiki',
          public_profile_url: 'https://cgw.awiki.ai',
          mailbox_address: 'cgw.awiki.ai',
          verification_method: 'did-wba',
          status: 'linked',
        },
      } as any),
    });

    const debug = await engine.getPublicProfileControlPlaneDebug();

    expect(debug.package_source.package_class).toBe('creator_twin');
    expect(debug.package_source.runtime_domain_profile).toBe('creator_adult');
    expect(debug.package_source.external_agent_identity?.handle).toBe('cgw.awiki.ai');
    if (!debug.artifacts) throw new Error('expected public-profile artifacts');
    expect(debug.artifacts.validation_profile.runtime_domain_profile).toBe('creator_adult');
    expect(typeof debug.artifacts.compile_report.commissioning_state).toBe('string');

    engine.destroy();
  });
});


it('uses the same policy-resolution helper semantics for public-profile debug as runtime bootstrap', async () => {
  workspacePath = createTempWorkspace('alan-engine-public-profile-policy-');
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
      public_profile_external_agent_identity: {
        did: 'did:wba:awiki.ai:cgw:abc',
        handle: 'cgw.awiki.ai',
        provider: 'awiki',
        public_profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
        verification_method: 'did-wba',
        status: 'linked',
      },
    } as any),
  });

  const debug = await engine.getPublicProfileControlPlaneDebug();

  expect(debug.policy_resolution).toEqual({
    runtime_domain_profile: 'creator_adult',
    relationship_seed: 'unknown',
    boundary_profile: 'review_required',
    warnings: [],
  });
  if (!debug.artifacts) throw new Error('expected public-profile artifacts');
  expect(debug.artifacts.compile_report.blockers).toContain('relationship_seed_unknown');

  engine.destroy();
});
