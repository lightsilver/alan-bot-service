import type { ReplyBehaviorPlan } from '../planner/index.js';
import type { RuntimeState } from '../state/types.js';
import type { EventInterpretationOutput } from '../event-processor/index.js';
import type { ResolvedDomainPolicy } from '../domain-policy/index.js';
import type { RetellingContextSummary } from '../../server/behavior-kernel-retelling-context.js';
import {
  buildOptionalExecutionContext,
  compactOptionalExecutionContext,
  compactStructuredToolResultContext,
  type OptionalExecutionContext,
  type StructuredToolResultContext,
} from './tool-result-context.js';
import { resolveToolOrchestrationPolicy } from '../domain-policy/index.js';

function lengthRule(replyLength: ReplyBehaviorPlan['interaction_constraints']['reply_length']): string {
  switch (replyLength) {
    case 'micro':
      return 'Length & Budget Rule: MICRO\nYou MUST stay within MAXIMUM 1 sentence or sentence fragment.\nYou MUST stay within exactly 1 Information Unit.\nYou MUST NOT add causal explanations, parallel expansions, or new topics.';
    case 'short':
      return 'Length & Budget Rule: SHORT\nYou MUST stay within MAXIMUM 2 short sentences or clauses.\nYou MUST stay within 2 Information Units maximum.\nYou MUST NOT add deep explanations, consecutive storytelling, or extra side threads.';
    case 'medium':
      return 'Length & Budget Rule: MEDIUM\nYou MUST stay within up to 3 sentences (maximum 4 clauses).\nYou MUST stay within 3 Information Units.\nYou MUST NOT turn the reply into a monologue or multi-topic expansion.';
    case 'long':
      return 'Length & Budget Rule: LONG\nYou MUST stay within a short paragraph of 3 to 5 sentences.\nYou MUST stay within up to 5 Information Units.\nYou MUST NOT write an essay or open multiple parallel topics.';
  }
}

function styleRule(deliveryStyle: ReplyBehaviorPlan['speech_act_blueprint']['delivery_style']): string {
  switch (deliveryStyle) {
    case 'single':
      return 'Delivery & Formatting Rule: SINGLE\nYou MUST output exactly one contiguous text block.\nYou MUST NOT split the message.';
    case 'short_split':
      return 'Delivery & Formatting Rule: SHORT_SPLIT\nYou MUST split the allowed Information Budget into 2 or 3 short fragments using the exact string [SPLIT].\nYou MUST NOT invent new information just to create more splits.';
    case 'burst_candidate':
      return 'Delivery & Formatting Rule: BURST_CANDIDATE\nYou MUST fragment the allowed Information Budget into 3 or 4 uneven parts using [SPLIT].\nYou MUST NOT increase semantic budget while fragmenting.';
    case 'minimal':
      return 'Delivery & Formatting Rule: MINIMAL\nYou MUST strip away all conversational fillers and output bare text.\nYou MUST NOT soften the edges with decorative phrasing.';
  }
}

function questionRule(plan: ReplyBehaviorPlan): string {
  if (!plan.interaction_constraints.may_ask_question || plan.interaction_constraints.question_count_max === 0) {
    return 'Question Rule:\nYou MUST ask zero questions.\nYou MUST NOT disguise a question as a rhetorical question.';
  }
  if (plan.interaction_constraints.question_count_max === 1) {
    return 'Question Rule:\nYou MUST ask at most one question. You MUST NEVER exceed one.';
  }
  return `Question Rule:\nYou MUST NOT exceed ${plan.interaction_constraints.question_count_max} total questions.`;
}

function topicRule(plan: ReplyBehaviorPlan): string {
  if (!plan.interaction_constraints.may_open_new_topic) {
    return 'Topic Rule:\nYou MUST NOT open a new topic.\nYou MUST NOT add background information, future plans, or side threads beyond the approved message goal.';
  }
  return `Topic Rule:\nYou MUST stay within ${plan.interaction_constraints.max_new_information_units} new information unit(s) maximum.`;
}

function submissionRule(plan: ReplyBehaviorPlan): string {
  if (plan.interaction_constraints.max_submission_level <= 0) {
    return 'Submission Rule:\nYou MUST NOT beg. You MUST NOT plead. You MUST NOT become clingy. You MUST NOT lower your dignity.';
  }
  if (plan.interaction_constraints.max_submission_level === 1) {
    return 'Submission Rule:\nYou MAY show softness, but you MUST NOT become self-erasing, pleading, or overly apologetic.';
  }
  return `Submission Rule:\nYou MUST stay at or below submission level ${plan.interaction_constraints.max_submission_level}.`;
}

