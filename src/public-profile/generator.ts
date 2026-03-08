import type { CanonicalCharacterPackage } from '../character-compilation/types.js';
import type { PublicProfile } from './types.js';

export function generatePublicProfile(pkg: CanonicalCharacterPackage): PublicProfile {
  const handle = pkg.external_agent_identity?.handle ?? null;
  const public_ready = pkg.social_extension.public_life_enabled && pkg.social_extension.delegated_public_shadow_ready;

  return {
    character_id: pkg.identity.character_id,
    display_name: pkg.character_kernel.character_name,
    summary: `${pkg.character_kernel.character_name} — public profile preview`,
    public_identity: pkg.external_agent_identity
      ? {
          handle: pkg.external_agent_identity.handle,
          profile_url: pkg.external_agent_identity.public_profile_url,
          mailbox_address: pkg.external_agent_identity.mailbox_address,
        }
      : undefined,
    public_capabilities: {
      domain_profile: pkg.boundary_and_risk.runtime_domain_profile,
      public_life_enabled: pkg.social_extension.public_life_enabled,
      delegated_public_shadow_ready: pkg.social_extension.delegated_public_shadow_ready,
    },
    public_presence: {
      status: public_ready ? 'public_ready' : 'private_only',
      handle,
    },
    public_shadow: {
      shadow_id: `shadow:${pkg.identity.character_id}`,
      status: public_ready ? 'public_ready' : 'draft',
      public_identity_handle: handle,
    },
  };
}
