/**
 * Clawti CardData loader — reads character data from clawti's `alan_profile` table.
 * Writes card-data.json, SOUL.md, IDENTITY.md to workspace for Pipeline's loadCardData().
 *
 * Unlike soulvai's card-data-pg which maps individual columns from `creatures`,
 * clawti stores card data as a JSONB column (`card_data`) on `alan_profile`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { DomainProfile } from '../../behavior/state/types.js';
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

export interface PreparedClawtiWorkspaceProfile {
  identity: string;
  soul: string;
  cardData: CardData;
  preset: Record<string, unknown> | null;
  domainProfile?: DomainProfile;
}

function normalizeJsonObject(value: unknown): Record<string, unknown> | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : null;
    } catch {
      return null;
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function asDomainProfile(value: unknown): DomainProfile | undefined {
  if (value === 'companion_safe' || value === 'therapeutic_support' || value === 'creator_adult') {
    return value;
  }
  return undefined;
}

function extractExplicitDomainProfile(value: unknown): DomainProfile | undefined {
  const objectValue = normalizeJsonObject(value);
  if (!objectValue) return undefined;

  const direct = asDomainProfile(
    objectValue.domain_profile ?? objectValue.runtime_domain_profile,
  );
  if (direct) return direct;

  for (const nested of Object.values(objectValue)) {
    const resolved = extractExplicitDomainProfile(nested);
    if (resolved) return resolved;
  }
  return undefined;
}

async function loadClawtiWorkspaceProfileRow(workspaceKey: string) {
  return clawtiQueryOne<{
    identity: string | null;
    soul: string | null;
    card_data: CardData | null;
    preset: unknown;
    agent_metadata: unknown;
  }>(
    `SELECT p.identity,
            p.soul,
            p.card_data,
            p.preset,
            a.metadata AS agent_metadata
     FROM clawti.alan_profile p
     LEFT JOIN clawti.vibe_agent a
       ON a.workspace_key = p.workspace_key
     WHERE p.workspace_key = $1
     ORDER BY CASE WHEN a.status = 'active' THEN 0 ELSE 1 END,
              a.updated_at DESC NULLS LAST
     LIMIT 1`,
    [workspaceKey],
  );
}

export async function loadClawtiWorkspaceProfile(
  workspaceKey: string,
): Promise<PreparedClawtiWorkspaceProfile | null> {
  const row = await loadClawtiWorkspaceProfileRow(workspaceKey);
  if (!row) return null;

  const cardData: CardData = row.card_data ?? { ...DEFAULT_CARD_DATA };
  const preset = normalizeJsonObject(row.preset);
  const domainProfile = extractExplicitDomainProfile(row.preset)
    ?? extractExplicitDomainProfile(row.card_data)
    ?? extractExplicitDomainProfile(row.agent_metadata);

  return {
    identity: row.identity ?? '',
    soul: row.soul ?? '',
    cardData,
    preset,
    domainProfile,
  };
}

export async function resolveClawtiWorkspaceDomainProfile(
  workspaceKey: string,
): Promise<DomainProfile | undefined> {
  const profile = await loadClawtiWorkspaceProfile(workspaceKey);
  return profile?.domainProfile;
}

/**
 * Load character card data from clawti PG and write to workspace file.
 * Pipeline reads card-data.json internally, so we prepare it before each run.
 */
export async function prepareClawtiCardData(
  workspacePath: string,
  workspaceKey: string,
): Promise<PreparedClawtiWorkspaceProfile | null> {
  const profile = await loadClawtiWorkspaceProfile(workspaceKey);
  if (!profile) return null;

  // Write to workspace for Pipeline's loadCardData()
  const internalDir = path.join(workspacePath, 'internal');
  fs.mkdirSync(internalDir, { recursive: true });
  fs.writeFileSync(
    path.join(internalDir, 'card-data.json'),
    JSON.stringify(profile.cardData, null, 2),
    'utf-8',
  );
  if (profile.preset) {
    fs.writeFileSync(
      path.join(internalDir, 'preset.json'),
      JSON.stringify(profile.preset, null, 2),
      'utf-8',
    );
  }

  // Write SOUL.md
  fs.writeFileSync(
    path.join(workspacePath, 'SOUL.md'),
    profile.soul,
    'utf-8',
  );

  // Write IDENTITY.md
  fs.writeFileSync(
    path.join(workspacePath, 'IDENTITY.md'),
    profile.identity,
    'utf-8',
  );

  return profile;
}
