/**
 * Card Import Tests — covers card-data.json persistence, reimport preservation,
 * schema validation, Import LLM integration (mocked), WI bug fixes, and new features.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { importCard, buildEmotionBaseline } from '../index.js';
import { validateSchemaVersion, CURRENT_SCHEMA_VERSION } from '../schema-version.js';
import { normalizeKeys, extractRawEntries, mapSelectiveLogic } from '../wi-utils.js';
import { applyDefaults } from '../defaults.js';
import { exportCard } from '../export.js';
import type { CardData } from '../mapper.js';
import type { STCardV2 } from '../types.js';

let tmpDir: string;
let cardPath: string;

const sampleCard: STCardV2 = {
  name: 'TestChar',
  description: '一个活泼可爱的测试角色',
  personality: 'Cheerful and curious',
  scenario: 'A quiet afternoon',
  first_mes: 'Hello!',
  mes_example: '<START>\n{{user}}: Hi\n{{char}}: Hello!',
  alternate_greetings: ['Hey there!'],
  system_prompt: 'You are TestChar, a cheerful character.',
  post_history_instructions: 'Always stay in character.',
  character_book: {
    entries: [
      {
        keys: ['cat', 'cats'],
        content: 'TestChar loves cats.',
        enabled: true,
      },
    ],
  },
  extensions: {
    behavioral_engine: {
      schema_version: '1.0',
      emotion_baseline: { joy: 0.7, trust: 0.6 },
      custom_emotions: {
        hello_kitty: {
          range: [0, 1],
          baseline: 0.3,
          projection: { joy: 0.8, trust: 0.2 },
        },
      },
    },
  },
};

function writeCardJson(dir: string, card: STCardV2): string {
  const p = path.join(dir, 'card.json');
  fs.writeFileSync(p, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: card }), 'utf-8');
  return p;
}

describe('Card Import: card-data.json persistence', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-card-test-'));
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });
    cardPath = writeCardJson(tmpDir, sampleCard);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('writes card-data.json with correct fields', async () => {
    const workDir = path.join(tmpDir, 'workspace');
    await importCard(cardPath, workDir);

    const cardDataPath = path.join(workDir, 'internal', 'card-data.json');
    expect(fs.existsSync(cardDataPath)).toBe(true);

    const cardData: CardData = JSON.parse(fs.readFileSync(cardDataPath, 'utf-8'));
    expect(cardData.character_name).toBe('TestChar');
    expect(cardData.system_prompt).toBe('You are TestChar, a cheerful character.');
    expect(cardData.post_history_instructions).toBe('Always stay in character.');
    expect(cardData.mes_example).toContain('{{char}}');
    expect(cardData.detected_language).toBe('zh');
    expect(cardData.behavioral_engine?.custom_emotions?.hello_kitty?.baseline).toBe(0.3);
  });

  it('constructs system_prompt from description+personality+scenario when system_prompt is empty', async () => {
    const cardNoPrompt = { ...sampleCard, system_prompt: '' };
    const noPromptPath = writeCardJson(tmpDir, cardNoPrompt);

    const workDir2 = path.join(tmpDir, 'workspace2');
    fs.mkdirSync(workDir2, { recursive: true });
    await importCard(noPromptPath, workDir2);

    const cardData: CardData = JSON.parse(
      fs.readFileSync(path.join(workDir2, 'internal', 'card-data.json'), 'utf-8'),
    );

    expect(cardData.system_prompt).toContain('活泼可爱');
    expect(cardData.system_prompt).toContain('Cheerful and curious');
    expect(cardData.system_prompt).toContain('A quiet afternoon');
  });

  it('detects English when description is English', async () => {
    const enCard = { ...sampleCard, description: 'A cheerful girl who loves adventure.' };
    const enPath = writeCardJson(tmpDir, enCard);
    const workDir = path.join(tmpDir, 'workspace-en');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(enPath, workDir);

    const cardData: CardData = JSON.parse(
      fs.readFileSync(path.join(workDir, 'internal', 'card-data.json'), 'utf-8'),
    );
    expect(cardData.detected_language).toBe('en');
  });

  it('persists character_book metadata (G5)', async () => {
    const cardWithBookMeta: STCardV2 = {
      ...sampleCard,
      character_book: {
        entries: [{ keys: ['test'], content: 'test content', enabled: true }],
        name: 'TestBook',
        scan_depth: 10,
        token_budget: 500,
        recursive_scanning: true,
      },
    };
    const metaPath = writeCardJson(tmpDir, cardWithBookMeta);
    const workDir = path.join(tmpDir, 'workspace-meta');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(metaPath, workDir);

    const cardData: CardData = JSON.parse(
      fs.readFileSync(path.join(workDir, 'internal', 'card-data.json'), 'utf-8'),
    );
    expect(cardData.character_book_meta).toBeDefined();
    expect(cardData.character_book_meta!.name).toBe('TestBook');
    expect(cardData.character_book_meta!.scan_depth).toBe(10);
    expect(cardData.character_book_meta!.token_budget).toBe(500);
    expect(cardData.character_book_meta!.recursive_scanning).toBe(true);
  });
});

describe('Card Import: reimport preserves MEMORY.md', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-reimport-test-'));
    cardPath = writeCardJson(tmpDir, sampleCard);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('preserves MEMORY.md and emotion_state.md on reimport', async () => {
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(cardPath, workDir);

    const memoryContent = '# Memory\n\nUser likes cats.';
    const emotionContent = '# Emotion State\n\njoy: 0.8';
    fs.writeFileSync(path.join(workDir, 'MEMORY.md'), memoryContent, 'utf-8');
    fs.writeFileSync(path.join(workDir, 'emotion_state.md'), emotionContent, 'utf-8');

    await importCard(cardPath, workDir, { reimport: true });

    expect(fs.readFileSync(path.join(workDir, 'MEMORY.md'), 'utf-8')).toBe(memoryContent);
    expect(fs.readFileSync(path.join(workDir, 'emotion_state.md'), 'utf-8')).toBe(emotionContent);
  });

  it('overwrites IDENTITY.md on reimport', async () => {
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(cardPath, workDir);
    fs.writeFileSync(path.join(workDir, 'IDENTITY.md'), 'modified', 'utf-8');

    await importCard(cardPath, workDir, { reimport: true });

    const identity = fs.readFileSync(path.join(workDir, 'IDENTITY.md'), 'utf-8');
    expect(identity).toContain('TestChar');
    expect(identity).not.toBe('modified');
  });
});

describe('Schema Version Validation', () => {
  it('returns CURRENT_SCHEMA_VERSION for missing version', () => {
    expect(validateSchemaVersion(undefined)).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('returns CURRENT_SCHEMA_VERSION for empty string', () => {
    expect(validateSchemaVersion('')).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('accepts compatible version 1.0', () => {
    expect(validateSchemaVersion('1.0')).toBe('1.0');
  });

  it('accepts minor version diff 1.1', () => {
    expect(validateSchemaVersion('1.1')).toBe('1.1');
  });

  it('throws for incompatible major version 2.0', () => {
    expect(() => validateSchemaVersion('2.0')).toThrow('Incompatible card schema version');
    expect(() => validateSchemaVersion('2.0')).toThrow('Major version 2');
  });

  it('throws for major version 3.5', () => {
    expect(() => validateSchemaVersion('3.5')).toThrow('Incompatible');
  });

  it('integrates into importCard flow', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-schema-test-'));
    const workDir = path.join(dir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const badCard: STCardV2 = {
      ...sampleCard,
      extensions: {
        behavioral_engine: {
          schema_version: '2.0',
        },
      },
    };
    const badPath = path.join(dir, 'bad-card.json');
    fs.writeFileSync(badPath, JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: badCard }), 'utf-8');

    await expect(importCard(badPath, workDir)).rejects.toThrow('Incompatible');

    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('Card Import: WI entries', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-wi-test-'));
    cardPath = writeCardJson(tmpDir, sampleCard);
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('imports WI entries to SQLite', async () => {
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(cardPath, workDir);
    expect(result.wi_count).toBe(1);
  });

  it('writes greetings.json', async () => {
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(cardPath, workDir);

    const greetings = JSON.parse(
      fs.readFileSync(path.join(workDir, 'internal', 'greetings.json'), 'utf-8'),
    );
    expect(greetings).toEqual(['Hello!', 'Hey there!']);
  });

  it('imports WI entries from object-dict format (B1 fix)', async () => {
    const dictCard: STCardV2 = {
      ...sampleCard,
      character_book: {
        entries: {
          '0': { keys: ['sword'], content: 'A magical sword.', enabled: true },
          '1': { keys: ['shield'], content: 'A sturdy shield.', enabled: true },
          '2': { keys: ['potion'], content: 'A healing potion.', enabled: true },
        } as any,
      },
    };
    const dictPath = writeCardJson(tmpDir, dictCard);
    const workDir = path.join(tmpDir, 'workspace-dict');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(dictPath, workDir);
    expect(result.wi_count).toBe(3);
    expect(result.report.wi_total_in_card).toBe(3);
    expect(result.report.wi_imported).toBe(3);
  });

  it('normalizes comma-separated keys (B2 fix)', async () => {
    const commaCard: STCardV2 = {
      ...sampleCard,
      character_book: {
        entries: [
          { keys: 'sword, weapon, blade' as any, content: 'A magical blade.', enabled: true },
        ],
      },
    };
    const commaPath = writeCardJson(tmpDir, commaCard);
    const workDir = path.join(tmpDir, 'workspace-comma');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(commaPath, workDir);
    expect(result.wi_count).toBe(1);

    // Verify the keys were normalized by checking the SQLite store
    const { initDatabase } = await import('../../storage/database.js');
    const { WIStore } = await import('../../storage/wi-store.js');
    const db = initDatabase(workDir);
    const store = new WIStore(db);
    const entries = store.getAllEntries();
    db.close();

    const entry = entries.find(e => e.id === 'wi-0');
    expect(entry).toBeDefined();
    expect(entry!.keys).toEqual(['sword', 'weapon', 'blade']);
  });

  it('maps whole_words and regex fields (B3 fix)', async () => {
    const regexCard: STCardV2 = {
      ...sampleCard,
      character_book: {
        entries: [
          {
            keys: ['test'],
            content: 'Test content.',
            enabled: true,
            whole_words: true,
            regex: true,
          },
        ],
      },
    };
    const regexPath = writeCardJson(tmpDir, regexCard);
    const workDir = path.join(tmpDir, 'workspace-regex');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(regexPath, workDir);

    const { initDatabase } = await import('../../storage/database.js');
    const { WIStore } = await import('../../storage/wi-store.js');
    const db = initDatabase(workDir);
    const store = new WIStore(db);
    const entries = store.getAllEntries();
    db.close();

    const entry = entries.find(e => e.id === 'wi-0');
    expect(entry).toBeDefined();
    expect(entry!.whole_words).toBe(true);
    expect(entry!.regex).toBe(true);
  });

  it('imports keyless entries, skips empty content, and marks keyless entries high priority', async () => {
    const skipCard: STCardV2 = {
      ...sampleCard,
      character_book: {
        entries: [
          { keys: ['valid'], content: 'Valid entry', enabled: true },
          { keys: [], content: 'No keys', enabled: true },
          { keys: ['empty'], content: '', enabled: true },
          { keys: ['also-valid'], content: 'Another valid entry', enabled: true },
        ],
      },
    };
    const skipPath = writeCardJson(tmpDir, skipCard);
    const workDir = path.join(tmpDir, 'workspace-skip');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(skipPath, workDir);
    expect(result.wi_count).toBe(3);
    expect(result.report.wi_total_in_card).toBe(4);
    expect(result.report.wi_imported).toBe(3);
    expect(result.report.wi_skipped).toBe(1);

    const { initDatabase } = await import('../../storage/database.js');
    const { WIStore } = await import('../../storage/wi-store.js');
    const db = initDatabase(workDir);
    const store = new WIStore(db);
    const entries = store.getAllEntries();
    db.close();

    expect(entries).toHaveLength(3);
    const keylessEntry = entries.find(e => e.content === 'No keys');
    expect(keylessEntry).toBeDefined();
    expect(keylessEntry?.keys).toEqual([]);
    expect(keylessEntry?.embedding_priority).toBe('high');
  });

  it('handles card with no character_book', async () => {
    const noBookCard: STCardV2 = {
      ...sampleCard,
      character_book: undefined,
    };
    const noBookPath = writeCardJson(tmpDir, noBookCard);
    const workDir = path.join(tmpDir, 'workspace-nobook');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(noBookPath, workDir);
    expect(result.wi_count).toBe(0);
    expect(result.report.wi_total_in_card).toBe(0);
  });
});

describe('Import Report (G6)', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-report-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns import report with correct counts', async () => {
    cardPath = writeCardJson(tmpDir, sampleCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(cardPath, workDir);
    expect(result.report).toBeDefined();
    expect(result.report.wi_total_in_card).toBe(1);
    expect(result.report.wi_imported).toBe(1);
    expect(result.report.wi_skipped).toBe(0);
    expect(result.report.fields_mapped).toContain('IDENTITY.md');
    expect(result.report.fields_mapped).toContain('internal/greetings.json');
  });
});

describe('wi-utils: normalizeKeys', () => {
  it('splits comma-separated string', () => {
    expect(normalizeKeys('sword, weapon, blade')).toEqual(['sword', 'weapon', 'blade']);
  });

  it('trims and filters array', () => {
    expect(normalizeKeys(['  sword ', '', 'blade'])).toEqual(['sword', 'blade']);
  });

  it('returns empty array for undefined', () => {
    expect(normalizeKeys(undefined)).toEqual([]);
  });

  it('returns empty array for empty string', () => {
    expect(normalizeKeys('')).toEqual([]);
  });

  it('handles single-element string', () => {
    expect(normalizeKeys('sword')).toEqual(['sword']);
  });
});

describe('wi-utils: extractRawEntries', () => {
  it('extracts from array format', () => {
    const result = extractRawEntries({ entries: [{ keys: ['a'], content: 'b' }] });
    expect(result).toHaveLength(1);
  });

  it('extracts from object-dict format', () => {
    const result = extractRawEntries({
      entries: { '0': { keys: ['a'], content: 'b' }, '1': { keys: ['c'], content: 'd' } },
    });
    expect(result).toHaveLength(2);
  });

  it('extracts from nested character_book', () => {
    const result = extractRawEntries({
      character_book: { entries: [{ keys: ['a'], content: 'b' }] },
    });
    expect(result).toHaveLength(1);
  });

  it('extracts from nested lorebook', () => {
    const result = extractRawEntries({
      lorebook: { entries: { '0': { keys: ['a'], content: 'b' } } },
    });
    expect(result).toHaveLength(1);
  });

  it('returns empty for null/undefined', () => {
    expect(extractRawEntries(null)).toEqual([]);
    expect(extractRawEntries(undefined)).toEqual([]);
  });

  it('returns empty for empty entries', () => {
    expect(extractRawEntries({ entries: [] })).toEqual([]);
    expect(extractRawEntries({ entries: {} })).toEqual([]);
  });
});

describe('wi-utils: mapSelectiveLogic', () => {
  it('maps numeric 0 to AND_ANY', () => {
    expect(mapSelectiveLogic(0)).toBe('AND_ANY');
  });

  it('maps numeric 1 to AND_ALL', () => {
    expect(mapSelectiveLogic(1)).toBe('AND_ALL');
  });

  it('maps numeric 2 to NOT_ANY', () => {
    expect(mapSelectiveLogic(2)).toBe('NOT_ANY');
  });

  it('maps numeric 3 to NOT_ALL', () => {
    expect(mapSelectiveLogic(3)).toBe('NOT_ALL');
  });

  it('passes through string values', () => {
    expect(mapSelectiveLogic('AND_ANY')).toBe('AND_ANY');
    expect(mapSelectiveLogic('NOT_ALL')).toBe('NOT_ALL');
  });

  it('returns undefined for undefined', () => {
    expect(mapSelectiveLogic(undefined)).toBeUndefined();
  });
});

describe('defaults: applyDefaults', () => {
  it('returns full defaults for undefined input', () => {
    const result = applyDefaults(undefined);
    expect(result.schema_version).toBe('1.0');
    expect(result.emotion_baseline).toBeDefined();
    expect(result.emotion_baseline!.joy).toBe(0.5);
    expect(result.thresholds).toBeDefined();
    expect(result.thresholds!.fire).toBe(0.6);
  });

  it('merges partial config with defaults', () => {
    const result = applyDefaults({
      thresholds: { fire: 0.8 },
      emotion_baseline: { joy: 0.9 },
    });
    expect(result.thresholds!.fire).toBe(0.8);
    expect(result.thresholds!.suppress_ceiling).toBe(0.3); // default
    expect(result.emotion_baseline!.joy).toBe(0.9);
    expect(result.emotion_baseline!.sadness).toBe(0.3); // default
  });

  it('preserves schema_version from input', () => {
    const result = applyDefaults({ schema_version: '1.1' });
    expect(result.schema_version).toBe('1.1');
  });
});

describe('buildEmotionBaseline', () => {
  it('returns flat 0.5 with no inputs', () => {
    const result = buildEmotionBaseline();
    expect(result.joy).toBe(0.5);
    expect(result.sadness).toBe(0.5);
  });

  it('applies card baseline', () => {
    const result = buildEmotionBaseline({
      schema_version: '1.0',
      emotion_baseline: { joy: 0.8, trust: 0.3 },
    });
    expect(result.joy).toBe(0.8);
    expect(result.trust).toBe(0.3);
    expect(result.sadness).toBe(0.5); // unchanged
  });

  it('LLM baseline overrides card baseline', () => {
    const result = buildEmotionBaseline(
      { schema_version: '1.0', emotion_baseline: { joy: 0.3 } },
      { joy: 0.9 },
    );
    expect(result.joy).toBe(0.9); // LLM wins
  });

  it('clamps values to [0, 1]', () => {
    const result = buildEmotionBaseline(undefined, { joy: 1.5, sadness: -0.3 });
    expect(result.joy).toBe(1.0);
    expect(result.sadness).toBe(0.0);
  });
});

describe('Extensions persistence (G3)', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-ext-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists extensions.json', async () => {
    const extCard: STCardV2 = {
      ...sampleCard,
      extensions: {
        behavioral_engine: { schema_version: '1.0' },
        custom_key: { data: 'test' },
        another_ext: 42,
      },
    };
    const extPath = writeCardJson(tmpDir, extCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(extPath, workDir);

    const extFile = path.join(workDir, 'internal', 'extensions.json');
    expect(fs.existsSync(extFile)).toBe(true);
    const extensions = JSON.parse(fs.readFileSync(extFile, 'utf-8'));
    expect(extensions.custom_key).toEqual({ data: 'test' });
    expect(extensions.another_ext).toBe(42);
    expect(extensions.behavioral_engine).toBeDefined();
  });

  it('does not create extensions.json when no extensions', async () => {
    const noExtCard: STCardV2 = { ...sampleCard, extensions: undefined };
    const noExtPath = writeCardJson(tmpDir, noExtCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(noExtPath, workDir);

    const extFile = path.join(workDir, 'internal', 'extensions.json');
    expect(fs.existsSync(extFile)).toBe(false);
  });
});

describe('Card Export (F2)', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-export-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('round-trips: import → export preserves key fields', async () => {
    cardPath = writeCardJson(tmpDir, sampleCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(cardPath, workDir);
    const exported = exportCard(workDir);

    expect(exported.spec).toBe('chara_card_v2');
    expect(exported.spec_version).toBe('2.0');
    expect(exported.data.name).toBe('TestChar');
    expect(exported.data.description).toContain('活泼可爱');
    expect(exported.data.personality).toBe('Cheerful and curious');
    expect(exported.data.scenario).toBe('A quiet afternoon');
    expect(exported.data.first_mes).toBe('Hello!');
    expect(exported.data.alternate_greetings).toEqual(['Hey there!']);
    expect(exported.data.system_prompt).toBe('You are TestChar, a cheerful character.');
    expect(exported.data.character_book?.entries).toHaveLength(1);
  });

  it('throws when IDENTITY.md is missing', () => {
    const emptyDir = path.join(tmpDir, 'empty');
    fs.mkdirSync(emptyDir, { recursive: true });
    expect(() => exportCard(emptyDir)).toThrow('IDENTITY.md not found');
  });

  it('preserves extensions through round-trip', async () => {
    const extCard: STCardV2 = {
      ...sampleCard,
      extensions: {
        behavioral_engine: { schema_version: '1.0' },
        custom_key: { data: 'round-trip' },
      },
    };
    const extPath = writeCardJson(tmpDir, extCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    await importCard(extPath, workDir);
    const exported = exportCard(workDir);

    expect(exported.data.extensions?.custom_key).toEqual({ data: 'round-trip' });
  });
});

describe('BehavioralEngine defaults in ImportResult (G4)', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-defaults-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns full behavioral_engine even when card has none', async () => {
    const noBeCard: STCardV2 = { ...sampleCard, extensions: undefined };
    const noPath = writeCardJson(tmpDir, noBeCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(noPath, workDir);
    expect(result.behavioral_engine).toBeDefined();
    expect(result.behavioral_engine!.schema_version).toBe('1.0');
    expect(result.behavioral_engine!.thresholds).toBeDefined();
    expect(result.behavioral_engine!.thresholds!.fire).toBe(0.6);
  });

  it('merges card behavioral_engine with defaults', async () => {
    const partialCard: STCardV2 = {
      ...sampleCard,
      extensions: {
        behavioral_engine: {
          schema_version: '1.0',
          emotion_baseline: { joy: 0.9 },
        },
      },
    };
    const partialPath = writeCardJson(tmpDir, partialCard);
    const workDir = path.join(tmpDir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const result = await importCard(partialPath, workDir);
    expect(result.behavioral_engine!.emotion_baseline!.joy).toBe(0.9);
    expect(result.behavioral_engine!.emotion_baseline!.sadness).toBe(0.3); // default
    expect(result.behavioral_engine!.thresholds!.fire).toBe(0.6); // default
  });
});

describe('Import LLM (mocked)', () => {
  it('callImportLLM returns null when card-data.json is missing', async () => {
    const { callImportLLM } = await import('../import-llm.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-llm-test-'));
    const workDir = path.join(dir, 'workspace');
    fs.mkdirSync(workDir, { recursive: true });

    const config = {
      port: 3000,
      workspace_path: workDir,
      system1_base_url: 'http://localhost:9999',
      system2_base_url: 'http://localhost:9999',
      system1_model: 'test',
      system2_model: 'test',
      embedding_url: '',
      event_bus_url: '',
      event_bus_key: '',
      agent_id: 'test',
      fire_threshold: 0.6,
      user_message_increment: 0.1,
      session_timeout_hours: 4,
      wi_weights: { text_scanner: 0.4, semantic_scorer: 0.3, state_evaluator: 0.2, temporal_evaluator: 0.1 },
      wi_activation_threshold: 0.5,
      s2_max_tokens: 4000,
      character_language: 'en' as const,
    };

    const result = await callImportLLM(config, workDir);
    expect(result).toBeNull();

    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('callImportLLM returns null when LLM is unreachable', async () => {
    const { callImportLLM } = await import('../import-llm.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-llm-test2-'));
    const workDir = path.join(dir, 'workspace');
    fs.mkdirSync(path.join(workDir, 'internal'), { recursive: true });

    const cardData: CardData = {
      system_prompt: 'Test prompt',
      post_history_instructions: '',
      mes_example: '',
      character_name: 'Test',
      detected_language: 'en',
    };
    fs.writeFileSync(
      path.join(workDir, 'internal', 'card-data.json'),
      JSON.stringify(cardData),
      'utf-8',
    );

    const config = {
      port: 3000,
      workspace_path: workDir,
      system1_base_url: 'http://localhost:9999',
      system2_base_url: 'http://localhost:9999',
      system1_model: 'test',
      system2_model: 'test',
      embedding_url: '',
      event_bus_url: '',
      event_bus_key: '',
      agent_id: 'test',
      fire_threshold: 0.6,
      user_message_increment: 0.1,
      session_timeout_hours: 4,
      wi_weights: { text_scanner: 0.4, semantic_scorer: 0.3, state_evaluator: 0.2, temporal_evaluator: 0.1 },
      wi_activation_threshold: 0.5,
      s2_max_tokens: 4000,
      character_language: 'en' as const,
    };

    const result = await callImportLLM(config, workDir);
    expect(result).toBeNull();

    fs.rmSync(dir, { recursive: true, force: true });
  });
});
