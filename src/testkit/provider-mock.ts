export interface OpenAIFetchMockOptions {
  host: string;
  models: string[];
  testReply?: string;
}

type OpenAIFetchMock = (
  input: Request | URL | string,
  init?: RequestInit
) => Promise<Response>;

/**
 * Build a fetch mock for OpenAI-compatible provider probing endpoints.
 */
export function createOpenAIFetchMock(
  options: OpenAIFetchMockOptions
): OpenAIFetchMock {
  const { host, models, testReply = 'probe ok' } = options;

  return async (input: Request | URL | string, init?: RequestInit) => {
    const req = input instanceof Request ? input : new Request(input, init);
    const url = new URL(req.url);

    if (url.host !== host) {
      throw new TypeError('fetch failed');
    }

    if (url.pathname === '/v1/models') {
      return new Response(
        JSON.stringify({
          data: models.map((id) => ({ id })),
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    if (url.pathname === '/v1/chat/completions') {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: testReply } }],
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    }

    return new Response('not found', { status: 404 });
  };
}
