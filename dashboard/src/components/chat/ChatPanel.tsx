'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { MessageBubble } from './MessageBubble';
import { ChatInput } from './ChatInput';
import { ArtifactCard } from './ArtifactCard';
import { streamChatEvents, getChatHistory } from '@/lib/api';
import type { ChatStreamEvent, DisplaySegment } from '@/lib/chat-stream-events';
import type { ChatMessage } from '@/lib/types';

interface MessageArtifact {
  kind: 'display_segments';
  segmentSource?: string;
  displaySegments: DisplaySegment[];
}

interface LocalMessage {
  role: string;
  content: string;
  timestamp?: string;
  artifacts?: MessageArtifact[];
}

export function applyStreamEventToMessages(
  messages: LocalMessage[],
  event: ChatStreamEvent,
  accumulated: string,
): { messages: LocalMessage[]; accumulated: string } {
  const updated = [...messages];
  const last = updated[updated.length - 1];
  if (!last || last.role !== 'assistant') {
    return { messages, accumulated };
  }

  if (event.kind === 'delta') {
    const nextAccumulated = accumulated + event.text;
    updated[updated.length - 1] = { ...last, content: nextAccumulated };
    return { messages: updated, accumulated: nextAccumulated };
  }

  if (event.kind === 'segments_complete') {
    updated[updated.length - 1] = {
      ...last,
      artifacts: [
        ...(last.artifacts ?? []),
        {
          kind: 'display_segments',
          segmentSource: event.segmentSource,
          displaySegments: event.displaySegments,
        },
      ],
    };
    return { messages: updated, accumulated };
  }

  if (event.kind === 'done' && !accumulated && event.reply) {
    updated[updated.length - 1] = {
      ...last,
      content: event.reply,
      artifacts: event.displaySegments
        ? [
            ...(last.artifacts ?? []),
            {
              kind: 'display_segments',
              segmentSource: event.segmentSource,
              displaySegments: event.displaySegments,
            },
          ]
        : last.artifacts,
    };
    return { messages: updated, accumulated: event.reply };
  }

  if (event.kind === 'done') {
    updated[updated.length - 1] = {
      ...last,
      artifacts: event.displaySegments
        ? [
            ...(last.artifacts ?? []),
            {
              kind: 'display_segments',
              segmentSource: event.segmentSource,
              displaySegments: event.displaySegments,
            },
          ]
        : last.artifacts,
    };
    return { messages: updated, accumulated };
  }

  return { messages, accumulated };
}

export function ChatPanel() {
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Load recent history on mount
  useEffect(() => {
    getChatHistory(undefined, 30).then(({ messages: history }) => {
      // Reverse because API returns DESC order
      setMessages(
        history.reverse().map((m: ChatMessage) => ({
          role: m.role,
          content: m.content,
          timestamp: m.timestamp,
        })),
      );
    }).catch(() => {});
  }, []);

  // Auto-scroll to bottom
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages]);

  const handleSend = useCallback(async (text: string) => {
    const now = new Date().toISOString();
    setMessages(prev => [
      ...prev,
      { role: 'user', content: text, timestamp: now },
      { role: 'assistant', content: '', timestamp: now },
    ]);
    setStreaming(true);

    let accumulated = '';

    try {
      for await (const event of streamChatEvents(text)) {
        if (event.kind === 'error') {
          throw new Error(event.message);
        }
        setMessages(prev => {
          const next = applyStreamEventToMessages(prev, event, accumulated);
          accumulated = next.accumulated;
          return next.messages;
        });
      }
    } catch (err) {
      setMessages(prev => {
        const updated = [...prev];
        const last = updated[updated.length - 1];
        if (last && last.role === 'assistant') {
          updated[updated.length - 1] = {
            ...last,
            content: accumulated || `Error: ${err instanceof Error ? err.message : 'Stream failed'}`,
          };
        }
        return updated;
      });
    } finally {
      setStreaming(false);
    }
  }, []);

  return (
    <div className="flex flex-1 min-h-0 flex-col">
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto px-2 py-4 space-y-1"
      >
        {messages.length === 0 && (
          <div className="flex items-center justify-center h-full text-[var(--text-muted)] text-sm">
            Send a message to start chatting
          </div>
        )}
        {messages.map((msg, i) => (
          <div key={i}>
            <MessageBubble role={msg.role} content={msg.content} timestamp={msg.timestamp} />
            {msg.role === 'assistant' && msg.artifacts?.map((artifact, artifactIndex) => (
              <ArtifactCard
                key={`${i}-${artifact.kind}-${artifactIndex}`}
                title="Stream Artifact"
                segmentSource={artifact.segmentSource}
                displaySegments={artifact.displaySegments}
              />
            ))}
          </div>
        ))}
        {streaming && (
          <div className="px-4 py-1">
            <span className="text-xs text-[var(--text-muted)] animate-pulse">Generating...</span>
          </div>
        )}
      </div>
      <ChatInput onSend={handleSend} disabled={streaming} />
    </div>
  );
}
