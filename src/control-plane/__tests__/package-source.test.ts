import { describe, expect, it } from 'vitest';
import { resolvePackageSource } from '../package-source.js';

describe('resolvePackageSource', () => {
  it('resolves a standard-character package source without creator overlay', () => {
    const result = resolvePackageSource({
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      requested_domain_profile: 'companion_safe',
      package_class: 'standard_character',
    });

    expect(result).toEqual({
      source_id: 'workspace:char-a',
      workspace_path: '/tmp/ws',
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      package_class: 'standard_character',
      runtime_domain_profile: 'companion_safe',
      external_agent_identity: undefined,
    });
  });

  it('resolves a creator-twin-aware package source with external identity intact', () => {
    const result = resolvePackageSource({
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

    expect(result).toEqual({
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
    });
  });
});
