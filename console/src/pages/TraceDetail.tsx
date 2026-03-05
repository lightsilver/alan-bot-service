import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';

interface WIEntry {
  key: string;
  keyword?: string;
  text_score?: number;
  semantic_score?: number;
  state_score?: number;
  temporal_score?: number;
  combined_score?: number;
  activated?: boolean;
}

interface SocialAction {
  type: string;
  target?: string;
  content?: string;
  timestamp?: string;
}

interface PipelineStep {
  name: string;
  output?: unknown;
}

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
  emotion_delta?: Record<string, number>;
  impulse_value?: number;
  impulse_components?: Record<string, number>;
  wi_entries?: WIEntry[];
  social_actions?: SocialAction[];
  pipeline?: PipelineStep[];
  actions?: string[];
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

      {/* Decision Chain */}
      <CollapsibleSection title="Decision Chain" defaultOpen={true}>
        <div className="p-4">
          <DecisionChain trace={trace} />
        </div>
      </CollapsibleSection>

      {/* WI Explain */}
      <CollapsibleSection title="World Info Scoring" defaultOpen={false}>
        <div className="p-4">
          <WIExplainTable entries={trace.wi_entries} />
        </div>
      </CollapsibleSection>

      {/* Social Actions */}
      {trace.social_actions && trace.social_actions.length > 0 && (
        <CollapsibleSection title="Social Actions" defaultOpen={false}>
          <div className="p-4">
            <SocialActionsTable actions={trace.social_actions} />
          </div>
        </CollapsibleSection>
      )}

      {/* Metrics */}
      <CollapsibleSection title="Performance Metrics" defaultOpen={true}>
        <div className="p-4">
          <MetricsPanel trace={trace} />
        </div>
      </CollapsibleSection>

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

/* ---- Decision Chain Pipeline ---- */

const PIPELINE_STEPS = [
  { key: 'trigger', label: 'Trigger', color: 'bg-blue-600' },
  { key: 's1', label: 'S1', color: 'bg-violet-600' },
  { key: 'emotion', label: 'Emotion Update', color: 'bg-pink-600' },
  { key: 'impulse', label: 'Impulse Calc', color: 'bg-orange-600' },
  { key: 'decision', label: 'Decision', color: 'bg-green-600' },
  { key: 's2', label: 'S2', color: 'bg-teal-600' },
  { key: 'actions', label: 'Actions', color: 'bg-cyan-600' },
];

function DecisionChain({ trace }: { trace: TraceData }) {
  const stepData: Record<string, string | undefined> = {
    trigger: trace.event?.trigger?.replace(/_/g, ' ') ?? '-',
    s1: trace.metrics?.s1_ms != null ? `${trace.metrics.s1_ms}ms` : 'skipped',
    emotion: trace.emotion_delta
      ? Object.entries(trace.emotion_delta)
          .filter(([, v]) => v !== 0)
          .map(([k, v]) => `${k}: ${v > 0 ? '+' : ''}${v.toFixed(2)}`)
          .join(', ') || 'no change'
      : 'n/a',
    impulse: trace.impulse_value != null ? String(trace.impulse_value.toFixed(2)) : 'n/a',
    decision: trace.decision ?? '-',
    s2: trace.metrics?.s2_ms != null ? `${trace.metrics.s2_ms}ms` : trace.decision === 'reply' ? 'pending' : 'skipped',
    actions: trace.actions?.length
      ? trace.actions.join(', ')
      : trace.social_actions?.length
        ? trace.social_actions.map((a) => a.type).join(', ')
        : 'none',
  };

  return (
    <div className="flex flex-wrap items-center gap-1">
      {PIPELINE_STEPS.map((step, i) => (
        <div key={step.key} className="flex items-center">
          <div className="flex flex-col items-center">
            <div className={`${step.color} text-white text-xs font-medium px-3 py-1.5 rounded`}>
              {step.label}
            </div>
            <div className="text-[10px] text-zinc-500 mt-1 max-w-[120px] truncate text-center" title={stepData[step.key]}>
              {stepData[step.key]}
            </div>
          </div>
          {i < PIPELINE_STEPS.length - 1 && (
            <span className="text-zinc-600 mx-1 text-lg">&rarr;</span>
          )}
        </div>
      ))}
    </div>
  );
}

/* ---- WI Explain Table ---- */

