export type DispatchOutcomeLevel = 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';

export interface DelegatedPublicShadow {
  shadow_id: string;
  character_id: string;
  public_identity_handle: string | null;
  status: 'draft' | 'ready' | 'disabled';
}

export interface OutingOffer {
  offer_id: string;
  character_id: string;
  user_id: string;
  offer_type: 'private_outing' | 'public_dispatch';
  status: 'pending_consent' | 'accepted' | 'declined' | 'expired';
  created_at: string;
  expires_at: string;
  dispatch_intent: string;
  intent_summary: string;
  candidate_hubs: string[];
  tone_profile: 'share_not_beg' | 'casual_invite' | 'soft_update';
  user_visible_pitch: string;
  shadow_ref: string | null;
  public_identity_handle: string | null;
}

export interface DispatchInstance {
  dispatch_instance_id: string;
  character_id: string;
  user_id: string;
  source_offer_id: string;
  dispatch_type: 'private_outing' | 'public_dispatch';
  status: 'draft' | 'active' | 'completed' | 'aborted';
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  dispatch_intent: string;
  intent_summary: string;
  candidate_hubs: string[];
  selected_hub: string | null;
  public_shadow_id: string | null;
  outcome_level: DispatchOutcomeLevel | null;
  primary_outcome_id: string | null;
  created_from: 'accepted_offer';
}

export interface PlazaPlacement {
  placement_id: string;
  dispatch_instance_id: string;
  plaza_id: string;
  visibility_state: 'queued' | 'live' | 'hidden';
}

export interface EncounterOutcome {
  outcome_id: string;
  dispatch_instance_id: string;
  significance: number;
  summary: string;
}

export function createPublicShadow(input: {
  character_id: string;
  public_identity_handle: string | null;
}): DelegatedPublicShadow {
  return {
    shadow_id: `shadow:${input.character_id}`,
    character_id: input.character_id,
    public_identity_handle: input.public_identity_handle,
    status: 'draft',
  };
}
