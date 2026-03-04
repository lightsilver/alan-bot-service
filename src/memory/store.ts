import fs from 'node:fs';
import type Database from 'better-sqlite3';
import type {
  AffectiveTraceMemory,
  CommitmentMemory,
  EpisodeMemory,
  FactMemory,
  MemoryExtractionProfile,
  MemoryRegexRule,
  PromptMemoryContextOptions,
  StructuredMemorySnapshot,
} from './types.js';

type IngestOptions = {
  timestamp?: string;
  source?: string;
};

interface StructuredMemoryStoreOptions {
  extractionProfile?: MemoryExtractionProfile;
}

export class StructuredMemoryStore {
  private extractionProfile: MemoryExtractionProfile;

  constructor(
    private readonly db: Database.Database,
    options?: StructuredMemoryStoreOptions,
  ) {
    this.extractionProfile = sanitizeProfile(
      options?.extractionProfile ?? DEFAULT_EXTRACTION_PROFILE,
    );
  }

  setExtractionProfile(profile: MemoryExtractionProfile): void {
    this.extractionProfile = sanitizeProfile(profile);
  }

  resetExtractionProfile(): void {
    this.extractionProfile = sanitizeProfile(DEFAULT_EXTRACTION_PROFILE);
  }

  getExtractionProfile(): MemoryExtractionProfile {
    return {
      facts: copyRules(this.extractionProfile.facts),
      episodes: copyRules(this.extractionProfile.episodes),
      commitments: copyRules(this.extractionProfile.commitments),
      affective: copyRules(this.extractionProfile.affective),
    };
  }

