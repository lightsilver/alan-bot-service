/**
 * Style Envelope Extractor — deterministic extraction of voice/style signals
 * from workspace assets (card-data.json, IDENTITY.md, SOUL.md, mes_example).
 * PRD §13.11
 */

import fs from 'node:fs';
import path from 'node:path';
import type { StyleEnvelope, MicroAnchor } from './types.js';

interface CardDataForStyle {
  character_name?: string;
  system_prompt?: string;
  mes_example?: string;
  personality?: string;
  scenario?: string;
  description?: string;
}

function readJsonSafe<T>(filePath: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

function readFileSafe(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return '';
  }
}

function detectLocale(text: string): string {
  if (/[\u3040-\u30ff]/u.test(text)) return 'ja';
  if (/[\u4e00-\u9fff]/u.test(text)) return 'zh';
  return 'en';
}

function extractAddressForms(
  cardData: CardDataForStyle,
  identityMd: string,
  soulMd: string,
): StyleEnvelope['address_forms'] {
  const allText = [
    cardData.system_prompt ?? '',
    cardData.mes_example ?? '',
    identityMd,
    soulMd,
  ].join('\n');

  const locale = detectLocale(allText);
  const userAddress: Record<string, string[]> = {};
  const selfReference: Record<string, string[]> = {};

  // Extract {{user}} replacement patterns from mes_example
  const mesExample = cardData.mes_example ?? '';
  const userPatterns = new Set<string>();
  const selfPatterns = new Set<string>();

  // Look for how the character addresses the user in dialogue examples
  // Common patterns: "徒弟", "apprentice", "dear", etc.
  const charName = cardData.character_name ?? '';

  // Extract from structured JSON description (瑟濂-type cards)
  let structuredDesc: Record<string, unknown> | null = null;
  try {
    if (cardData.system_prompt) {
      structuredDesc = JSON.parse(cardData.system_prompt) as Record<string, unknown>;
    }
  } catch { /* not structured JSON */ }

  if (structuredDesc) {
    // Handle structured card data (e.g., 瑟濂 type with JSON description)
    const addressField = structuredDesc['address_forms'] as Record<string, unknown> | undefined;
    if (addressField) {
      const ua = addressField['user_address'] as Record<string, string[]> | undefined;
      if (ua) Object.assign(userAddress, ua);
      const sr = addressField['self_reference'] as Record<string, string[]> | undefined;
      if (sr) Object.assign(selfReference, sr);
    }
  }

  // Regex-based extraction from mes_example for {{user}} substitutions
  const userRefRegex = /(?:称呼|叫|称|address|call)\s*(?:{{user}}|用户|user)\s*(?:为|as|:)\s*[「"']?([^」"'\n]+)/gi;
  for (const match of mesExample.matchAll(userRefRegex)) {
    if (match[1]) userPatterns.add(match[1].trim());
  }

  // Extract self-reference patterns
  const selfRefRegex = /(?:自称|self[_-]?ref|我是)\s*[：:「"']?\s*([^」"'\n,，]+)/gi;
  for (const match of allText.matchAll(selfRefRegex)) {
    if (match[1]) selfPatterns.add(match[1].trim());
  }

  if (userPatterns.size > 0) {
    userAddress[locale] = [...userPatterns];
  }
  if (selfPatterns.size > 0) {
    selfReference[locale] = [...selfPatterns];
  }

  return {
    user_address: userAddress,
    self_reference: Object.keys(selfReference).length > 0 ? selfReference : undefined,
    fallback_locale: locale,
  };
}

function extractVoiceTraits(
  cardData: CardDataForStyle,
  identityMd: string,
  soulMd: string,
): string[] {
  const traits = new Set<string>();

  // Extract from SOUL.md voice/style sections
  const voiceSection = soulMd.match(/##\s*(?:说话风格|Voice|Speaking Style|语气)[^\n]*\n([\s\S]*?)(?=\n##|$)/i);
  if (voiceSection?.[1]) {
    const items = voiceSection[1].match(/[-*]\s*(.+)/g);
    if (items) {
      for (const item of items.slice(0, 6)) {
        traits.add(item.replace(/^[-*]\s*/, '').trim());
      }
    }
  }

  // Extract from personality field
  if (cardData.personality) {
    const personalityTraits = cardData.personality.split(/[,，、]/).map(t => t.trim()).filter(Boolean);
    for (const t of personalityTraits.slice(0, 4)) {
      traits.add(t);
    }
  }

  // Extract from IDENTITY.md personality section
  const personalitySection = identityMd.match(/##\s*(?:Personality|性格|人格)[^\n]*\n([\s\S]*?)(?=\n##|$)/i);
  if (personalitySection?.[1]) {
    const items = personalitySection[1].match(/[-*]\s*(.+)/g);
    if (items) {
      for (const item of items.slice(0, 4)) {
        traits.add(item.replace(/^[-*]\s*/, '').trim());
      }
    }
  }

  return [...traits].slice(0, 6);
}

function extractIdentityFrame(
  cardData: CardDataForStyle,
  identityMd: string,
): string[] {
  const frames: string[] = [];

  // From character name
  if (cardData.character_name) {
    frames.push(cardData.character_name);
  }

  // From IDENTITY.md role/identity sections
  const roleSection = identityMd.match(/##\s*(?:Role|角色|身份|Identity)[^\n]*\n([\s\S]*?)(?=\n##|$)/i);
  if (roleSection?.[1]) {
    const items = roleSection[1].match(/[-*]\s*(.+)/g);
    if (items) {
      for (const item of items.slice(0, 3)) {
        frames.push(item.replace(/^[-*]\s*/, '').trim());
      }
    }
  }

  // From scenario
  if (cardData.scenario) {
    frames.push(cardData.scenario.slice(0, 80));
  }

  return frames.slice(0, 5);
}

function extractMicroAnchors(mesExample: string): MicroAnchor[] {
  if (!mesExample) return [];

  const anchors: MicroAnchor[] = [];
  // Split dialogue into character lines
  const lines = mesExample.split('\n').filter(line =>
    line.trim().length > 0
    && !line.startsWith('<START>')
    && !line.startsWith('{{user}}'),
  );

  for (const line of lines) {
    const cleaned = line.replace(/^{{char}}[：:]\s*/, '').trim();
    if (cleaned.length < 3 || cleaned.length > 60) continue;

    // Look for characteristic fragments: ellipsis, special punctuation, unique phrases
    if (/[…。？！、]+/.test(cleaned) || /\.{2,}/.test(cleaned)) {
      // Extract a short fragment (≤8 tokens roughly)
      const fragment = cleaned.slice(0, 30);
      let pattern = 'dialogue_fragment';
      if (/[…]|\.{3}/.test(fragment)) pattern = 'ellipsis_pause';
      else if (/[？?]/.test(fragment)) pattern = 'rhetorical_question';
      else if (/[！!]/.test(fragment)) pattern = 'emphatic_statement';

      anchors.push({
        pattern,
        example_fragment: fragment,
        use_for: ['dialogue'],
      });
    }

    if (anchors.length >= 5) break;
  }

  return anchors;
}

function extractSpeechRules(
  cardData: CardDataForStyle,
  identityMd: string,
  soulMd: string,
): string[] {
  const rules: string[] = [];
  const allText = [soulMd, identityMd, cardData.system_prompt ?? ''].join('\n');

  // Look for prohibition patterns
  const prohibitions = allText.match(/(?:不[要会能]|禁止|避免|MUST NOT|never|avoid|don't)\s*([^。\n.]+)/gi);
  if (prohibitions) {
    for (const p of prohibitions.slice(0, 4)) {
      rules.push(p.trim());
    }
  }

  return rules;
}

function createDefaultEnvelope(): StyleEnvelope {
  return {
    identity_frame: [],
    address_forms: {
      user_address: {},
      fallback_locale: 'en',
    },
    voice_traits: [],
    speech_rules: [],
    rhetorical_patterns: [],
    emotional_expression_range: {},
    micro_anchors: [],
  };
}

export function extractStyleEnvelope(workspacePath: string): StyleEnvelope {
  const cardData = readJsonSafe<CardDataForStyle>(
    path.join(workspacePath, 'internal', 'card-data.json'),
  );
  const identityMd = readFileSafe(path.join(workspacePath, 'IDENTITY.md'));
  const soulMd = readFileSafe(path.join(workspacePath, 'SOUL.md'));

  if (!cardData && !identityMd && !soulMd) {
    return createDefaultEnvelope();
  }

  const safeCard = cardData ?? {};

  return {
    identity_frame: extractIdentityFrame(safeCard, identityMd),
    address_forms: extractAddressForms(safeCard, identityMd, soulMd),
    voice_traits: extractVoiceTraits(safeCard, identityMd, soulMd),
    speech_rules: extractSpeechRules(safeCard, identityMd, soulMd),
    rhetorical_patterns: [],
    emotional_expression_range: {},
    micro_anchors: extractMicroAnchors(safeCard.mes_example ?? ''),
  };
}
