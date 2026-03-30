import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('prompt assembler places runtime relationship contract before system prompt in L1', () => {
  const source = readFileSync(new URL('./prompt-assembler.ts', import.meta.url), 'utf8');

  assert.match(
    source,
    /const l1Parts = \[\s*l1PreWI,\s*params\.relationshipContext,\s*params\.systemPrompt/
  );
});
