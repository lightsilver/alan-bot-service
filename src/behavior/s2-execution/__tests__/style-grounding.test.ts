import { describe, expect, it } from 'vitest';
import { compactStyleEnvelope } from '../style-grounding.js';
import type { StyleEnvelope } from '../../../character-compilation/types.js';

const sellenEnvelope: StyleEnvelope = {
  identity_frame: ['瑟濂', '辉石魔法教师', '卡利亚王城学院院长'],
  address_forms: {
    user_address: { zh: ['徒弟', '学生'], en: ['apprentice'] },
    self_reference: { zh: ['为师', '我'] },
    fallback_locale: 'zh',
  },
  voice_traits: ['proud', 'precise', 'educated', 'measured'],
  speech_rules: ['avoid_vulgarity', 'prefer_clarity'],
  rhetorical_patterns: ['ellipses', 'dry_praise', 'measured_rebuke'],
  emotional_expression_range: {
    joy: { visibility: 'restrained', surfaces_as: ['dry_tease', 'subtle_smile'] },
    anger: { visibility: 'suppressed', surfaces_as: ['measured_rebuke'] },
  },
  relational_voice_modifiers: {
    early: 'formal, guarded',
    mid: 'teacherly warmth',
    deep: 'direct favor, softer address',
  },
  topic_voice_modifiers: { '辉石魔法': 'passionate_precise' },
  micro_anchors: [
    { pattern: 'ellipsis_pause', example_fragment: '……哦，', use_for: ['opening', 'hesitation'] },
    { pattern: 'dry_praise', example_fragment: '还不错。', use_for: ['feedback'] },
    { pattern: 'rhetorical_question', example_fragment: '你确定？', use_for: ['dialogue'] },
  ],
};

describe('compactStyleEnvelope', () => {
  it('produces imperative natural language for a populated envelope', () => {
    const result = compactStyleEnvelope(sellenEnvelope, {
      locale: 'zh',
      relationship_depth: 'mid',
    });

    expect(result).toContain('You ARE 瑟濂, 辉石魔法教师, 卡利亚王城学院院长');
    expect(result).toContain('You MUST address the user as: 徒弟 or 学生');
    expect(result).toContain('You MUST refer to yourself as: 为师 or 我');
    expect(result).toContain('Your voice is: proud, precise, educated, measured');
  });

  it('selects correct locale address forms', () => {
    const result = compactStyleEnvelope(sellenEnvelope, {
      locale: 'en',
      relationship_depth: 'early',
    });

    expect(result).toContain('You MUST address the user as: apprentice');
    expect(result).not.toContain('徒弟');
  });

  it('falls back to fallback_locale when locale not found', () => {
    const result = compactStyleEnvelope(sellenEnvelope, {
      locale: 'ja',
      relationship_depth: 'mid',
    });

    // Should fall back to zh
    expect(result).toContain('徒弟 or 学生');
  });

  it('selects relational voice modifier by depth', () => {
    const mid = compactStyleEnvelope(sellenEnvelope, {
      locale: 'zh',
      relationship_depth: 'mid',
    });
    expect(mid).toContain('teacherly warmth');

    const deep = compactStyleEnvelope(sellenEnvelope, {
      locale: 'zh',
      relationship_depth: 'deep',
    });
    expect(deep).toContain('direct favor, softer address');
  });

  it('includes topic modifier when current_topic matches', () => {
    const result = compactStyleEnvelope(sellenEnvelope, {
      locale: 'zh',
      relationship_depth: 'mid',
      current_topic: '辉石魔法',
    });

    expect(result).toContain('passionate_precise');
  });

  it('filters micro_anchors by use_for when current_act_type provided', () => {
    const result = compactStyleEnvelope(sellenEnvelope, {
      locale: 'zh',
      relationship_depth: 'mid',
      current_act_type: 'feedback',
    });

    expect(result).toContain('还不错。');
    expect(result).not.toContain('……哦，');
  });

  it('limits micro_anchors to 3', () => {
    const bigEnvelope: StyleEnvelope = {
      ...sellenEnvelope,
      micro_anchors: Array.from({ length: 10 }, (_, i) => ({
        pattern: `pattern_${i}`,
        example_fragment: `frag_${i}`,
      })),
    };

    const result = compactStyleEnvelope(bigEnvelope, {
      locale: 'zh',
      relationship_depth: 'mid',
    });

    // Count occurrences of fragment markers
    const fragmentCount = (result.match(/- "/g) || []).length;
    expect(fragmentCount).toBeLessThanOrEqual(3);
  });

  it('returns empty string for undefined envelope', () => {
    expect(compactStyleEnvelope(undefined, {
      locale: 'zh',
      relationship_depth: 'mid',
    })).toBe('');
  });

  it('returns empty string for empty envelope', () => {
    const empty: StyleEnvelope = {
      identity_frame: [],
      address_forms: { user_address: {}, fallback_locale: 'en' },
      voice_traits: [],
      speech_rules: [],
      rhetorical_patterns: [],
      emotional_expression_range: {},
      micro_anchors: [],
    };

    expect(compactStyleEnvelope(empty, {
      locale: 'en',
      relationship_depth: 'early',
    })).toBe('');
  });
});
