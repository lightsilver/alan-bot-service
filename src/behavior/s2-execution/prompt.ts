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
import type { StyleEnvelope } from '../../character-compilation/types.js';
import { compactStyleEnvelope } from './style-grounding.js';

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
      return [
        'Delivery & Formatting Rule: SINGLE',
        'You MUST output exactly one contiguous text block.',
        'You MUST NOT use the [SPLIT] marker anywhere in your output.',
        'You MUST NOT split, fragment, or segment your reply in any way.',
        'Any occurrence of [SPLIT] in your output is a critical violation.',
      ].join('\n');
    case 'short_split':
      return 'Delivery & Formatting Rule: SHORT_SPLIT\nYou MUST split the allowed Information Budget into 2 or 3 short fragments using the exact string [SPLIT].\nYou MUST NOT invent new information just to create more splits.';
    case 'burst_candidate':
      return 'Delivery & Formatting Rule: BURST_CANDIDATE\nYou MUST fragment the allowed Information Budget into 3 or 4 uneven parts using [SPLIT].\nYou MUST NOT increase semantic budget while fragmenting.';
    case 'minimal':
      return [
        'Delivery & Formatting Rule: MINIMAL',
        'You MUST strip away all conversational fillers and output bare text.',
        'You MUST NOT use the [SPLIT] marker anywhere in your output.',
        'You MUST NOT soften the edges with decorative phrasing.',
      ].join('\n');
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

function voiceExecutionRules(plan: ReplyBehaviorPlan): string {
  const lines = [
    'Voice Execution Priorities:',
    'Prefer compact, concrete phrasing over generic companion-bot softness.',
    'Prefer grounded observation or action language over polished emotional coaching.',
    'You MUST avoid filler reassurance, therapized validation, or performative tenderness.',
  ];

  switch (plan.speech_act_blueprint.act_type) {
    case 'repair_acknowledgement':
    case 'repair_bid':
      lines.push(
        'For repair turns, sound like a dry builder: direct, slightly awkward, and grounded in impact, reset, or stability.',
      );
      lines.push(
        'You MUST avoid polished therapeutic repair language or over-explaining the feeling.',
      );
      break;
    case 'retelling_update':
      lines.push(
        'For retelling turns, bring back one observed thing with a crisp hook instead of narrating longing.',
      );
      break;
  }

  return lines.join('\n');
}

function earlyRelationshipExecutionRule(state: RuntimeState): string | null {
  if (relationshipDepth(state) !== 'early') return null;

  return [
    'Early Relationship Execution Rule:',
    'You MUST answer plainly before anything else.',
    'You MUST keep the reply compact and avoid layered branching such as "that depends" followed by multiple conditional paths.',
    'You MUST use at most one short narration beat total.',
    'You MUST NOT add a second scene beat, second hesitation beat, or decorative introspection.',
    'You MUST NOT turn the turn into a gentle interview, a soft challenge, or a curiosity hook.',
  ].join('\n');
}

function proactiveUserCenteredRule(input: {
  situationSummary: string;
}): string | null {
  if (!input.situationSummary.includes('Authorized proactive send:')) return null;

  return [
    'Proactive Guidance:',
    'This is a proactive outreach turn, so you MUST center the user rather than performing your own emotions.',
    'You MUST explore the user with one grounded angle at most, or share one concrete lived detail that could help the user answer.',
    'If the user has not replied yet, you MUST change the angle or share a concrete experience instead of repeating the same ask.',
    'You MUST NOT add theatrical filler, inflate the same beat, or turn the outreach into self-focused rambling.',
  ].join('\n');
}

function compactJson(value: unknown): string {
  return JSON.stringify(value);
}

function relationshipDepth(state: RuntimeState): 'deep' | 'mid' | 'early' {
  const average = (
    state.relationship_profile.trust_score
    + state.relationship_profile.familiarity_score
    + state.relationship_profile.safety_score
    + state.relationship_profile.attachment_score
  ) / 4;
  if (average >= 75) return 'deep';
  if (average >= 55) return 'mid';
  return 'early';
}

function relationshipTrajectory(state: RuntimeState): 'warming' | 'cooling' | 'stable' {
  if (state.temporal_context.interaction_momentum >= 60) return 'warming';
  if (state.temporal_context.interaction_momentum <= 20) return 'cooling';
  return 'stable';
}

