import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('clawti engine scopes product history cache and preload by explicit session_id', () => {
  const source = readFileSync(new URL('./clawti-engine.ts', import.meta.url), 'utf8');

  assert.match(source, /const productHistorySessionId =/);
  assert.match(source, /const preloadHistorySessionId =/);
  assert.match(
    source,
    /historyCacheKey =[\s\S]*product:\$\{productHistorySessionId \?\? 'latest'\}/
  );
  assert.match(
    source,
    /chatHistory\.preload\([\s\S]*sessionId:\s*preloadHistorySessionId/
  );
});
