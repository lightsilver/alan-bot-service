import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('clawti WI store reads only soulvai2 schema for product WI truth', () => {
  const source = readFileSync(new URL('./clawti-wi-pg.ts', import.meta.url), 'utf8');

  assert.match(source, /FROM soulvai2\.alan_wi_entry/);
  assert.doesNotMatch(source, /FROM clawti\.alan_wi_entry/);
  assert.doesNotMatch(source, /activeSchema/);
});