  static loadExtractionProfile(filePath: string): MemoryExtractionProfile | null {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as MemoryExtractionProfile;
      return sanitizeProfile(raw);
    } catch {
      return null;
    }
  }

  ingest(content: string, options?: IngestOptions): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    const now = options?.timestamp ?? new Date().toISOString();
    const source = options?.source ?? 'memory_adapter';

    const tagged = parseTaggedMemory(trimmed);
    if (tagged) {
      this.ingestTagged(tagged, now, source);
      return;
    }

    const episode = extractEpisodeFromProfile(trimmed, this.extractionProfile);
    this.addEpisode(trimmed, {
      source,
      createdAt: now,
      salience: episode?.salience ?? 0.55,
      tags: mergeTags(['conversation'], episode?.tags),
    });

    const profileFact = extractFactFromProfile(trimmed, this.extractionProfile, now);
    const fact = profileFact ?? extractFact(trimmed);
    if (fact) {
      this.upsertFact(fact.key, fact.value, {
        source,
        updatedAt: now,
        confidence: 0.72,
        expiresAt: profileFact?.expiresAt ?? null,
      });
    }

    const commitmentDue = parseCommitmentDue(trimmed, now);
    const profileCommitment = extractCommitmentFromProfile(
      trimmed,
      this.extractionProfile,
      now,
    );
    if (profileCommitment || looksLikeCommitment(trimmed)) {
      this.addCommitment(trimmed, {
        source,
        createdAt: now,
        dueAt: profileCommitment?.dueAt ?? commitmentDue,
      });
    }

    const affective = extractAffectiveFromProfile(trimmed, this.extractionProfile)
      ?? extractAffectiveTrace(trimmed);
    if (affective) {
      this.addAffectiveTrace(affective.emotion, affective.summary, {
        source,
        createdAt: now,
        intensity: affective.intensity,
        valence: affective.valence,
      });
    }
  }

  upsertFact(
    key: string,
    value: string,
    options?: {
      confidence?: number;
      source?: string;
      updatedAt?: string;
      expiresAt?: string | null;
    },
  ): void {
    const now = options?.updatedAt ?? new Date().toISOString();
    this.db.prepare(`
      INSERT INTO companion_facts (key, value, confidence, source, updated_at, expires_at)
      VALUES (@key, @value, @confidence, @source, @updated_at, @expires_at)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        confidence = excluded.confidence,
        source = excluded.source,
        updated_at = excluded.updated_at,
        expires_at = excluded.expires_at
    `).run({
      key,
      value,
      confidence: clamp(options?.confidence ?? 0.7, 0, 1),
      source: options?.source ?? null,
      updated_at: now,
      expires_at: options?.expiresAt ?? null,
    });
  }

  addEpisode(
    summary: string,
    options?: {
      salience?: number;
      tags?: string[];
      source?: string;
      createdAt?: string;
    },
  ): void {
    this.db.prepare(`
      INSERT INTO companion_episodes (summary, salience, tags, created_at, source)
      VALUES (@summary, @salience, @tags, @created_at, @source)
    `).run({
      summary,
      salience: clamp(options?.salience ?? 0.5, 0, 1),
      tags: JSON.stringify(options?.tags ?? []),
      created_at: options?.createdAt ?? new Date().toISOString(),
      source: options?.source ?? null,
    });
  }

  addAffectiveTrace(
    emotion: string,
    summary: string,
    options?: {
      valence?: number;
      intensity?: number;
      source?: string;
      createdAt?: string;
    },
  ): void {
    this.db.prepare(`
      INSERT INTO companion_affective_traces (
        emotion, valence, intensity, summary, created_at, source
      ) VALUES (
        @emotion, @valence, @intensity, @summary, @created_at, @source
      )
    `).run({
      emotion,
      valence: clamp(options?.valence ?? 0, -1, 1),
      intensity: clamp(options?.intensity ?? 0.5, 0, 1),
      summary,
      created_at: options?.createdAt ?? new Date().toISOString(),
      source: options?.source ?? null,
    });
  }

  addCommitment(
    content: string,
    options?: {
      dueAt?: string | null;
      source?: string;
      createdAt?: string;
    },
  ): void {
    this.db.prepare(`
      INSERT INTO companion_commitments (content, due_at, status, created_at, source)
      VALUES (@content, @due_at, 'open', @created_at, @source)
    `).run({
      content,
      due_at: options?.dueAt ?? null,
      created_at: options?.createdAt ?? new Date().toISOString(),
      source: options?.source ?? null,
    });
  }

  getDueCommitments(nowIso: string, limit = 5): CommitmentMemory[] {
    const rows = this.db.prepare(`
      SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
      FROM companion_commitments
      WHERE status = 'open'
        AND due_at IS NOT NULL
        AND due_at <= @now
      ORDER BY due_at ASC
      LIMIT @limit
    `).all({
      now: nowIso,
      limit,
    }) as CommitmentMemory[];
    return rows;
  }

  getDueCommitmentsForReminder(
    nowIso: string,
    limit = 5,
    cooldownHours = 6,
  ): CommitmentMemory[] {
    const nowMs = new Date(nowIso).getTime();
    return this.getDueCommitments(nowIso, limit).filter((item) => {
      if (!item.last_reminded_at) return true;
      const remindedMs = new Date(item.last_reminded_at).getTime();
      if (!Number.isFinite(remindedMs) || !Number.isFinite(nowMs)) return true;
      const elapsedHours = (nowMs - remindedMs) / 3_600_000;
      return elapsedHours >= cooldownHours;
    });
  }

  markCommitmentReminded(id: number, remindedAt: string): void {
    this.db.prepare(`
      UPDATE companion_commitments
      SET last_reminded_at = @reminded_at
      WHERE id = @id
    `).run({ id, reminded_at: remindedAt });
  }

  setCommitmentStatus(
    id: number,
    status: CommitmentMemory['status'],
    completedAt?: string,
  ): boolean {
    if (status === 'open') {
      const result = this.db.prepare(`
        UPDATE companion_commitments
        SET status = 'open',
            completed_at = NULL
        WHERE id = @id
      `).run({ id });
      return result.changes > 0;
    }

    const result = this.db.prepare(`
      UPDATE companion_commitments
      SET status = @status,
          completed_at = @completed_at
      WHERE id = @id
    `).run({
      id,
      status,
      completed_at: completedAt ?? new Date().toISOString(),
    });
    return result.changes > 0;
  }

  getCommitmentById(id: number): CommitmentMemory | null {
    const row = this.db.prepare(`
      SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
      FROM companion_commitments
      WHERE id = @id
    `).get({ id }) as CommitmentMemory | undefined;
    return row ?? null;
  }

  listCommitments(options?: {
    status?: CommitmentMemory['status'] | 'all';
    limit?: number;
  }): CommitmentMemory[] {
    const status = options?.status ?? 'all';
    const limit = options?.limit ?? 50;
    if (status === 'all') {
      return this.db.prepare(`
        SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
        FROM companion_commitments
        ORDER BY
          CASE WHEN due_at IS NULL THEN 1 ELSE 0 END ASC,
          due_at ASC,
          created_at DESC
        LIMIT @limit
      `).all({ limit }) as CommitmentMemory[];
    }
    return this.db.prepare(`
      SELECT id, content, due_at, status, created_at, completed_at, source, last_reminded_at
      FROM companion_commitments
      WHERE status = @status
      ORDER BY
        CASE WHEN due_at IS NULL THEN 1 ELSE 0 END ASC,
        due_at ASC,
        created_at DESC
      LIMIT @limit
    `).all({
      status,
      limit,
    }) as CommitmentMemory[];
  }

  autoCloseCommitmentFromUserMessage(
    content: string,
    options?: {
      nowIso?: string;
      limit?: number;
    },
  ): CommitmentMemory | null {
    const trimmed = content.trim();
    if (!trimmed) return null;
    if (!looksLikeCompletionIntent(trimmed)) return null;
    if (looksLikeFutureIntent(trimmed)) return null;

    const nowIso = options?.nowIso ?? new Date().toISOString();
    const open = this.listCommitments({
      status: 'open',
      limit: options?.limit ?? 20,
    });
    if (open.length === 0) return null;

    const userTokens = extractKeywordTokens(trimmed);
    let candidate: CommitmentMemory | null = null;
    let bestScore = -1;

    for (const item of open) {
      const score = scoreCommitmentMatch(item, userTokens, nowIso);
      if (score > bestScore) {
        bestScore = score;
        candidate = item;
        continue;
      }
      if (score === bestScore && candidate && compareDuePriority(item, candidate) < 0) {
        candidate = item;
      }
    }

    const minScore = userTokens.size > 0 ? 1 : 2;
    if (bestScore < minScore) {
      if (open.length === 1) {
        candidate = open[0];
      } else {
        return null;
      }
    }

    if (!candidate) return null;
    const updated = this.setCommitmentStatus(candidate.id, 'done', nowIso);
    if (!updated) return null;
    return this.getCommitmentById(candidate.id);
  }

  listFacts(options?: {
    limit?: number;
    includeExpired?: boolean;
    nowIso?: string;
  }): FactMemory[] {
    const limit = normalizeLimit(options?.limit, 200, 6);
    const nowIso = options?.nowIso ?? new Date().toISOString();
    if (options?.includeExpired) {
      return this.db.prepare(`
        SELECT id, key, value, confidence, source, updated_at, expires_at
        FROM companion_facts
        ORDER BY confidence DESC, updated_at DESC
        LIMIT @limit
      `).all({ limit }) as FactMemory[];
    }
    return this.db.prepare(`
      SELECT id, key, value, confidence, source, updated_at, expires_at
      FROM companion_facts
      WHERE expires_at IS NULL OR expires_at > @now
      ORDER BY confidence DESC, updated_at DESC
      LIMIT @limit
    `).all({
      now: nowIso,
      limit,
    }) as FactMemory[];
  }

  listEpisodes(options?: {
    limit?: number;
    markRecalled?: boolean;
    recalledAt?: string;
  }): EpisodeMemory[] {
    const limit = normalizeLimit(options?.limit, 200, 4);
    const rows = this.db.prepare(`
      SELECT id, summary, salience, tags, created_at, last_recalled_at, source
      FROM companion_episodes
      ORDER BY salience DESC, created_at DESC
      LIMIT @limit
    `).all({ limit }) as Array<{
      id: number;
      summary: string;
      salience: number;
      tags: string | null;
      created_at: string;
      last_recalled_at: string | null;
      source: string | null;
    }>;
    const episodes: EpisodeMemory[] = rows.map((row) => ({
      ...row,
      tags: parseTags(row.tags),
    }));

    if (options?.markRecalled && episodes.length > 0) {
      const recalledAt = options.recalledAt ?? new Date().toISOString();
      const markStmt = this.db.prepare(`
        UPDATE companion_episodes
        SET last_recalled_at = @recalled_at
        WHERE id = @id
      `);
      for (const episode of episodes) {
        markStmt.run({ id: episode.id, recalled_at: recalledAt });
        episode.last_recalled_at = recalledAt;
      }
    }

    return episodes;
  }

  listAffectiveTraces(options?: {
    limit?: number;
  }): AffectiveTraceMemory[] {
    const limit = normalizeLimit(options?.limit, 200, 3);
    return this.db.prepare(`
      SELECT id, emotion, valence, intensity, summary, created_at, source
      FROM companion_affective_traces
      ORDER BY created_at DESC
      LIMIT @limit
    `).all({ limit }) as AffectiveTraceMemory[];
  }

  getStructuredSnapshot(options?: {
    factLimit?: number;
    episodeLimit?: number;
    affectiveLimit?: number;
    commitmentLimit?: number;
    includeExpiredFacts?: boolean;
    markEpisodeRecalled?: boolean;
    nowIso?: string;
  }): StructuredMemorySnapshot {
    const nowIso = options?.nowIso ?? new Date().toISOString();
    const facts = this.listFacts({
      limit: options?.factLimit,
      includeExpired: options?.includeExpiredFacts,
      nowIso,
    });
    const episodes = this.listEpisodes({
      limit: options?.episodeLimit,
      markRecalled: options?.markEpisodeRecalled,
      recalledAt: nowIso,
    });
    const affective = this.listAffectiveTraces({
      limit: options?.affectiveLimit,
    });
    const commitments = this.listCommitments({
      status: 'open',
      limit: normalizeLimit(options?.commitmentLimit, 200, 3),
    });
    return {
      facts,
      episodes,
      affective,
      commitments,
    };
  }

  getPromptContext(options?: PromptMemoryContextOptions): string {
    const snapshot = this.getStructuredSnapshot({
      factLimit: options?.factLimit,
      episodeLimit: options?.episodeLimit,
      affectiveLimit: options?.affectiveLimit,
      commitmentLimit: options?.commitmentLimit,
      markEpisodeRecalled: true,
    });
    const { facts, episodes, affective, commitments } = snapshot;

    if (
      facts.length === 0
      && episodes.length === 0
      && affective.length === 0
      && commitments.length === 0
    ) {
      return '';
    }

    const sections: string[] = ['## Companion Memory Snapshot'];

    if (facts.length > 0) {
      sections.push('### Facts');
      for (const fact of facts) {
        sections.push(`- ${fact.key}: ${fact.value}`);
      }
    }

    if (episodes.length > 0) {
      sections.push('### Shared Episodes');
      for (const episode of episodes) {
        const tags = episode.tags;
        const tagPart = tags.length > 0 ? ` [${tags.join(', ')}]` : '';
        sections.push(`- ${episode.summary}${tagPart}`);
      }
    }

    if (affective.length > 0) {
      sections.push('### Affective Traces');
      for (const item of affective) {
        sections.push(`- ${item.emotion}(${item.intensity.toFixed(2)}): ${item.summary}`);
      }
    }

    if (commitments.length > 0) {
      sections.push('### Open Commitments');
      for (const item of commitments) {
        sections.push(`- ${item.content}${item.due_at ? ` (due: ${item.due_at})` : ''}`);
      }
    }

    return sections.join('\n');
  }

  private ingestTagged(
    tagged: { type: string; attrs: Record<string, string>; body: string },
    now: string,
    source: string,
  ): void {
    if (tagged.type === 'fact') {
      const key = tagged.attrs.key ?? tagged.body.split(':')[0]?.trim() ?? 'fact';
      const inferredValue = tagged.body.split(':').slice(1).join(':').trim();
      const value = tagged.attrs.value ?? (inferredValue || tagged.body);
      this.upsertFact(key, value, {
        source,
        updatedAt: now,
        confidence: clamp(Number(tagged.attrs.confidence ?? 0.8), 0, 1),
      });
      return;
    }
    if (tagged.type === 'commitment') {
      const due = tagged.attrs.due ?? parseCommitmentDue(tagged.body, now);
      this.addCommitment(tagged.body, { source, createdAt: now, dueAt: due });
      return;
    }
    if (tagged.type === 'affective') {
      this.addAffectiveTrace(
        tagged.attrs.emotion ?? 'mixed',
        tagged.body,
        {
          source,
          createdAt: now,
          intensity: clamp(Number(tagged.attrs.intensity ?? 0.6), 0, 1),
          valence: clamp(Number(tagged.attrs.valence ?? 0), -1, 1),
        },
      );
      return;
    }
    this.addEpisode(tagged.body, {
      source,
      createdAt: now,
      salience: clamp(Number(tagged.attrs.salience ?? 0.6), 0, 1),
      tags: splitTags(tagged.attrs.tags),
    });
  }
}

