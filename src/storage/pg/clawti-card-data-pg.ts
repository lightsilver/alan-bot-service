/**
 * PG CardData loader for clawti — reads character data from clawti's `vibe_agent` table.
 * Writes card-data.json to the workspace for Pipeline's loadCardData().
 */

import fs from 'node:fs';
import path from 'node:path';
import type { CardData } from '../../card-import/mapper.js';
import { queryOne } from './pool.js';

/**
 * Load character card data from clawti PG and write to workspace file.
 * Pipeline reads card-data.json internally, so we prepare it before each run.
 */
export async function prepareClawtiCardDataFromPg(
  workspacePath: string,
  workspaceKey: string,
): Promise<CardData | null> {
  // workspaceKey format: "{userId}_{characterId}"
  const parts = workspaceKey.split('_');
  if (parts.length < 2) return null;
  const characterId = parts[parts.length - 1];

  const row = await queryOne<{
    name: string;
    metadata: string | null;
  }>(
    `SELECT name, metadata
     FROM clawti.vibe_agent WHERE id = $1`,
    [characterId],
  );

  if (!row) return null;

  // Parse metadata JSON
  let metadata: any = {};
  if (row.metadata) {
    try {
      metadata = JSON.parse(row.metadata);
    } catch (err) {
      console.error('[clawti-card-data] metadata parse error:', err);
    }
  }

  const cardData: CardData = {
    character_name: row.name ?? '',
    system_prompt: metadata.system_prompt ?? '',
    post_history_instructions: metadata.post_history_instructions ?? '',
    mes_example: metadata.mes_example ?? '',
    detected_language: metadata.language ?? 'en',
  };

  // Write to workspace for Pipeline's loadCardData()
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });
  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(cardData, null, 2),
    'utf-8',
  );

  // Also write SOUL.md if available in metadata
  if (metadata.soul) {
    fs.writeFileSync(
      path.join(workspacePath, 'SOUL.md'),
      metadata.soul,
      'utf-8',
    );
  }

  return cardData;
}
