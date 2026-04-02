/**
 * Full-path user-anchor regression tests.
 *
 * Locks the production bad sample so the prompt shape guarantees:
 * - S1 sees anti-clarification guidance
 * - S2 prompt does not end with assistant message on reactive triggers
 * - Missing overlay + authenticated upstream → neutral fallback, not early-contact
 * - Engagement reminder is present
 *
 * Production bad sample (2026-04-02):
 *   User: 一般，怎么没有些其他动作
 *   Bad reply: 你想要安慰，还是解决办法？
 *   Bad S1 projection: "need more data / optimize future engagements"
 */
import { describe, it, expect } from 'vitest';
import { assemble } from '../prompt-assembler.js';
import type { AssemblyParams } from '../prompt-assembler.js';
import { buildSystem1Prompt } from '../system1/prompt.js';
import type { System1PromptParams } from '../system1/types.js';

// ── Helpers ──────────────────────────────────────────────────

function makeAssemblyParams(overrides: Partial<AssemblyParams> = {}): AssemblyParams {
  return {
    systemPrompt: 'You are Elon, a witty tech visionary.',
    soulMd: '',
    mesExample: '',
    constantWI: [],
    impulseMd: '',
    emotionNarrative: '平静但略带好奇。',
    activatedWI: [],
    chatHistory: [
      { role: 'user', content: '一般，怎么没有些其他动作' },
    ],
    postHistoryInstructions: '',
    triggerType: 'user_message',
    language: 'zh',
    ...overrides,
  };
}

function makeS1Params(overrides: Partial<System1PromptParams> = {}): System1PromptParams {
  return {
    characterFilter: 'Elon — witty, direct, action-oriented.',
    emotionState: {
      joy: 0.5, sadness: 0.1, anger: 0.05, anxiety: 0.1, longing: 0.2, trust: 0.6,
    },
    eventContent: '一般，怎么没有些其他动作',
    triggerType: 'user_message',
    wiDirectory: [],
    language: 'zh',
    previousImpulse: null,
    ...overrides,
  };
}

// ── S1 Prompt Shape ──────────────────────────────────────────

describe('S1 prompt: anti-clarification defense', () => {
  it('system prompt contains Execute-First Intent Recognition section', () => {
    const { system } = buildSystem1Prompt(makeS1Params());
    expect(system).toContain('## Execute-First Intent Recognition');
  });

  it('system prompt contains concrete WRONG cognitive_projection examples', () => {
    const { system } = buildSystem1Prompt(makeS1Params());
    expect(system).toContain('They seem unsatisfied. I should ask what kind of response they prefer.');
    expect(system).toContain('I need to understand what they want before responding.');
  });

  it('system prompt contains concrete CORRECT cognitive_projection examples', () => {
    const { system } = buildSystem1Prompt(makeS1Params());
    expect(system).toContain('They want me to do something concrete right now. Time to act.');
    expect(system).toContain('Not happy with the passivity. I should take initiative.');
  });

  it('includes relationshipContext in user message when provided', () => {
    const { messages } = buildSystem1Prompt(makeS1Params({
      relationshipContext: 'Turn Runtime Contract: {"level":3,"max_questions":2}',
    }));
    const userContent = messages[0].content;
    expect(userContent).toContain('Relationship Runtime Context');
    expect(userContent).toContain('Turn Runtime Contract');
  });

  it('includes execute-first guidance in relationshipContext when provided', () => {
    const executeFirstContext =
      'Turn Runtime Contract:\n{"max_questions":0}\n- [执行优先] 用户要求直接行动。';
    const { messages } = buildSystem1Prompt(makeS1Params({
      relationshipContext: executeFirstContext,
    }));
    const userContent = messages[0].content;
    expect(userContent).toContain('执行优先');
    expect(userContent).toContain('max_questions');
  });
});

// ── S2 Assembled Prompt Shape ────────────────────────────────

describe('S2 prompt shape: production bad sample', () => {
  it('reactive trigger does NOT produce assistant-tail message', () => {
    const { messages } = assemble(makeAssemblyParams({
      assistantPrefill: '**她抬起头。**',
    }));
    const lastMsg = messages[messages.length - 1];
    expect(lastMsg.role).toBe('user');
  });

  it('engagement reminder is present for non-casual output style', () => {
    const { messages } = assemble(makeAssemblyParams({
      outputStyle: 'default',
      postHistoryInstructions: '保持角色。',
    }));
    const allUserContent = messages
      .filter(m => m.role === 'user')
      .map(m => m.content)
      .join('\n');
    expect(allUserContent).toContain('请在回复中自然地关注用户');
  });

  it('relationship context with overlay → uses overlay level, not default', () => {
    const { messages } = assemble(makeAssemblyParams({
      relationshipContext:
        'Turn Runtime Contract:\n{"level":5,"effective_level":5,"warmth_boosted":false,"max_questions":3}',
    }));
    // The relationship context should appear in L1 of the system prompt,
    // not be overridden by early-contact defaults
    // (This test validates the assembler respects whatever context is passed in)
    const { system } = assemble(makeAssemblyParams({
      relationshipContext:
        'Turn Runtime Contract:\n{"level":5,"effective_level":5}',
    }));
    expect(system).toContain('"level":5');
    expect(system).toContain('"effective_level":5');
  });

  it('no relationship context → system prompt still has structure (no crash)', () => {
    const { system, messages } = assemble(makeAssemblyParams({
      relationshipContext: undefined,
    }));
    expect(system).toBeTruthy();
    expect(messages.length).toBeGreaterThan(0);
  });

  it('with execute-first relationship context → maxQuestions=0 visible in system', () => {
    const { system } = assemble(makeAssemblyParams({
      relationshipContext:
        '本轮运行时合同：\n{"max_questions":0}\n- [执行优先] 用户要求直接行动。不要提问。',
    }));
    expect(system).toContain('max_questions');
    expect(system).toContain('执行优先');
  });
});
