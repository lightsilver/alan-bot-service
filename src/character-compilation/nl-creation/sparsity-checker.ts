/**
 * Sparsity Checker — analyze NL description completeness.
 * PRD §7.8
 */

export interface SparsityAnalysis {
  has_name: boolean;
  has_personality: boolean;
  has_backstory: boolean;
  has_speech_style: boolean;
  has_appearance: boolean;
  has_relationship_context: boolean;
  coverage_score: number;
  missing_fields: string[];
}

const PERSONALITY_KEYWORDS = /\b(personality|character|trait|temperament|mood|behavior|attitude|demeanor)\b/i;
const BACKSTORY_KEYWORDS = /\b(background|history|past|origin|story|grew up|born|childhood|experience)\b/i;
const SPEECH_KEYWORDS = /\b(speak|talk|voice|accent|dialect|language|tone|manner|style|says|words)\b/i;
const APPEARANCE_KEYWORDS = /\b(look|appear|hair|eyes|tall|short|wear|clothes|dress|face|body|build)\b/i;
const RELATIONSHIP_KEYWORDS = /\b(relationship|friend|partner|lover|companion|mentor|sibling|family)\b/i;

export function analyzeSparsity(description: string, name?: string): SparsityAnalysis {
  const text = description.trim();
  const missing: string[] = [];

  const has_name = !!(name && name.trim().length > 0);
  const has_personality = PERSONALITY_KEYWORDS.test(text) || text.length > 100;
  const has_backstory = BACKSTORY_KEYWORDS.test(text);
  const has_speech_style = SPEECH_KEYWORDS.test(text);
  const has_appearance = APPEARANCE_KEYWORDS.test(text);
  const has_relationship_context = RELATIONSHIP_KEYWORDS.test(text);

  if (!has_name) missing.push('character_name');
  if (!has_personality) missing.push('personality_description');
  if (!has_backstory) missing.push('backstory');
  if (!has_speech_style) missing.push('speech_style');
  if (!has_appearance) missing.push('appearance');
  if (!has_relationship_context) missing.push('relationship_context');

  const fields = [has_name, has_personality, has_backstory, has_speech_style, has_appearance, has_relationship_context];
  const coverage_score = fields.filter(Boolean).length / fields.length;

  return {
    has_name,
    has_personality,
    has_backstory,
    has_speech_style,
    has_appearance,
    has_relationship_context,
    coverage_score: Math.round(coverage_score * 100) / 100,
    missing_fields: missing,
  };
}
