import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import { useChatStore } from '../store/chat';

interface EmotionDelta {
  [dimension: string]: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  fragments: string[];
  traceId?: string;
  decision?: string;
  impulseValue?: number;
  emotionDelta?: EmotionDelta;
  wiHits?: number;
  metrics?: { duration_ms?: number };
  streaming?: boolean;
  isProactive?: boolean;
  triggerReason?: string;
}

interface SessionInfo {
  id: string;
  created_at?: string;
  message_count?: number;
}

const SIMULATE_EVENTS = [
  { value: 'heartbeat', label: 'Heartbeat' },
  { value: 'cron', label: 'Cron' },
  { value: 'social_notification', label: 'Social Notification' },
  { value: 'system_event', label: 'System Event' },
] as const;

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function Chat() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const navigate = useNavigate();
  const { multiTurn, toggleMultiTurn, currentSessionId, setCurrentSessionId } = useChatStore();

  const scrollToBottom = useCallback((ref: React.RefObject<HTMLDivElement | null>) => {
    if (ref.current) {
      ref.current.scrollTop = ref.current.scrollHeight;
    }
  }, []);

  useEffect(() => {
    scrollToBottom(leftPaneRef);
    scrollToBottom(rightPaneRef);
  }, [messages, scrollToBottom]);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await apiFetch('/chat/sessions');
      if (res.ok) {
        const data = await res.json();
        setSessions(Array.isArray(data) ? data : data.sessions ?? []);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  // Poll for proactive messages
  const lastProactiveCheckRef = useRef<number>(0);
  useEffect(() => {
    const pollProactive = async () => {
      try {
        const res = await apiFetch('/proactive/messages');
        if (!res.ok) return;
        const data = await res.json();
        const msgs = Array.isArray(data) ? data : data.messages ?? [];
        const newMsgs = msgs.filter(
          (m: Record<string, unknown>) =>
            typeof m.timestamp === 'number' && m.timestamp > lastProactiveCheckRef.current,
        );
        if (newMsgs.length > 0) {
          lastProactiveCheckRef.current = Math.max(
            ...newMsgs.map((m: Record<string, unknown>) => m.timestamp as number),
          );
          const chatMsgs: ChatMessage[] = newMsgs.map((m: Record<string, unknown>) => ({
            id: generateId(),
            role: 'assistant' as const,
            content: (m.content as string) ?? (m.reply as string) ?? '',
            fragments: [(m.content as string) ?? (m.reply as string) ?? ''],
            traceId: m.trace_id as string | undefined,
            decision: (m.decision as string) ?? 'reply',
            isProactive: true,
            triggerReason: (m.trigger as string) ?? (m.trigger_reason as string) ?? 'proactive',
            streaming: false,
          }));
          setMessages((prev) => [...prev, ...chatMsgs]);
        }
      } catch {
        // ignore
      }
    };
    const interval = setInterval(pollProactive, 5000);
    return () => clearInterval(interval);
  }, []);

  const createNewSession = useCallback(async () => {
    setMessages([]);
    setCurrentSessionId(null);
    try {
      const res = await apiFetch('/chat/sessions', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.id) setCurrentSessionId(data.id);
        fetchSessions();
      }
    } catch {
      // ignore - just start fresh locally
    }
  }, [setCurrentSessionId, fetchSessions]);

  const deleteSession = useCallback(async (sessionId: string) => {
    try {
      await apiFetch(`/chat/sessions/${sessionId}`, { method: 'DELETE' });
      if (currentSessionId === sessionId) {
        setCurrentSessionId(null);
        setMessages([]);
      }
      fetchSessions();
    } catch {
      // ignore
    }
  }, [currentSessionId, setCurrentSessionId, fetchSessions]);

  const selectSession = useCallback(async (sessionId: string) => {
    setCurrentSessionId(sessionId);
    setSessionsOpen(false);
    try {
      const res = await apiFetch(`/chat/sessions/${sessionId}/messages`);
      if (res.ok) {
        const data = await res.json();
        const msgs: ChatMessage[] = (Array.isArray(data) ? data : data.messages ?? []).map(
          (m: Record<string, unknown>) => ({
            id: (m.id as string) ?? generateId(),
            role: (m.role as string) ?? 'user',
            content: (m.content as string) ?? '',
            fragments: [(m.content as string) ?? ''],
            traceId: m.trace_id as string | undefined,
            decision: m.decision as string | undefined,
            streaming: false,
          }),
        );
        setMessages(msgs);
      }
    } catch {
      // ignore
    }
  }, [setCurrentSessionId]);

  const simulateEvent = useCallback(async (trigger: string) => {
    const systemMsg: ChatMessage = {
      id: generateId(),
      role: 'system',
      content: `Simulating ${trigger}...`,
      fragments: [],
      streaming: true,
    };
    setMessages((prev) => [...prev, systemMsg]);

    try {
      const res = await apiFetch('/debug/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trigger }),
      });
      const data = await res.json().catch(() => ({}));
      const traceId = data.trace_id ?? data.traceId;
      const resultText = data.reply ?? data.result ?? data.message ?? `Simulated ${trigger}`;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === systemMsg.id
            ? { ...m, content: `[${trigger}] ${resultText}`, traceId, streaming: false }
            : m,
        ),
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === systemMsg.id
            ? { ...m, content: `[${trigger}] Error: ${err instanceof Error ? err.message : 'failed'}`, streaming: false }
            : m,
        ),
      );
    }
  }, []);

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
      const body: Record<string, unknown> = { message: text };
      if (multiTurn && currentSessionId) {
        body.session_id = currentSessionId;
      }
      if (!multiTurn) {
        body.single_turn = true;
      }

      const res = await apiFetch('/chat/messages/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
      let impulseValue: number | undefined;
      let emotionDelta: EmotionDelta | undefined;
      let wiHits: number | undefined;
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
                if (data.session_id && !currentSessionId) {
                  setCurrentSessionId(data.session_id);
                }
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
                if (typeof data.impulse === 'number') {
                  impulseValue = data.impulse;
                } else if (data.impulse && typeof data.impulse === 'object' && typeof data.impulse.value === 'number') {
                  impulseValue = data.impulse.value;
                }
                if (data.emotion_delta && typeof data.emotion_delta === 'object') {
                  emotionDelta = data.emotion_delta;
                } else if (data.emotion && typeof data.emotion === 'object') {
                  emotionDelta = data.emotion;
                }
                if (typeof data.wi_hits === 'number') {
                  wiHits = data.wi_hits;
                } else if (typeof data.wi_count === 'number') {
                  wiHits = data.wi_count;
                }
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
                impulseValue,
                emotionDelta,
                wiHits,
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
  }, [input, loading, multiTurn, currentSessionId, setCurrentSessionId]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Toolbar */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-zinc-800 bg-zinc-900/80 flex-wrap">
        {/* Single/Multi-turn toggle */}
        <button
          onClick={toggleMultiTurn}
          className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
            multiTurn
              ? 'bg-violet-600 text-white'
              : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
          }`}
        >
          {multiTurn ? 'Multi-turn' : 'Single-turn'}
        </button>

        <div className="w-px h-5 bg-zinc-700" />

        {/* Sessions dropdown */}
        <div className="relative">
          <button
            onClick={() => { setSessionsOpen(!sessionsOpen); if (!sessionsOpen) fetchSessions(); }}
            className="px-3 py-1 text-xs font-medium rounded-md bg-zinc-700 text-zinc-300 hover:bg-zinc-600 transition-colors"
          >
            Sessions {currentSessionId ? `(${currentSessionId.slice(0, 8)})` : '(none)'}
          </button>
          {sessionsOpen && (
            <div className="absolute top-full left-0 mt-1 w-64 bg-zinc-800 border border-zinc-700 rounded-lg shadow-lg z-50 max-h-60 overflow-y-auto">
              {sessions.length === 0 ? (
                <div className="px-3 py-2 text-xs text-zinc-500">No sessions</div>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className={`flex items-center justify-between px-3 py-2 hover:bg-zinc-700 cursor-pointer text-xs ${
                      currentSessionId === s.id ? 'bg-zinc-700/50 text-violet-300' : 'text-zinc-300'
                    }`}
                  >
                    <span
                      className="flex-1 truncate"
                      onClick={() => selectSession(s.id)}
                    >
                      {s.id.slice(0, 12)}...
                      {s.message_count != null && (
                        <span className="ml-1 text-zinc-500">({s.message_count} msgs)</span>
                      )}
                    </span>
                    <button
                      onClick={(e) => { e.stopPropagation(); deleteSession(s.id); }}
                      className="ml-2 text-zinc-500 hover:text-red-400 transition-colors"
                      title="Delete session"
                    >
                      &times;
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <button
          onClick={createNewSession}
          className="px-3 py-1 text-xs font-medium rounded-md bg-zinc-700 text-zinc-300 hover:bg-zinc-600 transition-colors"
        >
          New Session
        </button>

        <div className="w-px h-5 bg-zinc-700" />

        {/* Simulate event dropdown */}
        <select
          onChange={(e) => { if (e.target.value) { simulateEvent(e.target.value); e.target.value = ''; } }}
          defaultValue=""
          className="px-3 py-1 text-xs font-medium rounded-md bg-zinc-700 text-zinc-300 hover:bg-zinc-600 transition-colors cursor-pointer appearance-none pr-6"
          style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' fill='%239ca3af' viewBox='0 0 16 16'%3E%3Cpath d='M4 6l4 4 4-4'/%3E%3C/svg%3E")`, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 6px center' }}
        >
          <option value="" disabled>Simulate...</option>
          {SIMULATE_EVENTS.map((evt) => (
            <option key={evt.value} value={evt.value}>{evt.label}</option>
          ))}
        </select>
      </div>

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
                      : msg.role === 'system'
                        ? 'bg-amber-900/30 text-amber-200 border border-amber-800/50'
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
                  {/* Proactive label */}
                  {msg.isProactive && (
                    <div className="mb-1 flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-cyan-700 text-cyan-100">
                        proactive
                      </span>
                      {msg.triggerReason && (
                        <span className="text-[10px] text-cyan-400">{msg.triggerReason}</span>
                      )}
                    </div>
                  )}
                  <div
                    className={`rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${
                      msg.role === 'user'
                        ? 'bg-violet-600/30 text-violet-100'
                        : msg.role === 'system'
                          ? 'bg-amber-900/30 text-amber-200 border border-amber-800/50'
                          : msg.isProactive
                            ? 'bg-cyan-900/30 text-cyan-100 border border-cyan-800/50'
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
                  {msg.role === 'assistant' && !msg.streaming && (
                    <div className="mt-1 flex items-center gap-2 text-xs text-zinc-500 flex-wrap">
                      {msg.decision && (
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium text-white ${
                          msg.decision === 'reply' ? 'bg-green-600' :
                          msg.decision === 'hesitate' ? 'bg-yellow-600' :
                          msg.decision === 'suppress' ? 'bg-red-600' : 'bg-zinc-600'
                        }`}>
                          {msg.decision}
                        </span>
                      )}
                      {msg.impulseValue != null && (
                        <span className="font-mono" title="Impulse value">
                          imp:{msg.impulseValue.toFixed(2)}
                        </span>
                      )}
                      {msg.wiHits != null && (
                        <span className="font-mono" title="World Info hits">
                          WI:{msg.wiHits}
                        </span>
                      )}
                      {msg.emotionDelta && Object.keys(msg.emotionDelta).length > 0 && (
                        <span className="font-mono" title="Emotion deltas">
                          {Object.entries(msg.emotionDelta)
                            .filter(([, v]) => v !== 0)
                            .slice(0, 3)
                            .map(([k, v]) => `${k}:${v > 0 ? '+' : ''}${v.toFixed(1)}`)
                            .join(' ')}
                        </span>
                      )}
                      {msg.metrics?.duration_ms != null && (
                        <span className="font-mono">{msg.metrics.duration_ms}ms</span>
                      )}
                      {msg.traceId && (
                        <button
                          onClick={() => navigate(`/traces/${msg.traceId}`)}
                          className="text-violet-400 hover:text-violet-300 inline-flex items-center gap-0.5"
                          title="View trace details"
                        >
                          <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                          </svg>
                          trace
                        </button>
                      )}
                    </div>
                  )}
                  {/* Trace link for system messages */}
                  {msg.role === 'system' && !msg.streaming && msg.traceId && (
                    <div className="mt-1 text-xs">
                      <button
                        onClick={() => navigate(`/traces/${msg.traceId}`)}
                        className="text-violet-400 hover:text-violet-300"
                      >
                        view trace
                      </button>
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
