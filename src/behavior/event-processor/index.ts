import { resolveAwaitContractInState } from '../await-contract/manager.js';
import type { RuntimeState } from '../state/types.js';

export interface EventInterpretationOutput {
  event_interpretation: {
    timing_read: string;
    interaction_read: string;
    primary_meaning: string;
    significance: number;
  };
  signals: {
    warmth: number;
    engagement: number;
    repair: number;
    boundary: number;
  };
  affect_delta_hint: {
    valence: number;
    arousal: number;
    tags: Record<string, number>;
  };
  relationship_delta_hint: {
    trust: number;
    safety: number;
    rupture_load: number;
    interaction_momentum: number;
    initiative_habit: number;
  };
  behavior_hint: {
    stance: string;
    urgency: number;
    reply_pressure: string;
    delivery_bias: string;
    await_reply_from_user: boolean;
    task_confirmation_intent?: boolean;
    repair_bid_intent?: boolean;
    protest_bid_intent?: boolean;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function clampRelationshipDelta(field: keyof EventInterpretationOutput['relationship_delta_hint'], value: number): number {
  const limits: Record<keyof EventInterpretationOutput['relationship_delta_hint'], number> = {
    trust: 8,
    safety: 15,
    rupture_load: 20,
    interaction_momentum: 12,
    initiative_habit: 5,
  };
  const limit = limits[field];
  return clamp(value, -limit, limit);
}

export function processIncomingEvent(input: {
  state: RuntimeState;
  event: {
    type: 'user_message' | 'direct_message';
    content: string;
    timestamp: string;
  };
  s1Output: EventInterpretationOutput;
}): {
  next_state: RuntimeState;
  debug: {
    mechanical: {
      await_contract_resolved: boolean;
    };
  };
} {
  let next: RuntimeState = structuredClone(input.state);
  let resolved = false;

  if (next.await_contract.status === 'active' && next.await_contract.target === 'user') {
    const settled = resolveAwaitContractInState(next);
    next = settled.next_state;
    resolved = settled.resolved;
  }

  const rel = input.s1Output.relationship_delta_hint;
  next.relationship_profile.trust_score = clamp(
    next.relationship_profile.trust_score + clampRelationshipDelta('trust', rel.trust),
    0,
    100,
  );
  next.relationship_profile.safety_score = clamp(
    next.relationship_profile.safety_score + clampRelationshipDelta('safety', rel.safety),
    0,
    100,
  );
  next.relationship_profile.rupture_load = clamp(
    next.relationship_profile.rupture_load + clampRelationshipDelta('rupture_load', rel.rupture_load),
    0,
    100,
  );
  next.temporal_context.interaction_momentum = clamp(
    next.temporal_context.interaction_momentum + clampRelationshipDelta('interaction_momentum', rel.interaction_momentum),
    0,
    100,
  );
  next.relationship_profile.initiative_habit = clamp(
    next.relationship_profile.initiative_habit + clampRelationshipDelta('initiative_habit', rel.initiative_habit),
    0,
    100,
  );

  next.current_emotion_state.valence = clamp(
    next.current_emotion_state.valence + input.s1Output.affect_delta_hint.valence,
    -100,
    100,
  );
  next.current_emotion_state.arousal = clamp(
    next.current_emotion_state.arousal + input.s1Output.affect_delta_hint.arousal,
    0,
    100,
  );

  for (const [tag, delta] of Object.entries(input.s1Output.affect_delta_hint.tags)) {
    next.current_emotion_state.sparse_tags[tag] = clamp((next.current_emotion_state.sparse_tags[tag] ?? 0) + delta, 0, 100);
  }

  return {
    next_state: next,
    debug: {
      mechanical: {
        await_contract_resolved: resolved,
      },
    },
  };
}
