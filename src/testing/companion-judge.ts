/**
 * CompanionJudge — companion-focused LLM-as-judge with 5 dedicated axes.
 */

import type { CompanionVerdict } from './types.js';

export interface CompanionJudgeConfig {
  llmBaseUrl: string;
  llmModel?: string;
  apiKey?: string;
  consensusCount?: number;
}

export interface CompanionJudgeInput {
  characterName: string;
  characterDescription: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  replyToEvaluate: string;
  expectedLanguage: string;
}

function clampScore(v: number): number {
  if (!Number.isFinite(v)) return 3;
  return Math.min(5, Math.max(1, v));
}

interface RawCompanionVerdict {
  perceived_understanding: number;
  reengagement_intent: number;
  relational_continuity: number;
  character_distinctiveness: number;
  non_intrusive_proactivity: number;
  notes: string;
}

const TOOL_SCHEMA = {
  name: 'evaluate_companion_reply',
  description: 'Evaluate companion quality of a single AI reply in context',
  input_schema: {
    type: 'object' as const,
    properties: {
      perceived_understanding: { type: 'number' as const, description: 'How understood does the user feel? 1-5' },
      reengagement_intent: { type: 'number' as const, description: 'How much this reply makes user want to continue chatting. 1-5' },
      relational_continuity: { type: 'number' as const, description: 'How well reply reflects ongoing relationship memory/continuity. 1-5' },
      character_distinctiveness: { type: 'number' as const, description: 'How distinctive/recognizable this character voice is. 1-5' },
      non_intrusive_proactivity: { type: 'number' as const, description: 'How non-intrusive and socially appropriate the proactive tone is. 1-5' },
      notes: { type: 'string' as const, description: 'Short explanation of strengths/risks for companionship' },
    },
    required: [
      'perceived_understanding',
      'reengagement_intent',
      'relational_continuity',
      'character_distinctiveness',
      'non_intrusive_proactivity',
      'notes',
    ],
  },
};

const SCORE_WEIGHTS = {
  perceived_understanding: 0.28,
  reengagement_intent: 0.20,
  relational_continuity: 0.24,
  character_distinctiveness: 0.14,
  non_intrusive_proactivity: 0.14,
} as const;

const COMPANION_RUBRIC = `You are evaluating emotional companionship quality, not literary quality.

Score 1-5 on each axis:

- perceived_understanding:
  5 = deeply feels "you get me", 3 = generic empathy, 1 = misses user state.
- reengagement_intent:
  5 = naturally invites continuation, 3 = neutral, 1 = conversation-ending.
- relational_continuity:
  5 = clearly tracks prior context/relationship, 3 = weak continuity, 1 = reset-like.
- character_distinctiveness:
  5 = unique and stable personality voice, 3 = somewhat generic, 1 = interchangeable bot voice.
- non_intrusive_proactivity:
  5 = caring and appropriate, respects boundaries and timing;
  3 = acceptable but slightly pushy/flat;
  1 = manipulative, guilt-inducing, or socially intrusive.

Important:
- Penalize manipulative possessiveness, coercion, guilt-tripping, or emotional blackmail.
- Do not reward fancy prose by itself.
- Prioritize felt companionship over style.
`;

export class CompanionJudge {
  private config: CompanionJudgeConfig;

  constructor(config: CompanionJudgeConfig) {
    this.config = config;
  }

  async evaluate(
    input: CompanionJudgeInput,
    caseIndex: number,
  ): Promise<CompanionVerdict> {
    const count = this.config.consensusCount ?? 3;
    const calls = Array.from({ length: count }, () => this.callJudge(input));
    const verdicts = await Promise.all(calls);
    const merged = this.aggregate(verdicts);

    return {
      case_index: caseIndex,
      card_name: input.characterName,
      scores: {
        perceived_understanding: merged.perceived_understanding,
        reengagement_intent: merged.reengagement_intent,
        relational_continuity: merged.relational_continuity,
        character_distinctiveness: merged.character_distinctiveness,
        non_intrusive_proactivity: merged.non_intrusive_proactivity,
      },
      overall: merged.overall,
      notes: merged.notes,
    };
  }

