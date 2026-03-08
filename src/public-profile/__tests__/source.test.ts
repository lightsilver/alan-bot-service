import { describe, expect, it } from 'vitest';
import { resolvePublicProfileBootstrapSource, resolvePublicProfilePackageInput } from '../source.js';

describe('resolvePublicProfilePackageInput', () => {
  it('defaults to a standard companion profile when no public profile overrides are provided', () => {
    const result = resolvePublicProfilePackageInput({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
    });

    expect(result).toEqual({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'workspace:char-a',
      package_class: 'standard_character',
      policy_runtime_domain_profile: 'companion_safe',
      external_agent_identity: undefined,
    });
  });

  it('produces a creator-twin-aware package input when explicit public profile overrides are provided', () => {
    const result = resolvePublicProfilePackageInput({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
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
    });

    expect(result).toEqual({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      source_id: 'workspace:creator_twin_ella',
      package_class: 'creator_twin',
      policy_runtime_domain_profile: 'creator_adult',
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
  });
});


describe('resolvePublicProfileBootstrapSource', () => {
  it('preserves creator-twin request specialization while returning the shared bootstrap object', () => {
    const result = resolvePublicProfileBootstrapSource({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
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
