import type { GoldenCaseExecution, GoldenCaseExpected } from './cases.js';
import {
  validateExpectedDirections,
  validateS1PlannerExpectations,
  validateStructuralOutputExpectations,
  validateTimeSyncExpectations,
} from './cases.js';

export function assertDirectionalStateChange(input: {
  run: GoldenCaseExecution;
  expected: GoldenCaseExpected;
}) {
  return validateExpectedDirections(
    input.run.after_ingestion ?? input.run.before_state,
    input.run.after_event ?? input.run.after_time_sync,
    input.expected,
  );
}

export function assertPlannerConstraintIntegrity(input: {
  run: GoldenCaseExecution;
  expected: GoldenCaseExpected;
  event: {
    trigger: 'user_message' | 'proactive_authorized';
    now: string;
  };
}) {
  return validateS1PlannerExpectations({
    event: {
      case_id: 'assertion-proxy',
      trigger: input.event.trigger,
      now: input.event.now,
      s1_output: {
        event_interpretation: {
          timing_read: 'steady',
          interaction_read: 'open',
          primary_meaning: 'assertion proxy',
          significance: 0.6,
        },
        signals: { warmth: 0, engagement: 0, repair: 0, boundary: 0 },
        affect_delta_hint: { valence: 0, arousal: 0, tags: {} },
        relationship_delta_hint: {
          trust: 0,
          safety: 0,
          rupture_load: 0,
          interaction_momentum: 0,
          initiative_habit: 0,
        },
        behavior_hint: {
          stance: 'soft_approach',
          urgency: 0,
          reply_pressure: 'low',
          delivery_bias: 'single',
          await_reply_from_user: false,
        },
      },
      candidate_output: '',
    },
    plan: input.run.plan,
    rule_id: input.run.rule_id,
    expected: input.expected,
  });
}

export function assertStructuralOutputContract(input: {
  run: GoldenCaseExecution;
  expected: GoldenCaseExpected;
}) {
  return validateStructuralOutputExpectations({
    expected: input.expected,
    plan: input.run.plan,
    validation: input.run.s2_validation,
    merged_turn: input.run.merged_turn,
    rule_id: input.run.rule_id,
    dropped: input.run.dropped,
    hook_consumed_after_outcome: input.run.hook_consumed_after_outcome,
    domain_policy_audit: input.run.domain_policy_audit,
  });
}

export function assertAvoidedAntiPatterns(input: {
  run: GoldenCaseExecution;
}) {
  if (input.run.dropped) {
    return {
      ok: true,
      errors: [] as string[],
    };
  }
  const validationErrors = input.run.s2_validation?.errors ?? [];
  const blocked = validationErrors.filter((error) =>
    error === 'MALFORMED_OUTPUT'
    || error === 'QUESTION_BUDGET_EXCEEDED'
    || error === 'ENDING_SHAPE_VIOLATION'
    || error === 'INFORMATION_BUDGET_EXCEEDED'
    || error === 'SPLIT_COUNT_MISMATCH',
  );
  return {
    ok: blocked.length === 0,
    errors: blocked,
  };
}

export function assertGoldenAcceptance(input: {
  run: GoldenCaseExecution;
  expected: GoldenCaseExpected;
  event: {
    trigger: 'user_message' | 'proactive_authorized';
    now: string;
  };
}) {
  const timeSync = validateTimeSyncExpectations({
    before: input.run.before_state,
    after_time_sync: input.run.after_time_sync,
    event: input.event,
  });
  const directions = assertDirectionalStateChange({
    run: input.run,
    expected: input.expected,
  });
  const planner = assertPlannerConstraintIntegrity({
    run: input.run,
    expected: input.expected,
    event: input.event,
  });
  const structural = assertStructuralOutputContract({
    run: input.run,
    expected: input.expected,
  });
  const antiPatterns = assertAvoidedAntiPatterns({
    run: input.run,
  });

  return {
    ok: timeSync.ok && directions.ok && planner.ok && structural.ok && antiPatterns.ok,
    timeSync,
    directions,
    planner,
    structural,
    antiPatterns,
  };
}
