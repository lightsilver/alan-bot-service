import fs from 'node:fs';
import path from 'node:path';
import type { AlanEngine } from './engine.js';
import { makeEmotionState } from '../emotion/calculator.js';
import { preFilter } from '../wi-engine/pre-filter.js';
import { callSystem1, type System1Config } from '../coordinator/system1/client.js';
import type { System1Output } from '../types/index.js';
import { runTimeSync } from '../behavior/time-sync/index.js';
import { mergeUserTurnBatch } from '../behavior/intake/turn-assembler.js';
import { ingestMergedUserTurn } from '../behavior/intake/state-ingestion.js';
import { processIncomingEvent, type EventInterpretationOutput } from '../behavior/event-processor/index.js';
import { mapLegacySystem1ToBehaviorInterpretation } from './behavior-kernel-limited-s1-adapter.js';
import { planReplyBehavior, resolveActRule, type ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type { DomainProfile } from '../behavior/state/types.js';
import { resolveDomainPolicy, type ResolvedDomainPolicy } from '../behavior/domain-policy/index.js';
import { buildLimitedS2System2Config, runLimitedS2Execution } from './behavior-kernel-limited-s2-execution.js';
import { buildS2SystemPrompt } from '../behavior/s2-execution/prompt.js';
import { buildOptionalExecutionContext, type OptionalExecutionContext } from '../behavior/s2-execution/tool-result-context.js';
import { materializeCognitiveModifierProposals } from '../behavior/state/cognitive-modifier-proposals.js';
import { buildKernelCognitiveModifierAudit } from './behavior-kernel-audit-helpers.js';
import { enforceLimitedReply } from './behavior-kernel-limited-reply.js';
import type {
  DebugCapabilityLevel,
  DebugReplayRequest,
  DebugStateOverrideRequest,
  DebugTriggerEventInput,
  DeepPartial,
  TraceStageEnvelope,
} from '../types/debug.js';
import type { RetellingContextSummary } from './behavior-kernel-retelling-context.js';

interface DebugEnvelope<TStage extends TraceStageEnvelope['stage']> {
  stage: TStage;
  business_output: unknown;
  debug: {
    run_kind: 'debug';
    debug_capability_level: DebugCapabilityLevel;
    trace_version: 2;
    synthetic_reason: 'stage_debug';
    stage_envelope: TraceStageEnvelope & { stage: TStage };
  };
}

type DebugStageIdentity = {
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
};

function readFileOr(filePath: string, fallback: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return fallback;
  }
}

function resolveIdentity(engine: AlanEngine, input: {
  user_id?: string;
  session_id?: string;
  domain_profile?: string;
}): DebugStageIdentity {
  return {
    tenant_id: engine.config.agent_id,
    character_id: path.basename(engine.config.workspace_path),
    user_id: input.user_id?.trim() || 'debug-user',
    session_id: input.session_id?.trim() || 'debug-session',
    domain_profile: (input.domain_profile?.trim() || 'companion_safe') as DomainProfile,
  };
}

function mergeDeep<T>(base: T, override: DeepPartial<T>): T {
  if (Array.isArray(base) || Array.isArray(override) || typeof base !== 'object' || base === null || typeof override !== 'object' || override === null) {
    return (override as T) ?? base;
  }

  const merged = { ...(base as Record<string, unknown>) };
  for (const [key, value] of Object.entries(override as Record<string, unknown>)) {
    if (value === undefined) continue;
    const baseValue = merged[key];
    if (
      Array.isArray(value)
      || Array.isArray(baseValue)
      || typeof value !== 'object'
      || value === null
      || typeof baseValue !== 'object'
      || baseValue === null
    ) {
      merged[key] = value;
      continue;
    }
    merged[key] = mergeDeep(baseValue, value as DeepPartial<typeof baseValue>);
  }
  return merged as T;
}

function mapPlannerDeliveryStyleToDeliveryMode(style: ReplyBehaviorPlan['speech_act_blueprint']['delivery_style']): 'single' | 'fragmented' | 'burst' | 'minimal' {
  if (style === 'single') return 'single';
  if (style === 'minimal') return 'minimal';
  if (style === 'burst_candidate') return 'burst';
  return 'fragmented';
}

