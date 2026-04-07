import { describe, expect, it } from 'vitest';
import {
  decodeChatStreamEvent,
  parseSseEvent,
  readChatStreamEvents,
} from '../chat-stream-events';

function makeStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
}

describe('chat stream events', () => {
  it('decodes delta and segments_complete events', () => {
    const delta = decodeChatStreamEvent(parseSseEvent('event: delta\ndata: {"type":"delta","text":"hi"}\n'));
    const segments = decodeChatStreamEvent(parseSseEvent('event: segments_complete\ndata: {"type":"segments_complete","segment_source":"explicit","display_segments":[{"type":"dialogue","content":"hello"}]}\n'));

    expect(delta).toEqual({ kind: 'delta', text: 'hi' });
    expect(segments).toEqual({
      kind: 'segments_complete',
      segmentSource: 'explicit',
      displaySegments: [{ type: 'dialogue', content: 'hello' }],
    });
  });

  it('reads a complete event stream in order', async () => {
    const events: string[] = [];
    for await (const event of readChatStreamEvents(makeStream([
      'event: delta\ndata: {"type":"delta","text":"Hel"}\n\n',
      'event: delta\ndata: {"type":"delta","text":"lo"}\n\n',
      'event: segments_complete\ndata: {"type":"segments_complete","segment_source":"explicit","display_segments":[{"type":"dialogue","content":"Hello"}]}\n\n',
      'event: done\ndata: {"reply":"Hello","display_segments":[{"type":"dialogue","content":"Hello"}]}\n\n',
    ]))) {
      events.push(event.kind);
    }

    expect(events).toEqual(['delta', 'delta', 'segments_complete', 'done']);
  });
});
