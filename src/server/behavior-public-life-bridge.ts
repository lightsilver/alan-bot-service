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
import type { OutcomeLadderDecision } from '../public-life/outcome-ladder.js';
import type { NarrativeSignificanceResult } from '../public-life/significance.js';
import type { PublicLifeStore } from '../public-life/store.js';
import { assertInvariants, assertOwnership } from '../behavior/state/ownership.js';

export interface BehaviorPublicLifeBridgeInput {
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
  commissioning_state?: string | null;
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
    outing_offer?: {
      offer_type: 'private_outing' | 'public_dispatch';
      dispatch_intent: string;
      intent_summary: string;
      candidate_hubs: string[];
      tone_profile: 'share_not_beg' | 'casual_invite' | 'soft_update';
      shadow_ref: string | null;
    };
    dispatch_instance?: {
      dispatch_type: 'private_outing' | 'public_dispatch';
      dispatch_intent: string;
      selected_hub: string | null;
      outcome_level: string | null;
      primary_outcome_id: string | null;
    };
    placements?: Array<{
      plaza_id: string;
      visibility_state: 'queued' | 'live' | 'hidden';
    }>;
    outcome_ladder?: OutcomeLadderDecision;
    significance?: NarrativeSignificanceResult;
    retelling_hook?: {
      source_type: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
      retelling_pressure: 'low' | 'medium' | 'high';
      tellable_summary: string;
    };
  };
  retelling: {
    consumed_pending_hook: boolean;
  };
}

function expiresAtFrom(timestamp: string): string {
  const base = new Date(timestamp).getTime();
  return new Date(base + 6 * 60 * 60 * 1000).toISOString();
}

function canMaterializePublicLife(commissioningState: string | null | undefined): boolean {
  return commissioningState === 'validated_active'
    || commissioningState === 'provisional_active'
    || commissioningState === 'public_ready';
}

function emptyPublicLifeResult(input: {
  consumed_pending_hook: boolean;
}): BehaviorPublicLifeBridgeResult {
  return {
    public_life: {
      created_offer: false,
      created_dispatch: false,
      created_retelling_hook: false,
    },
    retelling: {
      consumed_pending_hook: input.consumed_pending_hook,
    },
  };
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
  console.info(
    `[behavior-public-life-bridge] state-saved character=${input.payload.character_id} ` +
    `trust=${settledState.relationship_profile.trust_score} ` +
    `safety=${settledState.relationship_profile.safety_score} ` +
    `rupture=${settledState.relationship_profile.rupture_load} ` +
    `momentum=${settledState.temporal_context.interaction_momentum} ` +
    `await=${settledState.await_contract.status} ` +
    `emotion_tags=${Object.keys(settledState.current_emotion_state.sparse_tags).length}`,
  );

  if (!canMaterializePublicLife(input.payload.commissioning_state)) {
    return emptyPublicLifeResult({
      consumed_pending_hook: false,
    });
  }

  const planned = await planWithPendingRetellingHook({
    store: input.publicLifeStore,
    state: settledState,
    interpretation: input.payload.s1_output,
    trigger: input.payload.event.type,
  });

  let createdOffer = false;
  let createdDispatch = false;
  let createdRetellingHook = false;
  let outingOfferAudit: BehaviorPublicLifeBridgeResult['public_life']['outing_offer'];
  let dispatchAudit: BehaviorPublicLifeBridgeResult['public_life']['dispatch_instance'];
  let placementsAudit: BehaviorPublicLifeBridgeResult['public_life']['placements'];
  let outcomeLadderAudit: BehaviorPublicLifeBridgeResult['public_life']['outcome_ladder'];
  let significanceAudit: BehaviorPublicLifeBridgeResult['public_life']['significance'];
  let retellingHookAudit: BehaviorPublicLifeBridgeResult['public_life']['retelling_hook'];

  if (await input.publicLifeStore.hasPendingOffer(
    settledState.identity.character_id,
    settledState.identity.user_id,
  )) {
    return emptyPublicLifeResult({
      consumed_pending_hook: planned.consumed_hook !== null,
    });
  }

  const offer = materializeOutingOffer({
    character_id: settledState.identity.character_id,
    user_id: settledState.identity.user_id,
    created_at: input.payload.event.timestamp,
    expires_at: expiresAtFrom(input.payload.event.timestamp),
    blueprint: planned.plan.outing_offer_blueprint,
  });

  if (offer) {
    createdOffer = true;
    outingOfferAudit = {
      offer_type: offer.offer_type,
      dispatch_intent: offer.dispatch_intent,
      intent_summary: offer.intent_summary,
      candidate_hubs: [...offer.candidate_hubs],
      tone_profile: offer.tone_profile,
      shadow_ref: offer.shadow_ref,
    };

    const accepted = acceptOutingOffer(offer, {
      accepted_at: input.payload.event.timestamp,
      public_shadow_id: planned.plan.outing_offer_blueprint.shadow_ref,
    });
    const dispatch = runDispatchInstance({
      instance: accepted.dispatch_instance,
      settled_at: input.payload.event.timestamp,
      placement_cap: 1,
      persona_modulation: {
        expressivity: settledState.personality_profile.expressivity,
        inhibition: settledState.personality_profile.inhibition,
        boundary_sensitivity: settledState.personality_profile.boundary_sensitivity,
      },
    });

    await input.publicLifeStore.saveOutingOffer(accepted.offer);
    await input.publicLifeStore.saveDispatchInstance(dispatch.instance);
    createdDispatch = true;
    dispatchAudit = {
      dispatch_type: dispatch.instance.dispatch_type,
      dispatch_intent: dispatch.instance.dispatch_intent,
      selected_hub: dispatch.instance.selected_hub,
      outcome_level: dispatch.instance.outcome_level,
      primary_outcome_id: dispatch.instance.primary_outcome_id,
    };
    placementsAudit = dispatch.placements.map((placement) => ({
      plaza_id: placement.plaza_id,
      visibility_state: placement.visibility_state,
    }));
    outcomeLadderAudit = dispatch.outcome_ladder;
    significanceAudit = dispatch.significance;

    for (const placement of dispatch.placements) {
      await input.publicLifeStore.savePlazaPlacement(placement);
    }

    if (dispatch.retelling_hook) {
      await input.publicLifeStore.saveRetellingHook(dispatch.retelling_hook);
      createdRetellingHook = true;
      retellingHookAudit = {
        source_type: dispatch.retelling_hook.source_type,
        retelling_pressure: dispatch.retelling_hook.retelling_pressure,
        tellable_summary: dispatch.retelling_hook.tellable_summary,
      };
    }
  }

  return {
    public_life: {
      created_offer: createdOffer,
      created_dispatch: createdDispatch,
      created_retelling_hook: createdRetellingHook,
      outing_offer: outingOfferAudit,
      dispatch_instance: dispatchAudit,
      placements: placementsAudit,
      outcome_ladder: outcomeLadderAudit,
      significance: significanceAudit,
      retelling_hook: retellingHookAudit,
    },
    retelling: {
      consumed_pending_hook: planned.consumed_hook !== null,
    },
  };
}
