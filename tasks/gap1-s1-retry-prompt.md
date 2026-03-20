# Task: S1 Transport Recovery Chain

## Context
The Alan Behavior Engine has a System 1 (S1) LLM client at `src/coordinator/system1/client.ts` that currently has a single try/catch returning null on any error. System 2 already has a proper 2-attempt retry pattern in `src/coordinator/system2/client.ts`. The failure policy at `src/behavior/failure-policy/index.ts` defines `S1_TRANSPORT_FAILED` with `RETRY_LITE` strategy but nothing executes it.

## Working Directory
`/media/jehuty/4A20C54820C53BA7/openclawVPS/alan`

## Objective
Add retry/recovery logic for S1 LLM calls, mirroring S2's existing pattern.

## Implementation Steps

### 1. Create `src/coordinator/system1/retry.ts`

Recovery chain wrapper with this interface:

```typescript
import type { System1Output } from '../../types/index.js';
import type { System1CallParams, System1PromptParams } from './types.js';
import type { System1Config } from './client.js';
import type { FailureTrigger } from '../../behavior/failure-policy/index.js';

export interface System1RecoveryResult {
  output: System1Output | null;
  attempt_count: number;
  degraded: boolean;
  recovery_path: 'tool_use' | 'json_fallback' | 'failure_policy' | 'none';
}

export async function callSystem1WithRecovery(
  params: System1CallParams,
  config: System1Config,
  trigger: FailureTrigger,
): Promise<System1RecoveryResult>;
```

Logic:
- **Attempt 1**: Call existing `callSystem1()` with tool_use format (current path)
- If attempt 1 returns null due to transport error (not schema/parse failure):
  - **Attempt 2**: Same model, but switch tool_choice to `{ type: 'any' }` (force tool use)
  - If still null: consult `resolveFailurePolicy({ failure_node: 'S1_TRANSPORT_FAILED', trigger, recovery_exhausted: true })`
- If both attempts succeed with null output (parse failure, not transport):
  - Consult `resolveFailurePolicy({ failure_node: 'S1_SCHEMA_INVALID', trigger, recovery_exhausted: true })`
- Return `System1RecoveryResult`

Mirror the `shouldRetrySystem2()` pattern from S2:
```typescript
function shouldRetrySystem1(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : '';
  if (name === 'AbortError') return false;
  if (/\b(aborted|aborterror|timeout|timed out)\b/i.test(message)) return false;
  const httpStatus = message.match(/\bHTTP\s+(\d{3})\b/i)?.[1];
  if (httpStatus) {
    const statusCode = Number(httpStatus);
    if (statusCode >= 400 && statusCode < 500 && statusCode !== 429) return false;
  }
  return true;
}
```

### 2. Modify `src/coordinator/system1/client.ts`

- Export `shouldRetrySystem1()` (or keep in retry.ts and import)
- The existing `callSystem1()` should distinguish between transport errors (thrown exceptions) and parse failures (returns null after successful API call). Currently the try/catch swallows everything. Modify it to:
  - On transport error: throw (let retry.ts catch it)
  - On successful API call but unparseable response: return null (not a transport failure)

This means removing the outer try/catch from `callSystem1()` — the retry wrapper handles transport errors.

### 3. Create tests: `src/coordinator/system1/__tests__/retry.test.ts`

Using vitest. Mirror the test patterns from `src/coordinator/system2/__tests__/system2.test.ts`.

Test cases:
1. **First attempt succeeds**: verify attempt_count=1, degraded=false, recovery_path='tool_use'
2. **First attempt transport fail, second succeeds**: verify attempt_count=2, degraded=false
3. **Both attempts transport fail**: verify failure policy is consulted, recovery_path='failure_policy'
4. **First attempt returns null (parse failure)**: should NOT retry (it's not a transport error), consult S1_SCHEMA_INVALID policy
5. **Non-retryable error (AbortError)**: should not retry, fail immediately
6. **Non-retryable error (4xx except 429)**: should not retry

Mock `callSystem1` for the tests — you can use vi.mock or dependency injection.

## Acceptance Criteria
- `npm run build` passes (clean TypeScript compile)
- `npm test` passes (all existing + new tests)
- S1 retry mirrors S2's retry pattern structurally
- Failure policy is consulted on exhausted recovery
- No changes to failure-policy/index.ts (it already has the right policies)

## Important Patterns
- This project uses ESM (import/export, .js extensions in imports)
- Tests use vitest (import { describe, it, expect, vi } from 'vitest')
- Follow existing code style (2-space indent, single quotes, no semicolons at end optional but match existing)
