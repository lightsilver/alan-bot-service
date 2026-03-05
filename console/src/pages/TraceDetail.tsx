import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';

interface TraceData {
  trace_id: string;
  timestamp: string;
  event: { trigger: string };
  decision: string;
  metrics: {
    duration_ms: number;
    s1_ms?: number;
    s2_ms?: number;
    tokens?: { s1_in?: number; s1_out?: number; s2_in?: number; s2_out?: number };
  };
  degraded?: boolean;
  s1_input?: unknown;
  s1_output?: unknown;
  s2_input?: unknown;
  s2_output?: unknown;
}

const DECISION_COLORS: Record<string, string> = {
  reply: 'bg-green-600',
  hesitate: 'bg-yellow-600',
  suppress: 'bg-red-600',
};

function formatTime(ts: string): string {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

function formatJson(data: unknown): string {
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
}

function CollapsibleSection({
  title,
  defaultOpen = false,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="bg-zinc-900 rounded-lg border border-zinc-800 overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-zinc-800/50 transition-colors"
      >
        <span className="font-medium text-zinc-200">{title}</span>
        <span className="text-zinc-500 text-sm">{open ? '▼' : '▶'}</span>
      </button>
      {open && <div className="border-t border-zinc-800">{children}</div>}
    </div>
  );
}

function PromptBlock({ label, data }: { label: string; data: unknown }) {
  const [copied, setCopied] = useState(false);
  const text = formatJson(data);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  if (!data) {
    return (
      <div className="p-4 text-zinc-500 text-sm italic">
        No {label.toLowerCase()} data available
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="flex items-center justify-between px-4 py-2 bg-zinc-800/50">
        <span className="text-xs text-zinc-500 uppercase tracking-wider">{label}</span>
        <button
          onClick={handleCopy}
          className="text-xs px-2 py-1 rounded bg-zinc-700 text-zinc-300 hover:bg-zinc-600 transition-colors"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-xs font-mono text-zinc-300 max-h-[500px] overflow-y-auto whitespace-pre-wrap break-words">
        {text}
      </pre>
    </div>
  );
}

export function TraceDetail() {
  const { id } = useParams<{ id: string }>();
  const [trace, setTrace] = useState<TraceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;

    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const res = await apiFetch(`/debug/traces/${id}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) {
          setTrace(json.data ?? json);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to fetch trace');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [id]);

  if (loading) {
    return (
      <div className="p-6">
        <div className="animate-pulse space-y-4">
          <div className="h-6 bg-zinc-800 rounded w-48" />
          <div className="h-32 bg-zinc-800 rounded" />
          <div className="h-48 bg-zinc-800 rounded" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6">
        <Link to="/traces" className="text-violet-400 hover:text-violet-300 text-sm mb-4 inline-block">
          &larr; Back to Traces
        </Link>
        <div className="bg-red-900/30 border border-red-700 rounded-lg p-4 text-red-300">
          {error}
        </div>
      </div>
    );
  }

  if (!trace) {
    return (
      <div className="p-6">
        <Link to="/traces" className="text-violet-400 hover:text-violet-300 text-sm mb-4 inline-block">
          &larr; Back to Traces
        </Link>
        <div className="text-zinc-500">Trace not found</div>
      </div>
    );
  }

  const tokens = trace.metrics?.tokens;

  return (
    <div className="p-6 space-y-6">
      {/* Back link */}
      <Link to="/traces" className="text-violet-400 hover:text-violet-300 text-sm inline-block">
        &larr; Back to Traces
      </Link>

      {/* Overview */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <h1 className="text-xl font-bold mb-4 text-zinc-100">Trace Detail</h1>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
          <div>
            <span className="text-zinc-500 block">Trace ID</span>
            <span className="font-mono text-zinc-300 text-xs break-all">{trace.trace_id}</span>
          </div>
          <div>
            <span className="text-zinc-500 block">Timestamp</span>
            <span className="text-zinc-300">{formatTime(trace.timestamp)}</span>
          </div>
          <div>
            <span className="text-zinc-500 block">Trigger</span>
            <span className="text-zinc-300">{trace.event?.trigger?.replace(/_/g, ' ') ?? '-'}</span>
          </div>
          <div>
            <span className="text-zinc-500 block">Decision</span>
            <span
              className={`inline-block px-2 py-0.5 rounded text-xs font-medium text-white ${DECISION_COLORS[trace.decision] ?? 'bg-zinc-600'}`}
            >
              {trace.decision}
            </span>
          </div>
          <div>
            <span className="text-zinc-500 block">Duration</span>
            <span className="font-mono text-zinc-300">{trace.metrics?.duration_ms ?? '-'}ms</span>
          </div>
          <div>
            <span className="text-zinc-500 block">S1 Latency</span>
            <span className="font-mono text-zinc-300">{trace.metrics?.s1_ms ?? '-'}ms</span>
          </div>
          <div>
            <span className="text-zinc-500 block">S2 Latency</span>
            <span className="font-mono text-zinc-300">{trace.metrics?.s2_ms ?? '-'}ms</span>
          </div>
          <div>
            <span className="text-zinc-500 block">Degraded</span>
            <span className={trace.degraded ? 'text-yellow-400' : 'text-zinc-500'}>
              {trace.degraded ? 'Yes' : 'No'}
            </span>
          </div>
        </div>

        {tokens && (
          <div className="mt-4 pt-4 border-t border-zinc-800">
            <span className="text-zinc-500 text-sm block mb-2">Token Usage</span>
            <div className="grid grid-cols-4 gap-4 text-sm">
              <div>
                <span className="text-zinc-500 block text-xs">S1 In</span>
                <span className="font-mono text-zinc-300">{tokens.s1_in?.toLocaleString() ?? '-'}</span>
              </div>
              <div>
                <span className="text-zinc-500 block text-xs">S1 Out</span>
                <span className="font-mono text-zinc-300">{tokens.s1_out?.toLocaleString() ?? '-'}</span>
              </div>
              <div>
                <span className="text-zinc-500 block text-xs">S2 In</span>
                <span className="font-mono text-zinc-300">{tokens.s2_in?.toLocaleString() ?? '-'}</span>
              </div>
              <div>
                <span className="text-zinc-500 block text-xs">S2 Out</span>
                <span className="font-mono text-zinc-300">{tokens.s2_out?.toLocaleString() ?? '-'}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* S1 Block */}
      <CollapsibleSection title="S1 (System 1) - Decision Prompt" defaultOpen={false}>
        <PromptBlock label="Input Prompt" data={trace.s1_input} />
        <div className="border-t border-zinc-800" />
        <PromptBlock label="Output (Decision)" data={trace.s1_output} />
      </CollapsibleSection>

      {/* S2 Block */}
      <CollapsibleSection title="S2 (System 2) - Reply Generation" defaultOpen={false}>
        <PromptBlock label="Input Prompt" data={trace.s2_input} />
        <div className="border-t border-zinc-800" />
        <PromptBlock label="Output (Reply)" data={trace.s2_output} />
      </CollapsibleSection>
    </div>
  );
}
