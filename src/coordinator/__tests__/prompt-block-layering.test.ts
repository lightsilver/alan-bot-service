import { describe, expect, it } from 'vitest';
import { assemble, buildPromptBlocks } from '../prompt-assembler.js';
import type { AssemblyParams } from '../prompt-assembler.js';

function makeParams(overrides: Partial<AssemblyParams> = {}): AssemblyParams {
  return {
    systemPrompt: 'You are a test character.',
    soulMd: '',
    mesExample: '',
    constantWI: [],
    impulseMd: '',
    emotionNarrative: '感受到安静的喜悦。',
    activatedWI: [],
    chatHistory: [{ role: 'user', content: 'hello' }],
    postHistoryInstructions: '',
    ...overrides,
  };
}

describe('prompt block layering', () => {
  it('keeps runtime supplement in a trailing dynamic block', () => {
    const blocks = buildPromptBlocks(
      makeParams({
        runtimeSupplement: 'DYNAMIC-RUNTIME-SUPPLEMENT',
      }),
    );

    expect(blocks.length).toBeGreaterThan(0);
    expect(blocks[blocks.length - 1]).toMatchObject({
      kind: 'dynamic',
      content: 'DYNAMIC-RUNTIME-SUPPLEMENT',
    });
    expect(blocks.slice(0, -1).every((block) => block.kind === 'static')).toBe(true);

    const result = assemble(
      makeParams({
        runtimeSupplement: 'DYNAMIC-RUNTIME-SUPPLEMENT',
      }),
    );

    expect(result.system).toContain('DYNAMIC-RUNTIME-SUPPLEMENT');
  });

  it('changing runtime supplement does not alter static blocks', () => {
    const base = buildPromptBlocks(
      makeParams({
        runtimeSupplement: 'runtime-one',
      }),
    );
    const next = buildPromptBlocks(
      makeParams({
        runtimeSupplement: 'runtime-two',
      }),
    );

    expect(base.slice(0, -1)).toEqual(next.slice(0, -1));
    expect(base[base.length - 1]).not.toEqual(next[next.length - 1]);
  });
});
