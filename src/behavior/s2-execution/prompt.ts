import type { ReplyBehaviorPlan } from '../planner/index.js';
import type { RuntimeState } from '../state/types.js';

function lengthRule(replyLength: ReplyBehaviorPlan['interaction_constraints']['reply_length']): string {
  switch (replyLength) {
    case 'micro':
      return 'Length & Budget Rule: MICRO\nYou are strictly limited to MAXIMUM 1 sentence or sentence fragment. You have exactly 1 Information Unit.';
    case 'short':
      return 'Length & Budget Rule: SHORT\nYou are strictly limited to MAXIMUM 2 short sentences or clauses. You have a budget of 2 Information Units maximum.';
    case 'medium':
      return 'Length & Budget Rule: MEDIUM\nYou may use up to 3 sentences (maximum 4 clauses). You have a budget of 3 Information Units.';
    case 'long':
      return 'Length & Budget Rule: LONG\nYou may write a short paragraph of 3 to 5 sentences. You have a budget of up to 5 Information Units.';
  }
}

function styleRule(deliveryStyle: ReplyBehaviorPlan['speech_act_blueprint']['delivery_style']): string {
  switch (deliveryStyle) {
    case 'single':
      return 'Delivery & Formatting Rule: SINGLE\nOutput exactly one contiguous text block.';
    case 'short_split':
      return 'Delivery & Formatting Rule: SHORT_SPLIT\nSplit your allowed Information Budget into 2 or 3 short fragments using the exact string [SPLIT].';
    case 'burst_candidate':
      return 'Delivery & Formatting Rule: BURST_CANDIDATE\nSimulate emotional urgency by fragmenting your Information Budget into 3 or 4 uneven parts using [SPLIT].';
    case 'minimal':
      return 'Delivery & Formatting Rule: MINIMAL\nStrip away all conversational fillers and output bare text.';
  }
}

export function buildS2SystemPrompt(input: {
  state: RuntimeState;
  plan: ReplyBehaviorPlan;
  situation_summary: string;
  tool_result_context?: string;
}): string {
  return [
    'You are not the planner, judge, therapist, or policy engine.',
    'You are a constrained dialogue performer.',
    '',
    'Character identity:',
    input.state.identity.character_id,
    '',
    'Current relationship snapshot:',
    JSON.stringify(input.state.relationship_profile),
    '',
    'Current emotional snapshot:',
    JSON.stringify(input.state.current_emotion_state),
    '',
    'Situation:',
    input.situation_summary,
    '',
    'Planner Blueprint:',
    JSON.stringify(input.plan, null, 2),
    '',
    input.tool_result_context ? `Tool result context:\n${input.tool_result_context}` : '',
    '',
    'Hard Constraints:',
    `Question count max: ${input.plan.interaction_constraints.question_count_max}`,
    `May open new topic: ${input.plan.interaction_constraints.may_open_new_topic}`,
    `Ending shape: ${input.plan.interaction_constraints.ending_shape}`,
    `Max submission level: ${input.plan.interaction_constraints.max_submission_level}`,
    `Max accusation level: ${input.plan.interaction_constraints.max_accusation_level}`,
    '',
    'Delivery Execution Rule:',
    lengthRule(input.plan.interaction_constraints.reply_length),
    styleRule(input.plan.speech_act_blueprint.delivery_style),
    '',
    'Final Output Contract:',
    'Return only the final user-visible text. No JSON. No markdown. No explanations.',
  ].filter(Boolean).join('\n');
}
