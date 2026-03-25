import { resolveFailurePolicy } from '../../behavior/failure-policy/index.js';
import type { FailureTrigger } from '../../behavior/failure-policy/index.js';
import type { System1Output } from '../../types/index.js';
import {
  callSystem1,
  getSystem1OutputRecoveryPath,
  type System1Config,
} from './client.js';
import type { System1CallParams } from './types.js';

export interface System1RecoveryResult {
  output: System1Output | null;
  attempt_count: number;
  degraded: boolean;
  recovery_path: 'tool_use' | 'json_fallback' | 'failure_policy' | 'none';
}

function getErrorName(err: unknown): string {
  return err instanceof Error ? err.name : '';
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  return '';
}

export function shouldRetrySystem1(err: unknown): boolean {
  const name = getErrorName(err);
  const message = getErrorMessage(err);

  if (name === 'AbortError') return false;
  if (/\b(aborted|aborterror|timeout|timed out)\b/i.test(message)) return false;

  const httpStatus = message.match(/\bHTTP\s+(\d{3})\b/i)?.[1];
  if (httpStatus) {
    const statusCode = Number(httpStatus);
    if (statusCode >= 400 && statusCode < 500 && statusCode !== 429) {
      return false;
    }
  }

  return true;
}

function resolveTransportFailure(
  trigger: FailureTrigger,
  attemptCount: number,
): System1RecoveryResult {
  const decision = resolveFailurePolicy({
    failure_node: 'S1_TRANSPORT_FAILED',
    trigger,
    recovery_exhausted: true,
  });
  return {
    output: null,
    attempt_count: attemptCount,
    degraded: decision.mark_degraded,
    recovery_path: 'failure_policy',
  };
}

function resolveSchemaFailure(
  trigger: FailureTrigger,
  attemptCount: number,
): System1RecoveryResult {
  const decision = resolveFailurePolicy({
    failure_node: 'S1_SCHEMA_INVALID',
    trigger,
    recovery_exhausted: true,
  });
  return {
    output: null,
    attempt_count: attemptCount,
    degraded: decision.mark_degraded,
    recovery_path: 'failure_policy',
  };
}

export async function callSystem1WithRecovery(
  params: System1CallParams,
  config: System1Config,
  trigger: FailureTrigger,
): Promise<System1RecoveryResult> {
  let attemptCount = 0;

  // First attempt: force tool_use (type: 'any') for faster TTFT.
  // The model skips deliberation about whether to use the tool and goes straight
  // to structured output, saving ~500-2000ms on the first call.
  try {
    attemptCount++;
    const output = await callSystem1(params, config, {
      toolChoice: { type: 'any' },
    });
    if (output) {
      return {
        output,
        attempt_count: attemptCount,
        degraded: false,
        recovery_path: getSystem1OutputRecoveryPath(output),
      };
    }
    return resolveSchemaFailure(trigger, attemptCount);
  } catch (err) {
    if (!shouldRetrySystem1(err)) {
      return resolveTransportFailure(trigger, attemptCount);
    }
  }

  // Retry with auto (fallback if forced tool_use fails)
  try {
    attemptCount++;
    const output = await callSystem1(params, config, {
      toolChoice: { type: 'auto' },
    });
    if (output) {
      return {
        output,
        attempt_count: attemptCount,
        degraded: false,
        recovery_path: getSystem1OutputRecoveryPath(output),
      };
    }
    return resolveSchemaFailure(trigger, attemptCount);
  } catch {
    return resolveTransportFailure(trigger, attemptCount);
  }
}
