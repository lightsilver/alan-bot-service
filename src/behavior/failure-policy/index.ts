export type FailureNode =
  | 'PRECHECK_FAILED'
  | 'TIME_SYNC_FAILED'
  | 'S1_TRANSPORT_FAILED'
  | 'S1_SCHEMA_INVALID'
  | 'PLANNER_FAILED'
  | 'TOOL_BROKER_UNAVAILABLE'
  | 'TOOL_ORCHESTRATION_FAILED'
  | 'TOOL_EXECUTION_FAILED'
  | 'TOOL_RESULT_SCHEMA_INVALID'
  | 'S2_TRANSPORT_FAILED'
  | 'S2_CONSTRAINT_VIOLATION'
  | 'DELIVERY_COMMIT_FAILED';

export type FailureTrigger =
  | 'user_message'
  | 'direct_message'
  | 'proactive_authorized'
  | 'heartbeat_tick'
  | 'cron'
  | 'fact_sync'
  | 'system_event'
  | 'social_notification'
  | 'monetization_event';

export type FailureStrategy =
  | 'FAIL_FAST'
  | 'RETRY_LITE'
  | 'FALLBACK_SAFE_TEMPLATE'
  | 'SILENT_DROP'
  | 'DROP_AND_AUDIT'
  | 'ROLLBACK_AND_ERROR';

export interface FailureCleanup {
  prevent_ghost_await_contract: boolean;
  prevent_false_last_character_message_at: boolean;
  prevent_normal_s2_path: boolean;
  discard_staged_tool_result_context: boolean;
}

export interface FailurePolicyDecision {
  strategy: FailureStrategy;
  surface_structured_error: boolean;
  mark_degraded: boolean;
  continue_without_tool_result: boolean;
  audit_reason: string | null;
  allow_safe_template_fallback: boolean;
  allow_graceful_degraded_continue: boolean;
  cleanup: FailureCleanup;
}

function isUserFacing(trigger: FailureTrigger): boolean {
  return trigger === 'user_message' || trigger === 'direct_message' || trigger === 'monetization_event';
}

function isInternal(trigger: FailureTrigger): boolean {
  return trigger === 'heartbeat_tick' || trigger === 'cron' || trigger === 'fact_sync' || trigger === 'system_event';
}

function isRetryLiteThenDrop(trigger: FailureTrigger): boolean {
  return trigger === 'social_notification' || trigger === 'monetization_event';
}

function baseCleanup(): FailureCleanup {
  return {
    prevent_ghost_await_contract: false,
    prevent_false_last_character_message_at: false,
    prevent_normal_s2_path: false,
    discard_staged_tool_result_context: false,
  };
}

function auditReason(input: {
  trigger: FailureTrigger;
  failure_node: FailureNode;
}): string {
  return `${input.trigger}:${input.failure_node}`;
}

function decision(input: {
  strategy: FailureStrategy;
  cleanup: FailureCleanup;
  surface_structured_error?: boolean;
  mark_degraded?: boolean;
  continue_without_tool_result?: boolean;
  audit_reason?: string | null;
  allow_safe_template_fallback?: boolean;
  allow_graceful_degraded_continue?: boolean;
}): FailurePolicyDecision {
  return {
    strategy: input.strategy,
    surface_structured_error: input.surface_structured_error ?? false,
    mark_degraded: input.mark_degraded ?? false,
    continue_without_tool_result: input.continue_without_tool_result ?? false,
    audit_reason: input.audit_reason ?? null,
    allow_safe_template_fallback: input.allow_safe_template_fallback ?? false,
    allow_graceful_degraded_continue: input.allow_graceful_degraded_continue ?? false,
    cleanup: input.cleanup,
  };
}

