import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api';

interface TraceRecord {
  trace_id: string;
  timestamp: string;
  event: { trigger: string };
  decision: string;
  metrics: {
    duration_ms: number;
    tokens?: { s1_in?: number; s1_out?: number; s2_in?: number; s2_out?: number };
  };
  degraded?: boolean;
}

const DECISION_COLORS: Record<string, string> = {
  reply: 'bg-green-600',
  hesitate: 'bg-yellow-600',
  suppress: 'bg-red-600',
};

const TRIGGER_OPTIONS = ['all', 'user_message', 'heartbeat', 'cron', 'social_notification'] as const;
const DECISION_OPTIONS = ['all', 'reply', 'hesitate', 'suppress'] as const;

function formatTime(ts: string): string {
  try {
    const d = new Date(ts);
    return d.toLocaleString([], {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  } catch {
    return ts;
  }
}

function totalTokens(metrics: TraceRecord['metrics']): string {
  const t = metrics?.tokens;
  if (!t) return '-';
  const total = (t.s1_in ?? 0) + (t.s1_out ?? 0) + (t.s2_in ?? 0) + (t.s2_out ?? 0);
  return total > 0 ? total.toLocaleString() : '-';
}

export function Traces() {
  const [traces, setTraces] = useState<TraceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [triggerFilter, setTriggerFilter] = useState<string>('all');
  const [decisionFilter, setDecisionFilter] = useState<string>('all');
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [page, setPage] = useState(0);
  const pageSize = 25;

  const fetchTraces = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      params.set('last', String(pageSize));
      params.set('offset', String(page * pageSize));
      if (triggerFilter !== 'all') params.set('trigger', triggerFilter);
      if (decisionFilter !== 'all') params.set('decision', decisionFilter);

      const res = await apiFetch(`/debug/traces?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setTraces(json.data?.traces ?? json.traces ?? []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch traces');
    } finally {
      setLoading(false);
    }
  }, [triggerFilter, decisionFilter, page]);

  useEffect(() => {
    setLoading(true);
    fetchTraces();
  }, [fetchTraces]);

  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(fetchTraces, 3000);
    return () => clearInterval(interval);
  }, [autoRefresh, fetchTraces]);

  // Reset page when filters change
  useEffect(() => {
    setPage(0);
  }, [triggerFilter, decisionFilter]);

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Traces</h1>
        <label className="flex items-center gap-2 text-sm text-zinc-400 cursor-pointer">
          <input
            type="checkbox"
            checked={autoRefresh}
            onChange={(e) => setAutoRefresh(e.target.checked)}
            className="accent-violet-500"
          />
          Auto-refresh
        </label>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-4 mb-4">
        <div className="flex items-center gap-2">
          <label className="text-sm text-zinc-400">Trigger:</label>
          <select
            value={triggerFilter}
            onChange={(e) => setTriggerFilter(e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200"
          >
            {TRIGGER_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'all' ? 'All' : opt.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-sm text-zinc-400">Decision:</label>
          <select
            value={decisionFilter}
            onChange={(e) => setDecisionFilter(e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200"
          >
            {DECISION_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'all' ? 'All' : opt.charAt(0).toUpperCase() + opt.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="bg-red-900/30 border border-red-700 rounded-lg p-3 text-red-300 text-sm mb-4">
          {error}
        </div>
      )}

      {loading ? (
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 animate-pulse">
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-4 bg-zinc-800 rounded w-full" />
            ))}
          </div>
        </div>
      ) : traces.length === 0 ? (
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-8 text-center text-zinc-500">
          No traces found
        </div>
      ) : (
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-zinc-500 text-left border-b border-zinc-800 bg-zinc-900/50">
                  <th className="px-4 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 font-medium">Trigger</th>
                  <th className="px-4 py-3 font-medium">Decision</th>
                  <th className="px-4 py-3 font-medium text-right">Duration</th>
                  <th className="px-4 py-3 font-medium text-right">Tokens</th>
                  <th className="px-4 py-3 font-medium text-center">Degraded</th>
                  <th className="px-4 py-3 font-medium" />
                </tr>
              </thead>
              <tbody>
                {traces.map((t) => (
                  <tr
                    key={t.trace_id}
                    className="border-b border-zinc-800/50 hover:bg-zinc-800/30 cursor-pointer"
                  >
                    <td className="px-4 py-3 font-mono text-zinc-400 whitespace-nowrap">
                      {formatTime(t.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {t.event.trigger.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium text-white ${DECISION_COLORS[t.decision] ?? 'bg-zinc-600'}`}
                      >
                        {t.decision}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {t.metrics?.duration_ms ?? '-'}ms
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {totalTokens(t.metrics)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {t.degraded ? (
                        <span className="text-yellow-400 text-xs font-medium">Yes</span>
                      ) : (
                        <span className="text-zinc-600 text-xs">No</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/traces/${t.trace_id}`}
                        className="text-violet-400 hover:text-violet-300 text-xs font-medium"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-800">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-3 py-1 text-sm rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <span className="text-sm text-zinc-500">Page {page + 1}</span>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={traces.length < pageSize}
              className="px-3 py-1 text-sm rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
