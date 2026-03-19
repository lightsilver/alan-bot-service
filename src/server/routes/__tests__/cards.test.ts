import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmotionStateStore } from '../../../storage/emotion-state.js';
import type { AlanCardV1, ImportResult } from '../../../card-import/types.js';
import type { GenerateAlanResult } from '../../../card-import/generator/types.js';
import type { AlanEngine } from '../../engine.js';

const generateAlanCardMock = vi.fn();
const exportAlanCardMock = vi.fn();

vi.mock('../../../card-import/generator/index.js', () => ({
  generateAlanCard: (...args: unknown[]) => generateAlanCardMock(...args),
}));

vi.mock('../../../card-import/alan-format.js', () => ({
  exportAlanCard: (...args: unknown[]) => exportAlanCardMock(...args),
}));

import { cardRoutes } from '../cards.js';

function makeEngineStub(workspacePath: string): AlanEngine {
  return {
    config: {
      workspace_path: workspacePath,
      embedding_url: '',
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
});