function normalizeCognitiveModifierPlan(plan: ReplyBehaviorPlan): {
  plan: ReplyBehaviorPlan;
  audit: ReturnType<typeof buildKernelCognitiveModifierAudit>;
} {
  const normalized = materializeCognitiveModifierProposals(plan.cognitive_modifier_proposals);
  return {
    plan: {
      ...plan,
      cognitive_modifier_proposals: normalized.accepted.map((item) => ({
        tag: item.tag,
        intensity: item.intensity,
        ttl_hours: item.ttl_hours,
        rationale: item.rationale,
      })),
    },
    audit: buildKernelCognitiveModifierAudit(normalized),
  };
}

function makeDegradedSystem1Output(): System1Output {
  return {
    event_classification: { type: 'system', importance: 0.0 },
    emotional_interpretation: {},
    cognitive_projection: '',
    wi_expansion: [],
    impulse_narrative: '',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function buildSystem1CallParams(engine: AlanEngine, input: {
  content: string;
  trigger: 'user_message' | 'direct_message';
}) {
  const identityMd = readFileOr(path.join(engine.config.workspace_path, 'IDENTITY.md'), '');
  const impulseMd = readFileOr(path.join(engine.config.workspace_path, 'IMPULSE.md'), '');
  const emotionSnapshot = engine.emotionStore.read(engine.config.workspace_path);
  const emotionState = emotionSnapshot?.current ?? makeEmotionState(0.5);
  const wiCandidates = preFilter(
    input.content,
    null,
    engine.wiStore.getAllEntries().filter((entry) => entry.enabled !== false),
    engine.config.wi_weights,
  ).map((candidate) => ({
    id: candidate.id,
    summary: candidate.content.slice(0, 100),
  }));

  return {
    characterFilter: identityMd,
    emotionState,
    eventContent: input.content,
    triggerType: input.trigger,
    wiCandidates,
    language: engine.config.character_language,
    previousImpulse: impulseMd || null,
    oldImpulse: impulseMd || null,
    customEmotions: [],
  } as const;
}

export async function runDebugS1Stage(
  engine: AlanEngine,
  input: {
    content: string;
    trigger?: 'user_message' | 'direct_message';
    timestamp?: string;
    user_id?: string;
    session_id?: string;
    domain_profile?: string;
  },
  debugCapabilityLevel: DebugCapabilityLevel,
): Promise<DebugEnvelope<'s1'>> {
  const timestamp = input.timestamp ?? new Date().toISOString();
  const trigger = input.trigger === 'direct_message' ? 'direct_message' : 'user_message';
  const identity = resolveIdentity(engine, input);
  const state = await engine.behaviorRuntimeStore.getOrCreateState(identity);
  const domainPolicy = resolveDomainPolicy({ domain_profile: identity.domain_profile });
  const synced = runTimeSync(state, { now: timestamp });
  const mergedTurn = mergeUserTurnBatch([
    { type: trigger, content: input.content, timestamp },
  ]);
  const ingested = ingestMergedUserTurn({
    state: synced.next_state,
    turn: mergedTurn,
  });
  const system1Config: System1Config = {
    baseUrl: engine.config.system1_base_url,
    model: engine.config.system1_model,
    apiKey: engine.config.s1_api_key,
    apiFormat: engine.config.system1_api_format,
    timeoutMs: engine.config.s1_timeout_ms,
  };
  const system1Output = await callSystem1(
    buildSystem1CallParams(engine, { content: input.content, trigger }),
    system1Config,
  ) ?? makeDegradedSystem1Output();
  const interpretation = mapLegacySystem1ToBehaviorInterpretation({
    trigger,
    system1: system1Output,
    domain_policy: domainPolicy,
  });
  const processed = processIncomingEvent({
    state: ingested.next_state,
    event: { type: trigger, content: input.content, timestamp },
    s1Output: interpretation,
  });

  return {
    stage: 's1',
    business_output: {
      system1_output: system1Output,
      interpretation,
      next_state: processed.next_state,
    },
    debug: {
      run_kind: 'debug',
      debug_capability_level: debugCapabilityLevel,
      trace_version: 2,
      synthetic_reason: 'stage_debug',
      stage_envelope: {
        stage: 's1',
        t0_state: state,
        t1_time_sync: synced.debug,
        t2_event_context: {
          ingestion: ingested.debug.ingestion,
          event: { type: trigger, content: input.content, timestamp },
        },
        t3_s1_output: {
          raw: system1Output,
          interpretation,
          event_processor_debug: processed.debug,
        },
      },
    },
  };
}

export async function runDebugPlannerStage(
  input: {
    state: RuntimeState;
    trigger: 'user_message' | 'direct_message' | 'proactive_authorized';
    system1_output: System1Output;
    domain_policy?: ResolvedDomainPolicy;
  },
  debugCapabilityLevel: DebugCapabilityLevel,
): Promise<DebugEnvelope<'planner'>> {
  const domainPolicy = input.domain_policy ?? resolveDomainPolicy({
    domain_profile: input.state.identity.domain_profile,
  });
  const interpretation = mapLegacySystem1ToBehaviorInterpretation({
    trigger: input.trigger,
    system1: input.system1_output,
    domain_policy: domainPolicy,
  });
  const rule = resolveActRule({
    state: input.state,
    trigger: input.trigger,
    interpretation,
    retelling_hook: null,
  });
  const plan = planReplyBehavior({
    state: input.state,
    trigger: input.trigger,
    interpretation,
    preResolvedActType: rule.act_type,
    domain_policy: domainPolicy,
  });

  return {
    stage: 'planner',
    business_output: {
      interpretation,
      rule_id: rule.id,
      rule_summary: rule.summary,
      plan,
    },
    debug: {
      run_kind: 'debug',
      debug_capability_level: debugCapabilityLevel,
      trace_version: 2,
      synthetic_reason: 'stage_debug',
      stage_envelope: {
        stage: 'planner',
        t0_state: input.state,
        t3_s1_output: {
          raw: input.system1_output,
          interpretation,
        },
        t4_planner_output: {
          rule_id: rule.id,
          rule_summary: rule.summary,
          plan,
        },
      },
    },
  };
}

export async function runDebugS2Stage(
  engine: AlanEngine,
  input: {
    state: RuntimeState;
    plan: ReplyBehaviorPlan;
    situation_summary?: string;
    interpretation?: EventInterpretationOutput;
    domain_policy?: ResolvedDomainPolicy;
    optional_execution_context?: OptionalExecutionContext;
    retelling_context?: RetellingContextSummary | null;
  },
  debugCapabilityLevel: DebugCapabilityLevel,
): Promise<DebugEnvelope<'s2'>> {
  const domainPolicy = input.domain_policy ?? resolveDomainPolicy({
    domain_profile: input.state.identity.domain_profile,
  });
  const normalized = normalizeCognitiveModifierPlan(input.plan);
  const optionalExecutionContext = input.optional_execution_context ?? buildOptionalExecutionContext({
    plan: normalized.plan,
  });
  const prompt = buildS2SystemPrompt({
    state: input.state,
    plan: normalized.plan,
    situation_summary: input.situation_summary ?? 'Debug stage execution.',
    optional_execution_context: optionalExecutionContext,
    retelling_context: input.retelling_context,
    interpretation: input.interpretation,
    domain_policy: domainPolicy,
  });
  const result = await runLimitedS2Execution({
    state: input.state,
    plan: normalized.plan,
    situation_summary: input.situation_summary ?? 'Debug stage execution.',
    optional_execution_context: optionalExecutionContext,
    retelling_context: input.retelling_context,
    interpretation: input.interpretation,
    domain_policy: domainPolicy,
    system2Config: buildLimitedS2System2Config(engine.config),
  });

  return {
    stage: 's2',
    business_output: {
      prompt,
      result,
      optional_execution_context: optionalExecutionContext,
      retelling_context: input.retelling_context ?? null,
      cognitive_modifier_audit: normalized.audit,
    },
    debug: {
      run_kind: 'debug',
      debug_capability_level: debugCapabilityLevel,
      trace_version: 2,
      synthetic_reason: 'stage_debug',
      stage_envelope: {
        stage: 's2',
        t0_state: input.state,
        t4_planner_output: {
          plan: normalized.plan,
          cognitive_modifier_audit: normalized.audit,
        },
        t6_s2_execution: {
          attempted: result.attempted,
          eligible: result.eligible,
          failure_reason: result.failure_reason ?? null,
          prompt,
          optional_execution_context: optionalExecutionContext,
          retelling_context: input.retelling_context ?? null,
        },
      },
    },
  };
}

async function runDebugFullStage(
  engine: AlanEngine,
  input: {
    state: RuntimeState;
    trigger_event: DebugTriggerEventInput;
    workspace_id?: string;
  },
  debugCapabilityLevel: DebugCapabilityLevel,
): Promise<DebugEnvelope<'full'>> {
  const timestamp = input.trigger_event.timestamp ?? new Date().toISOString();
  const trigger = input.trigger_event.trigger;
  const domainPolicy = resolveDomainPolicy({
    domain_profile: input.state.identity.domain_profile,
  });
  const synced = runTimeSync(input.state, { now: timestamp });
  const mergedTurn = mergeUserTurnBatch([
    { type: trigger, content: input.trigger_event.content, timestamp },
  ]);
  const ingested = ingestMergedUserTurn({
    state: synced.next_state,
    turn: mergedTurn,
  });
  const system1Config: System1Config = {
    baseUrl: engine.config.system1_base_url,
    model: engine.config.system1_model,
    apiKey: engine.config.s1_api_key,
    apiFormat: engine.config.system1_api_format,
    timeoutMs: engine.config.s1_timeout_ms,
  };
  const system1Output = await callSystem1(
    buildSystem1CallParams(engine, {
      content: input.trigger_event.content,
      trigger,
    }),
    system1Config,
  ) ?? makeDegradedSystem1Output();
  const interpretation = mapLegacySystem1ToBehaviorInterpretation({
    trigger,
    system1: system1Output,
    domain_policy: domainPolicy,
  });
  const processed = processIncomingEvent({
    state: ingested.next_state,
    event: {
      type: trigger,
      content: input.trigger_event.content,
      timestamp,
    },
    s1Output: interpretation,
  });
  const rule = resolveActRule({
    state: processed.next_state,
    trigger,
    interpretation,
    retelling_hook: null,
  });
  const normalizedPlanner = normalizeCognitiveModifierPlan(planReplyBehavior({
    state: processed.next_state,
    trigger,
    interpretation,
    preResolvedActType: rule.act_type,
    domain_policy: domainPolicy,
  }));
  const optionalExecutionContext = buildOptionalExecutionContext({
    plan: normalizedPlanner.plan,
  });
  const s2Prompt = buildS2SystemPrompt({
    state: processed.next_state,
    plan: normalizedPlanner.plan,
    situation_summary: `Latest user message: ${input.trigger_event.content}`,
    optional_execution_context: optionalExecutionContext,
    retelling_context: null,
    interpretation,
    domain_policy: domainPolicy,
  });
  const s2Result = await runLimitedS2Execution({
    state: processed.next_state,
    plan: normalizedPlanner.plan,
    situation_summary: `Latest user message: ${input.trigger_event.content}`,
    optional_execution_context: optionalExecutionContext,
    retelling_context: null,
    interpretation,
    domain_policy: domainPolicy,
    system2Config: buildLimitedS2System2Config(engine.config),
  });
  const plannerDeliveryMode = mapPlannerDeliveryStyleToDeliveryMode(
    normalizedPlanner.plan.speech_act_blueprint.delivery_style,
  );
  const candidateReply = s2Result.reply;
  const candidateActions = candidateReply
    ? [{ type: 'reply', content: candidateReply, delivery_mode: plannerDeliveryMode } as const]
    : [];
  const enforced = enforceLimitedReply({
    reply: candidateReply,
    actions: candidateActions,
    plan: normalizedPlanner.plan,
    language: engine.config.character_language,
    limited_s2_attempted: s2Result.attempted,
    limited_s2_act_eligible: s2Result.eligible,
    enforce_planner_delivery_style: s2Result.eligible,
  });

  const segmentCount = typeof enforced.reply === 'string' && enforced.reply.length > 0
    ? enforced.reply.split('[SPLIT]').filter((part) => part.trim().length > 0).length
    : 0;
  const deliveryMode = enforced.actions.find((action) => action.type === 'reply' && action.delivery_mode)?.delivery_mode ?? null;

  return {
    stage: 'full',
    business_output: {
      workspace_id: input.workspace_id ?? input.state.identity.character_id,
      system1_output: system1Output,
      interpretation,
      planner: {
        rule_id: rule.id,
        rule_summary: rule.summary,
        plan: normalizedPlanner.plan,
      },
      s2: {
        ...s2Result,
        prompt: s2Prompt,
        optional_execution_context: optionalExecutionContext,
        retelling_context: null,
      },
      delivery: {
        attempted: enforced.enforcement !== 'dropped',
        delivery_mode: deliveryMode,
        segment_count: segmentCount,
        actions: enforced.actions,
      },
      final: {
        reply: enforced.reply ?? null,
        actions: enforced.actions,
        enforcement: enforced.enforcement,
        validation_errors: enforced.validation_errors,
        cognitive_modifier_audit: normalizedPlanner.audit,
      },
    },
    debug: {
      run_kind: 'debug',
      debug_capability_level: debugCapabilityLevel,
      trace_version: 2,
      synthetic_reason: 'stage_debug',
      stage_envelope: {
        stage: 'full',
        t0_state: input.state,
        t1_time_sync: synced.debug,
        t2_event_context: {
          ingestion: ingested.debug.ingestion,
          event: {
            type: trigger,
            content: input.trigger_event.content,
            timestamp,
          },
        },
        t3_s1_output: {
          raw: system1Output,
          interpretation,
          event_processor_debug: processed.debug,
        },
        t4_planner_output: {
          rule_id: rule.id,
          rule_summary: rule.summary,
          plan: normalizedPlanner.plan,
          cognitive_modifier_audit: normalizedPlanner.audit,
        },
        t6_s2_execution: {
          attempted: s2Result.attempted,
          eligible: s2Result.eligible,
          failure_reason: s2Result.failure_reason ?? null,
          prompt: s2Prompt,
          optional_execution_context: optionalExecutionContext,
          retelling_context: null,
        },
        t7_delivery: {
          attempted: enforced.enforcement !== 'dropped',
          delivery_mode: deliveryMode,
          segment_count: segmentCount,
          actions: enforced.actions,
        },
        t8_final_state: {
          reply: enforced.reply ?? null,
          actions: enforced.actions,
          enforcement: enforced.enforcement,
          validation_errors: enforced.validation_errors,
        },
      },
    },
  };
}

export async function runDebugStateOverride(
  engine: AlanEngine,
  input: DebugStateOverrideRequest,
  debugCapabilityLevel: DebugCapabilityLevel,
): Promise<DebugEnvelope<'full'>> {
  const identity = resolveIdentity(engine, {
    user_id: input.user_id,
    session_id: input.session_id,
    domain_profile: input.domain_profile,
  });
  const baseState = await engine.behaviorRuntimeStore.getOrCreateState(identity);
  const overriddenState = mergeDeep(structuredClone(baseState), input.state_override);
  return runDebugFullStage(engine, {
    state: overriddenState,
    trigger_event: input.trigger_event,
  }, debugCapabilityLevel);
}

export async function runDebugReplay(
  engine: AlanEngine,
  input: DebugReplayRequest,
  debugCapabilityLevel: DebugCapabilityLevel,
): Promise<DebugEnvelope<'full'>> {
  return runDebugFullStage(engine, {
    state: structuredClone(input.state_snapshot),
    trigger_event: input.trigger_event,
    workspace_id: input.workspace_id,
  }, debugCapabilityLevel);
}