const DEFAULT_EXTRACTION_PROFILE: MemoryExtractionProfile = {
  facts: [
    { pattern: '用户(?:叫|名叫|名字是)\\s*([^\\s，。]+)', flags: 'i', key: 'user.name', valueGroup: 1 },
    { pattern: "user(?:'s)? name is ([a-zA-Z][a-zA-Z -]{0,30})", flags: 'i', key: 'user.name', valueGroup: 1 },
    { pattern: '用户喜欢([^，。]+)', flags: 'i', key: 'user.likes', valueGroup: 1 },
    { pattern: 'user likes ([^.,;]+)', flags: 'i', key: 'user.likes', valueGroup: 1 },
  ],
  commitments: [
    { pattern: '明天|tomorrow', flags: 'i' },
    { pattern: '下周|next week', flags: 'i' },
    { pattern: '今晚|tonight', flags: 'i' },
    { pattern: '答应|记得|提醒|会去|promise|remember to|deadline|面试', flags: 'i' },
  ],
  affective: [
    { pattern: '开心|高兴|安心|warm|happy|relieved', flags: 'i', emotion: 'joy', intensity: 0.6, valence: 0.7 },
    { pattern: '难过|失落|想你|担心|sad|miss|anxious', flags: 'i', emotion: 'longing', intensity: 0.65, valence: -0.2 },
  ],
};

