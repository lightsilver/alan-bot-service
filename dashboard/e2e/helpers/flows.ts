import { expect, type Page } from '@playwright/test';

import { createContextBoundApi } from './api-client';

type ModelSlot = 's1' | 's2';

interface ModelRecord {
  id: string;
  model_id?: string;
  base_url?: string;
  api_format?: string;
}

interface ModelsPayload {
  ok?: boolean;
  data?: {
    models?: ModelRecord[];
    active?: {
      s1?: string;
      s2?: string;
    };
  };
}

interface WorldbookRecord {
  id: string;
  name?: string;
  active?: boolean;
  enabled?: boolean;
}

interface WorldbooksPayload {
  ok?: boolean;
  data?: {
    worldbooks?: WorldbookRecord[];
  };
}

interface PresetRecord {
  id: string;
  source_name?: string;
  active?: boolean;
  enabled?: boolean;
}

interface PresetsPayload {
  ok?: boolean;
  data?: {
    presets?: PresetRecord[];
  };
}

function findModelBySlot(
  models: ModelsPayload,
  slot: ModelSlot,
): ModelRecord | null {
  const activeId = models.data?.active?.[slot];
  if (!activeId) {
    return null;
  }

  const active = models.data?.models?.find((item) => item.id === activeId);
  return active ?? null;
}

export async function clearAllModels(page: Page): Promise<void> {
  const api = createContextBoundApi(page);
  const payload = await api.getJson<ModelsPayload>('/api/v1/models');

  const models = Array.isArray(payload.data?.models) ? payload.data.models : [];
  for (const model of models) {
    await api.deleteOk(`/api/v1/models/${model.id}`);
  }
}

export async function gotoModelsPage(page: Page): Promise<void> {
  await page.goto('/models');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Model Management' }),
  ).toBeVisible();
}

export async function quickSetupParseAndDetect(
  page: Page,
  input: string,
): Promise<void> {
  const quickSetupInput = page.getByPlaceholder(/Paste anything/i);
  await quickSetupInput.fill(input);
  await page.getByRole('button', { name: 'Parse & Detect' }).click();
  await expect(page.getByText('Connected')).toBeVisible();
}

export async function getModelsPayload(
  page: Page,
): Promise<ModelsPayload | null> {
  const api = createContextBoundApi(page);
  return api.getJsonIfOk<ModelsPayload>('/api/v1/models');
}

export async function expectActiveModel(
  page: Page,
  slot: ModelSlot,
  expectedModelId: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const payload = await getModelsPayload(page);
      if (!payload) {
        return null;
      }
      const active = findModelBySlot(payload, slot);
      return active?.model_id ?? null;
    })
    .toBe(expectedModelId);
}

export async function expectActiveModelSnapshot(
  page: Page,
  slot: ModelSlot,
  expected: {
    model: string;
    baseUrl: string;
    format: string;
  },
): Promise<void> {
  await expect
    .poll(async () => {
      const payload = await getModelsPayload(page);
      if (!payload) {
        return null;
      }
      const active = findModelBySlot(payload, slot);
      return {
        model: active?.model_id ?? null,
        baseUrl: active?.base_url ?? null,
        format: active?.api_format ?? null,
      };
    })
    .toEqual(expected);
}

export async function assignModelSlot(
  page: Page,
  slot: ModelSlot,
  expectedModelId: string,
  options?: {
    selectModelId?: string;
  },
): Promise<void> {
  if (slot === 's2' && options?.selectModelId) {
    await page
      .locator('select')
      .filter({ has: page.getByRole('option', { name: options.selectModelId }) })
      .first()
      .selectOption(options.selectModelId);
  }

  const buttonName = slot === 's1' ? 'Assign as S1' : 'Assign as S2';
  await page.getByRole('button', { name: buttonName }).click();
  await expectActiveModel(page, slot, expectedModelId);
}

export async function waitForActiveWorldbookName(
  page: Page,
  expectedName: string,
  timeout = 30_000,
): Promise<void> {
  const api = createContextBoundApi(page);
  await expect
    .poll(
      async () => {
        const payload = await api.getJsonIfOk<WorldbooksPayload>('/api/v1/worldbooks');
        if (!payload) {
          return null;
        }
        const active = payload.data?.worldbooks?.find((item) => item.active === true);
        return active?.name ?? null;
      },
      { timeout },
    )
    .toBe(expectedName);
}

