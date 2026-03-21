import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportAlanCard, importAlanCard } from '../alan-format.js';
import { importCard } from '../index.js';
import { initDatabase } from '../../storage/database.js';
import { WIStore } from '../../storage/wi-store.js';
import type { CardData } from '../mapper.js';
import type { AlanCardV1 } from '../types.js';

let tmpDir: string;

const sampleCardData: CardData = {
  system_prompt: 'Stay sharp.',
  post_history_instructions: 'Stay in character.',
  mes_example: '<START>\n{{user}}: Hi\n{{char}}: Hello.',
  character_name: 'Alan Test',
  detected_language: 'en',
  personality: 'Calm and precise',
  scenario: 'Inside a compiled workspace',
  behavioral_engine: {
    schema_version: '1.0',
    emotion_baseline: {
      joy: 0.4,
      trust: 0.6,
    },
  },
  output_style: 'casual',
  character_book_meta: {
    name: 'Alan Lore',
    description: 'Compiled lore entries',
    scan_depth: 5,
    token_budget: 256,
    recursive_scanning: true,
  },
};

const sampleGreetings = ['Hello there.', 'Good to see you.'];
const sampleExtensions = {
  behavioral_engine: {
    schema_version: '1.0',
    thresholds: {
      fire: 0.6,
      suppress_ceiling: 0.2,
    },
  },
  custom: {
    mode: 'test',
  },
};

function makeWorkspace(name: string): string {
  const workspace = path.join(tmpDir, name);
  fs.mkdirSync(path.join(workspace, 'internal'), { recursive: true });
  return workspace;
}

function writeJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8');
}

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
}

function toFloat32(values: number[]): number[] {
  return Array.from(new Float32Array(values));
}

