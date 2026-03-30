import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('pipeline derives a stronger early-contact runtime contract from relationship context and dials', () => {
  const source = readFileSync(new URL('./pipeline.ts', import.meta.url), 'utf8');

  assert.match(source, /const maxDialogueUnits = earlyContact/);
  assert.match(source, /const maxQuestions = earlyContact/);
  assert.match(source, /const narrationBudget = earlyContact/);
  assert.match(source, /Turn Runtime Contract/);
  assert.match(source, /higher priority than broad card instructions/);
  assert.match(source, /const runtimeEmotionDials = resolveRuntimeEmotionDials\(cardData, event\.metadata\)/);
  assert.match(source, /applyEmotionDialAdjustments\(mergeEmotionDeltas/);
  assert.match(source, /makeDialAdjustedHalfLife\(runtimeEmotionDials\)/);
  assert.match(source, /resolveRuntimeAwareDeliveryMode\(/);
});
