import { describe, expect, it } from 'vitest';
import { buildControlPlaneDebugSummary, compareControlPlaneDebugSummaries } from '../debug.js';

describe('compareControlPlaneDebugSummaries', () => {
  it('reports matches when the key control-plane fields are identical', () => {
    const runtime = buildControlPlaneDebugSummary({
      package_source: {
        source_id: 'workspace:char-a',
        workspace_path: '/tmp/ws',
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        package_class: 'standard_character',
        runtime_domain_profile: 'companion_safe',
        external_agent_identity: undefined,
      },
      policy_resolution: {
        runtime_domain_profile: 'companion_safe',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
      },
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: false,
        lifecycle_state: 'activation_ready',
      },
    });

    const result = compareControlPlaneDebugSummaries({
      runtime,
      public_profile: runtime,
    });

    expect(result).toEqual({
      matches: true,
      differences: [],
    });
  });

  it('reports readable key-field differences when runtime and public-profile diverge', () => {
    const result = compareControlPlaneDebugSummaries({
      runtime: buildControlPlaneDebugSummary({
        package_source: {
          source_id: 'workspace:char-a',
          workspace_path: '/tmp/ws',
          tenant_id: 'tenant-a',
          character_id: 'char-a',
          package_class: 'standard_character',
          runtime_domain_profile: 'companion_safe',
          external_agent_identity: undefined,
        },
        policy_resolution: {
          runtime_domain_profile: 'companion_safe',
          relationship_seed: 'safe_default',
          boundary_profile: 'safe_default',
          warnings: [],
        },
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: false,
          lifecycle_state: 'activation_ready',
        },
      }),
      public_profile: buildControlPlaneDebugSummary({
        package_source: {
          source_id: 'workspace:char-a',
          workspace_path: '/tmp/ws',
          tenant_id: 'tenant-a',
          character_id: 'char-a',
          package_class: 'creator_twin',
          runtime_domain_profile: 'creator_adult',
          external_agent_identity: {
            did: 'did:wba:awiki.ai:cgw:abc',
            handle: 'cgw.awiki.ai',
            provider: 'awiki',
            public_profile_url: 'https://cgw.awiki.ai',
            mailbox_address: 'cgw.awiki.ai',
            verification_method: 'did-wba',
            status: 'linked',
          },
        },
        policy_resolution: {
          runtime_domain_profile: 'creator_adult',
          relationship_seed: 'unknown',
          boundary_profile: 'review_required',
          warnings: [],
        },
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: true,
          lifecycle_state: 'activation_ready',
        },
      }),
    });

    expect(result.matches).toBe(false);
    expect(result.differences).toEqual([
      'package_class mismatch',
      'runtime_domain_profile mismatch',
      'relationship_seed mismatch',
      'boundary_profile mismatch',
      'external_identity_handle mismatch',
    ]);
  });
});
