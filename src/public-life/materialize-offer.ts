import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { OutingOffer } from './types.js';

export function materializeOutingOffer(input: {
  character_id: string;
  user_id: string;
  created_at: string;
  expires_at: string;
  blueprint: ReplyBehaviorPlan['outing_offer_blueprint'];
}): OutingOffer | null {
  if (!input.blueprint.enabled) return null;

  return {
    offer_id: `offer:${input.character_id}:${input.user_id}:${input.created_at}`,
    character_id: input.character_id,
    user_id: input.user_id,
    offer_type: input.blueprint.offer_type,
    status: 'pending_consent',
    created_at: input.created_at,
    expires_at: input.expires_at,
    dispatch_intent: input.blueprint.dispatch_intent,
    intent_summary: input.blueprint.intent_summary,
    candidate_hubs: [...input.blueprint.candidate_hubs],
    tone_profile: input.blueprint.tone_profile,
    user_visible_pitch: input.blueprint.user_visible_pitch,
    shadow_ref: input.blueprint.shadow_ref,
    public_identity_handle: input.blueprint.public_identity_handle,
  };
}
