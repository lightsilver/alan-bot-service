import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { System1Output } from '../../../types/index.js';
import type { FailurePolicyDecision } from '../../../behavior/failure-policy/index.js';
import type { System1Config } from '../client.js';
import type { System1CallParams } from '../types.js';
import { callSystem1 } from '../client.js';
import { callSystem1WithRecovery } from '../retry.js';
import { resolveFailurePolicy } from '../../../behavior/failure-policy/index.js';

vi.mock('../client.js', async () => {
  const actual = await vi.importActual<typeof import('../client.js')>(
    '../client.js',
  );
  return {
    ...actual,
    callSystem1: vi.fn(),
  };
});

vi.mock('../../../behavior/failure-policy/index.js', async () => {
  const actual =
    await vi.importActual<
      typeof import('../../../behavior/failure-policy/index.js')
    >('../../../behavior/failure-policy/index.js');
  return {
    ...actual,
    resolveFailurePolicy: vi.fn(),
  };
});

function makeParams(
  overrides?: Partial<System1CallParams>,
): System1CallParams {
  return {
    characterFilter: 'A cheerful AI assistant.',
    emotionState: {
      joy: 0.5,
      sadness: 0.2,
      anger: 0.1,
      anxiety: 0.2,
      longing: 0.3,
      trust: 0.5,
    },
    eventContent: 'Hello!',
    triggerType: 'user_message',
    wiDirectory: [],
    language: 'en',
    previousImpulse: null,
    oldImpulse: null,
    ...overrides,
  };
}

function makeConfig(): System1Config {
  return {
    baseUrl: 'http://mock-s1.local',
    model: 'test-model',
  };
}

function makeOutput(): System1Output {
  return {
    event_classification: { type: 'user_message', importance: 0.6 },
    emotional_interpretation: { joy: 0.2, trust: 0.1 },
    cognitive_projection: 'The user greeted me warmly.',
    wi_expansion: [],
    impulse_narrative: 'Feeling happy about the greeting.',
    memory_consolidation: { should_save: false, summary: '' },
  };
}

function makeFailureDecision(
  overrides?: Partial<FailurePolicyDecision>,
): FailurePolicyDecision {
  return {
    strategy: 'FAIL_FAST',
    surface_structured_error: false,
    mark_degraded: false,
    continue_without_tool_result: false,
    audit_reason: null,
    allow_safe_template_fallback: false,
    allow_graceful_degraded_continue: false,
    cleanup: {
      prevent_ghost_await_contract: false,
      prevent_false_last_character_message_at: false,
      prevent_normal_s2_path: true,
      discard_staged_tool_result_context: false,
    },
    ...overrides,
  };
}

const callSystem1Mock = vi.mocked(callSystem1);
const resolveFailurePolicyMock = vi.mocked(resolveFailurePolicy);

