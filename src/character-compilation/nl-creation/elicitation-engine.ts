/**
 * Elicitation Engine — generate follow-up questions for sparse NL descriptions.
 * PRD §7.8
 *
 * Max 2 follow-up questions per round to avoid overwhelming the user.
 */

import type { SparsityAnalysis } from './sparsity-checker.js';

export interface ElicitationQuestion {
  field: string;
  question: string;
  priority: number;
  example_hint?: string;
}

const QUESTION_TEMPLATES: Record<string, ElicitationQuestion> = {
  character_name: {
    field: 'character_name',
    question: 'What would you like to name your character?',
    priority: 10,
    example_hint: 'e.g., Aria, Kai, Luna',
  },
  personality_description: {
    field: 'personality_description',
    question: 'How would you describe their personality? What are they like to be around?',
    priority: 8,
    example_hint: 'e.g., cheerful and energetic, quiet but deeply caring',
  },
  backstory: {
    field: 'backstory',
    question: 'Is there any background or history that shapes who they are?',
    priority: 5,
    example_hint: 'e.g., grew up in a small town, has traveled the world',
  },
  speech_style: {
    field: 'speech_style',
    question: 'How do they talk? Any distinctive speech patterns or mannerisms?',
    priority: 4,
    example_hint: 'e.g., uses lots of metaphors, speaks formally, peppers in slang',
  },
  appearance: {
    field: 'appearance',
    question: 'What do they look like? Any distinctive features?',
    priority: 3,
  },
  relationship_context: {
    field: 'relationship_context',
    question: 'What kind of relationship should they have with the user?',
    priority: 6,
    example_hint: 'e.g., close friend, romantic partner, wise mentor',
  },
};

const MAX_QUESTIONS_PER_ROUND = 2;

export function generateElicitationQuestions(sparsity: SparsityAnalysis): ElicitationQuestion[] {
  const questions = sparsity.missing_fields
    .map(field => QUESTION_TEMPLATES[field])
    .filter((q): q is ElicitationQuestion => q !== undefined)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, MAX_QUESTIONS_PER_ROUND);

  return questions;
}

export function shouldElicit(sparsity: SparsityAnalysis): boolean {
  // Only elicit if coverage is below 50% and there are meaningful gaps
  return sparsity.coverage_score < 0.5 && sparsity.missing_fields.length >= 2;
}