function sanitizeProfile(profile: MemoryExtractionProfile): MemoryExtractionProfile {
  return {
    facts: sanitizeRules(profile.facts),
    episodes: sanitizeRules(profile.episodes),
    commitments: sanitizeRules(profile.commitments),
    affective: sanitizeRules(profile.affective),
  };
}

function sanitizeRules(rules: MemoryRegexRule[] | undefined): MemoryRegexRule[] | undefined {
  if (!Array.isArray(rules)) return undefined;
  return rules
    .filter((rule): rule is MemoryRegexRule => typeof rule?.pattern === 'string' && rule.pattern.length > 0)
    .map((rule) => ({
      pattern: rule.pattern,
      flags: typeof rule.flags === 'string' ? rule.flags : undefined,
      key: typeof rule.key === 'string' ? rule.key : undefined,
      valueGroup: typeof rule.valueGroup === 'number' ? rule.valueGroup : undefined,
      emotion: typeof rule.emotion === 'string' ? rule.emotion : undefined,
      intensity: typeof rule.intensity === 'number' ? rule.intensity : undefined,
      valence: typeof rule.valence === 'number' ? rule.valence : undefined,
      priority: typeof rule.priority === 'number' ? rule.priority : undefined,
      ttlHours: typeof rule.ttlHours === 'number' ? rule.ttlHours : undefined,
      salience: typeof rule.salience === 'number' ? rule.salience : undefined,
      tags: Array.isArray(rule.tags)
        ? rule.tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0)
        : undefined,
    }));
}