export async function getActiveWorldbook(
  page: Page,
): Promise<WorldbookRecord | null> {
  const api = createContextBoundApi(page);
  const payload = await api.getJson<WorldbooksPayload>('/api/v1/worldbooks');
  const active = payload.data?.worldbooks?.find((item) => item.active === true);
  return active ?? null;
}

export async function setWorldbookEnabled(
  page: Page,
  worldbookId: string,
  enabled: boolean,
): Promise<void> {
  const api = createContextBoundApi(page);
  const action = enabled ? 'enable' : 'disable';
  await api.postOk(`/api/v1/worldbooks/${worldbookId}/${action}`);
}

export async function expectActiveWorldbookId(
  page: Page,
  expectedId: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const active = await getActiveWorldbook(page);
      return active?.id ?? null;
    })
    .toBe(expectedId);
}

export async function expectActiveWorldbookEnabled(
  page: Page,
  enabled: boolean,
): Promise<void> {
  await expect
    .poll(async () => {
      const active = await getActiveWorldbook(page);
      return active?.enabled ?? null;
    })
    .toBe(enabled);
}

export async function waitForAnyActivePreset(
  page: Page,
  timeout = 30_000,
): Promise<string> {
  const api = createContextBoundApi(page);
  await expect
    .poll(
      async () => {
        const payload = await api.getJsonIfOk<PresetsPayload>('/api/v1/presets');
        if (!payload) {
          return null;
        }
        const active = payload.data?.presets?.find((item) => item.active === true);
        return active?.id ?? null;
      },
      { timeout },
    )
    .not.toBeNull();

  const active = await getActivePreset(page);
  if (!active?.id) {
    throw new Error('active preset not found after polling');
  }
  return active.id;
}

export async function getActivePreset(page: Page): Promise<PresetRecord | null> {
  const api = createContextBoundApi(page);
  const payload = await api.getJson<PresetsPayload>('/api/v1/presets');
  const active = payload.data?.presets?.find((item) => item.active === true);
  return active ?? null;
}

export async function setPresetEnabled(
  page: Page,
  presetId: string,
  enabled: boolean,
): Promise<void> {
  const api = createContextBoundApi(page);
  const action = enabled ? 'enable' : 'disable';
  await api.postOk(`/api/v1/presets/${presetId}/${action}`);
}

export async function expectActivePresetId(
  page: Page,
  expectedId: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const active = await getActivePreset(page);
      return active?.id ?? null;
    })
    .toBe(expectedId);
}

export async function expectActivePresetEnabled(
  page: Page,
  enabled: boolean,
): Promise<void> {
  await expect
    .poll(async () => {
      const active = await getActivePreset(page);
      return active?.enabled ?? null;
    })
    .toBe(enabled);
}

export async function uploadWorldbookViaApi(
  page: Page,
  name: string,
): Promise<string> {
  const api = createContextBoundApi(page);
  const payload = await api.postJson<{ data?: { worldbook?: { id?: string } } }>(
    '/api/v1/worldbooks/upload',
    {
      multipart: {
        worldbook: {
          name: `${name}.json`,
          mimeType: 'application/json',
          buffer: Buffer.from(
            JSON.stringify({
              name,
              entries: [
                {
                  keys: [`key-${name}`],
                  content: `content-${name}`,
                  enabled: true,
                },
              ],
            }),
          ),
        },
      },
    },
  );

  const id = payload.data?.worldbook?.id;
  if (!id) {
    throw new Error('worldbook id missing after upload');
  }
  return id;
}

export async function uploadPresetViaApi(
  page: Page,
  name: string,
): Promise<string> {
  const api = createContextBoundApi(page);
  const payload = await api.postJson<{ data?: { preset?: { id?: string } } }>(
    '/api/v1/presets/upload',
    {
      multipart: {
        preset: {
          name: `${name}.json`,
          mimeType: 'application/json',
          buffer: Buffer.from(
            JSON.stringify({
              temperature: 0.7,
              top_p: 0.9,
              prompts: [
                {
                  identifier: `id-${name}`,
                  name,
                  role: 'system',
                  content: `You are ${name}.`,
                  marker: false,
                  injection_position: 0,
                  injection_depth: 0,
                  injection_order: 100,
                  forbid_overrides: false,
                  enabled: true,
                },
              ],
              prompt_order: [
                {
                  character_id: 100000,
                  order: [
                    { identifier: `id-${name}`, enabled: true },
                    { identifier: 'chatHistory', enabled: true },
                  ],
                },
              ],
            }),
          ),
        },
      },
    },
  );

  const id = payload.data?.preset?.id;
  if (!id) {
    throw new Error('preset id missing after upload');
  }
  return id;
}
