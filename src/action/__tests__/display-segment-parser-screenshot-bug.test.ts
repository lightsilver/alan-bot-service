import { describe, expect, it } from 'vitest';
import { parseDisplaySegments } from '../adapters/display-segment-parser.js';

describe('screenshot bug: broken mid-sentence split', () => {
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
