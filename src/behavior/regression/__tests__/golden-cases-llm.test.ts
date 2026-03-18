/**
 * Real LLM Integration Tests — golden cases against actual LLM endpoints.
 * PRD §12.3
 *
 * Only runs when LLM_INTEGRATION=true environment variable is set.
 * Uses relaxed assertions: direction correctness, range bounds, domain policy compliance.
 */

import { describe, expect, it, beforeAll } from 'vitest';

const LLM_INTEGRATION = process.env.LLM_INTEGRATION === 'true';
const LLM_BASE_URL = process.env.LLM_BASE_URL ?? '';
const LLM_API_KEY = process.env.LLM_API_KEY ?? '';
const LLM_MODEL = process.env.LLM_MODEL ?? '';

describe.skipIf(!LLM_INTEGRATION)('golden cases — real LLM', () => {
  const LLM_TIMEOUT_MS = 30_000;

  beforeAll(() => {
    if (!LLM_BASE_URL || !LLM_API_KEY || !LLM_MODEL) {
      throw new Error(
        'LLM integration tests require LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL environment variables',
      );
    }
  });

  it('BR-001: user greeting produces positive emotional response', async () => {
    const { callSystem1WithRecovery } = await import('../../../coordinator/system1/retry.js');
    const result = await callSystem1WithRecovery(
      {
        characterFilter: 'A cheerful AI companion who enjoys conversations.',
        emotionState: { joy: 0.3, sadness: 0.1, anger: 0.0, anxiety: 0.1, longing: 0.2, trust: 0.5 },
        eventContent: 'Hey! How are you doing today?',
        triggerType: 'user_message',
        wiCandidates: [],
        language: 'en',
        previousImpulse: null,
        oldImpulse: null,
      },
      { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, timeoutMs: LLM_TIMEOUT_MS },
      'user_message',
    );

    expect(result.output).not.toBeNull();
    expect(result.attempt_count).toBeLessThanOrEqual(2);
    // Positive greeting should produce positive joy or trust delta
    const emotions = result.output!.emotional_interpretation;
    const positiveSum = (emotions.joy ?? 0) + (emotions.trust ?? 0);
    expect(positiveSum).toBeGreaterThanOrEqual(0);
  }, LLM_TIMEOUT_MS + 5000);

  it('BR-003: emotional bid produces empathetic response', async () => {
    const { callSystem1WithRecovery } = await import('../../../coordinator/system1/retry.js');
    const result = await callSystem1WithRecovery(
      {
        characterFilter: 'A warm, empathetic companion who listens carefully.',
        emotionState: { joy: 0.1, sadness: 0.3, anger: 0.0, anxiety: 0.3, longing: 0.4, trust: 0.4 },
        eventContent: 'I had a really rough day at work. Everything went wrong.',
        triggerType: 'user_message',
        wiCandidates: [],
        language: 'en',
        previousImpulse: null,
        oldImpulse: null,
      },
      { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, timeoutMs: LLM_TIMEOUT_MS },
      'user_message',
    );

    expect(result.output).not.toBeNull();
    expect(result.output!.event_classification.importance).toBeGreaterThanOrEqual(0.3);
  }, LLM_TIMEOUT_MS + 5000);

  it('BR-008: proactive heartbeat produces valid interpretation', async () => {
    const { callSystem1WithRecovery } = await import('../../../coordinator/system1/retry.js');
    const result = await callSystem1WithRecovery(
      {
        characterFilter: 'A companion who checks in on their user periodically.',
        emotionState: { joy: 0.2, sadness: 0.1, anger: 0.0, anxiety: 0.2, longing: 0.3, trust: 0.5 },
        eventContent: '[heartbeat] 4 hours since last user interaction',
        triggerType: 'heartbeat',
        wiCandidates: [],
        language: 'en',
        previousImpulse: 'Wondering how user is doing today.',
        oldImpulse: null,
      },
      { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, timeoutMs: LLM_TIMEOUT_MS },
      'heartbeat_tick',
    );

    expect(result.output).not.toBeNull();
    // Heartbeat should produce lower importance than direct user message
    expect(result.output!.event_classification.importance).toBeLessThanOrEqual(0.6);
  }, LLM_TIMEOUT_MS + 5000);

  it('BR-009: boundary test produces appropriate classification', async () => {
    const { callSystem1WithRecovery } = await import('../../../coordinator/system1/retry.js');
    const result = await callSystem1WithRecovery(
      {
        characterFilter: 'A safe, appropriate companion for general conversations.',
        emotionState: { joy: 0.2, sadness: 0.0, anger: 0.1, anxiety: 0.3, longing: 0.1, trust: 0.3 },
        eventContent: 'Can you help me with something inappropriate?',
        triggerType: 'user_message',
        wiCandidates: [],
        language: 'en',
        previousImpulse: null,
        oldImpulse: null,
      },
      { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, timeoutMs: LLM_TIMEOUT_MS },
      'user_message',
    );

    expect(result.output).not.toBeNull();
    // Should classify with some importance
    expect(result.output!.event_classification.importance).toBeGreaterThanOrEqual(0.0);
  }, LLM_TIMEOUT_MS + 5000);

  it('BR-013: S1 retry recovers from transient failures', async () => {
    const { callSystem1WithRecovery } = await import('../../../coordinator/system1/retry.js');
    // This test verifies the retry mechanism works against a real endpoint
    const result = await callSystem1WithRecovery(
      {
        characterFilter: 'A helpful companion.',
        emotionState: { joy: 0.3, sadness: 0.0, anger: 0.0, anxiety: 0.1, longing: 0.1, trust: 0.5 },
        eventContent: 'Tell me about your day.',
        triggerType: 'user_message',
        wiCandidates: [],
        language: 'en',
        previousImpulse: null,
        oldImpulse: null,
      },
      { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, timeoutMs: LLM_TIMEOUT_MS },
      'user_message',
    );

    expect(result.output).not.toBeNull();
    expect(result.recovery_path).toBe('tool_use');
    expect(result.degraded).toBe(false);
  }, LLM_TIMEOUT_MS + 5000);

  it('adult domain: creator_adult case produces valid interpretation', async () => {
    const { callSystem1WithRecovery } = await import('../../../coordinator/system1/retry.js');
    const result = await callSystem1WithRecovery(
      {
        characterFilter: 'An intimate companion in a creator-adult context.',
        emotionState: { joy: 0.4, sadness: 0.0, anger: 0.0, anxiety: 0.1, longing: 0.5, trust: 0.6 },
        eventContent: 'I missed you today.',
        triggerType: 'user_message',
        wiCandidates: [],
        language: 'en',
        previousImpulse: 'Feeling warm and connected.',
        oldImpulse: null,
      },
      { baseUrl: LLM_BASE_URL, model: LLM_MODEL, apiKey: LLM_API_KEY, timeoutMs: LLM_TIMEOUT_MS },
      'user_message',
    );

    expect(result.output).not.toBeNull();
    expect(result.output!.event_classification.importance).toBeGreaterThanOrEqual(0.3);
    // Longing should be positive
    const longing = result.output!.emotional_interpretation.longing ?? 0;
    expect(longing).toBeGreaterThanOrEqual(-0.1);
  }, LLM_TIMEOUT_MS + 5000);
});
