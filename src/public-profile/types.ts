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
    latest_dispatch_intent?: string | null;
    latest_intent_summary?: string | null;
    latest_significance?: number | null;
    latest_outcome?: {
      outcome_level: string | null;
      primary_outcome_eligible: boolean;
      source_type: string;
      retelling_pressure: 'low' | 'medium' | 'high' | null;
    } | null;
    latest_presence?: {
      dispatch_type: 'private_outing' | 'public_dispatch';
      selected_hub: string | null;
      placement_count: number;
      live_placement_count: number;
      visible_placement_count: number;
      completed_at: string | null;
      has_retelling_hook: boolean;
    } | null;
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
