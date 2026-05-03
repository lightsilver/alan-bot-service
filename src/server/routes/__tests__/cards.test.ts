import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmotionStateStore } from '../../../storage/emotion-state.js';
import type { AlanCardV1, ImportResult } from '../../../card-import/types.js';
import type { GenerateAlanResult } from '../../../card-import/generator/types.js';
import type { AlanEngine } from '../../engine.js';

const generateAlanCardMock = vi.fn();
const generateAlanCardFromFieldsMock = vi.fn();
const exportAlanCardMock = vi.fn();

vi.mock('../../../card-import/generator/index.js', () => ({
  generateAlanCard: (...args: unknown[]) => generateAlanCardMock(...args),
  generateAlanCardFromFields: (...args: unknown[]) =>
    generateAlanCardFromFieldsMock(...args),
}));

vi.mock('../../../card-import/alan-format.js', () => ({
  exportAlanCard: (...args: unknown[]) => exportAlanCardMock(...args),
}));

import { cardRoutes } from '../cards.js';
import { apiV1Routes } from '../api-v1.js';

function makeEngineStub(workspacePath: string): AlanEngine {
  return {
    config: {
      workspace_path: workspacePath,
      embedding_url: 'https://api.siliconflow.cn',
      embedding_api_key: 'embedding-key',
      embedding_model: 'test-embedding-model',
    },
    pipeline: {
      invalidateCardDataCache: vi.fn(),
    },
    reloadCardRuntime: vi.fn(),
  } as unknown as AlanEngine;
}

function makeAlanCard(
  embedding: number[] | null,
  behavioralEngine?: ImportResult['behavioral_engine'],
): AlanCardV1 {
  return {
    spec: 'alan_card_v1',
    spec_version: '1.0',
    compiled_at: '2026-03-19T00:00:00.000Z',
    identity_md: '# Luna',
    soul_md: 'Soul',
    impulse_md: '# Impulse\n',
    emotion_state_md: '',
    card_data: {
      system_prompt: '',
      post_history_instructions: '',
      mes_example: '',
      character_name: 'Luna',
      detected_language: 'en',
      behavioral_engine: behavioralEngine,
    },
    greetings: ['Hello'],
    extensions: {
      behavioral_engine: behavioralEngine,
    },
    wi_entries: [
      {
        id: 'wi-1',
        keys: ['moon'],
        content: 'Moon lore',
        enabled: true,
        embedding,
      },
    ],
  };
}

