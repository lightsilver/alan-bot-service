/**
 * Human Salience & Reciprocity Policy — per-user reciprocity tracking.
 * PRD §13.4
 *
 * Policy: >= 2 unanswered human contacts → guaranteed non-zero response.
 */

export interface ReciprocityRecord {
  user_id: string;
  character_id: string;
  human_initiations: number;
  character_responses: number;
  last_human_initiation_at: string | null;
  last_character_response_at: string | null;
}

export interface ReciprocityDecision {
  guaranteed_response: boolean;
  reciprocity_multiplier: number;
  unanswered_count: number;
}

const RECIPROCITY_THRESHOLD = 2;
const BASE_MULTIPLIER = 1.0;
const GUARANTEED_MULTIPLIER = 1.5;

export function evaluateReciprocity(record: ReciprocityRecord): ReciprocityDecision {
  const unanswered = Math.max(0, record.human_initiations - record.character_responses);
  const guaranteed = unanswered >= RECIPROCITY_THRESHOLD;

  return {
    guaranteed_response: guaranteed,
    reciprocity_multiplier: guaranteed
      ? GUARANTEED_MULTIPLIER + (unanswered - RECIPROCITY_THRESHOLD) * 0.1
      : BASE_MULTIPLIER,
    unanswered_count: unanswered,
  };
}

export function createEmptyReciprocityRecord(userId: string, characterId: string): ReciprocityRecord {
  return {
    user_id: userId,
    character_id: characterId,
    human_initiations: 0,
    character_responses: 0,
    last_human_initiation_at: null,
    last_character_response_at: null,
  };
}

export function recordHumanInitiation(record: ReciprocityRecord, at: string): ReciprocityRecord {
  return {
    ...record,
    human_initiations: record.human_initiations + 1,
    last_human_initiation_at: at,
  };
}

export function recordCharacterResponse(record: ReciprocityRecord, at: string): ReciprocityRecord {
  return {
    ...record,
    character_responses: record.character_responses + 1,
    last_character_response_at: at,
  };
}
