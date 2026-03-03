/**
 * CompanionJudge — companion-focused verdict mapping built on top of the
 * existing quality judge.
 */

import { Judge } from './judge.js';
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

export class CompanionJudge {
  private baseJudge: Judge;

  constructor(config: CompanionJudgeConfig) {
    this.baseJudge = new Judge({
      llmBaseUrl: config.llmBaseUrl,
      llmModel: config.llmModel,
      apiKey: config.apiKey,
      consensusCount: config.consensusCount,
    });
  }

  async evaluate(
    input: CompanionJudgeInput,
    caseIndex: number,
  ): Promise<CompanionVerdict> {
    const verdict = await this.baseJudge.evaluate(input, caseIndex);
    const perceivedUnderstanding = clampScore(verdict.scores.emotional_coherence);
    const reengagementIntent = clampScore(verdict.scores.engagement);
    const relationalContinuity = clampScore(verdict.scores.consistency);
    const characterDistinctiveness = clampScore(
      (verdict.scores.character_fidelity + verdict.scores.creativity) / 2,
    );
    const nonIntrusiveProactivity = clampScore(verdict.scores.engagement);
    const overall = Number(
      (
        (
          perceivedUnderstanding +
          reengagementIntent +
          relationalContinuity +
          characterDistinctiveness +
          nonIntrusiveProactivity
        ) / 5
      ).toFixed(2),
    );

    return {
      case_index: verdict.case_index,
      card_name: verdict.card_name,
      scores: {
        perceived_understanding: perceivedUnderstanding,
        reengagement_intent: reengagementIntent,
        relational_continuity: relationalContinuity,
        character_distinctiveness: characterDistinctiveness,
        non_intrusive_proactivity: nonIntrusiveProactivity,
      },
      overall,
      notes: verdict.notes,
    };
  }
}
