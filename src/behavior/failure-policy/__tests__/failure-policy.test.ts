import { describe, expect, it } from 'vitest';
import { resolveFailurePolicy } from '../index.js';

describe('failure policy router', () => {
  it('uses DROP_AND_AUDIT with an audit reason for proactive planner and send-side failures', () => {
    const planner = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'PLANNER_FAILED',
    });
    const s2Transport = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'S2_TRANSPORT_FAILED',
      safe_template_fallback_enabled: true,
    });
    const s2Constraint = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      safe_template_fallback_enabled: true,
      safe_to_retry: false,
    });
    const delivery = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'DELIVERY_COMMIT_FAILED',
    });

    for (const result of [planner, s2Transport, s2Constraint, delivery]) {
      expect(result.strategy).toBe('DROP_AND_AUDIT');
      expect(result.surface_structured_error).toBe(false);
      expect(result.audit_reason).toBeTruthy();
      expect(result.allow_safe_template_fallback).toBe(false);
    }
  });

  it('returns RETRY_LITE before surfacing a user-facing S1 transport failure', () => {
    const retry = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: false,
    });
    const exhausted = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: true,
    });

    expect(retry.strategy).toBe('RETRY_LITE');
    expect(exhausted.strategy).toBe('FAIL_FAST');
    expect(exhausted.surface_structured_error).toBe(true);
    expect(exhausted.cleanup.prevent_normal_s2_path).toBe(true);
  });

  it('allows graceful degraded continuation when S1 produced usable fallback output', () => {
    const result = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: true,
      degraded_output_available: true,
    });

    expect(result.allow_graceful_degraded_continue).toBe(true);
    expect(result.mark_degraded).toBe(true);
    expect(result.surface_structured_error).toBe(false);
    expect(result.cleanup.prevent_normal_s2_path).toBe(false);
  });

  it('drops proactively authorized sends silently when S1 recovery is exhausted', () => {
    const result = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: true,
    });

    expect(result.strategy).toBe('SILENT_DROP');
    expect(result.surface_structured_error).toBe(false);
  });

  it('supports repairable schema retry branches', () => {
    const retry = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S1_SCHEMA_INVALID',
      repairable_schema: true,
    });

    expect(retry.strategy).toBe('RETRY_LITE');
    expect(retry.cleanup.prevent_normal_s2_path).toBe(true);
  });

  it('disables safe-template fallback by default for user-facing S2 transport failures', () => {
    const result = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S2_TRANSPORT_FAILED',
      safe_template_fallback_enabled: false,
    });

    expect(result.strategy).toBe('ROLLBACK_AND_ERROR');
    expect(result.cleanup.prevent_ghost_await_contract).toBe(true);
    expect(result.cleanup.prevent_false_last_character_message_at).toBe(true);
  });

  it('allows explicit safe-template fallback only for approved user-facing triggers', () => {
    const result = resolveFailurePolicy({
      trigger: 'direct_message',
      failure_node: 'S2_TRANSPORT_FAILED',
      safe_template_fallback_enabled: true,
    });

    expect(result.strategy).toBe('FALLBACK_SAFE_TEMPLATE');
    expect(result.mark_degraded).toBe(true);
  });

  it('supports one safe retry for S2 constraint violations before fallback or rollback', () => {
    const retry = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      safe_to_retry: true,
    });
    const exhausted = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      safe_to_retry: false,
      safe_template_fallback_enabled: false,
    });
    const fallback = resolveFailurePolicy({
      trigger: 'direct_message',
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      safe_to_retry: false,
      safe_template_fallback_enabled: true,
    });

    expect(retry.strategy).toBe('RETRY_LITE');
    expect(exhausted.strategy).toBe('ROLLBACK_AND_ERROR');
    expect(fallback.strategy).toBe('FALLBACK_SAFE_TEMPLATE');
    expect(fallback.mark_degraded).toBe(true);
  });

  it('handles blocking vs non-blocking tool failures without inventing new strategy names', () => {
    const blocking = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'TOOL_EXECUTION_FAILED',
      blocking_tool_path: true,
    });
    const nonBlocking = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'TOOL_EXECUTION_FAILED',
      blocking_tool_path: false,
    });

    expect(blocking.strategy).toBe('FAIL_FAST');
    expect(nonBlocking.strategy).toBe('DROP_AND_AUDIT');
    expect(nonBlocking.continue_without_tool_result).toBe(true);
    expect(nonBlocking.cleanup.discard_staged_tool_result_context).toBe(true);
  });

  it('routes planner failure by trigger class', () => {
    const userFacing = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'PLANNER_FAILED',
    });
    const direct = resolveFailurePolicy({
      trigger: 'direct_message',
      failure_node: 'PLANNER_FAILED',
    });
    const proactive = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'PLANNER_FAILED',
    });
    const internal = resolveFailurePolicy({
      trigger: 'heartbeat_tick',
      failure_node: 'PLANNER_FAILED',
    });

    expect(userFacing.strategy).toBe('FAIL_FAST');
    expect(userFacing.surface_structured_error).toBe(true);
    expect(direct.strategy).toBe('FAIL_FAST');
    expect(proactive.strategy).toBe('DROP_AND_AUDIT');
    expect(proactive.audit_reason).toContain('PLANNER_FAILED');
    expect(internal.strategy).toBe('DROP_AND_AUDIT');
    expect(internal.audit_reason).toContain('PLANNER_FAILED');
  });

  it('exposes whether safe-template fallback is allowed for reactive vs proactive S2 failures', () => {
    const reactive = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S2_TRANSPORT_FAILED',
      safe_template_fallback_enabled: true,
    });
    const proactive = resolveFailurePolicy({
      trigger: 'proactive_authorized',
      failure_node: 'S2_TRANSPORT_FAILED',
      safe_template_fallback_enabled: true,
    });

    expect(reactive.allow_safe_template_fallback).toBe(true);
    expect(proactive.allow_safe_template_fallback).toBe(false);
  });

  it('routes internal scheduler and state-only triggers to the expected non-user-facing strategies', () => {
    const heartbeat = resolveFailurePolicy({
      trigger: 'heartbeat_tick',
      failure_node: 'PRECHECK_FAILED',
    });
    const cron = resolveFailurePolicy({
      trigger: 'cron',
      failure_node: 'PRECHECK_FAILED',
    });
    const factSync = resolveFailurePolicy({
      trigger: 'fact_sync',
      failure_node: 'TIME_SYNC_FAILED',
    });

    expect(heartbeat.strategy).toBe('SILENT_DROP');
    expect(cron.strategy).toBe('SILENT_DROP');
    expect(factSync.strategy).toBe('DROP_AND_AUDIT');
    expect(factSync.audit_reason).toContain('fact_sync:TIME_SYNC_FAILED');
  });

  it('routes system_event s1 failures through state-only audit semantics', () => {
    const result = resolveFailurePolicy({
      trigger: 'system_event',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: true,
    });

    expect(result.strategy).toBe('DROP_AND_AUDIT');
    expect(result.audit_reason).toContain('system_event:S1_TRANSPORT_FAILED');
    expect(result.cleanup.prevent_normal_s2_path).toBe(true);
  });

  it('gives social_notification one lightweight retry before dropping', () => {
    const retry = resolveFailurePolicy({
      trigger: 'social_notification',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: false,
    });
    const exhausted = resolveFailurePolicy({
      trigger: 'social_notification',
      failure_node: 'S1_TRANSPORT_FAILED',
      recovery_exhausted: true,
    });

    expect(retry.strategy).toBe('RETRY_LITE');
    expect(exhausted.strategy).toBe('DROP_AND_AUDIT');
    expect(exhausted.audit_reason).toContain('social_notification:S1_TRANSPORT_FAILED');
  });

  it('drops promoted social_notification delivery failures without surfacing user-facing errors', () => {
    const result = resolveFailurePolicy({
      trigger: 'social_notification',
      failure_node: 'DELIVERY_COMMIT_FAILED',
    });

    expect(result.strategy).toBe('DROP_AND_AUDIT');
    expect(result.surface_structured_error).toBe(false);
    expect(result.audit_reason).toContain('social_notification:DELIVERY_COMMIT_FAILED');
  });

  it('drops monetization_event transport failures with audit instead of safe-template fallback', () => {
    const result = resolveFailurePolicy({
      trigger: 'monetization_event',
      failure_node: 'S2_TRANSPORT_FAILED',
      safe_template_fallback_enabled: true,
    });

    expect(result.strategy).toBe('DROP_AND_AUDIT');
    expect(result.surface_structured_error).toBe(false);
    expect(result.audit_reason).toContain('monetization_event:S2_TRANSPORT_FAILED');
    expect(result.allow_safe_template_fallback).toBe(false);
  });

  it('drops monetization_event delivery failures without surfacing user-facing errors', () => {
    const result = resolveFailurePolicy({
      trigger: 'monetization_event',
      failure_node: 'DELIVERY_COMMIT_FAILED',
    });

    expect(result.strategy).toBe('DROP_AND_AUDIT');
    expect(result.surface_structured_error).toBe(false);
    expect(result.audit_reason).toContain('monetization_event:DELIVERY_COMMIT_FAILED');
  });

  it('treats tool broker unavailability as orchestration failure readiness', () => {
    const blocking = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'TOOL_BROKER_UNAVAILABLE',
      blocking_tool_path: true,
    });
    const nonBlocking = resolveFailurePolicy({
      trigger: 'system_event',
      failure_node: 'TOOL_BROKER_UNAVAILABLE',
      blocking_tool_path: false,
    });

    expect(blocking.strategy).toBe('FAIL_FAST');
    expect(nonBlocking.strategy).toBe('DROP_AND_AUDIT');
    expect(nonBlocking.cleanup.discard_staged_tool_result_context).toBe(true);
  });

  it('treats malformed tool-result payloads as execution-path failures', () => {
    const result = resolveFailurePolicy({
      trigger: 'social_notification',
      failure_node: 'TOOL_RESULT_SCHEMA_INVALID',
      blocking_tool_path: false,
    });

    expect(result.strategy).toBe('DROP_AND_AUDIT');
    expect(result.continue_without_tool_result).toBe(true);
    expect(result.cleanup.discard_staged_tool_result_context).toBe(true);
  });
});
