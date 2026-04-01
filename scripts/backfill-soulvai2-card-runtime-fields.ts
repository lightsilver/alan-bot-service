import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { enrichAlanCardWithBehavior } from '../src/card-import/behavior-contract.js';
import { resolveSoulvai2CliConfig } from './_soulvai2-pg-cli.js';

type EmotionDials = {
  intensity: number;
  resilience: number;
  expressiveness: number;
  restraint: number;
};

type PackageSeed = {
  name: string;
  data: Record<string, unknown>;
};

type BriefSeed = {
  title: string;
  block: string;
  description: string;
  occupation: string;
  personality: string;
  world: string;
  proactiveEnabled: boolean;
  growthEnabled: boolean;
};

type TargetRow = {
  workspace_key: string;
  agent_id: string;
  is_public: boolean;
  mode: string | null;
  card_source: string | null;
  character_name: string | null;
  identity: string | null;
  soul: string | null;
  profile_card_data: Record<string, unknown>;
  source_locale: string | null;
  source_locale_card_data: Record<string, unknown> | null;
};

type ExistingWiRow = {
  id: string;
  locale: string | null;
  keys: unknown;
  content: string;
  constant: boolean | null;
  enabled: boolean | null;
};

type ExistingAlanWiEntry = {
  id: string;
  keys: string[];
  content: string;
  constant: boolean;
  enabled: boolean;
  embedding: null;
};

type CardsTxtSupplementApplier = (
  input: Record<string, unknown>,
) => Record<string, unknown>;

const DEFAULT_RELATIONSHIP_CONTEXT = {
  xp: 0,
  level: 1,
  effective_level: 1,
  warmth_boosted: false,
  installed_skills: [] as string[],
  active_scenario: null as null,
};

const DEFAULT_EMOTION_DIALS: EmotionDials = {
  intensity: 50,
  resilience: 50,
  expressiveness: 50,
  restraint: 50,
};

const BEHAVIOR_KEYS = [
  'behavior:core',
  'behavior:need-model',
  'behavior:proactive-model',
  'behavior:relationship-progression',
];

const CURATED_EMOTION_SEEDS = new Map<string, EmotionDials>([
  ['lyra', { intensity: 55, resilience: 60, expressiveness: 58, restraint: 48 }],
  ['莱拉', { intensity: 55, resilience: 60, expressiveness: 58, restraint: 48 }],
  ['linwan', { intensity: 68, resilience: 74, expressiveness: 61, restraint: 42 }],
  ['林挽', { intensity: 68, resilience: 74, expressiveness: 61, restraint: 42 }],
  ['林婉', { intensity: 68, resilience: 74, expressiveness: 61, restraint: 42 }],
  ['roxy', { intensity: 70, resilience: 60, expressiveness: 75, restraint: 35 }],
  ['洛克希', { intensity: 70, resilience: 60, expressiveness: 75, restraint: 35 }],
  ['苏清禾', { intensity: 63, resilience: 66, expressiveness: 68, restraint: 56 }],
  ['顾时礼', { intensity: 58, resilience: 72, expressiveness: 44, restraint: 72 }],
  ['gushili', { intensity: 58, resilience: 72, expressiveness: 44, restraint: 72 }],
  ['leon', { intensity: 61, resilience: 70, expressiveness: 46, restraint: 74 }],
  ['silvanus', { intensity: 64, resilience: 82, expressiveness: 52, restraint: 68 }],
]);

function resolveSoulvai2ReferenceRoot(): string {
  const candidates = [
    process.env.SOULVAI2_REFERENCE_ROOT,
    '/Users/lightsilver/workspace/soulvai2',
    '/root/p/soulvai2',
  ].filter((value): value is string => typeof value === 'string' && value.trim().length > 0);

  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'cards'))
      && fs.existsSync(path.join(candidate, 'cards.txt'))
    ) {
      return candidate;
    }
  }

  throw new Error(
    `Unable to resolve soulvai2 reference root. Checked: ${candidates.join(', ')}`
  );
}

async function loadCardsTxtSupplementApplier(
  soulvai2ReferenceRoot: string,
): Promise<CardsTxtSupplementApplier> {
  const helperPath = path.join(
    soulvai2ReferenceRoot,
    'src/lib/cards-txt-supplement.ts',
  );
  const module = await import(pathToFileURL(helperPath).href) as {
    applyCardsTxtAuthoringSupplement?: CardsTxtSupplementApplier;
  };
  if (typeof module.applyCardsTxtAuthoringSupplement !== 'function') {
    throw new Error(
      `cards.txt supplement helper not found at ${helperPath}`,
    );
  }
  return module.applyCardsTxtAuthoringSupplement;
}

