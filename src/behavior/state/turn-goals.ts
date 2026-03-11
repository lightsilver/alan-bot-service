import type { EventInterpretationOutput } from '../event-processor/index.js';
import type { ReplyBehaviorPlan } from '../planner/index.js';
import type { RuntimeState } from './types.js';

const PROPOSE_PUBLIC_DISPATCH = 'propose_public_dispatch';

function shouldProposePublicDispatch(
  state: RuntimeState,
  interpretation: EventInterpretationOutput,
): boolean {
  return state.identity.domain_profile === 'creator_adult'
    && state.goal_stack.domain_goals.includes('maintain_engagement')
    && state.goal_stack.character_goals.includes('preserve_connection')
    && state.relationship_profile.safety_score >= 70
    && state.relationship_profile.rupture_load <= 20
    && interpretation.event_interpretation.significance >= 0.6
    && interpretation.signals.warmth >= 3
    && interpretation.signals.engagement >= 4
    && interpretation.signals.boundary <= 1;
}

export function refreshTurnGoals(
  state: RuntimeState,
  input: {
    interpretation: EventInterpretationOutput;
  },
): {
  next_state: RuntimeState;
  debug: {
    created: string[];
    expired: string[];
  };
} {
  const next = structuredClone(state);
  const previous = new Set(state.goal_stack.turn_goals);
  const nextGoals = new Set<string>();

  if (shouldProposePublicDispatch(state, input.interpretation)) {
    nextGoals.add(PROPOSE_PUBLIC_DISPATCH);
  }

  next.goal_stack.turn_goals = [...nextGoals];

  return {
    next_state: next,
    debug: {
      created: [...nextGoals].filter((goal) => !previous.has(goal)),
      expired: [...previous].filter((goal) => !nextGoals.has(goal)),
    },
  };
}

export function finalizeTurnGoals(
  state: RuntimeState,
  input: {
    plan: Pick<ReplyBehaviorPlan, 'outing_offer_blueprint'>;
  },
): {
  next_state: RuntimeState;
  debug: {
    consumed: string[];
    expired: string[];
  };
} {
  const next = structuredClone(state);
  const consumed: string[] = [];
  const expired: string[] = [];

  for (const goal of state.goal_stack.turn_goals) {
    if (goal === PROPOSE_PUBLIC_DISPATCH && input.plan.outing_offer_blueprint.enabled) {
      consumed.push(goal);
      continue;
    }
    expired.push(goal);
  }

  next.goal_stack.turn_goals = [];

  return {
    next_state: next,
    debug: {
      consumed,
      expired,
    },
  };
}