function copyRules(
  rules: MemoryRegexRule[] | undefined,
): MemoryRegexRule[] | undefined {
  return rules?.map((rule) => ({ ...rule }));
}

function compileRule(rule: MemoryRegexRule): RegExp | null {
  try {
    return new RegExp(rule.pattern, rule.flags ?? '');
  } catch {
    return null;
  }
}

function extractFactFromProfile(
  content: string,
  profile: MemoryExtractionProfile,
  referenceNowIso: string,
): { key: string; value: string; expiresAt?: string | null } | null {
  let best: {
    key: string;
    value: string;
    priority: number;
    matchedChars: number;
    ttlHours?: number;
  } | null = null;

  for (const rule of profile.facts ?? []) {
    const regex = compileRule(rule);
    if (!regex) continue;
    const match = content.match(regex);
    if (!match) continue;
    const key = rule.key ?? 'fact';
    const group = rule.valueGroup ?? 1;
    const value = (match[group] ?? '').trim();
    if (!value) continue;
    const candidate = {
      key,
      value,
      priority: rule.priority ?? 0,
      matchedChars: (match[0] ?? '').length,
      ttlHours: rule.ttlHours,
    };
    if (!best) {
      best = candidate;
      continue;
    }
    if (candidate.priority > best.priority) {
      best = candidate;
      continue;
    }
    if (
      candidate.priority === best.priority
      && candidate.matchedChars > best.matchedChars
    ) {
      best = candidate;
    }
  }

  if (!best) return null;
  return {
    key: best.key,
    value: best.value,
    expiresAt: calculateExpiresAt(best.ttlHours, referenceNowIso),
  };
}