function parseArgs(argv: string[]) {
  let latest = 200;
  let dryRun = false;

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg.startsWith('--latest=')) {
      const parsed = Number.parseInt(arg.slice('--latest='.length), 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        latest = parsed;
      }
    }
  }

  return { latest, dryRun };
}

function normalizeName(value: string | null | undefined): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '')
    .trim();
}

function normalizeLocale(value: unknown): 'zh' | 'en' {
  if (typeof value === 'string' && value.trim().toLowerCase().startsWith('zh')) {
    return 'zh';
  }
  return 'en';
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

function asBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function registerSeed<T>(map: Map<string, T>, names: Iterable<string>, seed: T) {
  for (const name of names) {
    const normalized = normalizeName(name);
    if (normalized) {
      map.set(normalized, seed);
    }
  }
}

function candidateNamesFromHeading(heading: string): string[] {
  const names = new Set<string>();
  const stripped = heading.replace(/^\d+\.\s*/, '').split('——')[0]?.trim() ?? '';
  if (stripped) names.add(stripped);

  for (const match of heading.matchAll(/\(([^)]+)\)/g)) {
    if (match[1]) names.add(match[1].trim());
  }
  for (const match of heading.matchAll(/[\u4e00-\u9fff]{2,}/g)) {
    names.add(match[0].trim());
  }
  for (const match of heading.matchAll(/[A-Za-z][A-Za-z .'\-]{1,}/g)) {
    names.add(match[0].trim());
  }

  return [...names].filter(Boolean);
}

function buildPackageSeedMap(cardsDir: string): Map<string, PackageSeed> {
  const map = new Map<string, PackageSeed>();
  for (const file of fs.readdirSync(cardsDir)) {
    if (!file.endsWith('.json')) continue;
    const fullPath = path.join(cardsDir, file);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as {
      data?: Record<string, unknown>;
    };
    const data = parsed.data;
    const name = asString(data?.name);
    if (!name) continue;

    const seed: PackageSeed = { name, data };
    registerSeed(map, [name], seed);

    if (normalizeName(name) === 'roxy') {
      registerSeed(map, ['洛克希'], seed);
    }
    if (normalizeName(name) === 'lyra') {
      registerSeed(map, ['莱拉'], seed);
    }
    if (normalizeName(name) === normalizeName('林婉')) {
      registerSeed(map, ['林挽', '林婉', 'Lin Wan'], seed);
    }
  }
  return map;
}

function extractSection(block: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = block.match(new RegExp(`【${escaped}[:：][^】]*】([\\s\\S]*?)(?=\\n【|---|$)`));
  if (!match?.[1]) return '';
  return match[1]
    .replace(/^\s*[-•]\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractIdentityFallback(identity: string | null | undefined): {
  intro: string;
  personality: string;
  occupation: string;
  world: string;
} {
  const source = (identity ?? '').trim();
  if (!source) {
    return { intro: '', personality: '', occupation: '', world: '' };
  }

  const intro = source
    .replace(/^#.*$/m, '')
    .split(/\n##\s+/)[0]
    ?.trim() ?? '';

  const pickBullet = (label: string) => {
    const match = source.match(new RegExp(`-\\s*${label}:\\s*(.+)`));
    return match?.[1]?.trim() ?? '';
  };

  return {
    intro,
    personality: pickBullet('Personality'),
    occupation: pickBullet('Occupation'),
    world: pickBullet('World'),
  };
}

function stableSerialize(value: unknown): string {
  const normalize = (input: unknown): unknown => {
    if (Array.isArray(input)) {
      return input.map((item) => normalize(item));
    }
    if (input && typeof input === 'object') {
      return Object.fromEntries(
        Object.entries(input as Record<string, unknown>)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, val]) => [key, normalize(val)]),
      );
    }
    return input ?? null;
  };

  return JSON.stringify(normalize(value));
}

function buildBriefSeedMap(cardsTxtPath: string): Map<string, BriefSeed> {
  const text = fs.readFileSync(cardsTxtPath, 'utf8');
  const blocks = (
    text.match(/\d+\.\s+[\s\S]*?(?=(?:\d+\.\s+[^\n]+?——)|$)/g) ?? []
  )
    .map((block) => block.trim())
    .filter(Boolean);
  const map = new Map<string, BriefSeed>();

  for (const block of blocks) {
    const heading = block.split('\n')[0]?.trim() ?? '';
    if (!heading) continue;
    const names = candidateNamesFromHeading(heading);
    if (names.length === 0) continue;

    const beforeOccupation = block.split(/【职业[:：]/)[0]?.trim() ?? block;
    const occupation = extractSection(block, '职业');
    const personality = extractSection(block, '性格');
    const world = extractSection(block, '世界观');
    const description = [
      beforeOccupation.replace(heading, '').trim(),
      occupation,
      personality,
      world,
    ]
      .filter(Boolean)
      .join('\n\n')
      .trim();

    const seed: BriefSeed = {
      title: heading,
      block,
      description,
      occupation,
      personality,
      world,
      proactiveEnabled: /主动触发|Proactive Trigger/i.test(block),
      growthEnabled: /关系演进轨迹|Relationship Evolution/i.test(block),
    };
    registerSeed(map, names, seed);
  }

  return map;
}

function inferDetectedLanguage(
  current: Record<string, unknown>,
  packageSeed?: PackageSeed,
  briefSeed?: BriefSeed,
): 'zh' | 'en' {
  const explicit = normalizeLocale(current.detected_language);
  if (explicit) return explicit;

  const combined = [
    asString(current.character_name),
    asString(current.description),
    asString(packageSeed?.data.description),
    briefSeed?.title ?? '',
  ].join(' ');

  return /[\u4e00-\u9fff]/.test(combined) ? 'zh' : 'en';
}

function deriveSystemPrompt(
  cardData: Record<string, unknown>,
  packageSeed?: PackageSeed,
  identityFallback?: { intro: string; personality: string; occupation: string; world: string },
): string | null {
  const fromPackage = asString(packageSeed?.data.system_prompt);
  if (fromPackage) return fromPackage;

  const parts = [
    asString(cardData.description),
    asString(cardData.personality),
    asString(cardData.scenario),
    identityFallback?.intro ?? '',
  ].filter(Boolean);
  if (parts.length === 0) {
    const name = asString(cardData.character_name);
    if (!name) return null;
    return normalizeLocale(cardData.detected_language) === 'zh'
      ? `你是 ${name}。保持角色身份一致，自然回应用户，不要脱离角色。`
      : `You are ${name}. Stay in character and respond naturally without breaking role.`;
  }
  return parts.join('\n\n');
}

function deriveMesExample(
  cardData: Record<string, unknown>,
  packageSeed?: PackageSeed,
  identityFallback?: { intro: string; personality: string; occupation: string; world: string },
): string | null {
  const fromPackage = asString(packageSeed?.data.mes_example);
  if (fromPackage) return fromPackage;

  const firstMessage = asString(cardData.first_message) || asString(packageSeed?.data.first_mes);
  const syntheticFirstMessage = firstMessage || (
    normalizeLocale(cardData.detected_language) === 'zh'
      ? `*${asString(cardData.character_name) || '他'}抬眼看向你。* “你好。既然你来了，我们就从你最想弄清楚的那件事开始。”`
      : `*${asString(cardData.character_name) || 'They'} looks up at you.* "Hello. Since you're here, let's start with the question you most want answered."`
  );
  if (!syntheticFirstMessage && !identityFallback?.intro) return null;
  const greetingUser = normalizeLocale(cardData.detected_language) === 'zh' ? '你好。' : 'Hello.';
  return `<START>\n{{user}}: ${greetingUser}\n{{char}}: ${syntheticFirstMessage}`;
}

function hasCompleteEmotionDials(value: unknown): value is EmotionDials {
  const record = asRecord(value);
  return Boolean(
    record
      && asFiniteNumber(record.intensity) !== null
      && asFiniteNumber(record.resilience) !== null
      && asFiniteNumber(record.expressiveness) !== null
      && asFiniteNumber(record.restraint) !== null,
  );
}

function isNeutralDefaultEmotionDials(value: EmotionDials): boolean {
  return (
    value.intensity === DEFAULT_EMOTION_DIALS.intensity
    && value.resilience === DEFAULT_EMOTION_DIALS.resilience
    && value.expressiveness === DEFAULT_EMOTION_DIALS.expressiveness
    && value.restraint === DEFAULT_EMOTION_DIALS.restraint
  );
}

function deriveEmotionDials(input: {
  name: string;
  current: Record<string, unknown>;
  packageSeed?: PackageSeed;
  briefSeed?: BriefSeed;
}): EmotionDials {
  if (hasCompleteEmotionDials(input.current.emotion_dials)) {
    const currentDials = {
      intensity: input.current.emotion_dials.intensity,
      resilience: input.current.emotion_dials.resilience,
      expressiveness: input.current.emotion_dials.expressiveness,
      restraint: input.current.emotion_dials.restraint,
    };
    if (!isNeutralDefaultEmotionDials(currentDials)) {
      return currentDials;
    }
  }

  const curated = CURATED_EMOTION_SEEDS.get(normalizeName(input.name));
  if (curated) {
    return { ...curated };
  }

  const text = [
    asString(input.current.personality),
    asString(input.current.description),
    asString(input.current.occupation),
    asString(input.packageSeed?.data.personality),
    asString(input.packageSeed?.data.description),
    input.briefSeed?.block ?? '',
  ].join(' ');

  if (/咨询|心理|therap|counsel|ptsd|创伤/i.test(text)) {
    return { intensity: 68, resilience: 74, expressiveness: 61, restraint: 42 };
  }
  if (/机械|车库|garage|mechanic|street|rebel|叛逆|机油/i.test(text)) {
    return { intensity: 70, resilience: 60, expressiveness: 75, restraint: 35 };
  }
  if (/公关|strateg|crisis|冷峻|sharp|fixer/i.test(text)) {
    return { intensity: 55, resilience: 60, expressiveness: 58, restraint: 48 };
  }
  if (/校花|校园|礼仪|国风|green tea|白月光|古典舞/i.test(text)) {
    return { intensity: 63, resilience: 66, expressiveness: 68, restraint: 56 };
  }
  if (/ceo|executive|总裁|禁欲|完美主义|boss/i.test(text)) {
    return { intensity: 58, resilience: 72, expressiveness: 44, restraint: 72 };
  }
  if (/forest|邪神|旧日|迷雾|神灵|契约|灵魂/i.test(text)) {
    return { intensity: 64, resilience: 82, expressiveness: 52, restraint: 68 };
  }

  return { ...DEFAULT_EMOTION_DIALS };
}

function deriveRuntimeToggle(
  current: Record<string, unknown>,
  currentKey: 'proactive_enabled' | 'growth_enabled',
  briefValue: boolean,
): boolean {
  const explicit = asBoolean(current[currentKey]);
  if (explicit !== null) return explicit;
  return briefValue;
}

function buildMergedCardData(input: {
  current: Record<string, unknown>;
  fallbackName: string;
  identity?: string | null;
  applyCardsTxtSupplement: CardsTxtSupplementApplier;
}): Record<string, unknown> {
  const {
    current,
    fallbackName,
    identity,
    applyCardsTxtSupplement,
  } = input;
  const next = structuredClone(current);
  const identityFallback = extractIdentityFallback(identity);

  const currentEmotion = asRecord(next.emotion_dials);
  const supplemented = applyCardsTxtSupplement({
    name: asString(next.character_name) || fallbackName,
    sourceDocument: identity ?? '',
    bio: asString(next.description),
    personality: asString(next.personality),
    occupation: asString(next.occupation),
    world: asString(next.world),
    scenario: asString(next.scenario),
    greeting: asString(next.first_message),
    firstMessage: asString(next.first_message),
    systemPrompt: asString(next.system_prompt),
    mesExample: asString(next.mes_example),
    emotion: {
      intensityDial: asFiniteNumber(currentEmotion?.intensity) ?? 50,
      resilience: asFiniteNumber(currentEmotion?.resilience) ?? 50,
      expressiveness: asFiniteNumber(currentEmotion?.expressiveness) ?? 50,
      restraint: asFiniteNumber(currentEmotion?.restraint) ?? 50,
    },
    metadata: {
      proactive: { enabled: asBoolean(next.proactive_enabled) ?? false },
      growth: { enabled: asBoolean(next.growth_enabled) ?? false },
    },
  });

  next.character_name = asString(next.character_name) || fallbackName;
  next.detected_language = inferDetectedLanguage(next);
  next.description =
    asString(next.description)
    || asString(supplemented.bio)
    || identityFallback.intro
    || undefined;
  next.personality =
    asString(next.personality)
    || asString(supplemented.personality)
    || identityFallback.personality
    || undefined;
  next.occupation =
    asString(next.occupation)
    || asString(supplemented.occupation)
    || identityFallback.occupation
    || undefined;
  next.world =
    asString(next.world)
    || asString(supplemented.world)
    || identityFallback.world
    || asString(next.scenario)
    || undefined;
  next.scenario =
    asString(next.scenario)
    || asString(supplemented.scenario)
    || undefined;
  next.first_message =
    asString(next.first_message)
    || asString(supplemented.firstMessage)
    || asString(supplemented.greeting)
    || undefined;

  if (!next.relationship_context) {
    next.relationship_context = { ...DEFAULT_RELATIONSHIP_CONTEXT };
  }
  const supplementedEmotion = asRecord(supplemented.emotion);
  next.emotion_dials = {
    intensity: asFiniteNumber(supplementedEmotion?.intensityDial) ?? deriveEmotionDials({
      name: String(next.character_name),
      current: next,
    }).intensity,
    resilience: asFiniteNumber(supplementedEmotion?.resilience) ?? deriveEmotionDials({
      name: String(next.character_name),
      current: next,
    }).resilience,
    expressiveness: asFiniteNumber(supplementedEmotion?.expressiveness) ?? deriveEmotionDials({
      name: String(next.character_name),
      current: next,
    }).expressiveness,
    restraint: asFiniteNumber(supplementedEmotion?.restraint) ?? deriveEmotionDials({
      name: String(next.character_name),
      current: next,
    }).restraint,
  };

  next.proactive_enabled = deriveRuntimeToggle(
    next,
    'proactive_enabled',
    asBoolean(asRecord(supplemented.metadata)?.proactive && asRecord(supplemented.metadata)?.proactive?.enabled) ?? false,
  );
  next.growth_enabled = deriveRuntimeToggle(
    next,
    'growth_enabled',
    asBoolean(asRecord(supplemented.metadata)?.growth && asRecord(supplemented.metadata)?.growth?.enabled) ?? false,
  );

  if (!asString(next.system_prompt)) {
    const derived = asString(supplemented.systemPrompt)
      || deriveSystemPrompt(next, undefined, identityFallback);
    if (derived) next.system_prompt = derived;
  }
  if (!asString(next.mes_example)) {
    const derived = asString(supplemented.mesExample)
      || deriveMesExample(next, undefined, identityFallback);
    if (derived) next.mes_example = derived;
  }

  return next;
}

function buildIdentityMd(cardData: Record<string, unknown>): string {
  const sections = [`# ${asString(cardData.character_name) || 'Unknown'}`, ''];
  const pairs: Array<[string, string]> = [
    ['Description', asString(cardData.description)],
    ['Personality', asString(cardData.personality)],
    ['Scenario', asString(cardData.scenario)],
    ['Occupation', asString(cardData.occupation)],
    ['World', asString(cardData.world)],
  ];

  for (const [label, value] of pairs) {
    if (!value) continue;
    sections.push(`## ${label}`, '', value, '');
  }

  return sections.join('\n').trim();
}

function parseExistingKeys(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string');
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  }
  return [];
}

function hasMissingCoreFields(cardData: Record<string, unknown> | null | undefined): boolean {
  if (!cardData) return true;
  return (
    !asString(cardData.system_prompt)
    || !asString(cardData.mes_example)
    || !asString(cardData.post_history_instructions)
    || !cardData.relationship_context
    || !cardData.emotion_dials
    || !cardData.behavior_profile
  );
}

function collectUpdatedFields(before: Record<string, unknown> | null | undefined, after: Record<string, unknown>): string[] {
  const previous = before ?? {};
  const trackedFields = [
    'system_prompt',
    'mes_example',
    'post_history_instructions',
    'relationship_context',
    'emotion_dials',
    'behavior_profile',
    'proactive_enabled',
    'growth_enabled',
  ];

  return trackedFields.filter((field) => {
    const beforeJson = stableSerialize(previous[field] ?? null);
    const afterJson = stableSerialize(after[field] ?? null);
    return beforeJson !== afterJson;
  });
}

async function queryTargets(client: Client, latest: number): Promise<TargetRow[]> {
  const result = await client.query<TargetRow>(
    `
      select
        a.workspace_key,
        a.id as agent_id,
        a.is_public,
        a.mode,
        a.card_source,
        p.card_data->>'character_name' as character_name,
        p.identity,
        p.soul,
        p.card_data as profile_card_data,
        pl.locale as source_locale,
        pl.card_data as source_locale_card_data
      from soulvai2.vibe_agent a
      join soulvai2.alan_profile p
        on p.workspace_key = a.workspace_key
      left join lateral (
        select locale, card_data
        from soulvai2.alan_profile_locale
        where workspace_key = a.workspace_key
          and is_source = true
        order by updated_at desc nulls last
        limit 1
      ) pl on true
      where a.status = 'active'
        and a.workspace_key is not null
      order by a.updated_at desc
      limit $1
    `,
    [latest],
  );
  return result.rows;
}

async function queryExistingSourceWiEntries(
  client: Client,
  workspaceKey: string,
): Promise<ExistingAlanWiEntry[]> {
  const result = await client.query<ExistingWiRow>(
    `
      select id, locale, keys, content, constant, enabled
      from soulvai2.alan_wi_entry
      where workspace_key = $1
        and locale is null
      order by priority asc, created_at asc
    `,
    [workspaceKey],
  );

  return result.rows.map((row) => ({
    id: row.id,
    keys: parseExistingKeys(row.keys),
    content: row.content,
    constant: row.constant ?? false,
    enabled: row.enabled ?? true,
    embedding: null,
  }));
}

function buildEnrichedCard(input: {
  cardData: Record<string, unknown>;
  identity: string | null;
  soul: string | null;
  existingWiEntries: ExistingAlanWiEntry[];
  interests: string[];
}): { card_data: Record<string, unknown>; wi_entries: Array<{ keys: string[]; content: string; constant?: boolean; enabled?: boolean }> } {
  const enriched = enrichAlanCardWithBehavior({
    spec: 'alan_card_v1',
    spec_version: '1.0',
    compiled_at: new Date().toISOString(),
    identity_md: input.identity?.trim() || buildIdentityMd(input.cardData),
    soul_md: input.soul?.trim() || '',
    impulse_md: '',
    emotion_state_md: '',
    card_data: input.cardData as never,
    greetings: [],
    extensions: {
      interests: input.interests,
      proactive_enabled: input.cardData.proactive_enabled,
      growth_enabled: input.cardData.growth_enabled,
    },
    wi_entries: input.existingWiEntries as never,
  });

  return {
    card_data: enriched.card_data as Record<string, unknown>,
    wi_entries: enriched.wi_entries
      .filter((entry) => entry.keys.some((key) => BEHAVIOR_KEYS.includes(key)))
      .map((entry) => ({
        keys: entry.keys,
        content: entry.content,
        constant: entry.constant,
        enabled: entry.enabled,
      })),
  };
}

async function replaceBehaviorWiEntries(
  client: Client,
  workspaceKey: string,
  locale: string | null,
  entries: Array<{ keys: string[]; content: string; constant?: boolean; enabled?: boolean }>,
): Promise<void> {
  await client.query(
    `
      delete from soulvai2.alan_wi_entry
      where workspace_key = $1
        and locale is not distinct from $2
        and exists (
          select 1
          from jsonb_array_elements_text(keys) as key(value)
          where key.value = any($3::text[])
        )
    `,
    [workspaceKey, locale, BEHAVIOR_KEYS],
  );

  for (const [index, entry] of entries.entries()) {
    const id = `${workspaceKey}:${locale ?? 'source'}:behavior:${index}`;
    await client.query(
      `
        insert into soulvai2.alan_wi_entry (
          id,
          workspace_key,
          locale,
          keys,
          content,
          constant,
          state_conditions,
          temporal_conditions,
          priority,
          enabled,
          updated_at
        ) values (
          $1, $2, $3, $4::jsonb, $5, $6, null, null, $7, $8, now()
        )
        on conflict (id) do update set
          locale = excluded.locale,
          keys = excluded.keys,
          content = excluded.content,
          constant = excluded.constant,
          priority = excluded.priority,
          enabled = excluded.enabled,
          updated_at = now()
      `,
      [
        id,
        workspaceKey,
        locale,
        JSON.stringify(entry.keys),
        entry.content,
        entry.constant ?? true,
        900 + index,
        entry.enabled ?? true,
      ],
    );
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { connectionString } = resolveSoulvai2CliConfig();
  const client = new Client({ connectionString });
  await client.connect();

  try {
    const soulvai2ReferenceRoot = resolveSoulvai2ReferenceRoot();
    const applyCardsTxtSupplement = await loadCardsTxtSupplementApplier(
      soulvai2ReferenceRoot,
    );
    const targets = await queryTargets(client, args.latest);
    const changed: Array<Record<string, unknown>> = [];

    for (const row of targets) {
      const fallbackName = asString(row.character_name) || row.agent_id;
      const existingWiEntries = await queryExistingSourceWiEntries(client, row.workspace_key);

      const mergedProfileCardData = buildMergedCardData({
        current: row.profile_card_data ?? {},
        fallbackName,
        identity: row.identity,
        applyCardsTxtSupplement,
      });
      const profileEnriched = buildEnrichedCard({
        cardData: mergedProfileCardData,
        identity: row.identity,
        soul: row.soul || null,
        existingWiEntries,
        interests: asStringArray(mergedProfileCardData.tags),
      });
      const profileUpdatedFields = collectUpdatedFields(
        row.profile_card_data,
        profileEnriched.card_data,
      );

      let sourceLocaleUpdatedFields: string[] = [];
      let sourceLocaleEnriched: { card_data: Record<string, unknown>; wi_entries: Array<{ keys: string[]; content: string; constant?: boolean; enabled?: boolean }> } | null = null;
      if (row.source_locale_card_data) {
        const mergedSourceLocaleCardData = buildMergedCardData({
          current: row.source_locale_card_data,
          fallbackName,
          identity: row.identity,
          applyCardsTxtSupplement,
        });
        sourceLocaleEnriched = buildEnrichedCard({
          cardData: mergedSourceLocaleCardData,
          identity: row.identity,
          soul: row.soul || null,
          existingWiEntries,
          interests: asStringArray(mergedSourceLocaleCardData.tags),
        });
        sourceLocaleUpdatedFields = collectUpdatedFields(
          row.source_locale_card_data,
          sourceLocaleEnriched.card_data,
        );
      }

      if (
        profileUpdatedFields.length === 0
        && sourceLocaleUpdatedFields.length === 0
      ) {
        continue;
      }

      changed.push({
        workspace_key: row.workspace_key,
        agent_id: row.agent_id,
        is_public: row.is_public,
        character_name: fallbackName,
        package_seed: null,
        brief_seed: 'cards.txt-helper',
        updated_fields: {
          alan_profile: profileUpdatedFields,
          alan_profile_locale_source: sourceLocaleUpdatedFields,
          behavior_wi_source: profileEnriched.wi_entries.length,
          behavior_wi_source_locale:
            row.source_locale && sourceLocaleEnriched
              ? sourceLocaleEnriched.wi_entries.length
              : 0,
        },
      });

      if (args.dryRun) {
        continue;
      }

      await client.query(
        `
          update soulvai2.alan_profile
          set card_data = $2::jsonb,
              updated_at = now()
          where workspace_key = $1
        `,
        [row.workspace_key, JSON.stringify(profileEnriched.card_data)],
      );
      await replaceBehaviorWiEntries(
        client,
        row.workspace_key,
        null,
        profileEnriched.wi_entries,
      );

      if (row.source_locale && sourceLocaleEnriched) {
        await client.query(
          `
            update soulvai2.alan_profile_locale
            set card_data = $3::jsonb,
                updated_at = now()
            where workspace_key = $1
              and locale = $2
          `,
          [row.workspace_key, row.source_locale, JSON.stringify(sourceLocaleEnriched.card_data)],
        );
        await replaceBehaviorWiEntries(
          client,
          row.workspace_key,
          row.source_locale,
          sourceLocaleEnriched.wi_entries,
        );
      }
    }

    console.log(JSON.stringify({
      checked_at: new Date().toISOString(),
      dry_run: args.dryRun,
      target_count: targets.length,
      changed_count: changed.length,
      changed,
      strategy: {
        package_seed_source: `${soulvai2ReferenceRoot}/cards/*.json`,
        prose_source_reference: `${soulvai2ReferenceRoot}/cards.txt`,
        notes: [
          'Use soulvai2 shared cards.txt supplement helper as the canonical fallback rule set.',
          'Backfill behavior_profile through Alan behavior enrichment instead of writing an isolated JSON blob.',
          'Keep relationship_context neutral at initialization; seed emotion_dials with role-aware defaults.',
          'Refresh behavior:* WI entries for source scope so compile-time behavior metadata stays aligned.',
        ],
      },
    }, null, 2));
  } finally {
    await client.end();
  }
}

await main();
