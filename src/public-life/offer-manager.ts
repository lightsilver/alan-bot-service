import type { DispatchInstance, OutingOffer } from './types.js';

export function createOutingOffer(input: {
  character_id: string;
  user_id: string;
  offer_type: 'private_outing' | 'public_dispatch';
  intent_summary: string;
  dispatch_intent: string;
  candidate_hubs: string[];
  tone_profile: OutingOffer['tone_profile'];
  created_at: string;
  expires_at: string;
  user_visible_pitch?: string;
  shadow_ref?: string | null;
  public_identity_handle?: string | null;
}): OutingOffer {
  return {
    offer_id: `offer:${input.character_id}:${input.user_id}:${input.created_at}`,
    character_id: input.character_id,
    user_id: input.user_id,
    offer_type: input.offer_type,
    status: 'pending_consent',
    created_at: input.created_at,
    expires_at: input.expires_at,
    dispatch_intent: input.dispatch_intent,
    intent_summary: input.intent_summary,
    candidate_hubs: [...input.candidate_hubs],
    tone_profile: input.tone_profile,
    user_visible_pitch: input.user_visible_pitch ?? '',
    shadow_ref: input.shadow_ref ?? null,
    public_identity_handle: input.public_identity_handle ?? null,
  };
}

export function createDispatchInstance(input: {
  character_id: string;
  user_id: string;
  dispatch_type: 'private_outing' | 'public_dispatch';
  offer_id: string;
  created_at: string;
  dispatch_intent: string;
  intent_summary: string;
  candidate_hubs: string[];
  public_shadow_id: string | null;
}): DispatchInstance {
  return {
    dispatch_instance_id: `dispatch:${input.character_id}:${input.user_id}:${input.created_at}`,
    character_id: input.character_id,
    user_id: input.user_id,
    source_offer_id: input.offer_id,
    dispatch_type: input.dispatch_type,
    status: 'draft',
    created_at: input.created_at,
    started_at: null,
    completed_at: null,
    dispatch_intent: input.dispatch_intent,
    intent_summary: input.intent_summary,
    candidate_hubs: [...input.candidate_hubs],
    selected_hub: null,
    public_shadow_id: input.public_shadow_id,
    outcome_level: null,
    primary_outcome_id: null,
    created_from: 'accepted_offer',
  };
}

export function acceptOutingOffer(
  offer: OutingOffer,
  input: {
    accepted_at: string;
    public_shadow_id: string | null;
  },
): {
  offer: OutingOffer;
  dispatch_instance: DispatchInstance;
} {
  if (offer.status !== 'pending_consent') {
    throw new Error('Only pending_consent offers can be accepted');
  }

  const accepted: OutingOffer = { ...offer, status: 'accepted' };
  return {
    offer: accepted,
    dispatch_instance: createDispatchInstance({
      character_id: offer.character_id,
      user_id: offer.user_id,
      dispatch_type: offer.offer_type,
      offer_id: offer.offer_id,
      created_at: input.accepted_at,
      dispatch_intent: offer.dispatch_intent,
      intent_summary: offer.intent_summary,
      candidate_hubs: offer.candidate_hubs,
      public_shadow_id: input.public_shadow_id ?? offer.shadow_ref,
    }),
  };
}

export function declineOutingOffer(offer: OutingOffer): OutingOffer {
  if (offer.status !== 'pending_consent') return offer;
  return { ...offer, status: 'declined' };
}

export function expireOutingOffer(offer: OutingOffer): OutingOffer {
  if (offer.status !== 'pending_consent') return offer;
  return { ...offer, status: 'expired' };
}
