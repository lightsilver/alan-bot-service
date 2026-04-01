import { buildS2SystemPrompt } from '../behavior/s2-execution/prompt.js';
import { S2Queue } from '../coordinator/s2-queue.js';
import { callSystem2 } from '../coordinator/system2/client.js';
import type { System2Config, System2Result } from '../coordinator/system2/types.js';
import type { ReplyBehaviorPlan } from '../behavior/planner/index.js';
import type { RuntimeState } from '../behavior/state/types.js';
import type { AlanConfig } from '../types/actions.js';
import type { EventInterpretationOutput } from '../behavior/event-processor/index.js';
import type { ResolvedDomainPolicy } from '../behavior/domain-policy/index.js';
import type {
  OptionalExecutionContext,
  StructuredToolResultContext,
} from '../behavior/s2-execution/tool-result-context.js';
import type { StyleEnvelope } from '../character-compilation/types.js';
import { validateS2Output, sanitizeS2Output } from '../behavior/s2-execution/validator.js';
import type { RetellingContextSummary } from './behavior-kernel-retelling-context.js';

const LIMITED_LIVE_S2_QUEUE = new S2Queue();
const LIMITED_LIVE_S2_ACT_ALLOWLIST = new Set<ReplyBehaviorPlan['speech_act_blueprint']['act_type']>([
  'low_pressure_checkin',
  'task_confirmation',
  'open_question',
  'closure',
  'reassurance_request',
  'emotional_bid',
  'repair_bid',
  'repair_acknowledgement',
  'protest_bid',
  'withdrawal_marker',
  'retelling_update',
]);

type AssembledPrompt = {
  system: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
};

const SYSTEM2_DEGRADE_TEXTS = new Set([
  '...',
  '( -_- )',
  '( ¯‿¯ )',
  '( -_- ) zzz',
  '( ￣^￣ )',
  '(╯-╰)',
  '( ×ω× )',
]);

export interface LimitedS2ExecutionResult {
  eligible: boolean;
  attempted: boolean;
  reply?: string;
  failure_reason?: 'S2_TRANSPORT_FAILED' | 'S2_CONSTRAINT_VIOLATION';
}

export interface RunLimitedS2ExecutionInput {
  state: RuntimeState;
  plan: ReplyBehaviorPlan;
  situation_summary: string;
  language?: AlanConfig['character_language'];
  tool_result_context?: StructuredToolResultContext;
  optional_execution_context?: OptionalExecutionContext;
  retelling_context?: RetellingContextSummary | null;
  interpretation?: EventInterpretationOutput;
  domain_policy?: ResolvedDomainPolicy;
  character_voice_summary?: string;
  style_envelope?: StyleEnvelope;
  behavior_profile?: Record<string, unknown>;
  cognitive_projection?: string;
  system2Config: System2Config;
  executePrompt?: (prompt: AssembledPrompt, config: System2Config) => Promise<Pick<System2Result, 'text'>>;
}

function defaultExecutePrompt(prompt: AssembledPrompt, config: System2Config): Promise<Pick<System2Result, 'text'>> {
  return LIMITED_LIVE_S2_QUEUE.enqueue(async () => {
    const result = await callSystem2(prompt, config);
    for await (const _chunk of result.stream) {
      // Drain the stream so the accumulated text getter reflects the full reply.
    }
    return { text: result.text };
  });
}

export function isLimitedLiveS2ActEligible(plan: ReplyBehaviorPlan): boolean {
  return LIMITED_LIVE_S2_ACT_ALLOWLIST.has(plan.speech_act_blueprint.act_type);
}

export function buildLimitedS2System2Config(config: Pick<
  AlanConfig,
  'system2_base_url' | 'system2_model' | 's2_api_key' | 'system2_api_format' | 's2_timeout_ms' | 's2_degrade_style' | 's2_max_tokens'
>): System2Config {
  return {
    baseUrl: config.system2_base_url,
    model: config.system2_model,
    apiKey: config.s2_api_key,
    apiFormat: config.system2_api_format,
    timeoutMs: config.s2_timeout_ms,
    degradeStyle: config.s2_degrade_style,
    maxTokens: Math.min(config.s2_max_tokens, 4096),
  };
}

function isUsableGeneratedReply(text: string | undefined): boolean {
  const trimmed = text?.trim() ?? '';
  return trimmed.length > 0 && !SYSTEM2_DEGRADE_TEXTS.has(trimmed);
}

export async function runLimitedS2Execution(input: RunLimitedS2ExecutionInput): Promise<LimitedS2ExecutionResult> {
  if (!isLimitedLiveS2ActEligible(input.plan)) {
    return {
      eligible: false,
      attempted: false,
    };
  }

  const prompt: AssembledPrompt = {
    system: buildS2SystemPrompt({
      state: input.state,
      plan: input.plan,
      situation_summary: input.situation_summary,
      tool_result_context: input.tool_result_context,
      optional_execution_context: input.optional_execution_context,
      retelling_context: input.retelling_context,
      interpretation: input.interpretation,
      domain_policy: input.domain_policy,
      character_voice_summary: input.character_voice_summary,
      style_envelope: input.style_envelope,
      behavior_profile: input.behavior_profile,
      cognitive_projection: input.cognitive_projection,
    }),
    messages: [
      {
        role: 'user',
        content: 'Generate the final in-character reply now. Return only the final user-visible text.',
      },
    ],
  };

  try {
    const result = await (input.executePrompt ?? defaultExecutePrompt)(prompt, input.system2Config);
    if (!isUsableGeneratedReply(result.text)) {
      return {
        eligible: true,
        attempted: true,
        failure_reason: 'S2_CONSTRAINT_VIOLATION',
      };
    }
    const sanitized = sanitizeS2Output(result.text, input.plan);
    const plannerValidation = validateS2Output(input.plan, sanitized, input.language);
    const singleSurfaceValidation = plannerValidation.errors.length === 1
      && plannerValidation.errors[0] === 'SPLIT_COUNT_MISMATCH'
      ? validateS2Output({
        ...input.plan,
        speech_act_blueprint: {
          ...input.plan.speech_act_blueprint,
          delivery_style: 'single',
        },
      }, sanitized, input.language)
      : null;
    const validation = singleSurfaceValidation?.ok ? singleSurfaceValidation : plannerValidation;
    if (!validation.ok) {
      return {
        eligible: true,
        attempted: true,
        failure_reason: 'S2_CONSTRAINT_VIOLATION',
      };
    }
    return {
      eligible: true,
      attempted: true,
      reply: sanitized.trim() || undefined,
    };
  } catch {
    return {
      eligible: true,
      attempted: true,
      failure_reason: 'S2_TRANSPORT_FAILED',
    };
  }
}
