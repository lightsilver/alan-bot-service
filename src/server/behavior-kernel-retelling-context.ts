import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { RetellingHook } from '../public-life/retelling-hook.js';
import type { BehaviorKernelLimitedDecisionBasis } from '../behavior/entry-guard.js';

export interface RetellingContextSummary {
  anchor_kind: 'ambient_return' | 'social_echo_return' | 'primary_encounter_return';
  anchor_summary: string;
  retelling_pressure: 'low' | 'medium' | 'high';
  relationship_rendering: 'quiet' | 'warm_return' | 'soft_personal_return' | 'bright_return' | 'measured_after_cooling' | 'warm_reflective';
  fact_stability_rule: string;
}

export function buildRetellingContextSummary(input: {
  plan: ReplyBehaviorPlan;
  decision_basis: BehaviorKernelLimitedDecisionBasis;
  hook: RetellingHook | null;
}): RetellingContextSummary | null {
  if (input.plan.speech_act_blueprint.act_type !== 'retelling_update') return null;

  const relationshipRendering = input.decision_basis.social_retelling_return_buffer
    ? 'soft_personal_return'
    : input.decision_basis.warm_retelling_return_buffer
      ? 'warm_return'
      : input.decision_basis.settled_retelling_buffer || input.decision_basis.bright_retelling_buffer
        ? 'bright_return'
        : input.decision_basis.cooling_retelling_guard
          ? 'measured_after_cooling'
          : input.decision_basis.quiet_retelling_buffer
            ? 'quiet'
            : 'warm_reflective';

  return {
    anchor_kind: input.hook?.source_type ?? 'ambient_return',
    anchor_summary: input.hook?.tellable_summary ?? input.plan.content_strategy.must_include[0] ?? input.plan.content_strategy.core_message,
    retelling_pressure: input.hook?.retelling_pressure ?? input.decision_basis.retelling_pressure ?? 'low',
    relationship_rendering: relationshipRendering,
    fact_stability_rule: 'Preserve hard public event anchors. Do not contradict already published facts.',
  };
}
