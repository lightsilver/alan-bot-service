import { useState, useRef, useEffect, useCallback } from 'react';
import { apiFetch } from '../lib/api';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  fragments: string[];
  traceId?: string;
  decision?: string;
  impulse?: unknown;
  emotion?: unknown;
  metrics?: { duration_ms?: number };
  streaming?: boolean;
}

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = useCallback((ref: React.RefObject<HTMLDivElement | null>) => {
    if (ref.current) {
      ref.current.scrollTop = ref.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom(leftPaneRef);
    scrollToBottom(rightPaneRef);
  }, [messages, scrollToBottom]);

  const sendMessage = useCallback(async () => {
    const text = input.trim();
    if (!text || loading) return;

    setInput('');
    const userMsg: ChatMessage = {
      id: generateId(),
      role: 'user',
      content: text,
      fragments: [text],
    };

    const assistantId = generateId();
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      fragments: [],
      streaming: true,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setLoading(true);

    try {
      const res = await apiFetch('/chat/messages/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: text }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => null);
        const errMsg = errJson?.error?.message ?? `HTTP ${res.status}`;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `Error: ${errMsg}`, streaming: false }
              : m,
          ),
        );
        setLoading(false);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullReply = '';
      const fragments: string[] = [];
      let traceId: string | undefined;
      let decision: string | undefined;
      let impulse: unknown;
      let emotion: unknown;
      let metrics: { duration_ms?: number } | undefined;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (line.startsWith('data:')) {
            const dataStr = line.slice(5).trim();
            if (!dataStr) continue;
            try {
              const data = JSON.parse(dataStr);

              if (data.type === 'start') {
                traceId = data.trace_id;
                decision = data.decision;
              } else if (data.type === 'delta') {
                fragments.push(data.text);
                fullReply += data.text;
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId
                      ? { ...m, content: fullReply, fragments: [...fragments] }
                      : m,
                  ),
                );
              } else if (data.type === 'done') {
                traceId = data.trace_id ?? traceId;
                decision = data.decision ?? decision;
                impulse = data.impulse;
                emotion = data.emotion;
                metrics = data.metrics;
                if (data.reply) fullReply = data.reply;
              }
            } catch {
              // ignore malformed JSON
            }
          }
        }
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: fullReply,
                fragments,
                traceId,
                decision,
                impulse,
                emotion,
                metrics,
                streaming: false,
              }
            : m,
        ),
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: `Error: ${err instanceof Error ? err.message : 'Connection failed'}`,
                streaming: false,
              }
            : m,
        ),
      );
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }, [input, loading]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Dual pane area */}
      <div className="flex-1 flex gap-0 min-h-0 overflow-hidden">
        {/* Left pane: fragmented preview */}
        <div className="flex-1 flex flex-col border-r border-zinc-800 min-w-0">
          <div className="px-4 py-2 border-b border-zinc-800 bg-zinc-900/50">
            <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              Fragmented Delivery
            </h2>
          </div>
          <div ref={leftPaneRef} className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((msg) => (
              <div key={`left-${msg.id}`} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                    msg.role === 'user'
                      ? 'bg-violet-600/30 text-violet-100'
                      : 'bg-zinc-800 text-zinc-200'
                  }`}
                >
                  {msg.role === 'assistant' && msg.fragments.length > 0 ? (
                    <span>
                      {msg.fragments.map((frag, i) => (
                        <span key={i} className={i > 0 ? 'border-l border-zinc-600 pl-1 ml-1' : ''}>
                          {frag}
                        </span>
                      ))}
                      {msg.streaming && <span className="animate-pulse text-zinc-500">|</span>}
                    </span>
                  ) : (
                    <>
                      {msg.content || (msg.streaming ? <span className="animate-pulse text-zinc-500">Thinking...</span> : '')}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right pane: full reply + status */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="px-4 py-2 border-b border-zinc-800 bg-zinc-900/50">
            <h2 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              Full Reply + Status
            </h2>
          </div>
          <div ref={rightPaneRef} className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((msg) => (
              <div key={`right-${msg.id}`} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div className="max-w-[85%]">
                  <div
                    className={`rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-violet-600/30 text-violet-100'
                        : 'bg-zinc-800 text-zinc-200'
                    }`}
                  >
                    {msg.role === 'assistant' && msg.streaming ? (
                      <span className="animate-pulse text-zinc-500">Waiting for complete reply...</span>
                    ) : (
                      msg.content
                    )}
                  </div>
                  {/* Metadata for assistant messages */}
                  {msg.role === 'assistant' && !msg.streaming && msg.decision && (
                    <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium text-white ${
                        msg.decision === 'reply' ? 'bg-green-600' :
                        msg.decision === 'hesitate' ? 'bg-yellow-600' :
                        msg.decision === 'suppress' ? 'bg-red-600' : 'bg-zinc-600'
                      }`}>
                        {msg.decision}
                      </span>
                      {msg.metrics?.duration_ms != null && (
                        <span className="font-mono">{msg.metrics.duration_ms}ms</span>
                      )}
                      {msg.traceId && (
                        <a
                          href={`/traces/${msg.traceId}`}
                          className="text-violet-400 hover:text-violet-300"
                          onClick={(e) => {
                            e.preventDefault();
                            window.location.href = `/traces/${msg.traceId}`;
                          }}
                        >
                          trace
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Input area */}
      <div className="border-t border-zinc-800 p-4 bg-zinc-900/50">
        <div className="flex gap-2 items-end max-w-4xl mx-auto">
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Type a message..."
            rows={1}
            className="flex-1 bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-200 placeholder-zinc-500 resize-none focus:outline-none focus:border-violet-500 transition-colors"
            disabled={loading}
          />
          <button
            onClick={sendMessage}
            disabled={loading || !input.trim()}
            className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:bg-zinc-700 disabled:text-zinc-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            {loading ? 'Sending...' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
