import type { ActionList, CoordinatorEvent } from '../coordinator/types.js';
import type { DebugCapabilityLevel, DebugRunKind, FullPathEvidenceSnapshot } from '../types/debug.js';
import type { GoalAuditEntry, GoalRuntimeStore, GoalStack } from '../goals/runtime.js';
import type { TraceWriter } from '../storage/traces.js';
import type { ChatHistoryStore } from '../storage/chat-history.js';
import {
  buildBehaviorTraceStageEnvelope,
  type BehaviorTraceStageContext,
  type LimitedPlanTraceShape,
} from './behavior-trace-stage-envelope.js';

export function finalizeBehaviorTurnStateSettlement(input: {
  result: ActionList;
  enrichedEvent: CoordinatorEvent;
  prevLastInteraction: string | null;
  session_timeout_hours: number;
  runKind: DebugRunKind;
  debugCapabilityLevel: DebugCapabilityLevel;
  limitedPlan: LimitedPlanTraceShape | null;
  traceContext?: BehaviorTraceStageContext;
  fullPathEvidence?: FullPathEvidenceSnapshot;
  traceWriter: Pick<TraceWriter, 'patchById'>;
  chatHistory: Pick<ChatHistoryStore, 'getOrCreateSession' | 'write'>;
  goalRuntimeStore: Pick<GoalRuntimeStore, 'applyEvent'>;
  goalUserId: string;
  proactiveScheduler?: {
    reschedule: (impulse: ActionList['impulse'], emotion: ActionList['emotion'], decision: ActionList['decision']) => void;
  } | null;
  log?: (message: string) => void;
}): void {
  if (input.result.trace_id) {
    input.traceWriter.patchById(input.result.trace_id, {
      trace_version: 2,
      run_kind: input.runKind,
      debug_capability_level: input.debugCapabilityLevel,
      stage_envelope: buildBehaviorTraceStageEnvelope({
        result: input.result,
        enrichedEvent: input.enrichedEvent,
        limitedPlan: input.limitedPlan,
        traceContext: input.traceContext,
        fullPathEvidence: input.fullPathEvidence,
      }),
      actions: input.result.actions,
      action_types: input.result.actions.map((action) => action.type),
      reply: input.result.reply ?? null,
      kernel_entry: input.result.kernel_entry,
    });
  }

  const sessionId = input.chatHistory.getOrCreateSession(
    input.prevLastInteraction,
    input.session_timeout_hours,
  );
  if (input.enrichedEvent.trigger === 'user_message' || input.enrichedEvent.trigger === 'direct_message') {
    input.chatHistory.write(sessionId, 'user', input.enrichedEvent.content);
  }
  if (input.result.reply) {
    input.chatHistory.write(sessionId, 'assistant', input.result.reply);
  }

  const goalUpdate = input.goalRuntimeStore.applyEvent(input.goalUserId, {
    trigger: input.enrichedEvent.trigger,
    timestamp: input.enrichedEvent.timestamp,
    metadata: input.enrichedEvent.metadata,
  });
  input.result.goal_runtime = {
    user_id: input.goalUserId,
    before: goalUpdate.before_active as GoalStack,
    after: goalUpdate.active as GoalStack,
    switched_to_baseline: goalUpdate.switched_to_baseline,
    secondary_disabled: goalUpdate.secondary_disabled,
    transition: goalUpdate.transition as GoalAuditEntry | undefined,
  };
  if (goalUpdate.switched_to_baseline) {
    (input.log ?? console.log)(
      `[alan-engine] goal mission completed for user=${input.goalUserId}, switched to baseline`,
    );
  }

  input.proactiveScheduler?.reschedule(input.result.impulse, input.result.emotion, input.result.decision);
}
