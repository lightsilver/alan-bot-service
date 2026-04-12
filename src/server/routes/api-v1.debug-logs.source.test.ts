import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('api-v1 exposes a trace-scoped debug logs route', () => {
  const source = readFileSync(new URL('./api-v1.ts', import.meta.url), 'utf8');

  assert.match(source, /\/api\/v1\/debug\/traces\/:id\/logs/);
  assert.match(source, /trace[_-]id|traceId/);
});
