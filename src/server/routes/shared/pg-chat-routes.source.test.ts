import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('pg chat routes accept both response_locale_policy and legacy locale_policy request fields', () => {
  const source = readFileSync(new URL('./pg-chat-routes.ts', import.meta.url), 'utf8');

  assert.match(source, /response_locale_policy\?: string;/);
  assert.match(
    source,
    /body\.response_locale_policy \?\? body\.locale_policy/
  );
});
