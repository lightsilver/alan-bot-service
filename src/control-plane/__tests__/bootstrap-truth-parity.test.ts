import { describe, expect, it } from 'vitest';
import { resolveRuntimeBootstrapSource } from '../bootstrap.js';
import {
  buildControlPlaneDebugSummary,
  buildControlPlaneDebugSummaryFromBootstrap,
  compareControlPlaneDebugSummaries,
} from '../debug.js';
import {
  createActivationInputSource,
  createBootstrapSource,
  createPolicyResolutionOutput,
  createResolvedPackageSource,
  type PackageSourceRequest,
} from '../types.js';

function makePackageSourceRequest(overrides?: Partial<PackageSourceRequest>): PackageSourceRequest {
  return {
    workspace_path: '/tmp/ws',
    tenant_id: 'tenant-a',
    character_id: 'char-a',
    requested_domain_profile: 'companion_safe',
    package_class: 'standard_character',
    ...overrides,
  };
}

function makeSummaryFromBootstrap(input: {
  domain_profile: 'companion_safe' | 'therapeutic_support' | 'creator_adult';
  package_class?: 'standard_character' | 'creator_twin';
  relationship_seed?: 'unknown' | 'safe_default' | 'review_required';
  boundary_profile?: 'safe_default' | 'review_required' | 'policy_restricted';
  external_agent_identity?: { did: string; handle: string; provider: string; public_profile_url: string; mailbox_address: string; verification_method: string; status: 'linked' };
}) {
  const bootstrap = resolveRuntimeBootstrapSource({
    request: makePackageSourceRequest({
      requested_domain_profile: input.domain_profile,
      package_class: input.package_class ?? 'standard_character',
      external_agent_identity: input.external_agent_identity,
    }),
    activationDefaults: {
      relationship_seed: input.relationship_seed,
      boundary_profile: input.boundary_profile,
    },
  });

  return buildControlPlaneDebugSummaryFromBootstrap({
    bootstrap_source: bootstrap,
    activation_readiness: {
      private_activation_ready: true,
      public_activation_ready: false,
      lifecycle_state: 'activation_ready',
    },
  });
}