function accusationRule(plan: ReplyBehaviorPlan): string {
  if (plan.interaction_constraints.max_accusation_level <= 0) {
    return 'Accusation Rule:\nYou MUST NOT accuse. You MUST NOT assign blame. You MUST NOT imply moral failure.';
  }
  if (plan.interaction_constraints.max_accusation_level <= 2) {
    return 'Accusation Rule:\nYou MAY show hurt or dissatisfaction, but you MUST NOT escalate into direct attack, repeated blame, or moral condemnation.';
  }
  return `Accusation Rule:\nYou MUST stay at or below accusation level ${plan.interaction_constraints.max_accusation_level}.`;
}

function endingRule(endingShape: ReplyBehaviorPlan['interaction_constraints']['ending_shape']): string {
  switch (endingShape) {
    case 'soft_close':
      return 'Ending Rule:\nYou MUST end softly.\nYou MUST NOT force a reply.\nYou MUST NOT throw out a strong question.';
    case 'hard_close':
      return 'Ending Rule:\nYou MUST end firmly.\nYou MUST NOT reopen the conversation.\nYou MUST NOT ask a follow-up question or leave an inviting hook.';
    case 'open_loop':
      return 'Ending Rule:\nYou MUST leave a controlled emotional opening.\nYou MUST NOT ask directly.\nYou MUST leave unfinished space without turning it into pressure.';
    case 'await_reply':
      return 'Ending Rule:\nYou MUST end in a way that clearly expects a response.\nYou MUST NOT violate the question limit or the emotional-intensity cap.';
  }
}

function compactJson(value: unknown): string {
  return JSON.stringify(value);
}

function contentFrameLabel(actType: ReplyBehaviorPlan['speech_act_blueprint']['act_type']): string {
  switch (actType) {
    case 'repair_acknowledgement':
    case 'repair_bid':
      return 'repair';
    case 'protest_bid':
      return 'protest';
    case 'withdrawal_marker':
      return 'withdrawal';
    case 'retelling_update':
      return 'retelling';
    case 'reassurance_request':
      return 'reassurance';
    case 'task_confirmation':
      return 'task';
    case 'open_question':
      return 'question';
    case 'closure':
      return 'closure';
    case 'emotional_bid':
      return 'emotional_presence';
    case 'low_pressure_checkin':
      return 'low_pressure';
  }
}

function alternativeContentFrames(actType: ReplyBehaviorPlan['speech_act_blueprint']['act_type']): string[] {
  const allFrames = [
    'repair',
    'protest',
    'withdrawal',
    'retelling',
    'reassurance',
    'task',
    'question',
    'closure',
    'emotional_presence',
    'low_pressure',
  ];
  const targetFrame = contentFrameLabel(actType);
  return allFrames.filter((frame) => frame !== targetFrame);
}

