import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface MockProviderHandle {
  baseUrl: string;
  close: () => Promise<void>;
}

export async function startMockOpenAIProvider(
  models: string[],
): Promise<MockProviderHandle> {
  const server = createServer(async (req, res) => {
    const url = req.url ?? '/';

    if (req.method === 'GET' && url.startsWith('/v1/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: models.map((id) => ({ id })),
        }),
      );
      return;
    }

    if (req.method === 'POST' && url.startsWith('/v1/chat/completions')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: 'probe ok from local mock' } }],
        }),
      );
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });

  await new Promise<void>((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => resolve());
    server.once('error', reject);
  });

  const address = server.address() as AddressInfo | null;
  if (!address) {
    throw new Error('mock provider failed to bind');
  }

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