function extractEpisodeFromProfile(
  content: string,
  profile: MemoryExtractionProfile,
): { salience?: number; tags?: string[] } | null {
  let best: {
    salience?: number;
    tags?: string[];
    priority: number;
    matchedChars: number;
  } | null = null;
  for (const rule of profile.episodes ?? []) {
    const regex = compileRule(rule);
    if (!regex) continue;
    const match = content.match(regex);
    if (!match) continue;
    const candidate = {
      salience: clamp(rule.salience ?? 0.65, 0, 1),
      tags: rule.tags,
      priority: rule.priority ?? 0,
      matchedChars: (match[0] ?? '').length,
    };
    if (!best) {
      best = candidate;
      continue;
    }
    if (candidate.priority > best.priority) {
      best = candidate;
      continue;
    }
    if (
      candidate.priority === best.priority
      && candidate.matchedChars > best.matchedChars
    ) {
      best = candidate;
    }
  }
  return best
    ? {
        salience: best.salience,
        tags: best.tags,
      }
    : null;
}

function extractCommitmentFromProfile(
  content: string,
  profile: MemoryExtractionProfile,
  referenceNowIso: string,
): { dueAt: string | null } | null {
  let matched: { priority: number; matchedChars: number } | null = null;
  for (const rule of profile.commitments ?? []) {
    const regex = compileRule(rule);
    if (!regex) continue;
    const found = content.match(regex);
    if (!found) continue;
    const candidate = {
      priority: rule.priority ?? 0,
      matchedChars: (found[0] ?? '').length,
    };
    if (!matched) {
      matched = candidate;
      continue;
    }
    if (candidate.priority > matched.priority) {
      matched = candidate;
      continue;
    }
    if (
      candidate.priority === matched.priority
      && candidate.matchedChars > matched.matchedChars
    ) {
      matched = candidate;
    }
  }
  if (!matched) return null;
  return { dueAt: parseCommitmentDue(content, referenceNowIso) };
}

