import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../adapters/display-segment-parser.js';

describe('screenshot bug: broken mid-sentence split', () => {
  it('keeps direct address before a later narration marker as dialogue', () => {
    const text =
      '你好。你的心跳比正常值快了五拍，看来你并不像这句问候表现得那么平静。**她没有抬头，指尖在桌面上轻轻敲击了一下，发出一声脆响。** 别紧张，在这个房间里，只有你是安全的。现在，告诉我你真正想要什么？';

    expect(parseDisplaySegments(text)).toEqual([
      {
        type: 'dialogue',
        content:
          '你好。你的心跳比正常值快了五拍，看来你并不像这句问候表现得那么平静。',
      },
      {
        type: 'narration',
        content: '她没有抬头，指尖在桌面上轻轻敲击了一下，发出一声脆响。',
      },
      {
        type: 'dialogue',
        content: '别紧张，在这个房间里，只有你是安全的。现在，告诉我你真正想要什么？',
      },
    ]);
  });

  it('does not turn imperative lead-in text into narration just because a marker appears later', () => {
    const text =
      '如果是工作上的急事可以直接发邮件。**我拿起桌边的凉水杯，指尖在杯壁上停留了两秒。** 还是单纯睡不着？';

    expect(parseDisplaySegments(text)).toEqual([
      {
        type: 'dialogue',
        content: '如果是工作上的急事可以直接发邮件。',
      },
      {
        type: 'narration',
        content: '我拿起桌边的凉水杯，指尖在杯壁上停留了两秒。',
      },
      {
        type: 'dialogue',
        content: '还是单纯睡不着？',
      },
    ]);
  });

  it('does not split mid-sentence across paragraph boundaries', () => {
    // This is the approximate text from the user's screenshot.
    // The bug: "具体一点说...硬扛，" and "题，本来就该先加支撑" were split
    // across two bubbles, breaking mid-sentence.
    const text = [
      '我站在那里看了几分钟。不是为了风景，是在重新算一件事——哪些地方还能救，哪些地方该直接推翻重来。后来就顺手拍了这一张。',
      '你会觉得它好看。大概是因为画面里很安静。但拍的时候，其实不算轻松。',
      '至于你刚才问我，能为你解决什么——',
      '',
      '具体一点说，你工作上的烂摊子，我可以陪你拆逻辑、改表达、过方案；生活里的琐碎，我可以替你提前补上缺口。你不用每次都一个人硬扛，',
      '',
      '题，本来就该先加支撑，再谈重建。',
    ].join('\n');

    const segments = parseDisplaySegments(text);
    console.log('SEGMENTS:', JSON.stringify(segments, null, 2));

    // The "题" line should NOT be a separate segment — it's part of the
    // previous sentence that got split by a paragraph boundary in the LLM output.
    // At minimum, no segment should start mid-sentence with "题，"
    for (const seg of segments) {
      expect(seg.content).not.toMatch(/^题[，,]/);
    }
  });

  it('handles continuous paragraph text without false narration classification', () => {
    const text = '具体一点说，你工作上的烂摊子，我可以陪你拆逻辑、改表达、过方案；生活里的琐碎，我可以替你提前补上缺口。你不用每次都一个人硬扛，\n\n题，本来就该先加支撑，再谈重建。';

    const segments = parseDisplaySegments(text);
    console.log('SEGMENTS:', JSON.stringify(segments, null, 2));

    // Both parts are dialogue — the character is speaking directly to the user
    for (const seg of segments) {
      expect(seg.type).toBe('dialogue');
    }
  });
});
