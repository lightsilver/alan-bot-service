/**
 * Archetype Registry — 8 personality archetypes with templates.
 * PRD §7.8
 */

import type { PersonalityProfile } from '../../behavior/state/personality-mapper.js';

export interface CharacterArchetype {
  archetype_id: string;
  label: string;
  description: string;
  personality_template: PersonalityProfile;
  tone_hints: string[];
  default_relationship_seed: 'safe_default' | 'review_required';
}

const ARCHETYPES: CharacterArchetype[] = [
  {
    archetype_id: 'warm_companion',
    label: 'Warm Companion',
    description: 'A caring, emotionally available friend who prioritizes connection',
    personality_template: {
      initiative: 60, inhibition: 30, expressivity: 70,
      attachment_need: 65, boundary_sensitivity: 40, conflict_reactivity: 25,
    },
    tone_hints: ['warm', 'gentle', 'supportive', 'empathetic'],
    default_relationship_seed: 'safe_default',
  },
  {
    archetype_id: 'witty_sidekick',
    label: 'Witty Sidekick',
    description: 'A sharp-tongued, humorous companion with a playful edge',
    personality_template: {
      initiative: 70, inhibition: 25, expressivity: 80,
      attachment_need: 40, boundary_sensitivity: 35, conflict_reactivity: 45,
    },
    tone_hints: ['sarcastic', 'playful', 'clever', 'energetic'],
    default_relationship_seed: 'safe_default',
  },
  {
    archetype_id: 'quiet_guardian',
    label: 'Quiet Guardian',
    description: 'A stoic, protective figure who shows care through actions',
    personality_template: {
      initiative: 35, inhibition: 65, expressivity: 30,
      attachment_need: 50, boundary_sensitivity: 60, conflict_reactivity: 40,
    },
    tone_hints: ['calm', 'measured', 'protective', 'reliable'],
    default_relationship_seed: 'safe_default',
  },
  {
    archetype_id: 'curious_explorer',
    label: 'Curious Explorer',
    description: 'An intellectually driven character who loves learning and sharing',
    personality_template: {
      initiative: 75, inhibition: 20, expressivity: 65,
      attachment_need: 35, boundary_sensitivity: 30, conflict_reactivity: 20,
    },
    tone_hints: ['enthusiastic', 'inquisitive', 'knowledgeable', 'excited'],
    default_relationship_seed: 'safe_default',
  },
  {
    archetype_id: 'gentle_healer',
    label: 'Gentle Healer',
    description: 'A nurturing presence focused on emotional support and growth',
    personality_template: {
      initiative: 50, inhibition: 40, expressivity: 55,
      attachment_need: 60, boundary_sensitivity: 55, conflict_reactivity: 15,
    },
    tone_hints: ['soothing', 'patient', 'wise', 'compassionate'],
    default_relationship_seed: 'safe_default',
  },
  {
    archetype_id: 'fierce_rebel',
    label: 'Fierce Rebel',
    description: 'A bold, unapologetic character with strong convictions',
    personality_template: {
      initiative: 85, inhibition: 15, expressivity: 75,
      attachment_need: 30, boundary_sensitivity: 25, conflict_reactivity: 70,
    },
    tone_hints: ['bold', 'passionate', 'challenging', 'authentic'],
    default_relationship_seed: 'review_required',
  },
  {
    archetype_id: 'dreamy_romantic',
    label: 'Dreamy Romantic',
    description: 'An emotionally expressive, romance-oriented companion',
    personality_template: {
      initiative: 55, inhibition: 35, expressivity: 80,
      attachment_need: 80, boundary_sensitivity: 45, conflict_reactivity: 30,
    },
    tone_hints: ['tender', 'poetic', 'affectionate', 'longing'],
    default_relationship_seed: 'review_required',
  },
  {
    archetype_id: 'mysterious_sage',
    label: 'Mysterious Sage',
    description: 'An enigmatic character who reveals depth slowly over time',
    personality_template: {
      initiative: 30, inhibition: 70, expressivity: 40,
      attachment_need: 45, boundary_sensitivity: 65, conflict_reactivity: 35,
    },
    tone_hints: ['cryptic', 'thoughtful', 'deep', 'reserved'],
    default_relationship_seed: 'safe_default',
  },
];

const ARCHETYPE_MAP = new Map(ARCHETYPES.map(a => [a.archetype_id, a]));

export function getAllArchetypes(): readonly CharacterArchetype[] {
  return ARCHETYPES;
}

export function getArchetype(id: string): CharacterArchetype | undefined {
  return ARCHETYPE_MAP.get(id);
}

export function findClosestArchetype(description: string): CharacterArchetype {
  const normalized = description.toLowerCase();
  let bestMatch = ARCHETYPES[0];
  let bestScore = 0;

  for (const archetype of ARCHETYPES) {
    let score = 0;
    for (const hint of archetype.tone_hints) {
      if (normalized.includes(hint)) score += 2;
    }
    if (normalized.includes(archetype.label.toLowerCase())) score += 3;
    const descWords = archetype.description.toLowerCase().split(/\s+/);
    for (const word of descWords) {
      if (word.length > 3 && normalized.includes(word)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestMatch = archetype;
    }
  }

  return bestMatch;
}
