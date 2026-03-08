import { describe, expect, it } from 'vitest';
import { buildControlPlaneDebugSummary, buildControlPlaneDebugSummaryFromBootstrap } from '../debug.js';
import { createActivationInputSource, createBootstrapSource, createPolicyResolutionOutput, createResolvedPackageSource } from '../types.js';

describe('buildControlPlaneDebugSummary', () => {
  it('exposes package source, policy output, and activation readiness in one read-only summary', () => {
    const summary = buildControlPlaneDebugSummary({
      package_source: createResolvedPackageSource({
        source_id: 'workspace:char-a',
        workspace_path: '/tmp/ws',
        tenant_id: 'tenant-a',
        character_id: 'char-a',
        package_class: 'standard_character',
        runtime_domain_profile: 'companion_safe',
      }),
      policy_resolution: createPolicyResolutionOutput({
        runtime_domain_profile: 'companion_safe',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: ['seed_from_policy_default'],
      }),
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: false,
        lifecycle_state: 'activation_ready',
      },
    });

    expect(summary).toEqual({
      package_source: {
        source_id: 'workspace:char-a',
        package_class: 'standard_character',
        runtime_domain_profile: 'companion_safe',
        external_agent_identity: undefined,
      },
      policy_resolution: {
        runtime_domain_profile: 'companion_safe',
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: ['seed_from_policy_default'],
      },
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: false,
        lifecycle_state: 'activation_ready',
      },
    });
  });


  it('can derive the same summary directly from RuntimeBootstrapSource plus activation readiness', () => {
    const bootstrap = createBootstrapSource({
      package_source: createResolvedPackageSource({
        source_id: 'workspace:creator_twin_ella',
        workspace_path: '/tmp/ws',
        tenant_id: 'tenant-a',
        character_id: 'creator_twin_ella',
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
      }),
      policy_resolution: createPolicyResolutionOutput({
        runtime_domain_profile: 'creator_adult',
        relationship_seed: 'unknown',
        boundary_profile: 'review_required',
        warnings: [],
      }),
      activation_inputs: createActivationInputSource({
        relationship_seed: 'unknown',
        boundary_profile: 'review_required',
      }),
    });

    const summary = buildControlPlaneDebugSummaryFromBootstrap({
      bootstrap_source: bootstrap,
      activation_readiness: {
        private_activation_ready: true,
        public_activation_ready: true,
        lifecycle_state: 'activation_ready',
      },
    });

    expect(summary).toEqual({
      package_source: {
        source_id: 'workspace:creator_twin_ella',
        package_class: 'creator_twin',
        runtime_domain_profile: 'creator_adult',
        external_agent_identity: { handle: 'cgw.awiki.ai' },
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
    });
  });

});
