import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('clawti PG chat history store can preload admin debug history from isolated tables', () => {
  const source = readFileSync(new URL('./clawti-chat-history-pg.ts', import.meta.url), 'utf8');

  assert.match(source, /historySource\?: 'product' \| 'admin_debug'/);
  assert.match(source, /admin_debug_chat_message/);
  assert.match(source, /admin_debug_chat_session/);
  assert.match(source, /forcedSessionByWorkspace/);
});
