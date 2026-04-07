import { describe, expect, it } from 'vitest';
import { applyStreamEventToMessages } from '../ChatPanel';
import type { ChatStreamEvent } from '@/lib/chat-stream-events';

describe('ChatPanel stream reducer', () => {
  it('appends delta text to the active assistant message', () => {
    const initial = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: '' },
    ];

    const result = applyStreamEventToMessages(
      initial,
      { kind: 'delta', text: 'Hi' },
      '',
    );

    expect(result.accumulated).toBe('Hi');
    expect(result.messages[1]?.content).toBe('Hi');
  });

  it('attaches display-segment artifacts to the active assistant message', () => {
    const initial = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'Hi' },
    ];

    const event: ChatStreamEvent = {
      kind: 'segments_complete',
      segmentSource: 'explicit',
      displaySegments: [{ type: 'dialogue', content: 'Hi' }],
    };

    const result = applyStreamEventToMessages(initial, event, 'Hi');
    expect(result.messages[1]?.artifacts).toEqual([
      {
        kind: 'display_segments',
        segmentSource: 'explicit',
        displaySegments: [{ type: 'dialogue', content: 'Hi' }],
      },
    ]);
  });

  it('keeps delta text and still attaches done-time display segments', () => {
    const initial = [
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: 'Hi there' },
    ];

    const event: ChatStreamEvent = {
      kind: 'done',
      reply: 'Hi there',
      segmentSource: 'parser_fallback',
      displaySegments: [{ type: 'dialogue', content: 'Hi there' }],
    };

    const result = applyStreamEventToMessages(initial, event, 'Hi there');
    expect(result.messages[1]?.content).toBe('Hi there');
    expect(result.messages[1]?.artifacts).toEqual([
      {
        kind: 'display_segments',
        segmentSource: 'parser_fallback',
        displaySegments: [{ type: 'dialogue', content: 'Hi there' }],
      },
    ]);
  });
});
