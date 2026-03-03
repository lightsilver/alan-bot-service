/**
 * Structural Validator Tests — validates all check items from PRD §5.1.
 */

import { describe, it, expect } from 'vitest';
import { validateCard } from '../validator/structural.js';
import type { STCardV2 } from '../types.js';

function makeCard(overrides?: Partial<STCardV2>): STCardV2 {
  return {
    name: 'TestChar',
    description: '一个活泼可爱的测试角色',
    personality: 'Cheerful and curious',
    scenario: 'A quiet afternoon',
    first_mes: 'Hello there!',
    mes_example: '<START>\n{{user}}: Hi\n{{char}}: Hello!',
    alternate_greetings: ['Hey!'],
    extensions: {
      behavioral_engine: {
        schema_version: '1.0',
        emotion_baseline: { joy: 0.6, trust: 0.5 },
      },
    },
    ...overrides,
  };
}

describe('Structural Validator: errors', () => {
  it('passes a valid card with no errors', () => {
    const result = validateCard(makeCard());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('errors on empty name', () => {
    const result = validateCard(makeCard({ name: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'EMPTY_NAME')).toBe(true);
  });

  it('errors on whitespace-only name', () => {
    const result = validateCard(makeCard({ name: '   ' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'EMPTY_NAME')).toBe(true);
  });

  it('errors on empty description', () => {
    const result = validateCard(makeCard({ description: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'EMPTY_DESCRIPTION')).toBe(true);
  });

  it('errors on empty first_mes', () => {
    const result = validateCard(makeCard({ first_mes: '' }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'EMPTY_FIRST_MES')).toBe(true);
  });

  it('errors on emotion_baseline out of range (>1)', () => {
    const result = validateCard(makeCard({
      extensions: {
        behavioral_engine: {
          schema_version: '1.0',
          emotion_baseline: { joy: 1.5 },
        },
      },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'EMOTION_OUT_OF_RANGE')).toBe(true);
  });

  it('errors on emotion_baseline out of range (<0)', () => {
    const result = validateCard(makeCard({
      extensions: {
        behavioral_engine: {
          schema_version: '1.0',
          emotion_baseline: { sadness: -0.1 },
        },
      },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'EMOTION_OUT_OF_RANGE')).toBe(true);
  });

  it('errors on incompatible schema_version', () => {
    const result = validateCard(makeCard({
      extensions: {
        behavioral_engine: {
          schema_version: '2.0',
        },
      },
    }));
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.code === 'INCOMPATIBLE_SCHEMA')).toBe(true);
  });

  it('accepts missing schema_version (defaults)', () => {
    const result = validateCard(makeCard({ extensions: undefined }));
    expect(result.errors.some(e => e.code === 'INCOMPATIBLE_SCHEMA')).toBe(false);
  });
});

describe('Structural Validator: warnings', () => {
  it('warns on empty personality', () => {
    const result = validateCard(makeCard({ personality: '' }));
    expect(result.warnings.some(w => w.code === 'EMPTY_PERSONALITY')).toBe(true);
  });

  it('warns on duplicate WI keys', () => {
    const result = validateCard(makeCard({
      character_book: {
        entries: [
          { keys: ['sword', 'blade'], content: 'A magic sword.' },
          { keys: ['sword', 'weapon'], content: 'An ancient weapon.' },
        ],
      },
    }));
    expect(result.warnings.some(w => w.code === 'DUPLICATE_WI_KEY')).toBe(true);
    const dupWarn = result.warnings.find(w => w.code === 'DUPLICATE_WI_KEY' && w.message.includes('sword'));
    expect(dupWarn).toBeDefined();
  });

  it('warns on WI content >500 tokens', () => {
    const longContent = 'x'.repeat(2500); // ~625 tokens at 4 chars/token
    const result = validateCard(makeCard({
      character_book: {
        entries: [{ keys: ['test'], content: longContent }],
      },
    }));
    expect(result.warnings.some(w => w.code === 'WI_CONTENT_TOO_LONG')).toBe(true);
  });

  it('does not warn on normal-length WI content', () => {
    const result = validateCard(makeCard({
      character_book: {
        entries: [{ keys: ['test'], content: 'Short content.' }],
      },
    }));
    expect(result.warnings.some(w => w.code === 'WI_CONTENT_TOO_LONG')).toBe(false);
  });

  it('warns on empty alternate_greetings entries', () => {
    const result = validateCard(makeCard({
      alternate_greetings: ['Valid greeting', '', '  '],
    }));
    expect(result.warnings.some(w => w.code === 'EMPTY_ALTERNATE_GREETING')).toBe(true);
  });

  it('warns on mes_example without <START>', () => {
    const result = validateCard(makeCard({
      mes_example: '{{char}}: Hello\n{{user}}: Hi',
    }));
    expect(result.warnings.some(w => w.code === 'MISSING_START_SEPARATOR')).toBe(true);
  });

  it('does not warn on empty mes_example', () => {
    const result = validateCard(makeCard({ mes_example: '' }));
    expect(result.warnings.some(w => w.code === 'MISSING_START_SEPARATOR')).toBe(false);
  });

  it('warns on language mismatch between description and personality', () => {
    const result = validateCard(makeCard({
      description: '一个活泼可爱的女孩，有着明亮的眼睛和灿烂的笑容。',
      personality: 'Cheerful, outgoing, loves adventure and making new friends.',
    }));
    expect(result.warnings.some(w => w.code === 'LANGUAGE_MISMATCH')).toBe(true);
  });

  it('does not warn when description and personality share language', () => {
    const result = validateCard(makeCard({
      description: '一个活泼可爱的女孩',
      personality: '性格开朗，喜欢冒险',
    }));
    expect(result.warnings.some(w => w.code === 'LANGUAGE_MISMATCH')).toBe(false);
  });
});

describe('Structural Validator: edge cases', () => {
  it('handles card with no character_book', () => {
    const result = validateCard(makeCard({ character_book: undefined }));
    expect(result.valid).toBe(true);
    expect(result.warnings.some(w => w.code === 'DUPLICATE_WI_KEY')).toBe(false);
  });

  it('handles card with empty character_book entries', () => {
    const result = validateCard(makeCard({
      character_book: { entries: [] },
    }));
    expect(result.valid).toBe(true);
  });

  it('handles card with no extensions', () => {
    const result = validateCard(makeCard({ extensions: undefined }));
    expect(result.valid).toBe(true);
  });

  it('accumulates multiple errors', () => {
    const result = validateCard(makeCard({
      name: '',
      description: '',
      first_mes: '',
    }));
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(3);
  });
});
