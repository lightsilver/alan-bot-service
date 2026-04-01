import { activateAwaitContractInState, materializeAwaitContract } from '../await-contract/manager.js';
import { buildArtifactBundle, type ArtifactBundle } from '../artifacts/types.js';
import type { ReplyBehaviorPlan } from '../planner/index.js';
import type { CognitiveModifier, RuntimeState } from '../state/types.js';
import { assertInvariants, assertOwnership } from '../state/ownership.js';
import { learnCadenceBaseline } from '../state/cadence-learner.js';

export interface CommittedDeliveryPayload {
  message_text: string;
  artifact_bundle: ArtifactBundle | null;
}

export interface DeliveryAttempt {
  base_state: RuntimeState;
  next_state: RuntimeState;
  staged: {
    await_contract: ReturnType<typeof materializeAwaitContract>;
    artifact_bundle: ArtifactBundle | null;
    message_text: string;
    created_at: string;
  };
}

export function beginDeliveryAttempt(input: {
  state: RuntimeState;
  plan: ReplyBehaviorPlan;
  created_at: string;
  message_text: string;
}): DeliveryAttempt {
  const nextState = structuredClone(input.state);
  const stagedContract = materializeAwaitContract(input.plan.await_contract_blueprint, {
    created_at: input.created_at,
    cadence_baseline_hours: input.state.temporal_context.cadence_baseline_hours,
    sleep_pause_enabled: true,
    target: 'user',
  });

  // Apply accepted cognitive_modifier_proposals into state.cognitive_modifiers.
  // Proposals with a tag already present replace the existing modifier;
  // new tags are appended.
  if (input.plan.cognitive_modifier_proposals.length > 0) {
    const existing = new Map(
      nextState.cognitive_modifiers.map((m) => [m.tag, m]),
    );
    for (const proposal of input.plan.cognitive_modifier_proposals) {
      const modifier: CognitiveModifier = {
        tag: proposal.tag,
        intensity: proposal.intensity,
        ttl_hours: proposal.ttl_hours,
      };
      existing.set(proposal.tag, modifier);
    }
    nextState.cognitive_modifiers = Array.from(existing.values());
  }

  return {
    base_state: structuredClone(input.state),
    next_state: nextState,
    staged: {
      await_contract: stagedContract,
      artifact_bundle: buildArtifactBundle(input.plan),
      message_text: input.message_text,
      created_at: input.created_at,
    },
  };
}

export function commitDeliveryAttempt(
  attempt: DeliveryAttempt,
  input: { committed_at: string },
): { next_state: RuntimeState; committed_delivery: CommittedDeliveryPayload } {
  assertOwnership(attempt.base_state, attempt.next_state, 'delivery_commit');
  assertInvariants(attempt.base_state, attempt.next_state, 'delivery_commit');
  const cadenceLearned = learnCadenceBaseline(attempt.next_state, {
    actor: 'character',
    observed_at: input.committed_at,
  });
  assertOwnership(attempt.next_state, cadenceLearned.next_state, 'cadence_learner');
  assertInvariants(attempt.next_state, cadenceLearned.next_state, 'cadence_learner');
  let nextState = cadenceLearned.next_state;
  nextState.temporal_context.last_character_message_at = input.committed_at;
  if (attempt.staged.await_contract.status === 'staged') {
    nextState = activateAwaitContractInState(nextState, attempt.staged.await_contract);
  }
  assertOwnership(cadenceLearned.next_state, nextState, 'delivery_commit');
  assertInvariants(cadenceLearned.next_state, nextState, 'delivery_commit');
  return {
    next_state: nextState,
    committed_delivery: {
      message_text: attempt.staged.message_text,
      artifact_bundle: attempt.staged.artifact_bundle,
    },
  };
}

export function rollbackDeliveryAttempt(attempt: DeliveryAttempt): { next_state: RuntimeState } {
  return { next_state: structuredClone(attempt.base_state) };
}
