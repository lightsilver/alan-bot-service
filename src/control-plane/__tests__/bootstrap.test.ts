import { describe, expect, it } from 'vitest';
import { resolvePolicyOutput } from '../policy-resolution.js';
import { resolveRuntimeBootstrapSource } from '../bootstrap.js';
import { createPackageSourceRequest } from '../types.js';

describe('resolveRuntimeBootstrapSource', () => {
  it('assembles package source, policy output, and activation inputs into RuntimeBootstrapSource', () => {
    const request = createPackageSourceRequest({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      requested_domain_profile: 'companion_safe',
      package_class: 'standard_character',
    });

    const result = resolveRuntimeBootstrapSource({
      request,
      resolvePolicyOutput: ({ package_source }) => resolvePolicyOutput({
        runtime_domain_profile: package_source.runtime_domain_profile,
        relationship_seed: 'safe_default',
        boundary_profile: 'safe_default',
        warnings: [],
      }),
    });

    expect(result.package_source).toEqual({
      source_id: 'workspace:char-a',
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      package_class: 'standard_character',
      runtime_domain_profile: 'companion_safe',
      external_agent_identity: undefined,
    });
    expect(result.policy_resolution).toEqual({
      runtime_domain_profile: 'companion_safe',
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
      warnings: [],
    });
    expect(result.activation_inputs).toEqual({
      relationship_seed: 'safe_default',
      boundary_profile: 'safe_default',
    });
  });

  it('preserves creator-twin request specialization while still producing the shared bootstrap object', () => {
    const request = createPackageSourceRequest({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      requested_domain_profile: 'creator_adult',
      package_class: 'creator_twin',
      external_agent_identity: {
        did: 'did:wba:awiki.ai:cgw:abc',
        handle: 'cgw.awiki.ai',
        provider: 'awiki',
        public_profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
        verification_method: 'did-wba',
        status: 'linked',
      },
    });

    const result = resolveRuntimeBootstrapSource({
      request,
      resolvePolicyOutput: ({ package_source }) => resolvePolicyOutput({
        runtime_domain_profile: package_source.runtime_domain_profile,
        relationship_seed: 'unknown',
        boundary_profile: 'review_required',
        warnings: [],
      }),
    });

    expect(result.package_source.package_class).toBe('creator_twin');
    expect(result.package_source.runtime_domain_profile).toBe('creator_adult');
    expect(result.package_source.external_agent_identity?.handle).toBe('cgw.awiki.ai');
    expect(result.policy_resolution).toEqual({
      runtime_domain_profile: 'creator_adult',
      relationship_seed: 'unknown',
      boundary_profile: 'review_required',
      warnings: [],
    });
    expect(result.activation_inputs).toEqual({
      relationship_seed: 'unknown',
      boundary_profile: 'review_required',
    });
  });
});
