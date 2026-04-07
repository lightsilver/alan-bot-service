export interface DisplaySegment {
  type: 'dialogue' | 'narration' | 'image';
  content?: string;
  url?: string;
}

export type ChatStreamEvent =
  | { kind: 'delta'; text: string }
  | { kind: 'segments_complete'; displaySegments: DisplaySegment[]; segmentSource?: string }
  | { kind: 'done'; reply?: string; displaySegments?: DisplaySegment[]; segmentSource?: string }
  | { kind: 'error'; message: string };

export interface RawSseEvent {
  eventType: string;
  data: string;
}

export function parseSseEvent(rawEvent: string): RawSseEvent {
  let eventType = '';
  const dataLines: string[] = [];

  for (const line of rawEvent.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      eventType = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart());
    }
  }

  return {
    eventType,
    data: dataLines.join('\n'),
  };
}

function coerceDisplaySegments(value: unknown): DisplaySegment[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is DisplaySegment => {
    if (!item || typeof item !== 'object') return false;
    const segment = item as Record<string, unknown>;
    return segment.type === 'dialogue'
      || segment.type === 'narration'
      || segment.type === 'image';
  });
}

export function decodeChatStreamEvent(rawEvent: RawSseEvent): ChatStreamEvent | null {
  if (!rawEvent.data) return null;

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawEvent.data) as Record<string, unknown>;
  } catch {
    return null;
  }

  if (rawEvent.eventType === 'delta' && payload.type === 'delta' && typeof payload.text === 'string') {
    return { kind: 'delta', text: payload.text };
  }

  if (rawEvent.eventType === 'segments_complete') {
    const displaySegments = coerceDisplaySegments(payload.display_segments) ?? [];
    return {
      kind: 'segments_complete',
      displaySegments,
      segmentSource: typeof payload.segment_source === 'string' ? payload.segment_source : undefined,
    };
  }

  if (rawEvent.eventType === 'done') {
    return {
      kind: 'done',
      reply: typeof payload.reply === 'string' ? payload.reply : undefined,
      displaySegments: coerceDisplaySegments(payload.display_segments),
      segmentSource: typeof payload.segment_source === 'string' ? payload.segment_source : undefined,
    };
  }

  if (rawEvent.eventType === 'error') {
    return {
      kind: 'error',
      message: typeof payload.message === 'string' ? payload.message : 'Streaming failed',
    };
  }

  return null;
}

export async function* readChatStreamEvents(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = events.pop() ?? '';

    for (const rawChunk of events) {
      const decoded = decodeChatStreamEvent(parseSseEvent(rawChunk));
      if (decoded) {
        yield decoded;
      }
    }
  }

  if (buffer.trim().length > 0) {
    const decoded = decodeChatStreamEvent(parseSseEvent(buffer));
    if (decoded) {
      yield decoded;
    }
  }
}
