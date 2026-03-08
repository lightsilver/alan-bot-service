import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveWorkspaceBackedControlPlaneArtifacts } from '../../behavior/runtime/workspace-backed-store.js';
import { createTempWorkspace, removeTempWorkspace } from '../../testkit/tmp-workspace.js';
import { resolvePublicProfilePackageInput, resolvePublicProfilePackageSource } from '../../public-profile/source.js';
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

describe('runtime/public-profile control-plane parity', () => {
  it('keeps package-source semantics aligned between runtime bootstrap and public-profile source resolution', async () => {
    workspacePath = createTempWorkspace('alan-control-plane-parity-');
    writeFile('IDENTITY.md', '# Creator Twin');
    writeFile('SOUL.md', '# Soul');
    writeFile('internal/card-data.json', JSON.stringify({
      character_name: 'Ella',
      system_prompt: 'creator twin',
      mes_example: '<START> hi',
    }, null, 2));

    const publicProfileInput = {
      workspace_path: workspacePath,
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      public_profile_package_class: 'creator_twin' as const,
      public_profile_domain_profile: 'creator_adult' as const,
      public_profile_external_agent_identity: {
        did: 'did:wba:awiki.ai:cgw:abc',
        handle: 'cgw.awiki.ai',
        provider: 'awiki',
        public_profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
        verification_method: 'did-wba',
        status: 'linked' as const,
      },
    };

    const resolved = await resolveWorkspaceBackedControlPlaneArtifacts({
      identity: {
        tenant_id: 'tenant-a',
        character_id: 'creator_twin_ella',
        user_id: '__public_profile__',
        session_id: '__public_profile__',
        domain_profile: 'creator_adult',
      },
      workspace_path: workspacePath,
      resolvePackageSource: async () => resolvePublicProfilePackageSource(publicProfileInput),
    });
    const packageInput = resolvePublicProfilePackageInput(publicProfileInput);

    expect(resolved.bootstrap_source.package_source.source_id).toBe(packageInput.source_id);
    expect(resolved.bootstrap_source.package_source.package_class).toBe(packageInput.package_class);
    expect(resolved.bootstrap_source.package_source.runtime_domain_profile).toBe(packageInput.policy_runtime_domain_profile);
    expect(resolved.bootstrap_source.package_source.external_agent_identity?.handle).toBe(
      packageInput.external_agent_identity?.handle,
    );
    expect(resolved.bootstrap_source.policy_resolution).toEqual({
      runtime_domain_profile: 'creator_adult',
      relationship_seed: 'unknown',
      boundary_profile: 'review_required',
      warnings: [],
    });
  });

  it('keeps engine public-profile debug summary aligned with the real bootstrap path', async () => {
    workspacePath = createTempWorkspace('alan-engine-control-plane-parity-');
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
    const resolved = await resolveWorkspaceBackedControlPlaneArtifacts({
      identity: {
        tenant_id: engine.config.agent_id,
        character_id: path.basename(engine.config.workspace_path),
        user_id: '__public_profile__',
        session_id: '__public_profile__',
        domain_profile: 'creator_adult',
      },
      workspace_path: engine.config.workspace_path,
      resolvePackageSource: async () => resolvePublicProfilePackageSource({
        workspace_path: engine.config.workspace_path,
        tenant_id: engine.config.agent_id,
        character_id: path.basename(engine.config.workspace_path),
        public_profile_package_class: engine.config.public_profile_package_class,
        public_profile_domain_profile: engine.config.public_profile_domain_profile,
        public_profile_external_agent_identity: engine.config.public_profile_external_agent_identity,
      }),
    });

    expect(debug.package_source.source_id).toBe(resolved.bootstrap_source.package_source.source_id);
    expect(debug.package_source.package_class).toBe(resolved.bootstrap_source.package_source.package_class);
    expect(debug.package_source.runtime_domain_profile).toBe(resolved.bootstrap_source.package_source.runtime_domain_profile);
    expect(debug.package_source.external_agent_identity?.handle).toBe(
      resolved.bootstrap_source.package_source.external_agent_identity?.handle,
    );
    expect(debug.policy_resolution).toEqual(resolved.bootstrap_source.policy_resolution);

    engine.destroy();
  });
});
