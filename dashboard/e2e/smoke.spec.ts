import { expect, test } from '@playwright/test';
import path from 'node:path';

test.describe('Alan dashboard smoke', () => {
  test('navigates key pages and keeps chat input interactive', async ({ page }) => {
    const healthRes = await page.request.get('/api/v1/health');
    expect(healthRes.ok()).toBeTruthy();
    const health = await healthRes.json();
    expect(health.ok).toBeTruthy();
    expect(health.data?.status).toBe('ok');

    const modelsRes = await page.request.get('/api/v1/models');
    expect(modelsRes.ok()).toBeTruthy();
    const models = await modelsRes.json();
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

    const healthRes = await page.request.get('/api/v1/health');
    expect(healthRes.ok()).toBeTruthy();

    const modelsBeforeRes = await page.request.get('/api/v1/models');
    expect(modelsBeforeRes.ok()).toBeTruthy();
    const modelsBefore = await modelsBeforeRes.json();
    expect(modelsBefore.ok).toBeTruthy();
    const existingModels = Array.isArray(modelsBefore.data?.models)
      ? modelsBefore.data.models
      : [];

    for (const model of existingModels) {
      const delRes = await page.request.delete(`/api/v1/models/${model.id}`);
      expect(delRes.ok()).toBeTruthy();
    }

    await page.goto('/models');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Model Management' }),
    ).toBeVisible();

    const quickSetupInput = page.getByPlaceholder(/Paste anything/i);
    await quickSetupInput.fill(
      'curl --url https://example.local/v1/messages -H "x-api-key: sk-xxx"',
    );
    await page.getByRole('button', { name: 'Parse & Detect' }).click();
    await expect(page.getByText('Connected')).toBeVisible();

    await page.getByRole('button', { name: 'Assign as S1' }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/models');
        if (!res.ok()) return null;
        const payload = await res.json();
        const activeId = payload.data?.active?.s1;
        const active = payload.data?.models?.find(
          (m: { id: string }) => m.id === activeId,
        );
        return active?.model_id ?? null;
      })
      .toBe(s1Model);

    await page
      .locator('select')
      .filter({ has: page.getByRole('option', { name: s2Model }) })
      .first()
      .selectOption(s2Model);
    await page.getByRole('button', { name: 'Assign as S2' }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/models');
        if (!res.ok()) return null;
        const payload = await res.json();
        const activeId = payload.data?.active?.s2;
        const active = payload.data?.models?.find(
          (m: { id: string }) => m.id === activeId,
        );
        return active?.model_id ?? null;
      })
      .toBe(s2Model);

    const modelsAfterRes = await page.request.get('/api/v1/models');
    expect(modelsAfterRes.ok()).toBeTruthy();
    const modelsAfter = await modelsAfterRes.json();
    expect(modelsAfter.ok).toBeTruthy();

    const s1ActiveId = modelsAfter.data?.active?.s1;
    const s2ActiveId = modelsAfter.data?.active?.s2;
    const activeS1 = modelsAfter.data?.models?.find((m: { id: string }) => m.id === s1ActiveId);
    const activeS2 = modelsAfter.data?.models?.find((m: { id: string }) => m.id === s2ActiveId);

    expect(activeS1?.model_id).toBe(s1Model);
    expect(activeS2?.model_id).toBe(s2Model);

    const userMessage = `playwright-chat-${stamp}`;
    const chatRes = await page.request.post('/api/v1/chat/messages', {
      data: { message: userMessage },
    });
    expect(chatRes.ok()).toBeTruthy();
    const chatPayload = await chatRes.json();
    expect(chatPayload.ok).toBeTruthy();
    expect(chatPayload.data?.decision).toBeDefined();
  });

  test('import assets, toggle worldbook/preset, and run debug simulate', async ({
    page,
  }) => {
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
          const cardsRes = await page.request.get('/api/v1/cards');
          if (!cardsRes.ok()) return null;
          const cards = await cardsRes.json();
          const active = cards.data?.cards?.find(
            (c: { active?: boolean }) => c.active === true,
          );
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

    await expect
      .poll(
        async () => {
          const worldbooksRes = await page.request.get('/api/v1/worldbooks');
          if (!worldbooksRes.ok()) return null;
          const worldbooks = await worldbooksRes.json();
          const active = worldbooks.data?.worldbooks?.find(
            (w: { active?: boolean }) => w.active === true,
          );
          return active?.name ?? null;
        },
        { timeout: 30_000 },
      )
      .toBe(worldbookName);

    const worldbooksStateRes = await page.request.get('/api/v1/worldbooks');
    expect(worldbooksStateRes.ok()).toBeTruthy();
    const worldbooksState = await worldbooksStateRes.json();
    const activeWorldbook = worldbooksState.data?.worldbooks?.find(
      (w: { active?: boolean }) => w.active === true,
    ) as { id?: string } | undefined;
    const worldbookId = activeWorldbook?.id;
    expect(typeof worldbookId).toBe('string');

    const disableWorldbookRes = await page.request.post(
      `/api/v1/worldbooks/${worldbookId}/disable`,
    );
    expect(disableWorldbookRes.ok()).toBeTruthy();
    await expect
      .poll(async () => {
        const worldbooksRes = await page.request.get('/api/v1/worldbooks');
        if (!worldbooksRes.ok()) return null;
        const worldbooks = await worldbooksRes.json();
        const active = worldbooks.data?.worldbooks?.find(
          (w: { active?: boolean }) => w.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(false);

    const enableWorldbookRes = await page.request.post(
      `/api/v1/worldbooks/${worldbookId}/enable`,
    );
    expect(enableWorldbookRes.ok()).toBeTruthy();
    await expect
      .poll(async () => {
        const worldbooksRes = await page.request.get('/api/v1/worldbooks');
        if (!worldbooksRes.ok()) return null;
        const worldbooks = await worldbooksRes.json();
        const active = worldbooks.data?.worldbooks?.find(
          (w: { active?: boolean }) => w.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(true);

    await page.getByRole('button', { name: /presets/i }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: `pw-preset-${stamp}.json`,
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(presetPayload)),
    });

    await expect
      .poll(
        async () => {
          const presetsRes = await page.request.get('/api/v1/presets');
          if (!presetsRes.ok()) return null;
          const presets = await presetsRes.json();
          const active = presets.data?.presets?.find(
            (p: { active?: boolean }) => p.active === true,
          );
          return active?.id ?? null;
        },
        { timeout: 30_000 },
      )
      .not.toBeNull();

    const presetsRes = await page.request.get('/api/v1/presets');
    expect(presetsRes.ok()).toBeTruthy();
    const presetsPayload = await presetsRes.json();
    const activePreset = presetsPayload.data?.presets?.find(
      (p: { active?: boolean }) => p.active === true,
    ) as { id?: string; source_name?: string } | undefined;
    const presetId = activePreset?.id;
    expect(typeof presetId).toBe('string');

    const disablePresetRes = await page.request.post(
      `/api/v1/presets/${presetId}/disable`,
    );
    expect(disablePresetRes.ok()).toBeTruthy();
    await expect
      .poll(async () => {
        const presetsRes = await page.request.get('/api/v1/presets');
        if (!presetsRes.ok()) return null;
        const presets = await presetsRes.json();
        const active = presets.data?.presets?.find(
          (p: { active?: boolean }) => p.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(false);

    const enablePresetRes = await page.request.post(
      `/api/v1/presets/${presetId}/enable`,
    );
    expect(enablePresetRes.ok()).toBeTruthy();
    await expect
      .poll(async () => {
        const presetsRes = await page.request.get('/api/v1/presets');
        if (!presetsRes.ok()) return null;
        const presets = await presetsRes.json();
        const active = presets.data?.presets?.find(
          (p: { active?: boolean }) => p.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(true);

    const simulateContent = `playwright simulate ${stamp}`;
    await page.goto('/debug');
    const contentInput = page
      .locator('label')
      .filter({ hasText: 'Content' })
      .locator('textarea')
      .first();
    await contentInput.fill(simulateContent);
    await page.getByRole('button', { name: 'Simulate Run' }).click();

    await expect
      .poll(
        async () => {
          const tracesRes = await page.request.get('/api/v1/debug/traces?last=1');
          if (!tracesRes.ok()) return null;
          const traces = await tracesRes.json();
          return traces.data?.traces?.[0]?.event?.content ?? null;
        },
        { timeout: 60_000 },
      )
      .toBe(simulateContent);
  });

  test('chat page asset controls can switch and toggle worldbook/preset', async ({
    page,
  }) => {
    const stamp = Date.now();
    const wbA = `pw-chat-wb-a-${stamp}`;
    const wbB = `pw-chat-wb-b-${stamp}`;
    const presetA = `pw-chat-preset-a-${stamp}`;
    const presetB = `pw-chat-preset-b-${stamp}`;

    const uploadWorldbook = async (name: string) => {
      const res = await page.request.post('/api/v1/worldbooks/upload', {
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
      });
      expect(res.ok()).toBeTruthy();
      const payload = await res.json();
      return payload.data?.worldbook?.id as string;
    };

    const uploadPreset = async (name: string) => {
      const res = await page.request.post('/api/v1/presets/upload', {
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
      });
      expect(res.ok()).toBeTruthy();
      const payload = await res.json();
      return payload.data?.preset?.id as string;
    };

    const wbAId = await uploadWorldbook(wbA);
    await uploadWorldbook(wbB);
    const presetAId = await uploadPreset(presetA);
    await uploadPreset(presetB);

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
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/worldbooks');
        if (!res.ok()) return null;
        const payload = await res.json();
        const active = payload.data?.worldbooks?.find(
          (item: { active?: boolean }) => item.active === true,
        );
        return active?.id ?? null;
      })
      .toBe(wbAId);

    await page.getByRole('button', { name: 'Disable WB' }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/worldbooks');
        if (!res.ok()) return null;
        const payload = await res.json();
        const active = payload.data?.worldbooks?.find(
          (item: { active?: boolean }) => item.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(false);

    await page.getByRole('button', { name: 'Enable WB' }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/worldbooks');
        if (!res.ok()) return null;
        const payload = await res.json();
        const active = payload.data?.worldbooks?.find(
          (item: { active?: boolean }) => item.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(true);

    await expect(
      page.locator('label:has-text("Preset") select').first(),
    ).toBeEnabled();
    await page
      .locator('label:has-text("Preset") select')
      .first()
      .selectOption(presetAId);
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/presets');
        if (!res.ok()) return null;
        const payload = await res.json();
        const active = payload.data?.presets?.find(
          (item: { active?: boolean }) => item.active === true,
        );
        return active?.id ?? null;
      })
      .toBe(presetAId);

    await page.getByRole('button', { name: 'Disable Preset' }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/presets');
        if (!res.ok()) return null;
        const payload = await res.json();
        const active = payload.data?.presets?.find(
          (item: { active?: boolean }) => item.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(false);

    await page.getByRole('button', { name: 'Enable Preset' }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get('/api/v1/presets');
        if (!res.ok()) return null;
        const payload = await res.json();
        const active = payload.data?.presets?.find(
          (item: { active?: boolean }) => item.active === true,
        );
        return active?.enabled ?? null;
      })
      .toBe(true);
  });
});
