export type FailureNode =
  | 'PRECHECK_FAILED'
  | 'TIME_SYNC_FAILED'
  | 'S1_TRANSPORT_FAILED'
  | 'S1_SCHEMA_INVALID'
  | 'PLANNER_FAILED'
  | 'TOOL_ORCHESTRATION_FAILED'
  | 'TOOL_EXECUTION_FAILED'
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
  cleanup: FailureCleanup;
}

function isUserFacing(trigger: FailureTrigger): boolean {
  return trigger === 'user_message' || trigger === 'direct_message' || trigger === 'monetization_event';
}

function isInternal(trigger: FailureTrigger): boolean {
  return trigger === 'heartbeat_tick' || trigger === 'cron' || trigger === 'fact_sync' || trigger === 'system_event';
}

function baseCleanup(): FailureCleanup {
  return {
    prevent_ghost_await_contract: false,
    prevent_false_last_character_message_at: false,
    prevent_normal_s2_path: false,
    discard_staged_tool_result_context: false,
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
}): FailurePolicyDecision {
  const userFacing = isUserFacing(input.trigger);
  const internal = isInternal(input.trigger);
  const proactive = input.trigger === 'proactive_authorized';
  const cleanup = baseCleanup();

  switch (input.failure_node) {
    case 'PRECHECK_FAILED':
      return {
        strategy: userFacing ? 'FAIL_FAST' : 'SILENT_DROP',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'TIME_SYNC_FAILED':
      return {
        strategy: userFacing ? 'FAIL_FAST' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'S1_TRANSPORT_FAILED':
      cleanup.prevent_normal_s2_path = true;
      if (!input.recovery_exhausted) {
        return {
          strategy: 'RETRY_LITE',
          surface_structured_error: false,
          mark_degraded: false,
          continue_without_tool_result: false,
          cleanup,
        };
      }
      return {
        strategy: userFacing ? 'FAIL_FAST' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'S1_SCHEMA_INVALID':
      cleanup.prevent_normal_s2_path = true;
      if (input.repairable_schema) {
        return {
          strategy: 'RETRY_LITE',
          surface_structured_error: false,
          mark_degraded: false,
          continue_without_tool_result: false,
          cleanup,
        };
      }
      return {
        strategy: userFacing ? 'FAIL_FAST' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'PLANNER_FAILED':
      cleanup.prevent_ghost_await_contract = true;
      return {
        strategy: userFacing ? 'FAIL_FAST' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'TOOL_ORCHESTRATION_FAILED':
    case 'TOOL_EXECUTION_FAILED':
      cleanup.discard_staged_tool_result_context = true;
      if (input.blocking_tool_path) {
        return {
          strategy: userFacing ? 'FAIL_FAST' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
          surface_structured_error: userFacing,
          mark_degraded: false,
          continue_without_tool_result: false,
          cleanup,
        };
      }
      return {
        strategy: internal ? 'DROP_AND_AUDIT' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: false,
        mark_degraded: false,
        continue_without_tool_result: true,
        cleanup,
      };

    case 'S2_TRANSPORT_FAILED':
      cleanup.prevent_ghost_await_contract = true;
      cleanup.prevent_false_last_character_message_at = true;
      if (userFacing && input.safe_template_fallback_enabled) {
        return {
          strategy: 'FALLBACK_SAFE_TEMPLATE',
          surface_structured_error: false,
          mark_degraded: true,
          continue_without_tool_result: false,
          cleanup,
        };
      }
      return {
        strategy: userFacing ? 'ROLLBACK_AND_ERROR' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'S2_CONSTRAINT_VIOLATION':
      cleanup.prevent_ghost_await_contract = true;
      cleanup.prevent_false_last_character_message_at = true;
      if (input.safe_to_retry) {
        return {
          strategy: 'RETRY_LITE',
          surface_structured_error: false,
          mark_degraded: false,
          continue_without_tool_result: false,
          cleanup,
        };
      }
      return {
        strategy: userFacing ? 'ROLLBACK_AND_ERROR' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };

    case 'DELIVERY_COMMIT_FAILED':
      cleanup.prevent_ghost_await_contract = true;
      cleanup.prevent_false_last_character_message_at = true;
      return {
        strategy: userFacing ? 'ROLLBACK_AND_ERROR' : proactive ? 'SILENT_DROP' : 'DROP_AND_AUDIT',
        surface_structured_error: userFacing,
        mark_degraded: false,
        continue_without_tool_result: false,
        cleanup,
      };
  }
}