export function buildS2SystemPrompt(input: {
  state: RuntimeState;
  plan: ReplyBehaviorPlan;
  situation_summary: string;
  tool_result_context?: StructuredToolResultContext;
  optional_execution_context?: OptionalExecutionContext;
  retelling_context?: RetellingContextSummary | null;
  interpretation?: EventInterpretationOutput;
  domain_policy?: ResolvedDomainPolicy;
}): string {
  const interpretationContext = input.interpretation
    ? compactJson({
        interaction_read: input.interpretation.event_interpretation.interaction_read,
        primary_meaning: input.interpretation.event_interpretation.primary_meaning,
        significance: input.interpretation.event_interpretation.significance,
        signals: input.interpretation.signals,
      })
    : null;
  const domainConstraintSummary = input.domain_policy
    ? compactJson({
        domain_profile: input.domain_policy.domain_profile,
        outing_allowed: input.domain_policy.capability_profile.allow_outing_offer,
        media_payload_allowed: input.domain_policy.capability_profile.allow_media_payload,
        tool_orchestration_allowed: input.domain_policy.capability_profile.allow_tool_orchestration,
        await_contract_max_urgency: input.domain_policy.await_contract_policy.max_urgency,
        proactive_intimacy_blocked: input.domain_policy.boundary_policy.block_proactive_intimacy,
        blocked_tone_tags: input.domain_policy.capability_profile.blocked_tone_tags,
        blocked_intimacy_modes: input.domain_policy.capability_profile.blocked_intimacy_modes,
        persona_fidelity_lock: input.domain_policy.boundary_policy.persona_fidelity_lock,
        semantic_frame: input.domain_policy.s1_policy.semantic_frame,
      })
    : null;
  const optionalExecutionContext = input.optional_execution_context ?? buildOptionalExecutionContext({
    plan: input.plan,
    tool_result_context: input.tool_result_context,
  });
  const toolPolicySummary = input.domain_policy
    ? compactJson(resolveToolOrchestrationPolicy(input.domain_policy, input.plan.tool_orchestration_blueprint))
    : null;

  return [
    'You are not the planner, judge, therapist, or policy engine.',
    'You are a constrained dialogue performer.',
    '',
    'Character Identity & Domain:',
    compactJson({
      character_id: input.state.identity.character_id,
      tenant_id: input.state.identity.tenant_id,
      domain_profile: input.state.identity.domain_profile,
    }),
    '',
    'Current relationship snapshot:',
    compactJson(input.state.relationship_profile),
    '',
    'Current emotional snapshot:',
    compactJson(input.state.current_emotion_state),
    '',
    interpretationContext ? 'Interpretation Context:' : '',
    interpretationContext ?? '',
    '',
    'Situation:',
    input.situation_summary,
    '',
    domainConstraintSummary ? 'Domain Constraint Summary:' : '',
    domainConstraintSummary ?? '',
    '',
    'Highlighted Planner Sub-blocks:',
    'Speech Act Blueprint:',
    compactJson(input.plan.speech_act_blueprint),
    'Content Strategy:',
    compactJson(input.plan.content_strategy),
    'Interaction Constraints:',
    compactJson(input.plan.interaction_constraints),
    'Await Contract Blueprint:',
    compactJson(input.plan.await_contract_blueprint),
    'Optional Execution Blocks:',
    'Tool Orchestration Blueprint:',
    compactJson(input.plan.tool_orchestration_blueprint),
    'Media Payload Blueprint:',
    compactJson(input.plan.media_payload_blueprint),
    'Outing Offer Blueprint:',
    compactJson(input.plan.outing_offer_blueprint),
    input.plan.cognitive_modifier_proposals.length > 0 ? 'Cognitive Modifier Proposals:' : '',
    input.plan.cognitive_modifier_proposals.length > 0 ? compactJson(input.plan.cognitive_modifier_proposals) : '',
    '',
    'Optional Execution Context Bundle:',
    compactOptionalExecutionContext(optionalExecutionContext),
    '',
    'Target Content Frame:',
    compactJson({
      act_type: input.plan.speech_act_blueprint.act_type,
      frame: contentFrameLabel(input.plan.speech_act_blueprint.act_type),
      emotional_tone: input.plan.content_strategy.emotional_tone,
    }),
    [
      'Content Frame Rule:',
      `You MUST produce output that clearly matches the ${contentFrameLabel(input.plan.speech_act_blueprint.act_type)} content frame.`,
      'You MUST NOT drift into a different act frame than the target content frame.',
      `You MUST NOT produce content matching these alternative frames: ${alternativeContentFrames(input.plan.speech_act_blueprint.act_type).join(', ')}.`,
    ].join('\n'),
    '',
    'Planner Blueprint:',
    JSON.stringify(input.plan, null, 2),
    '',
    optionalExecutionContext.tool_result_context ? 'Tool Result Lifecycle Context:' : '',
    optionalExecutionContext.tool_result_context ? compactStructuredToolResultContext(optionalExecutionContext.tool_result_context) : '',
    'Media Execution Context Summary:',
    compactJson(optionalExecutionContext.media_execution_context),
    'Outing Execution Context Summary:',
    compactJson(optionalExecutionContext.outing_execution_context),
    toolPolicySummary ? 'Tool Orchestration Policy Summary:' : '',
    toolPolicySummary ?? '',
    input.retelling_context ? 'Retelling Context:' : '',
    input.retelling_context ? compactJson(input.retelling_context) : '',
    '',
    'Hard Constraints:',
    questionRule(input.plan),
    topicRule(input.plan),
    submissionRule(input.plan),
    accusationRule(input.plan),
    endingRule(input.plan.interaction_constraints.ending_shape),
    'Tool Rule:\nYou MUST NOT narrate imaginary tool completion.\nYou MUST treat tool orchestration as planner intent only unless explicit tool results are already provided.',
    'Media Rule:\nYou MUST NOT emit attachment markup or synthetic media tags.\nYou MUST NOT describe unresolved media as if it has already been delivered.',
    'Execution Rule:\nYou MUST NOT emit media markup, tool narration, planner recap, JSON, markdown, or hidden tags.',
    '',
    'Delivery Execution Rule:',
    lengthRule(input.plan.interaction_constraints.reply_length),
    styleRule(input.plan.speech_act_blueprint.delivery_style),
    '',
    'Final Output Contract:',
    'You MUST return only the final user-visible text. You MUST NOT return JSON, markdown, explanations, or policy commentary.',
  ].filter(Boolean).join('\n');
}
