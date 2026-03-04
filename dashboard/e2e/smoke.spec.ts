import { expect, test } from '@playwright/test';
import path from 'node:path';

import { createContextBoundApi } from './helpers/api-client';
import {
  assignModelSlot,
  clearAllModels,
  expectActiveModelSnapshot,
  expectActivePresetEnabled,
  expectActivePresetId,
  expectActiveWorldbookEnabled,
  expectActiveWorldbookId,
  getActivePreset,
  getActiveWorldbook,
  getModelsPayload,
  gotoModelsPage,
  quickSetupParseAndDetect,
  setPresetEnabled,
  setWorldbookEnabled,
  uploadPresetViaApi,
  uploadWorldbookViaApi,
  waitForActiveWorldbookName,
  waitForAnyActivePreset,
} from './helpers/flows';
import { startMockOpenAIProvider } from './helpers/provider-mock';
import {
  enqueueProactiveForTenant,
  expectTenantHasMessage,
  expectTenantMissingMessage,
} from './helpers/tenant';

test.describe('Alan dashboard smoke', () => {
  test('navigates key pages and keeps chat input interactive', async ({ page }) => {
    const api = createContextBoundApi(page);

    const health = await api.getJson<{
      ok?: boolean;
      data?: {
        status?: string;
      };
    }>('/api/v1/health');
    expect(health.ok).toBeTruthy();
    expect(health.data?.status).toBe('ok');

    const models = await api.getJson<{
      ok?: boolean;
      data?: {
        models?: unknown[];
      };
    }>('/api/v1/models');
    expect(models.ok).toBeTruthy();
    expect(Array.isArray(models.data?.models)).toBeTruthy();

    await page.goto('/chat');
    await expect(page).toHaveURL(/\/chat$/);

    const chatInput = page.getByPlaceholder('Type a message...');
    await expect(chatInput).toBeVisible();
    await chatInput.fill('playwright smoke');
    await expect(chatInput).toHaveValue('playwright smoke');

    await page.getByRole('link', { name: 'Import' }).click();
    await expect(page).toHaveURL(/\/import$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Import' }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Models' }).click();
    await expect(page).toHaveURL(/\/models$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Model Management' }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Debug' }).click();
    await expect(page).toHaveURL(/\/debug$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Debug Console' }),
    ).toBeVisible();
  });

  test('quick setup assigns S1/S2 and chat can send', async ({ page }) => {
    const api = createContextBoundApi(page);
    const stamp = Date.now();
    const s1Model = `pw-s1-${stamp}`;
    const s2Model = `pw-s2-${stamp}`;
    const fakeBaseUrl = 'http://127.0.0.1:9998';

    await page.route('**/api/v1/models/parse', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            status: 'ok',
            base_url: fakeBaseUrl,
            api_key: 'pw-test-key',
            model: s1Model,
            api_format: 'anthropic',
          },
        }),
      });
    });

    await page.route('**/api/v1/models/probe', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true,
          data: {
            status: 'ok',
            detected_format: 'anthropic',
            models: [s1Model, s2Model],
            test_reply: 'hi from playwright',
          },
        }),
      });
    });

    const health = await api.getJson<{ ok?: boolean }>('/api/v1/health');
    expect(health.ok).toBeTruthy();

    await clearAllModels(page);
    await gotoModelsPage(page);

    await quickSetupParseAndDetect(
      page,
      'curl --url https://example.local/v1/messages -H "x-api-key: sk-xxx"',
    );

    await assignModelSlot(page, 's1', s1Model);
    await assignModelSlot(page, 's2', s2Model, { selectModelId: s2Model });

    const modelsAfter = await api.getJson<{
      ok?: boolean;
      data?: {
        active?: {
          s1?: string;
          s2?: string;
        };
        models?: Array<{
          id: string;
          model_id?: string;
        }>;
      };
    }>('/api/v1/models');

    expect(modelsAfter.ok).toBeTruthy();

    const s1ActiveId = modelsAfter.data?.active?.s1;
    const s2ActiveId = modelsAfter.data?.active?.s2;
    const activeS1 = modelsAfter.data?.models?.find((m) => m.id === s1ActiveId);
    const activeS2 = modelsAfter.data?.models?.find((m) => m.id === s2ActiveId);

    expect(activeS1?.model_id).toBe(s1Model);
    expect(activeS2?.model_id).toBe(s2Model);

    const chatPayload = await api.postJson<{
      ok?: boolean;
      data?: {
        decision?: unknown;
      };
    }>('/api/v1/chat/messages', {
      data: {
        message: `playwright-chat-${stamp}`,
      },
    });

    expect(chatPayload.ok).toBeTruthy();
    expect(chatPayload.data?.decision).toBeDefined();
  });

  test('quick setup parse/probe works without frontend route mocks', async ({
    page,
  }) => {
    const stamp = Date.now();
    const modelA = `mock-openai-${stamp}`;
    const modelB = `mock-openai-alt-${stamp}`;
    const provider = await startMockOpenAIProvider([modelA, modelB]);

    try {
      await clearAllModels(page);
      await gotoModelsPage(page);

      await quickSetupParseAndDetect(
        page,
        `curl --url ${provider.baseUrl}/v1/chat/completions -H "Authorization: Bearer sk-local-mock-1234567890" -d '{"model":"${modelA}"}'`,
      );

      await assignModelSlot(page, 's1', modelA);
      await expectActiveModelSnapshot(page, 's1', {
        model: modelA,
        baseUrl: provider.baseUrl,
        format: 'openai',
      });
    } finally {
      await provider.close();
    }
  });

  test('import assets, toggle worldbook/preset, and run debug simulate', async ({
    page,
  }) => {
    const api = createContextBoundApi(page);
    const stamp = Date.now();
    const cardPath = path.resolve(process.cwd(), '../cards/lyra.json');
    const worldbookName = `pw-worldbook-${stamp}`;
    const worldbookPayload = {
      name: worldbookName,
      entries: [
        {
          keys: [`pw-key-${stamp}`],
          content: `Playwright worldbook entry ${stamp}`,
          enabled: true,
          position: 4,
        },
      ],
    };
    const presetPayload = {
      temperature: 0.7,
      top_p: 0.9,
      prompts: [
        {
          identifier: `pw-system-${stamp}`,
          name: 'PW System',
          role: 'system',
          content: `You are a Playwright preset ${stamp}.`,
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
            { identifier: `pw-system-${stamp}`, enabled: true },
            { identifier: 'chatHistory', enabled: true },
          ],
        },
      ],
    };

    await page.goto('/import');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Import' }),
    ).toBeVisible();

    await page.locator('input[type="file"]').setInputFiles(cardPath);
    await expect
      .poll(
        async () => {
          const cards = await api.getJsonIfOk<{
            data?: {
              cards?: Array<{
                name?: string;
                active?: boolean;
              }>;
            };
          }>('/api/v1/cards');

          if (!cards) {
            return null;
          }
          const active = cards.data?.cards?.find((c) => c.active === true);
          return active?.name ?? null;
        },
        { timeout: 60_000 },
      )
      .toBe('Lyra');

    await page.getByRole('button', { name: /worldbooks/i }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: `pw-worldbook-${stamp}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(worldbookPayload)),
    });

    await waitForActiveWorldbookName(page, worldbookName);

    const activeWorldbook = await getActiveWorldbook(page);
    expect(typeof activeWorldbook?.id).toBe('string');
    const worldbookId = activeWorldbook?.id;
    if (!worldbookId) {
      throw new Error('missing active worldbook id after import');
    }

    await setWorldbookEnabled(page, worldbookId, false);
    await expectActiveWorldbookEnabled(page, false);

    await setWorldbookEnabled(page, worldbookId, true);
    await expectActiveWorldbookEnabled(page, true);

    await page.getByRole('button', { name: /presets/i }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: `pw-preset-${stamp}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(presetPayload)),
    });

    await waitForAnyActivePreset(page);

    const activePreset = await getActivePreset(page);
    expect(typeof activePreset?.id).toBe('string');
    const presetId = activePreset?.id;
    if (!presetId) {
      throw new Error('missing active preset id after import');
    }

    await setPresetEnabled(page, presetId, false);
    await expectActivePresetEnabled(page, false);

    await setPresetEnabled(page, presetId, true);
    await expectActivePresetEnabled(page, true);

    const simulateContent = `playwright simulate ${stamp}`;
    await page.goto('/debug');

    const contentInput = page
      .locator('label')
      .filter({ hasText: 'Content' })
      .locator('textarea')
      .first();
    await contentInput.fill(simulateContent);
    await page.getByRole('button', { name: 'Simulate Run' }).click();

    const traceDetail = page
      .locator('section')
      .filter({
        has: page.getByRole('heading', { level: 2, name: 'Trace Detail' }),
      })
      .first();
    await expect(traceDetail).toContainText(simulateContent, { timeout: 60_000 });
  });

  test('chat page asset controls can switch and toggle worldbook/preset', async ({
    page,
  }) => {
    const stamp = Date.now();
    const wbA = `pw-chat-wb-a-${stamp}`;
    const wbB = `pw-chat-wb-b-${stamp}`;
    const presetA = `pw-chat-preset-a-${stamp}`;
    const presetB = `pw-chat-preset-b-${stamp}`;

    const wbAId = await uploadWorldbookViaApi(page, wbA);
    await uploadWorldbookViaApi(page, wbB);
    const presetAId = await uploadPresetViaApi(page, presetA);
    await uploadPresetViaApi(page, presetB);

    await page.goto('/chat');
    await expect(page).toHaveURL(/\/chat$/);

    await expect(
      page.locator('label:has-text("Worldbook") select').first(),
    ).toBeVisible();
    await expect(
      page.locator('label:has-text("Preset") select').first(),
    ).toBeVisible();

    await page
      .locator('label:has-text("Worldbook") select')
      .first()
      .selectOption(wbAId);
    await expectActiveWorldbookId(page, wbAId);

    await page.getByRole('button', { name: 'Disable WB' }).click();
    await expectActiveWorldbookEnabled(page, false);

    await page.getByRole('button', { name: 'Enable WB' }).click();
    await expectActiveWorldbookEnabled(page, true);

    await expect(
      page.locator('label:has-text("Preset") select').first(),
    ).toBeEnabled();
    await page
      .locator('label:has-text("Preset") select')
      .first()
      .selectOption(presetAId);
    await expectActivePresetId(page, presetAId);

    await page.getByRole('button', { name: 'Disable Preset' }).click();
    await expectActivePresetEnabled(page, false);

    await page.getByRole('button', { name: 'Enable Preset' }).click();
    await expectActivePresetEnabled(page, true);
  });

  test('proactive messages are isolated by tenant id', async ({ page }) => {
    const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const tenantA = `pw-tenant-a-${stamp}`;
    const tenantB = `pw-tenant-b-${stamp}`;
    const contentA = `tenant-a-message-${stamp}`;
    const contentB = `tenant-b-message-${stamp}`;

    await enqueueProactiveForTenant(page, tenantA, contentA);
    await enqueueProactiveForTenant(page, tenantB, contentB);

    await expectTenantHasMessage(page, tenantA, contentA);
    await expectTenantHasMessage(page, tenantB, contentB);
    await expectTenantMissingMessage(page, tenantA, contentB);
    await expectTenantMissingMessage(page, tenantB, contentA);
  });

  test('models payload helper stays tenant-safe with context-bound request', async ({
    page,
  }) => {
    const payload = await getModelsPayload(page);
    expect(payload).not.toBeNull();
  });
});