function WIExplainTable({ entries }: { entries?: WIEntry[] }) {
  if (!entries || entries.length === 0) {
    return <div className="text-zinc-500 text-sm italic">No WI scoring data available for this trace.</div>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-zinc-500 text-xs uppercase tracking-wider border-b border-zinc-800">
            <th className="text-left py-2 px-2">Entry</th>
            <th className="text-right py-2 px-2">Text</th>
            <th className="text-right py-2 px-2">Semantic</th>
            <th className="text-right py-2 px-2">State</th>
            <th className="text-right py-2 px-2">Temporal</th>
            <th className="text-right py-2 px-2">Combined</th>
            <th className="text-center py-2 px-2">Status</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, i) => (
            <tr
              key={i}
              className={`border-b border-zinc-800/50 ${entry.activated ? 'bg-green-900/10' : ''}`}
            >
              <td className="py-2 px-2 text-zinc-300 font-mono text-xs">
                {entry.key || entry.keyword || `entry-${i}`}
              </td>
              <td className="py-2 px-2 text-right font-mono text-zinc-400">
                {entry.text_score?.toFixed(3) ?? '-'}
              </td>
              <td className="py-2 px-2 text-right font-mono text-zinc-400">
                {entry.semantic_score?.toFixed(3) ?? '-'}
              </td>
              <td className="py-2 px-2 text-right font-mono text-zinc-400">
                {entry.state_score?.toFixed(3) ?? '-'}
              </td>
              <td className="py-2 px-2 text-right font-mono text-zinc-400">
                {entry.temporal_score?.toFixed(3) ?? '-'}
              </td>
              <td className="py-2 px-2 text-right font-mono text-zinc-300 font-medium">
                {entry.combined_score?.toFixed(3) ?? '-'}
              </td>
              <td className="py-2 px-2 text-center">
                <span
                  className={`inline-block px-2 py-0.5 rounded text-xs font-medium ${
                    entry.activated
                      ? 'bg-green-700 text-green-100'
                      : 'bg-zinc-700 text-zinc-400'
                  }`}
                >
                  {entry.activated ? 'activated' : 'rejected'}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---- Social Actions Table ---- */

function SocialActionsTable({ actions }: { actions: SocialAction[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-zinc-500 text-xs uppercase tracking-wider border-b border-zinc-800">
            <th className="text-left py-2 px-2">Type</th>
            <th className="text-left py-2 px-2">Target</th>
            <th className="text-left py-2 px-2">Content</th>
          </tr>
        </thead>
        <tbody>
          {actions.map((action, i) => (
            <tr key={i} className="border-b border-zinc-800/50">
              <td className="py-2 px-2 text-zinc-300 font-mono text-xs">{action.type}</td>
              <td className="py-2 px-2 text-zinc-400 text-xs">{action.target ?? '-'}</td>
              <td className="py-2 px-2 text-zinc-400 text-xs max-w-xs truncate">{action.content ?? '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---- Metrics Panel ---- */

function MetricsPanel({ trace }: { trace: TraceData }) {
  const m = trace.metrics;
  const tokens = m?.tokens;

  const rows: { label: string; value: string; highlight?: boolean }[] = [
    { label: 'Total Duration', value: `${m?.duration_ms ?? '-'}ms` },
    { label: 'S1 Latency', value: m?.s1_ms != null ? `${m.s1_ms}ms` : '-' },
    { label: 'S2 Latency', value: m?.s2_ms != null ? `${m.s2_ms}ms` : '-' },
    { label: 'S1 Tokens In', value: tokens?.s1_in?.toLocaleString() ?? '-' },
    { label: 'S1 Tokens Out', value: tokens?.s1_out?.toLocaleString() ?? '-' },
    { label: 'S2 Tokens In', value: tokens?.s2_in?.toLocaleString() ?? '-' },
    { label: 'S2 Tokens Out', value: tokens?.s2_out?.toLocaleString() ?? '-' },
    { label: 'Degraded', value: trace.degraded ? 'Yes' : 'No', highlight: trace.degraded },
  ];

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {rows.map((row) => (
        <div key={row.label} className="bg-zinc-800/50 rounded p-3">
          <div className="text-zinc-500 text-xs mb-1">{row.label}</div>
          <div className={`font-mono text-sm ${row.highlight ? 'text-yellow-400' : 'text-zinc-200'}`}>
            {row.value}
          </div>
        </div>
      ))}
    </div>
  );
}