describe('card generate route', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alan-cards-route-test-'));
    generateAlanCardMock.mockReset();
    generateAlanCardFromFieldsMock.mockReset();
    exportAlanCardMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns 400 for malformed JSON bodies', async () => {
    const app = cardRoutes(makeEngineStub(tmpDir));

    const res = await app.request('http://local/admin/cards/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: '{',
    });

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: 'Invalid JSON body' });
    expect(generateAlanCardMock).not.toHaveBeenCalled();
  });

  it('resets session state from import baseline and saves the exported workspace snapshot', async () => {
    const behavioralEngine = {
      schema_version: '1.0',
      emotion_baseline: {
        joy: 0.2,
        trust: 0.8,
      },
    };
    const generatedCard = makeAlanCard(null);
    const exportedCard = makeAlanCard([0.1, 0.2, 0.3], behavioralEngine);
    const importResult: ImportResult = {
      identity_path: path.join(tmpDir, 'IDENTITY.md'),
      system_prompt: undefined,
      post_history_instructions: undefined,
      mes_example: '',
      greetings: ['Hello'],
      behavioral_engine: behavioralEngine,
      wi_count: 1,
      detected_language: 'en',
      report: {
        wi_total_in_card: 1,
        wi_imported: 1,
        wi_skipped: 0,
        fields_mapped: [],
        warnings: [],
      },
      from_alan_format: true,
    };
    const generateResult: GenerateAlanResult = {
      card: generatedCard,
      extracted_fields: {
        name: 'Luna',
        tagline: 'Moonlit archivist',
        description: 'A quiet moonlit archivist.',
        personality: 'Warm and reserved.',
        occupation: 'Archivist',
        scenario: 'A calm nocturnal library.',
        interests: ['books', 'moonlight', 'tea'],
        appearance_description: 'Silver hair and a midnight coat.',
        system_prompt: '',
        tags: ['calm', 'moonlit'],
        creator_notes: '',
        emotion_baseline: { joy: 0.2, trust: 0.8 },
        detected_language: 'en',
      },
      importResult,
      llmStats: {
        calls: 1,
        total_input_tokens: 10,
        total_output_tokens: 20,
      },
    };

    generateAlanCardMock.mockResolvedValue(generateResult);
    exportAlanCardMock.mockReturnValue(exportedCard);

    const engine = makeEngineStub(tmpDir);
    const app = cardRoutes(engine);
    const res = await app.request('http://local/admin/cards/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: 'Generate Luna' }),
    });

    expect(res.status).toBe(201);
    expect(exportAlanCardMock).toHaveBeenCalledWith(tmpDir);
    expect(engine.pipeline.invalidateCardDataCache).toHaveBeenCalledTimes(1);
    expect(engine.reloadCardRuntime).toHaveBeenCalledTimes(1);

    const manifest = JSON.parse(
      fs.readFileSync(
        path.join(tmpDir, 'internal', 'cards', 'manifest.json'),
        'utf-8',
      ),
    ) as { cards: Array<{ file: string }> };
    const savedCard = JSON.parse(
      fs.readFileSync(
        path.join(tmpDir, 'internal', 'cards', manifest.cards[0].file),
        'utf-8',
      ),
    ) as AlanCardV1;

    expect(savedCard.wi_entries[0].embedding).toEqual([0.1, 0.2, 0.3]);
    expect(savedCard.card_data.behavioral_engine).toEqual(behavioralEngine);

    const emotion = new EmotionStateStore().read(tmpDir);
    expect(emotion).not.toBeNull();
    expect(emotion?.baseline.joy).toBeCloseTo(0.2, 3);
    expect(emotion?.baseline.trust).toBeCloseTo(0.8, 3);
    expect(emotion?.current.joy).toBeCloseTo(0.2, 3);
    expect(fs.readFileSync(path.join(tmpDir, 'IMPULSE.md'), 'utf-8')).toContain(
      'Waiting...',
    );
  });

  it('returns full AlanCardV1 payload for admin cards create when output=full', async () => {
    const exportedCard = makeAlanCard([0.1, 0.2, 0.3]);
    generateAlanCardFromFieldsMock.mockResolvedValue({
      card: exportedCard,
      raw_card: makeAlanCard(null),
      extracted_fields: {
        name: 'Luna',
        tagline: 'Moonlit archivist',
        description: 'A quiet moonlit archivist.',
        personality: 'Warm and reserved.',
        occupation: 'Archivist',
        scenario: 'A calm nocturnal library.',
        interests: ['books', 'moonlight'],
        appearance_description: 'Silver hair.',
        system_prompt: '',
        tags: ['calm'],
        creator_notes: '',
        emotion_baseline: { joy: 0.2 },
        detected_language: 'en',
      },
      importResult: {
        identity_path: path.join(tmpDir, 'IDENTITY.md'),
        system_prompt: undefined,
        post_history_instructions: undefined,
        mes_example: '',
        greetings: ['Hello'],
        behavioral_engine: undefined,
        wi_count: 1,
        detected_language: 'en',
        report: {
          wi_total_in_card: 1,
          wi_imported: 1,
          wi_skipped: 0,
          fields_mapped: [],
          warnings: [],
        },
        from_alan_format: true,
      },
      llmStats: {
        calls: 3,
        total_input_tokens: 100,
        total_output_tokens: 60,
      },
    });

    const app = cardRoutes(makeEngineStub(tmpDir));
    const res = await app.request('http://local/admin/cards/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Luna',
        description: 'A quiet moonlit archivist.',
        output: 'full',
      }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      status: string;
      manifest_id: string;
      card: AlanCardV1;
      draft_fields: { tagline: string };
    };
    expect(body.status).toBe('ok');
    expect(body.manifest_id).toBeTruthy();
    expect(body.card.spec).toBe('alan_card_v1');
    expect(body.card.wi_entries[0]?.embedding).toBeNull();
    expect(body.draft_fields.tagline).toBe('Moonlit archivist');
  });

  it('preserves explicit source_text while appending structured supplemental context for cards create', async () => {
    const exportedCard = makeAlanCard([0.1, 0.2, 0.3]);
    generateAlanCardFromFieldsMock.mockResolvedValue({
      card: exportedCard,
      raw_card: makeAlanCard(null),
      extracted_fields: {
        name: 'Luna',
        tagline: 'Moonlit archivist',
        description: 'A quiet moonlit archivist.',
        personality: 'Warm and reserved.',
        occupation: 'Archivist',
        scenario: 'A calm nocturnal library.',
        interests: ['books', 'moonlight'],
        appearance_description: 'Silver hair.',
        system_prompt: '',
        tags: ['calm'],
        creator_notes: '',
        emotion_baseline: { joy: 0.2 },
        detected_language: 'en',
      },
      importResult: {
        identity_path: path.join(tmpDir, 'IDENTITY.md'),
        system_prompt: undefined,
        post_history_instructions: undefined,
        mes_example: '',
        greetings: ['Hello'],
        behavioral_engine: undefined,
        wi_count: 1,
        detected_language: 'en',
        report: {
          wi_total_in_card: 1,
          wi_imported: 1,
          wi_skipped: 0,
          fields_mapped: [],
          warnings: [],
        },
        from_alan_format: true,
      },
      llmStats: {
        calls: 3,
        total_input_tokens: 100,
        total_output_tokens: 60,
      },
    });

    const app = cardRoutes(makeEngineStub(tmpDir));
    const sourceText = 'Full rich source text from import/simple/detailed upstream';
    await app.request('http://local/admin/cards/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Luna',
        description: 'A quiet moonlit archivist.',
        source_text: sourceText,
        output: 'full',
      }),
    });

    const firstCall = generateAlanCardFromFieldsMock.mock.calls[0]?.[0] as {
      fields: { name: string };
      sourceText: string;
      embeddingConfig?: { baseUrl?: string; apiKey?: string; model?: string };
    };
    expect(firstCall.fields.name).toBe('Luna');
    expect(firstCall.sourceText).toContain(sourceText);
    expect(firstCall.sourceText).toContain('Structured supplement:');
    expect(firstCall.embeddingConfig).toEqual({
      baseUrl: 'https://api.siliconflow.cn',
      apiKey: 'embedding-key',
      model: 'test-embedding-model',
    });
    expect(generateAlanCardMock).not.toHaveBeenCalled();
  });

  it('builds richer structured source text with extended character-book metadata when source_text is absent', async () => {
    const exportedCard = makeAlanCard([0.1, 0.2, 0.3]);
    generateAlanCardFromFieldsMock.mockResolvedValue({
      card: exportedCard,
      raw_card: makeAlanCard(null),
      extracted_fields: {
        name: 'Luna',
        tagline: 'Moonlit archivist',
        description: 'A quiet moonlit archivist.',
        personality: 'Warm and reserved.',
        occupation: 'Archivist',
        scenario: 'A calm nocturnal library.',
        interests: ['books', 'moonlight'],
        appearance_description: 'Silver hair.',
        system_prompt: '',
        tags: ['calm'],
        creator_notes: '',
        emotion_baseline: { joy: 0.2 },
        detected_language: 'en',
      },
      importResult: {
        identity_path: path.join(tmpDir, 'IDENTITY.md'),
        system_prompt: undefined,
        post_history_instructions: undefined,
        mes_example: '',
        greetings: ['Hello'],
        behavioral_engine: undefined,
        wi_count: 1,
        detected_language: 'en',
        report: {
          wi_total_in_card: 1,
          wi_imported: 1,
          wi_skipped: 0,
          fields_mapped: [],
          warnings: [],
        },
        from_alan_format: true,
      },
      llmStats: {
        calls: 3,
        total_input_tokens: 100,
        total_output_tokens: 60,
      },
    });

    const app = cardRoutes(makeEngineStub(tmpDir));
    await app.request('http://local/admin/cards/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Luna',
        description: 'A quiet moonlit archivist.',
        personality: 'Warm and reserved.',
        occupation: 'Archivist',
        scenario: 'A calm nocturnal library.',
        first_mes: 'Hello there',
        mes_example: 'Example line',
        post_history_instructions: 'Stay warm',
        tags: ['calm'],
        alternate_greetings: ['Good evening'],
        extensions: {
          gender: 'female',
          age: 27,
          race: 'human',
          interests: ['books', 'moonlight'],
          values: ['curiosity', 'care'],
          proactive_enabled: true,
          growth_enabled: true,
          rp_mode: 'story',
        },
        character_book: [
          {
            keys: ['archive'],
            content: 'The archives never sleep.',
            priority: 42,
            constant: true,
            enabled: true,
          },
        ],
        output: 'full',
      }),
    });

    const firstCall = generateAlanCardFromFieldsMock.mock.calls[0]?.[0] as {
      sourceText: string;
    };
    expect(firstCall.sourceText).toContain('Gender: female');
    expect(firstCall.sourceText).toContain('Age: 27');
    expect(firstCall.sourceText).toContain('Race: human');
    expect(firstCall.sourceText).toContain('Values: curiosity, care');
    expect(firstCall.sourceText).toContain('Proactive enabled: true');
    expect(firstCall.sourceText).toContain('Growth enabled: true');
    expect(firstCall.sourceText).toContain('RP mode: story');
    expect(firstCall.sourceText).toContain('priority: 42');
    expect(firstCall.sourceText).toContain('constant: true');
    expect(firstCall.sourceText).toContain('enabled: true');
  });

  it('forwards api v1 cards create through the standard envelope', async () => {
    const exportedCard = makeAlanCard([0.1, 0.2, 0.3]);
    generateAlanCardFromFieldsMock.mockResolvedValue({
      card: exportedCard,
      raw_card: makeAlanCard(null),
      extracted_fields: {
        name: 'Luna',
        tagline: 'Moonlit archivist',
        description: 'A quiet moonlit archivist.',
        personality: 'Warm and reserved.',
        occupation: 'Archivist',
        scenario: 'A calm nocturnal library.',
        interests: ['books', 'moonlight'],
        appearance_description: 'Silver hair.',
        system_prompt: '',
        tags: ['calm'],
        creator_notes: '',
        emotion_baseline: { joy: 0.2 },
        detected_language: 'en',
      },
      importResult: {
        identity_path: path.join(tmpDir, 'IDENTITY.md'),
        system_prompt: undefined,
        post_history_instructions: undefined,
        mes_example: '',
        greetings: ['Hello'],
        behavioral_engine: undefined,
        wi_count: 1,
        detected_language: 'en',
        report: {
          wi_total_in_card: 1,
          wi_imported: 1,
          wi_skipped: 0,
          fields_mapped: [],
          warnings: [],
        },
        from_alan_format: true,
      },
      llmStats: {
        calls: 3,
        total_input_tokens: 100,
        total_output_tokens: 60,
      },
    });

    const app = apiV1Routes(makeEngineStub(tmpDir));
    const res = await app.request('http://local/api/v1/cards/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'Luna',
        description: 'A quiet moonlit archivist.',
        output: 'full',
      }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      ok: boolean;
      data: {
        status: string;
        manifest_id: string;
        card: AlanCardV1;
      };
    };
    expect(body.ok).toBe(true);
    expect(body.data.status).toBe('ok');
    expect(body.data.manifest_id).toBeTruthy();
    expect(body.data.card.spec).toBe('alan_card_v1');
  });

  it('exports stored alan cards by manifest id even when they are not the current active workspace snapshot', async () => {
    const exportedCard = makeAlanCard([0.1, 0.2, 0.3]);
    const manifestDir = path.join(tmpDir, 'internal', 'cards');
    fs.mkdirSync(manifestDir, { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir, 'manifest.json'),
      JSON.stringify({
        cards: [
          {
            id: 'manifest-2',
            name: 'Lyra',
            file: 'manifest-2.alan.json',
            detected_language: 'en',
            wi_count: 1,
            active: false,
            imported_at: new Date().toISOString(),
          },
        ],
      }),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(manifestDir, 'manifest-2.alan.json'),
      JSON.stringify(exportedCard, null, 2),
      'utf-8',
    );

    const app = apiV1Routes(makeEngineStub(tmpDir));
    const res = await app.request(
      'http://local/api/v1/cards/manifest-2/export-alan?include_embeddings=true',
      {
        method: 'GET',
      },
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      ok: boolean;
      data: AlanCardV1;
    };
    expect(body.ok).toBe(true);
    expect(body.data.wi_entries[0]?.embedding).toEqual([0.1, 0.2, 0.3]);
  });
});
