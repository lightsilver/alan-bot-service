import { describe, expect, it } from 'vitest';

import { createOpenAIFetchMock } from '../provider-mock.js';

describe('createOpenAIFetchMock', () => {
  it('returns openai-compatible models and completion payloads', async () => {
    const fetchMock = createOpenAIFetchMock({
      host: 'mock-openai.local',
      models: ['gpt-4o-mini', 'gpt-4.1-nano'],
      testReply: 'hello from mock',
    });

    const modelsRes = await fetchMock('http://mock-openai.local/v1/models');
    expect(modelsRes.status).toBe(200);
    expect(await modelsRes.json()).toEqual({
      data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4.1-nano' }],
    });

    const chatRes = await fetchMock(
      'http://mock-openai.local/v1/chat/completions',
      {
        method: 'POST',
      },
    );
    expect(chatRes.status).toBe(200);
    expect(await chatRes.json()).toEqual({
      choices: [{ message: { content: 'hello from mock' } }],
    });
  });

  it('throws for unexpected hosts to match probe failure behavior', async () => {
    const fetchMock = createOpenAIFetchMock({
      host: 'mock-openai.local',
      models: ['gpt-4o-mini'],
    });

    await expect(
      fetchMock('http://another-host.local/v1/models'),
    ).rejects.toThrow('fetch failed');
  });
});
