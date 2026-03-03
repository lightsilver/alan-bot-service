/**
 * Card Export — reconstruct STCardV2 from workspace state.
 */

import fs from 'node:fs';
import path from 'node:path';
import { initDatabase } from '../storage/database.js';
import { WIStore } from '../storage/wi-store.js';
import type { STCardV2, STCardV2Wrapper, STCardWIEntry } from './types.js';
import type { CardData } from './mapper.js';

/**
 * Export the active card's workspace state as an ST Card V2 JSON wrapper.
 */
export function exportCard(workspacePath: string): STCardV2Wrapper {
  // 1. Parse IDENTITY.md → name, description, personality, scenario
  const identityPath = path.join(workspacePath, 'IDENTITY.md');
  if (!fs.existsSync(identityPath)) {
    throw new Error('IDENTITY.md not found — no card to export');
  }
  const identityMd = fs.readFileSync(identityPath, 'utf-8');
  const identity = parseIdentityMd(identityMd);

  // 2. Read card-data.json for prompt fields
  const cardDataPath = path.join(workspacePath, 'internal', 'card-data.json');
  let cardData: CardData | null = null;
  if (fs.existsSync(cardDataPath)) {
    cardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8')) as CardData;
  }

  // 3. Read greetings.json
  const greetingsPath = path.join(workspacePath, 'internal', 'greetings.json');
  let greetings: string[] = [];
  if (fs.existsSync(greetingsPath)) {
    greetings = JSON.parse(fs.readFileSync(greetingsPath, 'utf-8')) as string[];
  }

  // 4. Read WI entries from SQLite (card entries only: wi-*)
  const entries: STCardWIEntry[] = [];
  try {
    const db = initDatabase(workspacePath);
    const wiStore = new WIStore(db);
    const allEntries = wiStore.getAllEntries();
    for (const entry of allEntries) {
      if (!entry.id.startsWith('wi-')) continue;
      entries.push({
        keys: entry.keys,
        secondary_keys: entry.secondary_keys,
        content: entry.content,
        comment: entry.comment,
        selective_logic: selectiveLogicToNumber(entry.selective_logic),
        constant: entry.constant,
        enabled: entry.enabled,
        position: entry.position,
        depth: entry.depth,
        order: entry.order,
        weight: entry.weight,
        probability: entry.probability,
        sticky: entry.sticky,
        cooldown: entry.cooldown,
        delay: entry.delay,
        group: entry.group,
        scan_depth: entry.scan_depth,
        case_sensitive: entry.case_sensitive,
        whole_words: entry.whole_words,
        regex: entry.regex,
      });
    }
    db.close();
  } catch {
    // SQLite may not exist — export with no WI
  }

  // 5. Read extensions.json
  const extensionsPath = path.join(workspacePath, 'internal', 'extensions.json');
  let extensions: Record<string, unknown> | undefined;
  if (fs.existsSync(extensionsPath)) {
    extensions = JSON.parse(fs.readFileSync(extensionsPath, 'utf-8')) as Record<string, unknown>;
  }

  // 6. Build character_book with metadata from card-data.json
  const characterBook = entries.length > 0 || cardData?.character_book_meta
    ? {
        entries,
        ...cardData?.character_book_meta,
      }
    : undefined;

  // 7. Assemble STCardV2
  const card: STCardV2 = {
    name: identity.name,
    description: identity.description,
    personality: identity.personality,
    scenario: identity.scenario,
    first_mes: greetings[0] ?? '',
    mes_example: cardData?.mes_example ?? '',
    alternate_greetings: greetings.slice(1),
    system_prompt: cardData?.system_prompt,
    post_history_instructions: cardData?.post_history_instructions,
    character_book: characterBook,
    extensions,
  };

  return {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: card,
  };
}

/** Parse IDENTITY.md back into card fields. */
function parseIdentityMd(md: string): {
  name: string;
  description: string;
  personality: string;
  scenario: string;
} {
  const sections: Record<string, string> = {};
  let currentSection = '';
  let name = 'Unknown';

  for (const line of md.split('\n')) {
    const h1Match = line.match(/^# (.+)/);
    if (h1Match) {
      name = h1Match[1].trim();
      continue;
    }
    const h2Match = line.match(/^## (.+)/);
    if (h2Match) {
      currentSection = h2Match[1].trim().toLowerCase();
      sections[currentSection] = '';
      continue;
    }
    if (currentSection) {
      sections[currentSection] += (sections[currentSection] ? '\n' : '') + line;
    }
  }

  return {
    name,
    description: (sections['description'] ?? '').trim(),
    personality: (sections['personality'] ?? '').trim(),
    scenario: (sections['scenario'] ?? '').trim(),
  };
}

const SELECTIVE_LOGIC_REVERSE: Record<string, number> = {
  AND_ANY: 0,
  AND_ALL: 1,
  NOT_ANY: 2,
  NOT_ALL: 3,
};

function selectiveLogicToNumber(logic: string | undefined): number | undefined {
  if (!logic) return undefined;
  return SELECTIVE_LOGIC_REVERSE[logic];
}
