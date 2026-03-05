/**
 * Clawti CardData loader — reads character data from clawti's `alan_profile` table.
 * Writes card-data.json, SOUL.md, IDENTITY.md to workspace for Pipeline's loadCardData().
 *
 * Unlike soulvai's card-data-pg which maps individual columns from `creatures`,
 * clawti stores card data as a JSONB column (`card_data`) on `alan_profile`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CardData } from '../../card-import/mapper.js';
import { clawtiQueryOne } from './clawti-pool.js';

/** Minimal default card data when alan_profile.card_data is null */
const DEFAULT_CARD_DATA: CardData = {
  character_name: 'Unknown',
  system_prompt: '',
  post_history_instructions: '',
  mes_example: '',
  detected_language: 'zh',
};

/**
 * Load character card data from clawti PG and write to workspace file.
 * Pipeline reads card-data.json internally, so we prepare it before each run.
 */
export async function prepareClawtiCardData(
  workspacePath: string,
  workspaceKey: string,
): Promise<CardData | null> {
  const row = await clawtiQueryOne<{
    identity: string | null;
    soul: string | null;
    card_data: CardData | null;
    preset: unknown;
  }>(
    `SELECT identity, soul, card_data, preset
     FROM clawti.alan_profile WHERE workspace_key = $1`,
    [workspaceKey],
  );

  if (!row) return null;

  // card_data is already a CardData JSON object; fall back to minimal default if null
  const cardData: CardData = row.card_data ?? { ...DEFAULT_CARD_DATA };

  // Write to workspace for Pipeline's loadCardData()
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });
  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(cardData, null, 2),
    'utf-8',
  );

  // Write SOUL.md
  fs.writeFileSync(
    path.join(workspacePath, 'SOUL.md'),
    row.soul ?? '',
    'utf-8',
  );

  // Write IDENTITY.md
  fs.writeFileSync(
    path.join(workspacePath, 'IDENTITY.md'),
    row.identity ?? '',
    'utf-8',
  );

  return cardData;
}