describe('bootstrap truth parity', () => {
  describe('same domain_profile produces same policy_resolution via both paths', () => {
    it('companion_safe domain yields identical resolution through runtime and public-profile summary paths', () => {
      const bootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest({ requested_domain_profile: 'companion_safe' }),
      });

      const runtimeSummary = buildControlPlaneDebugSummary({
        package_source: bootstrap.package_source,
        policy_resolution: bootstrap.policy_resolution,
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: false,
          lifecycle_state: 'activation_ready',
        },
      });

      const bootstrapSummary = buildControlPlaneDebugSummaryFromBootstrap({
        bootstrap_source: bootstrap,
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: false,
          lifecycle_state: 'activation_ready',
        },
      });

      expect(runtimeSummary.policy_resolution).toEqual(bootstrapSummary.policy_resolution);
      expect(runtimeSummary.package_source.runtime_domain_profile).toBe(
        bootstrapSummary.package_source.runtime_domain_profile,
      );
    });

    it('creator_adult domain yields identical resolution through both paths', () => {
      const bootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest({
          requested_domain_profile: 'creator_adult',
          package_class: 'creator_twin',
        }),
      });

      const runtimeSummary = buildControlPlaneDebugSummary({
        package_source: bootstrap.package_source,
        policy_resolution: bootstrap.policy_resolution,
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: true,
          lifecycle_state: 'activation_ready',
        },
      });

      const bootstrapSummary = buildControlPlaneDebugSummaryFromBootstrap({
        bootstrap_source: bootstrap,
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: true,
          lifecycle_state: 'activation_ready',
        },
      });

      expect(runtimeSummary).toEqual(bootstrapSummary);
    });
  });

  describe('bootstrap source provenance is traced consistently', () => {
    it('resolveRuntimeBootstrapSource preserves domain_profile from request through to policy_resolution', () => {
      const bootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest({ requested_domain_profile: 'therapeutic_support' }),
      });

      expect(bootstrap.package_source.runtime_domain_profile).toBe('therapeutic_support');
      expect(bootstrap.policy_resolution.runtime_domain_profile).toBe('therapeutic_support');
    });

    it('bootstrap source carries activation_inputs derived from policy_resolution', () => {
      const bootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest({ requested_domain_profile: 'companion_safe' }),
        activationDefaults: {
          relationship_seed: 'safe_default',
          boundary_profile: 'safe_default',
        },
      });

      expect(bootstrap.activation_inputs.relationship_seed).toBe(
        bootstrap.policy_resolution.relationship_seed,
      );
      expect(bootstrap.activation_inputs.boundary_profile).toBe(
        bootstrap.policy_resolution.boundary_profile,
      );
    });

    it('package_source.source_id follows workspace:<character_id> convention', () => {
      const bootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest({ character_id: 'my-char-123' }),
      });

      expect(bootstrap.package_source.source_id).toBe('workspace:my-char-123');
    });

    it('external_agent_identity propagates from request to bootstrap source', () => {
      const identity = {
        did: 'did:wba:awiki.ai:cgw:xyz',
        handle: 'cgw.awiki.ai',
        provider: 'awiki',
        public_profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
        verification_method: 'did-wba',
        status: 'linked' as const,
      };

      const bootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest({
          package_class: 'creator_twin',
          requested_domain_profile: 'creator_adult',
          external_agent_identity: identity,
        }),
      });

      expect(bootstrap.package_source.external_agent_identity?.handle).toBe('cgw.awiki.ai');
      expect(bootstrap.package_source.external_agent_identity?.did).toBe('did:wba:awiki.ai:cgw:xyz');
    });
  });

  describe('changing domain_profile changes resolution output predictably', () => {
    it('companion_safe and creator_adult produce different runtime_domain_profile values', () => {
      const companionSummary = makeSummaryFromBootstrap({ domain_profile: 'companion_safe' });
      const creatorSummary = makeSummaryFromBootstrap({
        domain_profile: 'creator_adult',
        package_class: 'creator_twin',
      });

      expect(companionSummary.policy_resolution.runtime_domain_profile).toBe('companion_safe');
      expect(creatorSummary.policy_resolution.runtime_domain_profile).toBe('creator_adult');
      expect(companionSummary.policy_resolution.runtime_domain_profile).not.toBe(
        creatorSummary.policy_resolution.runtime_domain_profile,
      );
    });

    it('therapeutic_support produces a distinct resolution from companion_safe', () => {
      const therapeuticSummary = makeSummaryFromBootstrap({ domain_profile: 'therapeutic_support' });
      const companionSummary = makeSummaryFromBootstrap({ domain_profile: 'companion_safe' });

      expect(therapeuticSummary.policy_resolution.runtime_domain_profile).toBe('therapeutic_support');
      expect(companionSummary.policy_resolution.runtime_domain_profile).toBe('companion_safe');
    });

    it('changing activation defaults changes the policy resolution output', () => {
      const defaultBootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest(),
      });
      const customBootstrap = resolveRuntimeBootstrapSource({
        request: makePackageSourceRequest(),
        activationDefaults: {
          relationship_seed: 'safe_default',
          boundary_profile: 'safe_default',
        },
      });

      expect(defaultBootstrap.policy_resolution.relationship_seed).not.toBe(
        customBootstrap.policy_resolution.relationship_seed,
      );
    });
  });

  describe('compare function correctly identifies drift between paths', () => {
    it('reports no drift when runtime and public-profile use identical bootstrap inputs', () => {
      const summary = makeSummaryFromBootstrap({ domain_profile: 'companion_safe' });

      const result = compareControlPlaneDebugSummaries({
        runtime: summary,
        public_profile: summary,
      });

      expect(result.matches).toBe(true);
      expect(result.differences).toEqual([]);
    });

    it('detects domain_profile drift between runtime and public-profile', () => {
      const runtimeSummary = makeSummaryFromBootstrap({ domain_profile: 'companion_safe' });
      const publicSummary = makeSummaryFromBootstrap({
        domain_profile: 'creator_adult',
        package_class: 'creator_twin',
      });

      const result = compareControlPlaneDebugSummaries({
        runtime: runtimeSummary,
        public_profile: publicSummary,
      });

      expect(result.matches).toBe(false);
      expect(result.differences).toContain('runtime_domain_profile mismatch');
      expect(result.differences).toContain('package_class mismatch');
    });

    it('detects relationship_seed drift alone without other field changes', () => {
      const runtime = buildControlPlaneDebugSummary({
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
        }),
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: false,
          lifecycle_state: 'activation_ready',
        },
      });

      const publicProfile = buildControlPlaneDebugSummary({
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
          relationship_seed: 'unknown',
          boundary_profile: 'safe_default',
        }),
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: false,
          lifecycle_state: 'activation_ready',
        },
      });

      const result = compareControlPlaneDebugSummaries({
        runtime,
        public_profile: publicProfile,
      });

      expect(result.matches).toBe(false);
      expect(result.differences).toEqual(['relationship_seed mismatch']);
    });

    it('detects external_identity_handle drift', () => {
      const runtime = buildControlPlaneDebugSummary({
        package_source: createResolvedPackageSource({
          source_id: 'workspace:char-a',
          workspace_path: '/tmp/ws',
          tenant_id: 'tenant-a',
          character_id: 'char-a',
          package_class: 'creator_twin',
          runtime_domain_profile: 'creator_adult',
          external_agent_identity: {
            did: 'did:wba:awiki.ai:cgw:abc',
            handle: 'handle-a.awiki.ai',
            provider: 'awiki',
            public_profile_url: 'https://handle-a.awiki.ai',
            mailbox_address: 'handle-a.awiki.ai',
            verification_method: 'did-wba',
            status: 'linked',
          },
        }),
        policy_resolution: createPolicyResolutionOutput({
          runtime_domain_profile: 'creator_adult',
          relationship_seed: 'unknown',
          boundary_profile: 'review_required',
        }),
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: true,
          lifecycle_state: 'activation_ready',
        },
      });

      const publicProfile = buildControlPlaneDebugSummary({
        package_source: createResolvedPackageSource({
          source_id: 'workspace:char-a',
          workspace_path: '/tmp/ws',
          tenant_id: 'tenant-a',
          character_id: 'char-a',
          package_class: 'creator_twin',
          runtime_domain_profile: 'creator_adult',
          external_agent_identity: {
            did: 'did:wba:awiki.ai:cgw:xyz',
            handle: 'handle-b.awiki.ai',
            provider: 'awiki',
            public_profile_url: 'https://handle-b.awiki.ai',
            mailbox_address: 'handle-b.awiki.ai',
            verification_method: 'did-wba',
            status: 'linked',
          },
        }),
        policy_resolution: createPolicyResolutionOutput({
          runtime_domain_profile: 'creator_adult',
          relationship_seed: 'unknown',
          boundary_profile: 'review_required',
        }),
        activation_readiness: {
          private_activation_ready: true,
          public_activation_ready: true,
          lifecycle_state: 'activation_ready',
        },
      });

      const result = compareControlPlaneDebugSummaries({
        runtime,
        public_profile: publicProfile,
      });

      expect(result.matches).toBe(false);
      expect(result.differences).toEqual(['external_identity_handle mismatch']);
    });
  });
});
