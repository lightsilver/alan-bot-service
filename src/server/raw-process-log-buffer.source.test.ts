import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('raw process log buffer keeps stream metadata and pagination primitives', () => {
  const source = readFileSync(
    new URL('./raw-process-log-buffer.ts', import.meta.url),
    'utf8'
  );

  assert.match(source, /stdout|stderr/);
  assert.match(source, /trace_id|traceId/);
  assert.match(source, /workspaceKey|workspace_key/);
  assert.match(source, /userId|user_id/);
  assert.match(source, /characterId|character_id/);
  assert.match(source, /cursor/);
  assert.match(source, /windowMinutes|window_minutes/);
  assert.match(source, /limit/);
  assert.match(source, /scope/);
});