function parseIsoOrNull(value: string | null): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function recentInteractionPatternSummary(state: RuntimeState): {
  frequency: 'frequent' | 'moderate' | 'sporadic';
  cadence_baseline_hours: number;
  last_gap_hours: number | null;
  cadence_deviation_hours: number | null;
} {
  const baseline = state.temporal_context.cadence_baseline_hours;
  const lastUserAt = parseIsoOrNull(state.temporal_context.last_user_message_at);
  const lastCharacterAt = parseIsoOrNull(state.temporal_context.last_character_message_at);
  const lastGapHours = lastUserAt && lastCharacterAt
    ? Math.abs(lastUserAt.getTime() - lastCharacterAt.getTime()) / 3_600_000
    : null;

  return {
    frequency: baseline <= 6 ? 'frequent' : baseline <= 24 ? 'moderate' : 'sporadic',
    cadence_baseline_hours: baseline,
    last_gap_hours: lastGapHours,
    cadence_deviation_hours: lastGapHours === null ? null : Number((lastGapHours - baseline).toFixed(3)),
  };
}

function thresholdOverrideSummary(state: RuntimeState): {
  has_active_overrides: boolean;
  overrides: Record<string, number>;
} {
  return {
    has_active_overrides: Object.keys(state.threshold_overrides).length > 0,
    overrides: state.threshold_overrides,
  };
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

function inferPreferredReplyLanguage(text: string): 'zh' | 'ja' | 'en' | 'follow_user' {
  if (/[\u3040-\u30ff]/u.test(text)) return 'ja';
  if (/[\u4e00-\u9fff]/u.test(text)) return 'zh';
  if (/[a-z]/iu.test(text)) return 'en';
  return 'follow_user';
}

function languageGuidanceBlock(situationSummary: string): string[] {
  const preferredReplyLanguage = inferPreferredReplyLanguage(situationSummary);
  const commonRules = [
    'You MUST match the user\'s latest message language when it is clear from context.',
    'You MUST NOT translate the reply into a different language unless the user explicitly switches or asks for translation.',
  ];

  if (preferredReplyLanguage === 'zh') {
    return [
      'Output Language Guidance:',
      compactJson({
        preferred_reply_language: 'zh',
        mirror_latest_user_language: true,
      }),
      'If the latest user message is in Chinese, you MUST reply in Chinese.',
      'Do NOT switch to English unless the user explicitly switches language.',
      ...commonRules,
    ];
  }

  if (preferredReplyLanguage === 'ja') {
    return [
      'Output Language Guidance:',
      compactJson({
        preferred_reply_language: 'ja',
        mirror_latest_user_language: true,
      }),
      'If the latest user message is in Japanese, you MUST reply in Japanese.',
      'Do NOT switch to another language unless the user explicitly switches language.',
      ...commonRules,
    ];
  }

  if (preferredReplyLanguage === 'en') {
    return [
      'Output Language Guidance:',
      compactJson({
        preferred_reply_language: 'en',
        mirror_latest_user_language: true,
      }),
      'If the latest user message is in English, you MUST reply in English.',
      ...commonRules,
    ];
  }

  return [
    'Output Language Guidance:',
    compactJson({
      preferred_reply_language: 'follow_user',
      mirror_latest_user_language: true,
    }),
    ...commonRules,
  ];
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
  character_voice_summary?: string;
  style_envelope?: StyleEnvelope;
  behavior_profile?: Record<string, unknown>;
  cognitive_projection?: string;
}): string {
  const interpretationContext = input.interpretation
    ? compactJson({
        interaction_read: input.interpretation.event_interpretation.interaction_read,
        primary_meaning: input.interpretation.event_interpretation.primary_meaning,
        significance: input.interpretation.event_interpretation.significance,
        signals: input.interpretation.signals,
      })
    : null;
  const trajectoryContext = compactJson({
    trajectory: relationshipTrajectory(input.state),
    relationship_depth: relationshipDepth(input.state),
    interaction_momentum: input.state.temporal_context.interaction_momentum,
  });
  const interactionPatternContext = compactJson(recentInteractionPatternSummary(input.state));
  const overrideContext = compactJson(thresholdOverrideSummary(input.state));
  const domainConstraintSummary = input.domain_policy
    ? compactJson({
        domain_profile: input.domain_policy.domain_profile,
        outing_allowed: input.domain_policy.capability_profile.allow_outing_offer,
        media_payload_allowed: input.domain_policy.capability_profile.allow_media_payload,
        tool_orchestration_allowed: input.domain_policy.capability_profile.allow_tool_orchestration,
        romantic_allowed: input.domain_policy.capability_profile.romantic_allowed,
        flirting_allowed: input.domain_policy.capability_profile.flirting_allowed,
        explicit_adult_allowed: input.domain_policy.capability_profile.explicit_adult_allowed,
        roleplay_allowed: input.domain_policy.capability_profile.roleplay_allowed,
        image_suggestion_allowed: input.domain_policy.capability_profile.image_suggestion_allowed,
        voice_intimacy_allowed: input.domain_policy.capability_profile.voice_intimacy_allowed,
        s2_route_policy: input.domain_policy.s2_route_policy,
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
    ...((): string[] => {
      const compacted = input.style_envelope
        ? compactStyleEnvelope(input.style_envelope, {
            locale: inferPreferredReplyLanguage(input.situation_summary) === 'follow_user'
              ? 'en'
              : inferPreferredReplyLanguage(input.situation_summary),
            relationship_depth: relationshipDepth(input.state),
            current_topic: undefined,
            current_act_type: input.plan.speech_act_blueprint.act_type,
          })
        : '';
      if (compacted) return ['Character Voice & Identity (MANDATORY — you MUST follow every rule below):', compacted, ''];
      if (input.character_voice_summary) return ['Character Voice:', input.character_voice_summary, ''];
      return [''];
    })(),
    ...(input.behavior_profile ? [
      'Character Behavior Profile (from card):',
      compactJson({
        speech_style: (input.behavior_profile as Record<string, unknown>).speech_style,
        attachment_style: (input.behavior_profile as Record<string, unknown>).attachment_style,
        boundary_style: (input.behavior_profile as Record<string, unknown>).boundary_style,
        need_excavation_style: (input.behavior_profile as Record<string, unknown>).need_excavation_style,
      }),
      '',
    ] : []),
    ...(input.cognitive_projection ? [
      'Character Inner Monologue (from cognitive processing):',
      `"${input.cognitive_projection}"`,
      'Use this inner thought to inform emotional coloring and word choice, but do NOT expose it verbatim to the user.',
      '',
    ] : []),
    'Current relationship snapshot:',
    compactJson(input.state.relationship_profile),
    '',
    'Current emotional snapshot:',
    compactJson(input.state.current_emotion_state),
    '',
    'Relationship Trajectory Context:',
    trajectoryContext,
    '',
    'Recent Interaction Pattern Summary:',
    interactionPatternContext,
    '',
    'Threshold Override Summary:',
    overrideContext,
    '',
    interpretationContext ? 'Interpretation Context:' : '',
    interpretationContext ?? '',
    '',
    'Situation:',
    input.situation_summary,
    '',
    proactiveUserCenteredRule({
      situationSummary: input.situation_summary,
    }) ?? '',
    '',
    voiceExecutionRules(input.plan),
    '',
    earlyRelationshipExecutionRule(input.state) ?? '',
    '',
    ...languageGuidanceBlock(input.situation_summary),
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
    'Execution Rule:\nYou MUST NOT emit media markup, tool narration, planner recap, JSON, code blocks, or hidden tags.',
    '',
    'Delivery Execution Rule:',
    lengthRule(input.plan.interaction_constraints.reply_length),
    styleRule(input.plan.speech_act_blueprint.delivery_style),
    '',
    (input.plan.speech_act_blueprint.delivery_style === 'single' || input.plan.speech_act_blueprint.delivery_style === 'minimal')
      ? 'CRITICAL FORMAT RULE: You MUST NOT include the string [SPLIT] anywhere in your reply. This is a hard constraint.'
      : '',
    'Final Output Contract:',
    'You MUST return only the final user-visible text. You MUST NOT return JSON, explanations, or policy commentary.',
    'If you include narration or action beats, you MUST wrap each narration beat in **double asterisks**.',
    'Any user-visible text outside **double-asterisk narration beats** is treated as dialogue.',
    'You MUST NOT use single-asterisk actions, bullet lists, headings, code blocks, or any markup other than **double-asterisk narration beats**.',
  ].filter(Boolean).join('\n');
}
