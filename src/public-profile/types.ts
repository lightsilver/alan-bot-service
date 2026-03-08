import type { ExternalAgentIdentity } from '../character-compilation/types.js';
import type { DomainProfile } from '../behavior/state/types.js';

export interface PublicProfile {
  character_id: string;
  display_name: string;
  summary: string;
  public_identity?: {
    handle: string;
    profile_url: string;
    mailbox_address: string;
  };
  public_capabilities: {
    domain_profile: DomainProfile;
    public_life_enabled: boolean;
    delegated_public_shadow_ready: boolean;
  };
  public_presence: {
    status: 'private_only' | 'public_ready';
    handle: string | null;
  };
  public_presence_summary?: {
    status: 'inactive' | 'recent_activity';
    latest_plaza_id: string | null;
    latest_outcome_level: string | null;
    recent_public_activity: {
      activity_count: number;
      latest_plaza_id: string | null;
      latest_outcome_level: string | null;
    };
  };
  public_shadow?: {
    shadow_id: string;
    status: 'draft' | 'public_ready' | 'disabled';
    public_identity_handle: string | null;
    latest_anchor?: {
      plaza_id: string | null;
      outcome_level: string | null;
    };
  };
}

export type PublicProfileIdentity = Pick<ExternalAgentIdentity, 'handle' | 'public_profile_url' | 'mailbox_address'>;
