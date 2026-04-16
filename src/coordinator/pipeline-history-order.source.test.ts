import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('pipeline does not reverse chat history before prompt assembly', () => {
  const source = readFileSync(new URL('./pipeline.ts', import.meta.url), 'utf8');

  // Invariant: chatHistory stores return chronological order (oldest → newest)
  // and the prompt assembler iterates preserving that order.
  // Reversing here caused the LLM to see conversation backwards and mirror the
  // "greeting" turn as the opening of every response.
  assert.doesNotMatch(
    source,
    /this\.chatHistory\.getRecent\([^)]*\)\s*\.reverse\(\)/,
  );

  // Positive check: the getRecent result is mapped directly (no reverse in the chain).
  assert.match(
    source,
    /this\.chatHistory\.getRecent\(sessionId,\s*historyLimit\)\.map\(m\s*=>/,
  );
});
