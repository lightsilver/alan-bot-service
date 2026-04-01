import type { DisplaySegment } from '../../adapters/display-segment-parser.js';

export interface DisplaySegmentSample {
  name: string;
  input: string;
  expected: DisplaySegment[];
  notes?: string;
}

export const DISPLAY_SEGMENT_SAMPLES: DisplaySegmentSample[] = [
  {
    name: 'explicit double-asterisk narration marker and quoted dialogue',
    input: '她走近一步，**轻轻握住你的手**“别紧张，我在这里。”',
    expected: [
      { type: 'narration', content: '她走近一步，' },
      { type: 'narration', content: '轻轻握住你的手' },
      { type: 'dialogue', content: '别紧张，我在这里。' },
    ],
  },
  {
    name: 'double-asterisk narration followed by plain dialogue continuation',
    input:
      '**陆戾把桌上的冷茶推远了一点，杯底在木面上擦出一声轻响。**\n\n你要星星故事。行，但先把糖衣剥掉。',
    expected: [
      {
        type: 'narration',
        content: '陆戾把桌上的冷茶推远了一点，杯底在木面上擦出一声轻响。',
      },
      { type: 'dialogue', content: '你要星星故事。行，但先把糖衣剥掉。' },
    ],
  },
  {
    name: 'quoted dialogue after explicit marked action',
    input: '**轻笑着歪头看你** 她把声音压低：“你终于来了。”',
    expected: [
      { type: 'narration', content: '轻笑着歪头看你' },
      { type: 'narration', content: '她把声音压低：' },
      { type: 'dialogue', content: '你终于来了。' },
    ],
  },
  {
    name: 'pure dialogue',
    input: '你好，今天过得怎么样？',
    expected: [{ type: 'dialogue', content: '你好，今天过得怎么样？' }],
  },
];
