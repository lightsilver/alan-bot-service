import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('api-v1 exposes structured and raw trace-scoped debug log routes with pagination', () => {
  const source = readFileSync(new URL('./api-v1.ts', import.meta.url), 'utf8');

  assert.match(source, /\/api\/v1\/debug\/traces\/:id\/logs/);
  assert.match(source, /\/api\/v1\/debug\/traces\/:id\/raw-logs/);
  assert.match(source, /trace[_-]id|traceId/);
  assert.match(source, /window_minutes/);
  assert.match(source, /cursor/);
  assert.match(source, /limit/);
  assert.match(source, /scope/);
});
