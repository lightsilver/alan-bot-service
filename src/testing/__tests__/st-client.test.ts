import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sendMessage } from '../st-client.js';

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('st-client', () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it('parses st-chat reply format', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ reply: 'hello from st' }),
    });

    const res = await sendMessage('hi', {
      baseUrl: 'http://localhost:8000',
    });
    expect(res.text).toBe('hello from st');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('parses openai-chat-completions format', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [
          {
            message: {
              role: 'assistant',
              content: 'openai style',
            },
          },
        ],
      }),
    });

    const res = await sendMessage('hi', {
      baseUrl: 'http://localhost:18080',
      mode: 'openai-chat-completions',
      model: 'gpt-test',
    });
    expect(res.text).toBe('openai style');
    const [, options] = mockFetch.mock.calls[0] as [
      string,
      { body: string },
    ];
    const body = JSON.parse(options.body);
    expect(body.model).toBe('gpt-test');
    expect(body.messages[0].role).toBe('user');
  });
});
