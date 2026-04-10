import { describe, it, expect } from 'vitest';
import { preParse } from '../generator/preparse.js';

describe('preParse', () => {
  describe('greeting extraction', () => {
    it('extracts Discover 开场白 as firstMessage', () => {
      const text = 'Discover 开场白："你好啊，我是小明，很高兴认识你。"';
      const result = preParse(text);
      expect(result.firstMessage).toBe('你好啊，我是小明，很高兴认识你。');
    });

    it('extracts Opening Hook as openingHook', () => {
      const text = 'Opening Hook："Hey there, I\'ve been expecting you."';
      const result = preParse(text);
      expect(result.openingHook).toBe("Hey there, I've been expecting you.");
    });

    it('puts 新版 greeting into alternateGreetings', () => {
      const text = [
        'Discover 开场白："原始版本的问候。"',
        '新版 Discover 开场白："这是新版本的开场白，完全不同的感觉。"',
      ].join('\n');
      const result = preParse(text);
      expect(result.firstMessage).toBe('原始版本的问候。');
      expect(result.alternateGreetings).toContain('这是新版本的开场白，完全不同的感觉。');
    });

    it('returns null when no greeting found', () => {
      const result = preParse('Some random text without any greeting patterns.');
      expect(result.firstMessage).toBeNull();
      expect(result.alternateGreetings).toEqual([]);
    });
  });

  describe('displayKeywords extraction', () => {
    it('extracts Chinese-style 展示关键词 with Chinese separators', () => {
      const text = '展示关键词：温柔、治愈、倾听者、深夜陪伴';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['温柔', '治愈', '倾听者', '深夜陪伴']);
    });

    it('extracts Chinese-style with slash separators', () => {
      const text = '展示关键词：科技 / 创业 / 火星 / 颠覆';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['科技', '创业', '火星', '颠覆']);
    });

    it('extracts English-style Display Keywords with commas', () => {
      const text = 'Display Keywords: tech, startup, mars, disruption';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['tech', 'startup', 'mars', 'disruption']);
    });

    it('handles colon variant (half-width)', () => {
      const text = '展示关键词:甜蜜、恋爱、暧昧';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['甜蜜', '恋爱', '暧昧']);
    });

    it('handles mixed separators', () => {
      const text = '展示关键词：温柔,治愈/倾听者、深夜陪伴';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['温柔', '治愈', '倾听者', '深夜陪伴']);
    });

    it('trims whitespace from keywords', () => {
      const text = '展示关键词：  温柔  、  治愈  、  倾听者  ';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['温柔', '治愈', '倾听者']);
    });

    it('filters empty keywords', () => {
      const text = '展示关键词：温柔、、、治愈';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['温柔', '治愈']);
    });

    it('returns empty array when no keywords found', () => {
      const result = preParse('Some text without display keywords.');
      expect(result.displayKeywords).toEqual([]);
    });

    it('uses first occurrence only', () => {
      const text = [
        '展示关键词：温柔、治愈',
        '展示关键词：科技、创业',
      ].join('\n');
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['温柔', '治愈']);
    });

    it('case-insensitive for English variant', () => {
      const text = 'display keywords: alpha, beta, gamma';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['alpha', 'beta', 'gamma']);
    });

    it('falls back to Personality Tags when no explicit keywords', () => {
      const text = 'Personality Tags：intellectually arrogant / defensively witty / fiercely loyal';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['intellectually arrogant', 'defensively witty', 'fiercely loyal']);
    });

    it('falls back to Discover 性格标签 with dot separator', () => {
      const text = 'Discover 性格标签：温柔外壳 · 黑色幽默 · 观察者的孤独';
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['温柔外壳', '黑色幽默', '观察者的孤独']);
    });

    it('prefers 展示关键词 over Personality Tags fallback', () => {
      const text = [
        '展示关键词：智力傲慢 / 清道夫 / 触觉敏感',
        'Personality Tags：intellectually arrogant / defensively witty',
      ].join('\n');
      const result = preParse(text);
      expect(result.displayKeywords).toEqual(['智力傲慢', '清道夫', '触觉敏感']);
    });
  });

  describe('additional greeting patterns', () => {
    it('extracts first_message label', () => {
      const text = 'first_message："Hello there, welcome to my world."';
      const result = preParse(text);
      expect(result.firstMessage).toBe('Hello there, welcome to my world.');
    });

    it('extracts Greeting label', () => {
      const text = 'Greeting："Welcome, traveler. I have been waiting."';
      const result = preParse(text);
      expect(result.firstMessage).toBe('Welcome, traveler. I have been waiting.');
    });

    it('extracts First Greeting label', () => {
      const text = 'First Greeting："The stars told me you would come today."';
      const result = preParse(text);
      expect(result.firstMessage).toBe('The stars told me you would come today.');
    });
  });

  describe('combined extraction', () => {
    it('extracts both greeting and keywords from full brief', () => {
      const text = [
        '# 角色设计',
        '',
        'Discover 开场白："嘿，我只有一分钟时间，想跟你认识一下。"',
        '',
        '展示关键词：帅气、自信、幽默、撩人',
        '',
        'Opening Hook："Hey, I only have a minute but I had to say hi."',
      ].join('\n');
      const result = preParse(text);
      expect(result.firstMessage).toBe('嘿，我只有一分钟时间，想跟你认识一下。');
      expect(result.displayKeywords).toEqual(['帅气', '自信', '幽默', '撩人']);
      expect(result.openingHook).toBe("Hey, I only have a minute but I had to say hi.");
    });
  });
});
