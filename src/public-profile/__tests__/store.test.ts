import { describe, expect, it } from 'vitest';
import { createEmptyCharacterPackage } from '../../character-compilation/types.js';
import { createPackageBackedPublicProfileStore, createPublicProfileStore } from '../store.js';
import type { PublicProfile } from '../types.js';

describe('public profile store', () => {
  it('persists and reloads a generated public profile by character id', async () => {
    const store = createPublicProfileStore();
    const profile: PublicProfile = {
      character_id: 'creator_twin_ella',
      display_name: 'Ella',
      summary: 'Ella — public profile preview',
      public_identity: {
        handle: 'cgw.awiki.ai',
        profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
      },
      public_capabilities: {
        domain_profile: 'companion_safe',
        public_life_enabled: false,
        delegated_public_shadow_ready: false,
      },
      public_presence: {
        status: 'private_only',
        handle: 'cgw.awiki.ai',
      },
    };

    await store.saveProfile(profile);

    await expect(store.loadProfile('creator_twin_ella')).resolves.toEqual(profile);
  });

  it('can derive a profile from a canonical package on first read', async () => {
    const pkg = createEmptyCharacterPackage({
      tenant_id: 'tenant-a',
      character_id: 'creator_twin_ella',
      source_id: 'source-a',
    });
    pkg.package_class = 'creator_twin';
    pkg.character_kernel.character_name = 'Ella';
    pkg.external_agent_identity = {
      did: 'did:wba:awiki.ai:cgw:abc',
      handle: 'cgw.awiki.ai',
      provider: 'awiki',
      public_profile_url: 'https://cgw.awiki.ai',
      mailbox_address: 'cgw.awiki.ai',
      verification_method: 'did-wba',
      status: 'linked',
    };

    const store = createPackageBackedPublicProfileStore({
      resolvePackage: async (characterId: string) => {
        expect(characterId).toBe('creator_twin_ella');
        return pkg;
      },
    });

    const profile = await store.getOrCreateProfile('creator_twin_ella');

    expect(profile).toEqual({
      character_id: 'creator_twin_ella',
      display_name: 'Ella',
      summary: 'Ella — public profile preview',
      public_identity: {
        handle: 'cgw.awiki.ai',
        profile_url: 'https://cgw.awiki.ai',
        mailbox_address: 'cgw.awiki.ai',
      },
      public_capabilities: {
        domain_profile: 'companion_safe',
        public_life_enabled: false,
        delegated_public_shadow_ready: false,
      },
      public_presence: {
        status: 'private_only',
        handle: 'cgw.awiki.ai',
      },
      public_shadow: {
        shadow_id: 'shadow:creator_twin_ella',
        status: 'draft',
        public_identity_handle: 'cgw.awiki.ai',
      },
    });
  });
});