export function resolveFailurePolicy(input: {
  trigger: FailureTrigger;
  failure_node: FailureNode;
  safe_template_fallback_enabled?: boolean;
  blocking_tool_path?: boolean;
  recovery_exhausted?: boolean;
  repairable_schema?: boolean;
  safe_to_retry?: boolean;
  degraded_output_available?: boolean;
}): FailurePolicyDecision {
  const userFacing = isUserFacing(input.trigger);
  const internal = isInternal(input.trigger);
  const proactive = input.trigger === 'proactive_authorized';
  const retryLiteThenDrop = isRetryLiteThenDrop(input.trigger);
  const cleanup = baseCleanup();
  const canUseSafeTemplateFallback = userFacing && input.safe_template_fallback_enabled === true;
  const dropAndAuditReason = auditReason({
    trigger: input.trigger,
    failure_node: input.failure_node,
  });

  switch (input.failure_node) {
    case 'PRECHECK_FAILED':
      return decision({
        strategy: userFacing ? 'FAIL_FAST' : 'SILENT_DROP',
        surface_structured_error: userFacing,
        cleanup,
      });

    case 'TIME_SYNC_FAILED':
      return decision({
        strategy: userFacing ? 'FAIL_FAST' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: userFacing ? null : dropAndAuditReason,
        cleanup,
      });

    case 'S1_TRANSPORT_FAILED':
      cleanup.prevent_normal_s2_path = true;
      if (input.degraded_output_available) {
        cleanup.prevent_normal_s2_path = false;
        return decision({
          strategy: 'RETRY_LITE',
          mark_degraded: true,
          allow_graceful_degraded_continue: true,
          cleanup,
        });
      }
      if (!input.recovery_exhausted) {
        return decision({
          strategy: 'RETRY_LITE',
          cleanup,
        });
      }
      if (retryLiteThenDrop) {
        return decision({
          strategy: 'DROP_AND_AUDIT',
          audit_reason: dropAndAuditReason,
          cleanup,
        });
      }
      return decision({
        strategy: userFacing ? 'FAIL_FAST' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: internal ? dropAndAuditReason : null,
        cleanup,
      });

    case 'S1_SCHEMA_INVALID':
      cleanup.prevent_normal_s2_path = true;
      if (input.degraded_output_available) {
        cleanup.prevent_normal_s2_path = false;
        return decision({
          strategy: 'RETRY_LITE',
          mark_degraded: true,
          allow_graceful_degraded_continue: true,
          cleanup,
        });
      }
      if (input.repairable_schema) {
        return decision({
          strategy: 'RETRY_LITE',
          cleanup,
        });
      }
      if (retryLiteThenDrop) {
        return decision({
          strategy: 'DROP_AND_AUDIT',
          audit_reason: dropAndAuditReason,
          cleanup,
        });
      }
      return decision({
        strategy: userFacing ? 'FAIL_FAST' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: internal ? dropAndAuditReason : null,
        cleanup,
      });

    case 'PLANNER_FAILED':
      cleanup.prevent_ghost_await_contract = true;
      return decision({
        strategy: userFacing ? 'FAIL_FAST' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: userFacing ? null : dropAndAuditReason,
        cleanup,
      });

    case 'TOOL_BROKER_UNAVAILABLE':
    case 'TOOL_ORCHESTRATION_FAILED':
    case 'TOOL_EXECUTION_FAILED':
    case 'TOOL_RESULT_SCHEMA_INVALID':
      cleanup.discard_staged_tool_result_context = true;
      if (input.blocking_tool_path) {
        return decision({
          strategy: userFacing ? 'FAIL_FAST' : proactive ? 'DROP_AND_AUDIT' : 'DROP_AND_AUDIT',
          surface_structured_error: userFacing,
          audit_reason: userFacing ? null : dropAndAuditReason,
          cleanup,
        });
      }
      return decision({
        strategy: internal ? 'DROP_AND_AUDIT' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        continue_without_tool_result: true,
        audit_reason: internal ? dropAndAuditReason : null,
        cleanup,
      });

    case 'S2_TRANSPORT_FAILED':
      cleanup.prevent_ghost_await_contract = true;
      cleanup.prevent_false_last_character_message_at = true;
      if (canUseSafeTemplateFallback) {
        return decision({
          strategy: 'FALLBACK_SAFE_TEMPLATE',
          mark_degraded: true,
          allow_safe_template_fallback: true,
          cleanup,
        });
      }
      return decision({
        strategy: userFacing ? 'ROLLBACK_AND_ERROR' : proactive ? 'DROP_AND_AUDIT' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: userFacing ? null : dropAndAuditReason,
        cleanup,
      });

    case 'S2_CONSTRAINT_VIOLATION':
      cleanup.prevent_ghost_await_contract = true;
      cleanup.prevent_false_last_character_message_at = true;
      if (input.safe_to_retry) {
        return decision({
          strategy: 'RETRY_LITE',
          cleanup,
        });
      }
      if (canUseSafeTemplateFallback) {
        return decision({
          strategy: 'FALLBACK_SAFE_TEMPLATE',
          mark_degraded: true,
          allow_safe_template_fallback: true,
          cleanup,
        });
      }
      return decision({
        strategy: userFacing ? 'ROLLBACK_AND_ERROR' : proactive ? 'DROP_AND_AUDIT' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: userFacing ? null : dropAndAuditReason,
        cleanup,
      });

    case 'DELIVERY_COMMIT_FAILED':
      cleanup.prevent_ghost_await_contract = true;
      cleanup.prevent_false_last_character_message_at = true;
      return decision({
        strategy: userFacing ? 'ROLLBACK_AND_ERROR' : proactive ? 'DROP_AND_AUDIT' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        audit_reason: userFacing ? null : dropAndAuditReason,
        cleanup,
      });
  }
}
