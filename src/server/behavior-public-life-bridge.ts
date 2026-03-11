import type { DomainProfile } from '../behavior/state/types.js';
import type { RuntimeStateStore } from '../behavior/state/store.js';
import { mergeUserTurnBatch } from '../behavior/intake/turn-assembler.js';
import { ingestMergedUserTurn } from '../behavior/intake/state-ingestion.js';
import { processIncomingEvent, type EventInterpretationOutput } from '../behavior/event-processor/index.js';
import { resolveAwaitContractInState } from '../behavior/await-contract/manager.js';
import { planWithPendingRetellingHook } from '../public-life/planner-retelling-flow.js';
import { materializeOutingOffer } from '../public-life/materialize-offer.js';
import { acceptOutingOffer } from '../public-life/offer-manager.js';
import { runDispatchInstance } from '../public-life/dispatch-runner.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { assertInvariants, assertOwnership } from '../behavior/state/ownership.js';

export interface BehaviorPublicLifeBridgeInput {
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
  event: {
    type: 'user_message' | 'direct_message';
    content: string;
    timestamp: string;
  };
  s1_output: EventInterpretationOutput;
}

export interface BehaviorPublicLifeBridgeResult {
  public_life: {
    created_offer: boolean;
    created_dispatch: boolean;
    created_retelling_hook: boolean;
  };
  retelling: {
    consumed_pending_hook: boolean;
  };
}

function expiresAtFrom(timestamp: string): string {
  const base = new Date(timestamp).getTime();
  return new Date(base + 6 * 60 * 60 * 1000).toISOString();
}

export async function runBehaviorPublicLifeBridge(input: {
  runtimeStore: RuntimeStateStore;
  publicLifeStore: PublicLifeStore;
  payload: BehaviorPublicLifeBridgeInput;
}): Promise<BehaviorPublicLifeBridgeResult> {
  const state = await input.runtimeStore.getOrCreateState({
    tenant_id: input.payload.tenant_id,
    character_id: input.payload.character_id,
    user_id: input.payload.user_id,
    session_id: input.payload.session_id,
    domain_profile: input.payload.domain_profile,
  });

  const mergedTurn = mergeUserTurnBatch([
    {
      type: input.payload.event.type,
      content: input.payload.event.content,
      timestamp: input.payload.event.timestamp,
    },
  ]);
  const ingested = ingestMergedUserTurn({
    state,
    turn: mergedTurn,
  });
  assertOwnership(state, ingested.next_state, 'event_ingestion');
  assertInvariants(state, ingested.next_state, 'event_ingestion');
  const awaitContractSettled = resolveAwaitContractInState(ingested.next_state);
  assertOwnership(ingested.next_state, awaitContractSettled.next_state, 'await_contract_manager');
  assertInvariants(ingested.next_state, awaitContractSettled.next_state, 'await_contract_manager');
  const processed = processIncomingEvent({
    state: awaitContractSettled.next_state,
    event: {
      type: input.payload.event.type,
      content: input.payload.event.content,
      timestamp: input.payload.event.timestamp,
    },
    s1Output: input.payload.s1_output,
  });
  assertOwnership(awaitContractSettled.next_state, processed.next_state, 'event_processor');
  assertInvariants(awaitContractSettled.next_state, processed.next_state, 'event_processor');

  const settledState = structuredClone(processed.next_state);
  settledState.temporal_context.last_state_settled_at = input.payload.event.timestamp;
  assertOwnership(processed.next_state, settledState, 'event_settlement');
  assertInvariants(processed.next_state, settledState, 'event_settlement');
  await input.runtimeStore.saveState(settledState);

  const planned = await planWithPendingRetellingHook({
    store: input.publicLifeStore,
    state: settledState,
    interpretation: input.payload.s1_output,
    trigger: input.payload.event.type,
  });

  let createdOffer = false;
  let createdDispatch = false;
  let createdRetellingHook = false;

  const offer = materializeOutingOffer({
    character_id: settledState.identity.character_id,
    user_id: settledState.identity.user_id,
    created_at: input.payload.event.timestamp,
    expires_at: expiresAtFrom(input.payload.event.timestamp),
    blueprint: planned.plan.outing_offer_blueprint,
  });

  if (offer) {
    createdOffer = true;
    const accepted = acceptOutingOffer(offer, {
      accepted_at: input.payload.event.timestamp,
      public_shadow_id: planned.plan.outing_offer_blueprint.shadow_ref,
    });
    const dispatch = runDispatchInstance({
      instance: accepted.dispatch_instance,
      settled_at: input.payload.event.timestamp,
      placement_cap: 1,
    });

    await input.publicLifeStore.saveOutingOffer(accepted.offer);
    await input.publicLifeStore.saveDispatchInstance(dispatch.instance);
    createdDispatch = true;

    for (const placement of dispatch.placements) {
      await input.publicLifeStore.savePlazaPlacement(placement);
    }

    if (dispatch.retelling_hook) {
      await input.publicLifeStore.saveRetellingHook(dispatch.retelling_hook);
      createdRetellingHook = true;
    }
  }

  return {
    public_life: {
      created_offer: createdOffer,
      created_dispatch: createdDispatch,
      created_retelling_hook: createdRetellingHook,
    },
    retelling: {
      consumed_pending_hook: planned.consumed_hook !== null,
    },
  };
}
