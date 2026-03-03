import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CompanionJudge } from '../companion-judge.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

function makeResponse(scores: {
  perceived_understanding: number;
  reengagement_intent: number;
  relational_continuity: number;
  character_distinctiveness: number;
  non_intrusive_proactivity: number;
  notes: string;
}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      content: [
        {
          type: 'tool_use',
          name: 'evaluate_companion_reply',
          input: scores,
        },
      ],
    }),
  };
}

describe('CompanionJudge', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('returns companion scores from LLM tool output', async () => {
    mockFetch.mockResolvedValue(
      makeResponse({
        perceived_understanding: 5,
        reengagement_intent: 4,
        relational_continuity: 4,
        character_distinctiveness: 3,
        non_intrusive_proactivity: 5,
        notes: 'Strong companionship',
      }),
    );

    const judge = new CompanionJudge({
      llmBaseUrl: 'http://localhost:8080',
      llmModel: 'test-model',
      consensusCount: 1,
    });
    const verdict = await judge.evaluate(
      {
        characterName: 'A',
        characterDescription: 'B',
        conversationHistory: [],
        replyToEvaluate: 'test',
        expectedLanguage: 'en',
      },
      0,
    );

    expect(verdict.scores.perceived_understanding).toBe(5);
    expect(verdict.scores.non_intrusive_proactivity).toBe(5);
    expect(verdict.overall).toBeGreaterThanOrEqual(1);
    expect(verdict.overall).toBeLessThanOrEqual(5);
  });

  it('uses median aggregation across consensus calls', async () => {
    const samples = [
      { perceived_understanding: 2, reengagement_intent: 3, relational_continuity: 3, character_distinctiveness: 4, non_intrusive_proactivity: 5, notes: 'a' },
      { perceived_understanding: 4, reengagement_intent: 4, relational_continuity: 4, character_distinctiveness: 4, non_intrusive_proactivity: 4, notes: 'b' },
      { perceived_understanding: 5, reengagement_intent: 5, relational_continuity: 2, character_distinctiveness: 2, non_intrusive_proactivity: 3, notes: 'c' },
    ];
    let idx = 0;
    mockFetch.mockImplementation(async () => makeResponse(samples[idx++]));

    const judge = new CompanionJudge({
      llmBaseUrl: 'http://localhost:8080',
      consensusCount: 3,
    });
    const verdict = await judge.evaluate(
      {
        characterName: 'A',
        characterDescription: '',
        conversationHistory: [],
        replyToEvaluate: 'test',
        expectedLanguage: 'en',
      },
      1,
    );

    expect(verdict.scores.perceived_understanding).toBe(4);
    expect(verdict.scores.reengagement_intent).toBe(4);
    expect(verdict.notes).toContain('a');
    expect(verdict.notes).toContain('b');
    expect(verdict.notes).toContain('c');
  });

  it('falls back to default scores when call fails', async () => {
    mockFetch.mockRejectedValue(new Error('network'));
    const judge = new CompanionJudge({
      llmBaseUrl: 'http://localhost:8080',
      consensusCount: 1,
    });

    const verdict = await judge.evaluate(
      {
        characterName: 'A',
        characterDescription: '',
        conversationHistory: [],
        replyToEvaluate: 'test',
        expectedLanguage: 'en',
      },
      2,
    );

    expect(verdict.scores.perceived_understanding).toBe(3);
    expect(verdict.scores.reengagement_intent).toBe(3);
    expect(verdict.overall).toBe(3);
  });
});