function extractAffectiveFromProfile(
  content: string,
  profile: MemoryExtractionProfile,
): { emotion: string; summary: string; intensity: number; valence: number } | null {
  let best: {
    emotion: string;
    intensity: number;
    valence: number;
    priority: number;
    matchedChars: number;
  } | null = null;
  for (const rule of profile.affective ?? []) {
    const regex = compileRule(rule);
    if (!regex) continue;
    const found = content.match(regex);
    if (!found) continue;
    const candidate = {
      emotion: rule.emotion ?? 'mixed',
      intensity: clamp(rule.intensity ?? 0.6, 0, 1),
      valence: clamp(rule.valence ?? 0, -1, 1),
      priority: rule.priority ?? 0,
      matchedChars: (found[0] ?? '').length,
    };
    if (!best) {
      best = candidate;
      continue;
    }
    if (candidate.priority > best.priority) {
      best = candidate;
      continue;
    }
    if (
      candidate.priority === best.priority
      && candidate.matchedChars > best.matchedChars
    ) {
      best = candidate;
    }
  }
  if (!best) return null;
  return {
    emotion: best.emotion,
    summary: content,
    intensity: best.intensity,
    valence: best.valence,
  };
}

function parseTaggedMemory(
  content: string,
): { type: string; attrs: Record<string, string>; body: string } | null {
  const match = content.match(/^\[(fact|episode|affective|commitment)([^\]]*)\]\s*([\s\S]+)$/i);
  if (!match) return null;
  const type = match[1].toLowerCase();
  const attrsRaw = (match[2] ?? '').trim();
  const body = (match[3] ?? '').trim();
  const attrs: Record<string, string> = {};
  for (const token of attrsRaw.split(/\s+/).filter(Boolean)) {
    const [key, ...rest] = token.split('=');
    if (!key || rest.length === 0) continue;
    attrs[key.toLowerCase()] = rest.join('=').trim();
  }
  return { type, attrs, body };
}

function parseTags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
  } catch {
    return [];
  }
  return [];
}

