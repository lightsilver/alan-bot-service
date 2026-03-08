import { describe, expect, it } from 'vitest';
import { createEmptyCharacterPackage } from '../../character-compilation/types.js';
import { generatePublicProfile } from '../generator.js';

describe('generatePublicProfile', () => {
  it('generates a stable public-facing profile from a canonical package', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      source_id: 'source-a',
    });
    pkg.character_kernel.character_name = 'Ella';
    pkg.package_class = 'creator_twin';
    pkg.external_agent_identity = {
      did: 'did:wba:awiki.ai:cgw:abc',
      handle: 'cgw.awiki.ai',
      provider: 'awiki',
      public_profile_url: 'https://cgw.awiki.ai',
      mailbox_address: 'cgw.awiki.ai',
      verification_method: 'did-wba',
      status: 'linked',
    };

    const profile = generatePublicProfile(pkg);

    expect(profile.character_id).toBe('creator_twin_ella');
    expect(profile.display_name).toBe('Ella');
    expect(profile.public_identity?.handle).toBe('cgw.awiki.ai');
    expect(profile.public_identity?.mailbox_address).toBe('cgw.awiki.ai');
    expect(profile.public_capabilities).toEqual({
      domain_profile: 'companion_safe',
      public_life_enabled: false,
      delegated_public_shadow_ready: false,
    });
    expect(profile.public_presence).toEqual({
      status: 'private_only',
      handle: 'cgw.awiki.ai',
    });
  });

  it('does not leak raw prompt or internal runtime-only fields', () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'char-a',
      source_id: 'source-a',
    });

    const profile = generatePublicProfile(pkg) as unknown as Record<string, unknown>;

    expect(profile).not.toHaveProperty('system_prompt');
    expect(profile).not.toHaveProperty('post_history_instructions');
    expect(profile).not.toHaveProperty('await_contract');
  });
});


it('exposes non-sensitive public capability flags from the canonical package', () => {
  const pkg = createEmptyCharacterPackage({
    tenant_id: 'tenant-a',
    character_id: 'char-cap',
    source_id: 'source-a',
  });
  pkg.boundary_and_risk.runtime_domain_profile = 'creator_adult';
  pkg.social_extension.public_life_enabled = true;
  pkg.social_extension.delegated_public_shadow_ready = true;

  const profile = generatePublicProfile(pkg);

  expect(profile.public_capabilities).toEqual({
    domain_profile: 'creator_adult',
    public_life_enabled: true,
    delegated_public_shadow_ready: true,
  });
  expect(profile.public_presence).toEqual({
    status: 'public_ready',
    handle: null,
  });
});


it('keeps public presence private when social extension is not ready', () => {
  const pkg = createEmptyCharacterPackage({
    tenant_id: 'tenant-a',
    character_id: 'char-presence',
    source_id: 'source-a',
  });
  pkg.external_agent_identity = {
    did: 'did:wba:awiki.ai:cgw:presence',
    handle: 'presence.awiki.ai',
    provider: 'awiki',
    public_profile_url: 'https://presence.awiki.ai',
    mailbox_address: 'presence.awiki.ai',
    verification_method: 'did-wba',
    status: 'linked',
  };

  const profile = generatePublicProfile(pkg);

  expect(profile.public_presence).toEqual({
    status: 'private_only',
    handle: 'presence.awiki.ai',
  });
});
