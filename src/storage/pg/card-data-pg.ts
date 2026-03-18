/**
 * PG CardData loader — reads character data from soulvai's `creatures` table.
 * Writes card-data.json to the workspace for Pipeline's loadCardData().
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CardData } from '../../card-import/mapper.js';
import { queryOne } from './pool.js';

/**
 * Load character card data from PG and write to workspace file.
 * Pipeline reads card-data.json internally, so we prepare it before each run.
 */
export async function prepareCardDataFromPg(
  workspacePath: string,
  workspaceKey: string,
): Promise<CardData | null> {
  // Extract creatureId from workspaceKey ("userId_creatureId")
  const idx = workspaceKey.indexOf('_', 36);
  if (idx === -1) return null;
  const creatureId = workspaceKey.slice(idx + 1);

  const row = await queryOne<{
    name: string;
    system_prompt: string;
    post_history_instructions: string;
    mes_example: string;
    soul: string;
    scenario: string;
    personality: string;
    character_book: unknown;
    behavioral_engine: unknown;
  }>(
    `SELECT name, system_prompt, post_history_instructions, mes_example,
            soul, scenario, personality, character_book, behavioral_engine
     FROM creatures WHERE id = $1`,
    [creatureId],
  );

  if (!row) return null;

  const cardData: CardData = {
    character_name: row.name ?? '',
    system_prompt: row.system_prompt ?? '',
    post_history_instructions: row.post_history_instructions ?? '',
    mes_example: row.mes_example ?? '',
    detected_language: 'zh',
    personality: row.personality || undefined,
    scenario: row.scenario || undefined,
  };

  // Write to workspace for Pipeline's loadCardData()
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });
  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(cardData, null, 2),
    'utf-8',
  );

  // Also write soul.md if available
  if (row.soul) {
    fs.writeFileSync(
      path.join(workspacePath, 'SOUL.md'),
      row.soul,
      'utf-8',
    );
  }

  return cardData;
}
