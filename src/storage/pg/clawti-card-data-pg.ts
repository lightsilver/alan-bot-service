/**
 * Clawti CardData loader — reads character data from `alan_profile_locale`
 * first and falls back to legacy `alan_profile`.
 * Writes card-data.json, SOUL.md, IDENTITY.md to workspace for Pipeline's loadCardData().
 *
 * Unlike soulvai's card-data-pg which maps individual columns from `creatures`,
 * clawti stores card data as a JSONB column (`card_data`) on `alan_profile`.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { DomainProfile } from '../../behavior/state/types.js';
import type { CardData } from '../../card-import/mapper.js';
import type {
  CharacterPackageClass,
  ExternalAgentIdentity,
} from '../../character-compilation/types.js';
import { clawtiQuery, clawtiQueryOne } from './clawti-pool.js';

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
  agentMetadata?: Record<string, unknown> | null;
  domainProfile?: DomainProfile;
  publicProfilePackageClass?: CharacterPackageClass;
  publicProfileExternalAgentIdentity?: ExternalAgentIdentity;
  localeUsed?: string;
  sourceLocale?: string;
}

type WorkspaceProfileRow = {
  agent_id: string | null;
  identity: string | null;
  soul: string | null;
  card_data: CardData | null;
  preset: unknown;
  agent_metadata: unknown;
  locale: string | null;
  from_locale_table: boolean;
};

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

function normalizeLocale(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  const [language] = normalized.split(/[-_]/);
  return language || undefined;
}

function resolveLegacyLocale(
  cardData: CardData | null,
  agentMetadata: unknown,
  fallback = 'en',
): string {
  return (
    normalizeLocale(cardData?.detected_language)
    ?? normalizeLocale(normalizeJsonObject(agentMetadata)?.locale)
    ?? fallback
  );
}

function asDomainProfile(value: unknown): DomainProfile | undefined {
  if (value === 'companion_safe' || value === 'therapeutic_support' || value === 'creator_adult') {
    return value;
  }
  return undefined;
}

function asCharacterPackageClass(value: unknown): CharacterPackageClass | undefined {
  if (value === 'standard_character' || value === 'creator_twin') {
    return value;
  }
  return undefined;
}

function asExternalAgentIdentity(value: unknown): ExternalAgentIdentity | undefined {
  const objectValue = normalizeJsonObject(value);
  if (!objectValue) return undefined;

  const did = objectValue.did;
  const handle = objectValue.handle;
  const provider = objectValue.provider;
  const publicProfileUrl = objectValue.public_profile_url;
  const mailboxAddress = objectValue.mailbox_address;
  const verificationMethod = objectValue.verification_method;
  const status = objectValue.status;

  if (
    typeof did !== 'string'
    || typeof handle !== 'string'
    || typeof provider !== 'string'
    || typeof publicProfileUrl !== 'string'
    || typeof mailboxAddress !== 'string'
    || typeof verificationMethod !== 'string'
    || (status !== 'linked' && status !== 'unverified' && status !== 'disabled')
  ) {
    return undefined;
  }

  return {
    did,
    handle,
    provider,
    public_profile_url: publicProfileUrl,
    mailbox_address: mailboxAddress,
    verification_method: verificationMethod,
    status,
  };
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

function extractExplicitPackageClass(value: unknown): CharacterPackageClass | undefined {
  const objectValue = normalizeJsonObject(value);
  if (!objectValue) return undefined;

  const direct = asCharacterPackageClass(
    objectValue.public_profile_package_class ?? objectValue.package_class,
  );
  if (direct) return direct;

  for (const nested of Object.values(objectValue)) {
    const resolved = extractExplicitPackageClass(nested);
    if (resolved) return resolved;
  }
  return undefined;
}

function extractExplicitExternalAgentIdentity(value: unknown): ExternalAgentIdentity | undefined {
  const objectValue = normalizeJsonObject(value);
  if (!objectValue) return undefined;

  const direct = asExternalAgentIdentity(
    objectValue.public_profile_external_agent_identity ?? objectValue.external_agent_identity,
  );
  if (direct) return direct;

  for (const nested of Object.values(objectValue)) {
    const resolved = extractExplicitExternalAgentIdentity(nested);
    if (resolved) return resolved;
  }
  return undefined;
}

async function loadClawtiLocalizedProfileRow(
  workspaceKey: string,
  locale: string,
): Promise<WorkspaceProfileRow | null> {
  return clawtiQueryOne<WorkspaceProfileRow>(
    `SELECT a.id as agent_id,
            p.identity,
            p.soul,
            p.card_data,
            p.preset,
            a.metadata AS agent_metadata,
            p.locale,
            true AS from_locale_table
     FROM clawti.alan_profile_locale p
     LEFT JOIN clawti.vibe_agent a
       ON a.workspace_key = p.workspace_key
     WHERE p.workspace_key = $1
       AND p.locale = $2
     ORDER BY CASE WHEN a.status = 'active' THEN 0 ELSE 1 END,
              p.updated_at DESC NULLS LAST,
              a.updated_at DESC NULLS LAST
     LIMIT 1`,
    [workspaceKey, locale],
  );
}

async function loadClawtiSourceProfileRow(
  workspaceKey: string,
): Promise<WorkspaceProfileRow | null> {
  return clawtiQueryOne<WorkspaceProfileRow>(
    `SELECT a.id as agent_id,
            p.identity,
            p.soul,
            p.card_data,
            p.preset,
            a.metadata AS agent_metadata,
            p.locale,
            true AS from_locale_table
     FROM clawti.alan_profile_locale p
     LEFT JOIN clawti.vibe_agent a
       ON a.workspace_key = p.workspace_key
     WHERE p.workspace_key = $1
       AND p.is_source = true
     ORDER BY CASE WHEN a.status = 'active' THEN 0 ELSE 1 END,
              p.updated_at DESC NULLS LAST,
              a.updated_at DESC NULLS LAST
     LIMIT 1`,
    [workspaceKey],
  );
}

async function loadClawtiWorkspaceProfileRow(
  workspaceKey: string,
): Promise<WorkspaceProfileRow | null> {
  return clawtiQueryOne<WorkspaceProfileRow>(
    `SELECT a.id as agent_id,
            p.identity,
            p.soul,
            p.card_data,
            p.preset,
            a.metadata AS agent_metadata,
            null::text AS locale,
            false AS from_locale_table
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

async function ensureWorkspaceProfileBootstrap(input: {
  workspaceKey: string;
  agentId: string | null;
  preset: Record<string, unknown> | null;
  agentMetadata: Record<string, unknown> | null;
  canonicalDomainProfile: DomainProfile;
  profileLocale?: string | null;
}): Promise<{
  preset: Record<string, unknown>;
  agentMetadata: Record<string, unknown> | null;
}> {
  const nextPreset = {
    ...(input.preset ?? {}),
    runtime_domain_profile: input.canonicalDomainProfile,
  };

  let nextAgentMetadata: Record<string, unknown> | null = input.agentMetadata;
  if (input.agentId) {
    nextAgentMetadata = {
      ...(input.agentMetadata ?? {}),
      domain_profile: input.canonicalDomainProfile,
    };
  }

  const presetDomain = asDomainProfile(input.preset?.runtime_domain_profile);
  if (presetDomain !== input.canonicalDomainProfile) {
    if (input.profileLocale) {
      await clawtiQuery(
        `UPDATE clawti.alan_profile_locale
         SET preset = $3::jsonb,
             updated_at = now()
         WHERE workspace_key = $1
           AND locale = $2`,
        [input.workspaceKey, input.profileLocale, JSON.stringify(nextPreset)],
      );
    } else {
      await clawtiQuery(
        `UPDATE clawti.alan_profile
         SET preset = $2::jsonb,
             updated_at = now()
         WHERE workspace_key = $1`,
        [input.workspaceKey, JSON.stringify(nextPreset)],
      );
    }
  }

  const metadataDomain = asDomainProfile(input.agentMetadata?.domain_profile);
  if (input.agentId && metadataDomain !== input.canonicalDomainProfile) {
    await clawtiQuery(
      `UPDATE clawti.vibe_agent
       SET metadata = $2::jsonb,
           updated_at = now()
       WHERE id = $1`,
      [input.agentId, JSON.stringify(nextAgentMetadata)],
    );
  }

  return {
    preset: nextPreset,
    agentMetadata: nextAgentMetadata,
  };
}

export async function loadClawtiWorkspaceProfile(
  workspaceKey: string,
  locale?: string,
): Promise<PreparedClawtiWorkspaceProfile | null> {
  const normalizedLocale = normalizeLocale(locale);
  const localizedRow = normalizedLocale
    ? await loadClawtiLocalizedProfileRow(workspaceKey, normalizedLocale)
    : null;
  const sourceRow = localizedRow?.locale
    ? localizedRow
    : await loadClawtiSourceProfileRow(workspaceKey);
  const row =
    localizedRow
    ?? sourceRow
    ?? await loadClawtiWorkspaceProfileRow(workspaceKey);
  if (!row) return null;

  const cardData: CardData = row.card_data ?? { ...DEFAULT_CARD_DATA };
  let preset = normalizeJsonObject(row.preset);
  let agentMetadata = normalizeJsonObject(row.agent_metadata);
  const localeUsed = normalizeLocale(row.locale)
    ?? resolveLegacyLocale(cardData, row.agent_metadata, normalizedLocale ?? 'en');
  const sourceLocale = normalizeLocale(sourceRow?.locale)
    ?? resolveLegacyLocale(cardData, row.agent_metadata, localeUsed);
  const domainProfile = extractExplicitDomainProfile(row.preset)
    ?? extractExplicitDomainProfile(row.agent_metadata)
    ?? extractExplicitDomainProfile(row.card_data)
    ?? 'companion_safe';
  const ensured = await ensureWorkspaceProfileBootstrap({
    workspaceKey,
    agentId: row.agent_id,
    preset,
    agentMetadata,
    canonicalDomainProfile: domainProfile,
    profileLocale: row.from_locale_table ? localeUsed : null,
  });
  preset = ensured.preset;
  agentMetadata = ensured.agentMetadata;
  const publicProfilePackageClass = extractExplicitPackageClass(row.preset)
    ?? extractExplicitPackageClass(row.card_data)
    ?? extractExplicitPackageClass(agentMetadata);
  const publicProfileExternalAgentIdentity = extractExplicitExternalAgentIdentity(row.preset)
    ?? extractExplicitExternalAgentIdentity(row.card_data)
    ?? extractExplicitExternalAgentIdentity(agentMetadata);

  return {
    identity: row.identity ?? '',
    soul: row.soul ?? '',
    cardData,
    preset,
    agentMetadata,
    domainProfile,
    publicProfilePackageClass,
    publicProfileExternalAgentIdentity,
    localeUsed,
    sourceLocale,
  };
}

export async function resolveClawtiWorkspaceDomainProfile(
  workspaceKey: string,
  locale?: string,
): Promise<DomainProfile | undefined> {
  const profile = await loadClawtiWorkspaceProfile(workspaceKey, locale);
  return profile?.domainProfile;
}

/**
 * Load character card data from clawti PG and write to workspace file.
 * Pipeline reads card-data.json internally, so we prepare it before each run.
 */
export async function prepareClawtiCardData(
  workspacePath: string,
  workspaceKey: string,
  locale?: string,
): Promise<PreparedClawtiWorkspaceProfile | null> {
  const profile = await loadClawtiWorkspaceProfile(workspaceKey, locale);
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