function sortAlanCard(card: AlanCardV1): Omit<AlanCardV1, 'compiled_at'> {
  return {
    ...card,
    wi_entries: [...card.wi_entries].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function seedWorkspace(workspace: string): void {
  fs.writeFileSync(path.join(workspace, 'IDENTITY.md'), '# Alan Test\n\nIdentity', 'utf-8');
  fs.writeFileSync(path.join(workspace, 'SOUL.md'), 'Soul content', 'utf-8');
  fs.writeFileSync(path.join(workspace, 'IMPULSE.md'), 'Impulse content', 'utf-8');
  fs.writeFileSync(
    path.join(workspace, 'emotion_state.md'),
    'joy: 0.4\ntrust: 0.6',
    'utf-8',
  );
  writeJson(path.join(workspace, 'internal', 'card-data.json'), sampleCardData);
  writeJson(path.join(workspace, 'internal', 'greetings.json'), sampleGreetings);
  writeJson(path.join(workspace, 'internal', 'extensions.json'), sampleExtensions);
}

function withWIStore(workspace: string): {
  db: ReturnType<typeof initDatabase>;
  wiStore: WIStore;
} {
  const db = initDatabase(workspace);
  return {
    db,
    wiStore: new WIStore(db),
  };
}

describe('Alan native compiled card format', () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-format-test-'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('export produces valid AlanCardV1', () => {
    const workspace = makeWorkspace('export-workspace');
    seedWorkspace(workspace);

    const { db, wiStore } = withWIStore(workspace);
    wiStore.upsertEntry({
      id: 'wi-test-1',
      keys: ['test'],
      content: 'test content',
      enabled: true,
      selective_logic: 'AND_ANY',
    });
    wiStore.upsertEntry({
      id: 'wi-test-2',
      keys: ['memory'],
      content: 'second content',
      enabled: true,
      embedding: [0.5, 0.25],
    });
    db.close();

    const alanCard = exportAlanCard(workspace);

    expect(alanCard.spec).toBe('alan_card_v1');
    expect(alanCard.spec_version).toBe('1.0');
    expect(alanCard.compiled_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/,
    );
    expect(alanCard.identity_md).toBe('# Alan Test\n\nIdentity');
    expect(alanCard.soul_md).toBe('Soul content');
    expect(alanCard.impulse_md).toBe('Impulse content');
    expect(alanCard.emotion_state_md).toBe('joy: 0.4\ntrust: 0.6');
    expect(alanCard.card_data).toMatchObject(sampleCardData);
    expect(alanCard.card_data).toHaveProperty('behavior_profile');
    expect(alanCard.greetings).toEqual(sampleGreetings);
    expect(alanCard.extensions).toMatchObject(sampleExtensions);
    expect(alanCard.extensions).toHaveProperty('behavior_profile');
    expect(alanCard.wi_entries.length).toBeGreaterThanOrEqual(2);
  });

  it('import correctly hydrates workspace', () => {
    const workspace = makeWorkspace('import-workspace');
    const alanCard: AlanCardV1 = {
      spec: 'alan_card_v1',
      spec_version: '1.0',
      compiled_at: '2026-03-19T00:00:00.000Z',
      identity_md: '# Imported Identity',
      soul_md: 'Imported soul',
      impulse_md: 'Imported impulse',
      emotion_state_md: 'joy: 0.9',
      card_data: sampleCardData,
      greetings: sampleGreetings,
      extensions: sampleExtensions,
      wi_entries: [
        {
          id: 'wi-test-1',
          keys: ['test'],
          content: 'test content',
          embedding: null,
          enabled: true,
          selective_logic: 'AND_ANY',
        },
        {
          id: 'wi-test-2',
          keys: ['embed'],
          content: 'embedded content',
          embedding: toFloat32([0.1, 0.2, 0.3]),
          enabled: true,
          secondary_keys: ['vector'],
        },
      ],
    };

    const result = importAlanCard(alanCard, workspace);

    expect(result.from_alan_format).toBe(true);
    expect(fs.readFileSync(path.join(workspace, 'IDENTITY.md'), 'utf-8')).toBe(
      alanCard.identity_md,
    );
    expect(fs.readFileSync(path.join(workspace, 'SOUL.md'), 'utf-8')).toBe(
      alanCard.soul_md,
    );
    expect(fs.readFileSync(path.join(workspace, 'IMPULSE.md'), 'utf-8')).toBe(
      alanCard.impulse_md,
    );
    expect(
      fs.readFileSync(path.join(workspace, 'emotion_state.md'), 'utf-8'),
    ).toBe(alanCard.emotion_state_md);
    expect(
      readJson<CardData>(path.join(workspace, 'internal', 'card-data.json')),
    ).toEqual(sampleCardData);
    expect(
      readJson<string[]>(path.join(workspace, 'internal', 'greetings.json')),
    ).toEqual(sampleGreetings);
    expect(
      readJson<Record<string, unknown>>(
        path.join(workspace, 'internal', 'extensions.json'),
      ),
    ).toEqual(sampleExtensions);

    const { db, wiStore } = withWIStore(workspace);
    const entries = wiStore
      .getAllEntries()
      .sort((a, b) => a.id.localeCompare(b.id));
    db.close();

    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      id: 'wi-test-1',
      keys: ['test'],
      content: 'test content',
      embedding: 'pending',
      selective_logic: 'AND_ANY',
    });
    expect(entries[1]).toMatchObject({
      id: 'wi-test-2',
      keys: ['embed'],
      secondary_keys: ['vector'],
      content: 'embedded content',
      embedding: toFloat32([0.1, 0.2, 0.3]),
    });
  });

  it('round-trip fidelity', () => {
    const originalWorkspace = makeWorkspace('roundtrip-source');
    seedWorkspace(originalWorkspace);

    const { db, wiStore } = withWIStore(originalWorkspace);
    wiStore.upsertEntry({
      id: 'wi-test-1',
      keys: ['alpha'],
      content: 'first',
      enabled: true,
      secondary_keys: ['beta'],
      selective_logic: 'AND_ALL',
    });
    wiStore.upsertEntry({
      id: 'wi-test-2',
      keys: ['gamma'],
      content: 'second',
      enabled: false,
      embedding: [0.5, 0.25],
    });
    db.close();

    const firstExport = exportAlanCard(originalWorkspace);
    const importedWorkspace = makeWorkspace('roundtrip-dest');

    importAlanCard(firstExport, importedWorkspace);
    const secondExport = exportAlanCard(importedWorkspace);

    expect(sortAlanCard(secondExport)).toEqual({
      ...sortAlanCard(firstExport),
      compiled_at: secondExport.compiled_at,
    });
    expect(secondExport.compiled_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}.\d{3}Z$/,
    );
  });

  it('format auto-detection', async () => {
    const workspace = makeWorkspace('auto-detect-workspace');
    const cardPath = path.join(tmpDir, 'alan-card.json');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const alanCard: AlanCardV1 = {
      spec: 'alan_card_v1',
      spec_version: '1.0',
      compiled_at: '2026-03-19T00:00:00.000Z',
      identity_md: '# Auto Detect',
      soul_md: 'Auto soul',
      impulse_md: 'Auto impulse',
      emotion_state_md: 'joy: 0.2',
      card_data: sampleCardData,
      greetings: sampleGreetings,
      extensions: sampleExtensions,
      wi_entries: [],
    };
    writeJson(cardPath, alanCard);

    const result = await importCard(cardPath, workspace, {
      alanConfig: {
        port: 3000,
        workspace_path: workspace,
        system1_base_url: 'http://127.0.0.1:9999',
        system2_base_url: 'http://127.0.0.1:9998',
        system1_model: 'test',
        system2_model: 'test',
        embedding_url: 'http://127.0.0.1:9997',
        event_bus_url: 'http://127.0.0.1:9996',
        event_bus_key: 'test',
        agent_id: 'test-agent',
        fire_threshold: 0.6,
        user_message_increment: 0.1,
        session_timeout_hours: 4,
        wi_weights: {
          text_scanner: 0.4,
          semantic_scorer: 0.3,
          state_evaluator: 0.2,
          temporal_evaluator: 0.1,
        },
        wi_activation_threshold: 0.5,
        s2_max_tokens: 4000,
        character_language: 'en',
      },
      embeddingConfig: {
        baseUrl: 'http://127.0.0.1:9995',
        model: 'test',
      },
    });

    expect(result.from_alan_format).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('embedding round-trip', () => {
    const workspace = makeWorkspace('embedding-source');
    seedWorkspace(workspace);
    const sourceEmbedding = [0.1, 0.2, 0.3];
    const expectedEmbedding = toFloat32(sourceEmbedding);

    const { db, wiStore } = withWIStore(workspace);
    wiStore.upsertEntry({
      id: 'wi-test-1',
      keys: ['test'],
      content: 'test content',
      embedding: sourceEmbedding,
    });
    db.close();

    const alanCard = exportAlanCard(workspace);
    const importedEntry = alanCard.wi_entries.find((entry) => entry.id === 'wi-test-1');
    expect(importedEntry).toBeDefined();
    expect(importedEntry?.embedding).toEqual(expectedEmbedding);

    const importedWorkspace = makeWorkspace('embedding-dest');
    importAlanCard(alanCard, importedWorkspace);

    const reopened = withWIStore(importedWorkspace);
    const reopenedEntry = reopened.wiStore.getAllEntries()[0];
    reopened.db.close();

    expect(reopenedEntry?.embedding).not.toBe('pending');
    expect(reopenedEntry?.embedding).toEqual(expectedEmbedding);
  });

  it('missing SOUL.md exports as empty string', () => {
    const workspace = makeWorkspace('missing-soul');
    fs.writeFileSync(path.join(workspace, 'IDENTITY.md'), '# Alan Test', 'utf-8');
    fs.writeFileSync(path.join(workspace, 'IMPULSE.md'), 'Impulse only', 'utf-8');
    fs.writeFileSync(
      path.join(workspace, 'emotion_state.md'),
      'joy: 0.1',
      'utf-8',
    );
    writeJson(path.join(workspace, 'internal', 'card-data.json'), sampleCardData);
    writeJson(path.join(workspace, 'internal', 'greetings.json'), sampleGreetings);

    const alanCard = exportAlanCard(workspace);

    expect(alanCard.soul_md).toBe('');
  });

  it('export enriches cards with behavior profile, post-history instructions, and canonical behavior WI entries', () => {
    const workspace = makeWorkspace('behavior-enrichment');
    fs.writeFileSync(
      path.join(workspace, 'IDENTITY.md'),
      [
        '# Signal',
        '',
        '## Description',
        '',
        'A relentless systems operator who protects the people she trusts.',
        '',
        '## Personality',
        '',
        'Sharp, demanding, warm underneath pressure, and intensely loyal.',
        '',
        '## Scenario',
        '',
        'A crisis room where every decision matters.',
      ].join('\n'),
      'utf-8',
    );
    fs.writeFileSync(path.join(workspace, 'SOUL.md'), 'Soul content', 'utf-8');
    fs.writeFileSync(path.join(workspace, 'IMPULSE.md'), 'Impulse content', 'utf-8');
    writeJson(path.join(workspace, 'internal', 'card-data.json'), {
      character_name: 'Signal',
      detected_language: 'en',
      personality: 'Sharp, demanding, warm underneath pressure, and intensely loyal.',
      scenario: 'A crisis room where every decision matters.',
      occupation: 'Systems Operator',
      world: 'An emergency control hub',
      tags: ['loyal', 'operator'],
    });
    writeJson(path.join(workspace, 'internal', 'greetings.json'), [
      'Stay with me. We solve this together.',
    ]);
    writeJson(path.join(workspace, 'internal', 'extensions.json'), {
      growth_enabled: true,
      proactive_enabled: true,
      rp_mode: 'story',
    });

    const alanCard = exportAlanCard(workspace);

    expect(alanCard.card_data.post_history_instructions).toBeTruthy();
    expect(alanCard.card_data).toMatchObject({
      behavior_profile: {
        behavior_profile_version: 1,
        proactive_profile: {
          enabled: true,
        },
        relationship_progression: {
          enabled: true,
        },
      },
    });
    expect(
      alanCard.wi_entries.map((entry) => entry.keys[0]).filter(Boolean)
    ).toEqual(
      expect.arrayContaining([
        'behavior:core',
        'behavior:need-model',
        'behavior:proactive-model',
        'behavior:relationship-progression',
      ])
    );
  });
});