describe('callSystem1WithRecovery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveFailurePolicyMock.mockReturnValue(makeFailureDecision());
  });

  it('returns on the first successful attempt', async () => {
    const output = makeOutput();
    callSystem1Mock.mockResolvedValue(output);

    const result = await callSystem1WithRecovery(
      makeParams(),
      makeConfig(),
      'user_message',
    );

    expect(result).toEqual({
      output,
      attempt_count: 1,
      degraded: false,
      recovery_path: 'tool_use',
    });
    expect(callSystem1Mock).toHaveBeenCalledTimes(1);
    expect(resolveFailurePolicyMock).not.toHaveBeenCalled();
  });

  it('retries once after a transport failure and then succeeds', async () => {
    const output = makeOutput();
    callSystem1Mock
      .mockRejectedValueOnce(new Error('HTTP 500 Internal Server Error'))
      .mockResolvedValueOnce(output);

    const result = await callSystem1WithRecovery(
      makeParams(),
      makeConfig(),
      'user_message',
    );

    expect(result).toEqual({
      output,
      attempt_count: 2,
      degraded: false,
      recovery_path: 'tool_use',
    });
    expect(callSystem1Mock).toHaveBeenCalledTimes(2);
    expect(callSystem1Mock.mock.calls[1]?.[2]).toEqual({
      toolChoice: { type: 'auto' },
    });
    expect(resolveFailurePolicyMock).not.toHaveBeenCalled();
  });

  it('consults failure policy after both transport attempts fail', async () => {
    const decision = makeFailureDecision({ mark_degraded: true });
    resolveFailurePolicyMock.mockReturnValue(decision);
    callSystem1Mock
      .mockRejectedValueOnce(new Error('HTTP 500 Internal Server Error'))
      .mockRejectedValueOnce(new Error('fetch failed'));

    const result = await callSystem1WithRecovery(
      makeParams(),
      makeConfig(),
      'user_message',
    );

    expect(result).toEqual({
      output: null,
      attempt_count: 2,
      degraded: true,
      recovery_path: 'failure_policy',
    });
    expect(resolveFailurePolicyMock).toHaveBeenCalledWith({
      failure_node: 'S1_TRANSPORT_FAILED',
      trigger: 'user_message',
      recovery_exhausted: true,
    });
  });

  it('retries with auto when forced tool-use returns null', async () => {
    const output = makeOutput();
    callSystem1Mock.mockResolvedValueOnce(null).mockResolvedValueOnce(output);

    const result = await callSystem1WithRecovery(
      makeParams(),
      makeConfig(),
      'user_message',
    );

    expect(result).toEqual({
      output,
      attempt_count: 2,
      degraded: false,
      recovery_path: 'tool_use',
    });
    expect(callSystem1Mock).toHaveBeenCalledTimes(2);
    expect(callSystem1Mock.mock.calls[0]?.[2]).toEqual({
      toolChoice: { type: 'any' },
    });
    expect(callSystem1Mock.mock.calls[1]?.[2]).toEqual({
      toolChoice: { type: 'auto' },
    });
    expect(resolveFailurePolicyMock).not.toHaveBeenCalled();
  });

  it('consults schema policy when both tool-use and auto return null', async () => {
    resolveFailurePolicyMock.mockReturnValue(
      makeFailureDecision({ mark_degraded: true }),
    );
    callSystem1Mock.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    const result = await callSystem1WithRecovery(
      makeParams(),
      makeConfig(),
      'user_message',
    );

    expect(result).toEqual({
      output: null,
      attempt_count: 2,
      degraded: true,
      recovery_path: 'failure_policy',
    });
    expect(callSystem1Mock).toHaveBeenCalledTimes(2);
    expect(resolveFailurePolicyMock).toHaveBeenCalledWith({
      failure_node: 'S1_SCHEMA_INVALID',
      trigger: 'user_message',
      recovery_exhausted: true,
    });
  });

  it('does not retry abort errors', async () => {
    const abortError = new Error('This operation was aborted');
    abortError.name = 'AbortError';
    callSystem1Mock.mockRejectedValueOnce(abortError);

    await callSystem1WithRecovery(makeParams(), makeConfig(), 'user_message');

    expect(callSystem1Mock).toHaveBeenCalledTimes(1);
    expect(resolveFailurePolicyMock).toHaveBeenCalledWith({
      failure_node: 'S1_TRANSPORT_FAILED',
      trigger: 'user_message',
      recovery_exhausted: true,
    });
  });

  it('does not retry non-429 4xx failures', async () => {
    callSystem1Mock.mockRejectedValueOnce(new Error('HTTP 400 Bad Request'));

    await callSystem1WithRecovery(makeParams(), makeConfig(), 'user_message');

    expect(callSystem1Mock).toHaveBeenCalledTimes(1);
    expect(resolveFailurePolicyMock).toHaveBeenCalledWith({
      failure_node: 'S1_TRANSPORT_FAILED',
      trigger: 'user_message',
      recovery_exhausted: true,
    });
  });
});
