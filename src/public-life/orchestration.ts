import { planReplyBehavior } from '../behavior/planner/index.js';
import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { RuntimeState } from '../behavior/state/types.js';
import { runDispatchInstance, type DispatchRunResult } from './dispatch-runner.js';
import { acceptOutingOffer } from './offer-manager.js';
import { materializeOutingOffer } from './materialize-offer.js';
import type { PublicLifeStore } from './store.js';
import type { OutingOffer } from './types.js';

export async function runOutingOrchestration(input: {
  store: PublicLifeStore;
  state: RuntimeState;
  interpretation: EventInterpretationOutput;
  created_at: string;
  accepted_at: string;
  settled_at: string;
  expires_at: string;
}): Promise<{
  offer: OutingOffer;
  dispatch: DispatchRunResult;
}> {
  const plan = planReplyBehavior({
    state: input.state,
    trigger: 'proactive_authorized',
    interpretation: input.interpretation,
  });

  const offer = materializeOutingOffer({
    character_id: input.state.identity.character_id,
    user_id: input.state.identity.user_id,
    created_at: input.created_at,
    expires_at: input.expires_at,
    blueprint: plan.outing_offer_blueprint,
  });

  if (!offer) {
    throw new Error('runOutingOrchestration requires an enabled outing offer blueprint');
  }

  const accepted = acceptOutingOffer(offer, {
    accepted_at: input.accepted_at,
    public_shadow_id: plan.outing_offer_blueprint.shadow_ref,
  });
  const dispatch = runDispatchInstance({
    instance: accepted.dispatch_instance,
    settled_at: input.settled_at,
    placement_cap: 2,
  });

  await input.store.saveOutingOffer(accepted.offer);
  await input.store.saveDispatchInstance(dispatch.instance);
  for (const placement of dispatch.placements) {
    await input.store.savePlazaPlacement(placement);
  }
  if (dispatch.retelling_hook) {
    await input.store.saveRetellingHook(dispatch.retelling_hook);
  }

  return {
    offer: accepted.offer,
    dispatch,
  };
}
