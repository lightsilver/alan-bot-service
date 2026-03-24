import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../adapters/display-segment-parser.js';

describe('parseDisplaySegments', () => {
  it('splits mixed narration, marked action, and quoted dialogue into display segments', () => {
    expect(
      parseDisplaySegments('她走近一步，*轻轻握住你的手*“别紧张，我在这里。”')
    ).toEqual([
      { type: 'narration', content: '她走近一步，' },
      { type: 'narration', content: '轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ]);
  });

  it('parses double-asterisk narration markers without leaking raw stars', () => {
    expect(
      parseDisplaySegments('**陆戾把桌上的冷茶推远了一点，杯底在木面上擦出一声轻响。**\n\n你要星星故事。行，但先把糖衣剥掉。')
    ).toEqual([
      {
        type: 'narration',
        content: '陆戾把桌上的冷茶推远了一点，杯底在木面上擦出一声轻响。',
      },
      { type: 'dialogue', content: '你要星星故事。行，但先把糖衣剥掉。' },
    ]);
  });

  it('keeps parsing narration and dialogue after a marked action', () => {
    expect(
      parseDisplaySegments('*轻笑着歪头看你* 她把声音压低：“你终于来了。”')
    ).toEqual([
      { type: 'narration', content: '轻笑着歪头看你' },
      { type: 'narration', content: '她把声音压低：' },
      { type: 'dialogue', content: '你终于来了。' },
    ]);
  });

  it('preserves markdown images as image display segments', () => {
    expect(
      parseDisplaySegments('她把照片递给你 ![photo](https://example.com/a.png) “这是刚拍的。”')
    ).toEqual([
      { type: 'narration', content: '她把照片递给你' },
      { type: 'image', content: 'photo', url: 'https://example.com/a.png' },
      { type: 'dialogue', content: '这是刚拍的。' },
    ]);
  });

  it('does not leak delivery delimiters into display segments', () => {
    expect(parseDisplaySegments('等等！\n\n---\n\n我刚想到一件事')).toEqual([
      { type: 'dialogue', content: '等等！' },
      { type: 'dialogue', content: '我刚想到一件事' },
    ]);
  });

  it('falls back to a single dialogue segment for plain text', () => {
    expect(parseDisplaySegments('你好，今天过得怎么样？')).toEqual([
      { type: 'dialogue', content: '你好，今天过得怎么样？' },
    ]);
  });

  it('returns an empty array for blank replies', () => {
    expect(parseDisplaySegments('')).toEqual([]);
    expect(parseDisplaySegments('   ')).toEqual([]);
  });
});