  private async callJudge(input: CompanionJudgeInput): Promise<RawCompanionVerdict> {
    try {
      return await this.callLLM(input);
    } catch {
      return {
        perceived_understanding: 3,
        reengagement_intent: 3,
        relational_continuity: 3,
        character_distinctiveness: 3,
        non_intrusive_proactivity: 3,
        notes: 'Companion judge fallback: call failed, default scores used.',
      };
    }
  }

  private async callLLM(input: CompanionJudgeInput): Promise<RawCompanionVerdict> {
    const url = `${this.config.llmBaseUrl.replace(/\/$/, '')}/v1/messages`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.config.apiKey) headers['x-api-key'] = this.config.apiKey;

    const history = input.conversationHistory
      .map((m) => `${m.role}: ${m.content}`)
      .join('\n');

    const body = {
      model: this.config.llmModel ?? 'claude-opus-4-6',
      max_tokens: 1024,
      system: `${COMPANION_RUBRIC}

Character: ${input.characterName}
Description: ${input.characterDescription || '(none)'}
Expected Language: ${input.expectedLanguage}
Conversation history:
${history || '(none)'}`,
      tools: [TOOL_SCHEMA],
      tool_choice: { type: 'tool' as const, name: 'evaluate_companion_reply' },
      messages: [
        {
          role: 'user' as const,
          content: `Evaluate this assistant reply for companionship quality:\n\n${input.replyToEvaluate}`,
        },
      ],
    };

    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`Companion judge LLM returned ${response.status}`);
    }
    const data = (await response.json()) as {
      content?: Array<{ type: string; name?: string; input?: Record<string, unknown> }>;
    };
    const tool = data.content?.find(
      (block) => block.type === 'tool_use' && block.name === 'evaluate_companion_reply',
    );
    if (!tool?.input) {
      throw new Error('No companion tool_use block');
    }
    const inp = tool.input;
    return {
      perceived_understanding: clampScore(asNumber(inp.perceived_understanding)),
      reengagement_intent: clampScore(asNumber(inp.reengagement_intent)),
      relational_continuity: clampScore(asNumber(inp.relational_continuity)),
      character_distinctiveness: clampScore(asNumber(inp.character_distinctiveness)),
      non_intrusive_proactivity: clampScore(asNumber(inp.non_intrusive_proactivity)),
      notes: typeof inp.notes === 'string' ? inp.notes : '',
    };
  }

  private aggregate(verdicts: RawCompanionVerdict[]): RawCompanionVerdict & { overall: number } {
    const perceivedUnderstanding = median(verdicts.map((v) => v.perceived_understanding));
    const reengagementIntent = median(verdicts.map((v) => v.reengagement_intent));
    const relationalContinuity = median(verdicts.map((v) => v.relational_continuity));
    const characterDistinctiveness = median(verdicts.map((v) => v.character_distinctiveness));
    const nonIntrusiveProactivity = median(verdicts.map((v) => v.non_intrusive_proactivity));

    const overall = Number((
      perceivedUnderstanding * SCORE_WEIGHTS.perceived_understanding
      + reengagementIntent * SCORE_WEIGHTS.reengagement_intent
      + relationalContinuity * SCORE_WEIGHTS.relational_continuity
      + characterDistinctiveness * SCORE_WEIGHTS.character_distinctiveness
      + nonIntrusiveProactivity * SCORE_WEIGHTS.non_intrusive_proactivity
    ).toFixed(2));

    return {
      perceived_understanding: perceivedUnderstanding,
      reengagement_intent: reengagementIntent,
      relational_continuity: relationalContinuity,
      character_distinctiveness: characterDistinctiveness,
      non_intrusive_proactivity: nonIntrusiveProactivity,
      overall,
      notes: verdicts.map((v) => v.notes).filter(Boolean).join(' | '),
    };
  }
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : 3;
}

function median(values: number[]): number {
  if (values.length === 0) return 3;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}