function splitTags(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function mergeTags(...groups: Array<string[] | undefined>): string[] {
  const seen = new Set<string>();
  for (const group of groups) {
    for (const tag of group ?? []) {
      const normalized = tag.trim();
      if (!normalized) continue;
      seen.add(normalized);
    }
  }
  return Array.from(seen);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function normalizeLimit(
  value: number | undefined,
  max: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  const normalized = Math.floor(value ?? fallback);
  return Math.min(Math.max(normalized, 0), max);
}

function calculateExpiresAt(
  ttlHours: number | undefined,
  referenceNowIso: string,
): string | null {
  const hours = ttlHours ?? 0;
  if (!Number.isFinite(hours) || hours <= 0) {
    return null;
  }
  const baseMs = new Date(referenceNowIso).getTime();
  if (!Number.isFinite(baseMs)) {
    return null;
  }
  return new Date(baseMs + hours * 3_600_000).toISOString();
}

function extractFact(content: string): { key: string; value: string } | null {
  const zhName = content.match(/用户(?:叫|名叫|名字是)\s*([^\s，。]+)/);
  if (zhName) return { key: 'user.name', value: zhName[1] };

  const zhLike = content.match(/用户喜欢([^，。]+)/);
  if (zhLike) return { key: 'user.likes', value: zhLike[1].trim() };

  const enName = content.match(/\buser(?:'s)? name is ([a-zA-Z][a-zA-Z -]{0,30})/i);
  if (enName) return { key: 'user.name', value: enName[1].trim() };

  const enLike = content.match(/\buser likes ([^.,;]+)/i);
  if (enLike) return { key: 'user.likes', value: enLike[1].trim() };

  return null;
}

function looksLikeCommitment(content: string): boolean {
  return /答应|记得|提醒|明天|下周|会去|promise|remember to|tomorrow|next week|deadline|面试/i
    .test(content);
}

function parseCommitmentDue(content: string, nowIso: string): string | null {
  const isoMatch = content.match(/\b(20\d{2}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?Z?)?)\b/);
  if (isoMatch) {
    const parsed = new Date(isoMatch[1]);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  const now = new Date(nowIso);
  if (/明天|tomorrow/i.test(content)) {
    return new Date(now.getTime() + 24 * 3600_000).toISOString();
  }
  if (/下周|next week/i.test(content)) {
    return new Date(now.getTime() + 7 * 24 * 3600_000).toISOString();
  }
  if (/今晚|tonight/i.test(content)) {
    const due = new Date(now);
    due.setHours(20, 0, 0, 0);
    if (due.getTime() <= now.getTime()) {
      due.setDate(due.getDate() + 1);
    }
    return due.toISOString();
  }
  return null;
}

function extractAffectiveTrace(
  content: string,
): { emotion: string; summary: string; intensity: number; valence: number } | null {
  if (/开心|高兴|安心|warm|happy|relieved/i.test(content)) {
    return { emotion: 'joy', summary: content, intensity: 0.6, valence: 0.7 };
  }
  if (/难过|失落|想你|担心|sad|miss|anxious/i.test(content)) {
    return { emotion: 'longing', summary: content, intensity: 0.65, valence: -0.2 };
  }
  return null;
}

function looksLikeCompletionIntent(content: string): boolean {
  return /完成了|完成啦|搞定了|处理好了|结束了|做完了|面试(完了|结束|搞定)|我去了|我做了|i did it|already did|done\b|finished\b|completed\b|handled\b|sorted\b|went to/i
    .test(content);
}

function looksLikeFutureIntent(content: string): boolean {
  return /明天|下周|稍后|待会|等会|一会|会去|会做|will\b|tomorrow|next week|later|soon|remind me/i
    .test(content);
}

function compareDuePriority(a: CommitmentMemory, b: CommitmentMemory): number {
  const ad = a.due_at ? new Date(a.due_at).getTime() : Number.POSITIVE_INFINITY;
  const bd = b.due_at ? new Date(b.due_at).getTime() : Number.POSITIVE_INFINITY;
  if (ad !== bd) return ad - bd;
  return a.id - b.id;
}

function scoreCommitmentMatch(
  item: CommitmentMemory,
  userTokens: Set<string>,
  nowIso: string,
): number {
  const commitmentTokens = extractKeywordTokens(item.content);
  let score = 0;
  for (const token of userTokens) {
    if (commitmentTokens.has(token)) {
      score += token.length >= 4 ? 2 : 1;
    }
  }

  if (item.due_at) {
    const dueMs = new Date(item.due_at).getTime();
    const nowMs = new Date(nowIso).getTime();
    if (Number.isFinite(dueMs) && Number.isFinite(nowMs)) {
      if (dueMs <= nowMs) score += 0.75;
      if (dueMs <= nowMs + 24 * 3_600_000) score += 0.25;
    }
  }
  return score;
}

function extractKeywordTokens(content: string): Set<string> {
  const tokens = new Set<string>();
  const latinStopwords = new Set([
    'the',
    'and',
    'just',
    'that',
    'this',
    'then',
    'with',
    'from',
    'have',
    'will',
    'done',
    'already',
  ]);
  const zhStopwords = new Set([
    '已经',
    '今天',
    '刚刚',
    '然后',
    '现在',
    '真的',
    '一下',
  ]);

  const matches = content.match(/[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}/gi) ?? [];
  for (const raw of matches) {
    if (/[\u4e00-\u9fff]/.test(raw)) {
      const phrase = raw.trim();
      if (!phrase || zhStopwords.has(phrase)) continue;
      if (phrase.length >= 2) {
        tokens.add(phrase);
        for (let i = 0; i < phrase.length - 1; i++) {
          tokens.add(phrase.slice(i, i + 2));
        }
      }
      continue;
    }

    const token = raw.toLowerCase();
    if (latinStopwords.has(token)) continue;
    tokens.add(token);
  }

  return tokens;
}
