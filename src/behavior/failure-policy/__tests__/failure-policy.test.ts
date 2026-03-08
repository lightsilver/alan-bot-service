import { describe, expect, it } from 'vitest';
import { resolveFailurePolicy } from '../index.js';

describe('failure policy router', () => {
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

  it('supports one safe retry for S2 constraint violations', () => {
    const retry = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      safe_to_retry: true,
    });
    const exhausted = resolveFailurePolicy({
      trigger: 'user_message',
      failure_node: 'S2_CONSTRAINT_VIOLATION',
      safe_to_retry: false,
    });

    expect(retry.strategy).toBe('RETRY_LITE');
    expect(exhausted.strategy).toBe('ROLLBACK_AND_ERROR');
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
});
