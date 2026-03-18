/**
 * ST Asset Classification — classify imported ST cards into 5 categories.
 * PRD §7.2
 */

import type { ProvenanceSource } from './provenance.js';

export type ImportAssetClass =
  | 'standard_character_asset'
  | 'character_plus_world_asset'
  | 'style_preset_asset'
  | 'gm_or_rpg_asset'
  | 'mixed_or_ambiguous_asset';

export interface ClassificationResult {
  asset_class: ImportAssetClass;
  confidence: 'high' | 'medium' | 'low';
  signals: string[];
  compilation_route: CompilationRoute;
}

export interface CompilationRoute {
  compile_character: boolean;
  compile_worldbook: boolean;
  requires_manual_review: boolean;
  blocked: boolean;
  block_reason?: string;
}

interface RawCardStructure {
  name?: string;
  description?: string;
  personality?: string;
  scenario?: string;
  first_mes?: string;
  mes_example?: string;
  system_prompt?: string;
  post_history_instructions?: string;
  character_book?: {
    entries?: unknown[];
  };
  group_only_greetings?: string[];
  tags?: string[];
  extensions?: Record<string, unknown>;
}

function hasWorldbook(card: RawCardStructure): boolean {
  return Array.isArray(card.character_book?.entries) && card.character_book!.entries!.length > 0;
}

function hasCharacterContent(card: RawCardStructure): boolean {
  return !!(card.name && (card.description || card.personality || card.first_mes));
}

function isStylePreset(card: RawCardStructure): boolean {
  if (card.name || card.description || card.first_mes) return false;
  return !!(card.system_prompt || card.post_history_instructions);
}

function isGmOrRpg(card: RawCardStructure): boolean {
  const signals = [
    card.scenario && /\b(dungeon|quest|adventure|campaign|game master|GM|narrator)\b/i.test(card.scenario),
    card.description && /\b(narrator|game master|GM|DM|storyteller)\b/i.test(card.description),
    card.tags?.some(t => /\b(rpg|roleplay|dm|gm|narrator)\b/i.test(t)),
    Array.isArray(card.group_only_greetings) && card.group_only_greetings.length > 0,
  ];
  return signals.filter(Boolean).length >= 2;
}

export function classifyAsset(card: RawCardStructure): ClassificationResult {
  const signals: string[] = [];

  if (isStylePreset(card)) {
    signals.push('no_character_identity', 'has_system_prompt_only');
    return {
      asset_class: 'style_preset_asset',
      confidence: 'high',
      signals,
      compilation_route: {
        compile_character: false,
        compile_worldbook: false,
        requires_manual_review: false,
        blocked: false,
      },
    };
  }

  if (isGmOrRpg(card)) {
    signals.push('narrator_signals', 'rpg_markers');
    return {
      asset_class: 'gm_or_rpg_asset',
      confidence: 'medium',
      signals,
      compilation_route: {
        compile_character: false,
        compile_worldbook: false,
        requires_manual_review: true,
        blocked: true,
        block_reason: 'GM/RPG assets require manual review for Alan compatibility',
      },
    };
  }

  const hasChar = hasCharacterContent(card);
  const hasWorld = hasWorldbook(card);

  if (hasChar && hasWorld) {
    signals.push('has_character_identity', 'has_worldbook');
    return {
      asset_class: 'character_plus_world_asset',
      confidence: 'high',
      signals,
      compilation_route: {
        compile_character: true,
        compile_worldbook: true,
        requires_manual_review: false,
        blocked: false,
      },
    };
  }

  if (hasChar && !hasWorld) {
    signals.push('has_character_identity', 'no_worldbook');
    return {
      asset_class: 'standard_character_asset',
      confidence: 'high',
      signals,
      compilation_route: {
        compile_character: true,
        compile_worldbook: false,
        requires_manual_review: false,
        blocked: false,
      },
    };
  }

  signals.push('ambiguous_structure');
  return {
    asset_class: 'mixed_or_ambiguous_asset',
    confidence: 'low',
    signals,
    compilation_route: {
      compile_character: false,
      compile_worldbook: false,
      requires_manual_review: true,
      blocked: false,
    },
  };
}
