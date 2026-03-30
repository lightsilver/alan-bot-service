import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('pipeline downgrades early-contact runtime turns to casual output and removes heavy writing amplifiers', () => {
  const source = readFileSync(new URL('./pipeline.ts', import.meta.url), 'utf8');

  assert.match(source, /const earlyContactRuntime = isEarlyContactRuntime\(cardData, event\.metadata\)/);
  assert.match(source, /const resolvedOutputStyle = earlyContactRuntime\s*\?\s*'casual'/);
  assert.match(source, /earlyContactRuntime \? null : directiveResult\.directive/);
  assert.match(source, /emotionNarrative: earlyContactRuntime \? '' : emotionNarrative/);
});
