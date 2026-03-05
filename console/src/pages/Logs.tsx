import { useEffect, useState, useCallback } from 'react';
import { apiFetch } from '../lib/api';

interface MetricRecord {
  trace_id: string;
  timestamp: string;
  trigger: string;
  decision: string;
  duration_ms: number;
  s1_ms?: number;
  s2_ms?: number;
  tokens?: { s1_in?: number; s1_out?: number; s2_in?: number; s2_out?: number };
  degraded?: boolean;
}

const TRIGGER_OPTIONS = ['all', 'user_message', 'heartbeat', 'cron', 'social_notification'] as const;
const DECISION_OPTIONS = ['all', 'reply', 'hesitate', 'suppress'] as const;

const DECISION_COLORS: Record<string, string> = {
  reply: 'bg-green-600',
  hesitate: 'bg-yellow-600',
  suppress: 'bg-red-600',
};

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

function tokenVal(n?: number): string {
  return n != null && n > 0 ? n.toLocaleString() : '-';
}

export function Logs() {
  const [metrics, setMetrics] = useState<MetricRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [triggerFilter, setTriggerFilter] = useState<string>('all');
  const [decisionFilter, setDecisionFilter] = useState<string>('all');
  const [exporting, setExporting] = useState(false);

  const fetchMetrics = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (triggerFilter !== 'all') params.set('trigger', triggerFilter);
      if (decisionFilter !== 'all') params.set('decision', decisionFilter);

      const res = await apiFetch(`/metrics?${params}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const data: MetricRecord[] = json.data?.metrics ?? json.metrics ?? [];
      setMetrics(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch metrics');
    } finally {
      setLoading(false);
    }
  }, [triggerFilter, decisionFilter]);

  useEffect(() => {
    setLoading(true);
    fetchMetrics();
  }, [fetchMetrics]);

  async function handleExport() {
    setExporting(true);
    try {
      const res = await apiFetch('/debug/export', { method: 'POST' });
      if (!res.ok) throw new Error(`Export failed: HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `alan-debug-export-${Date.now()}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h1 className="text-2xl font-bold">Logs</h1>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="px-4 py-2 rounded bg-violet-600 hover:bg-violet-500 text-white text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {exporting ? 'Exporting...' : 'Export Debug Bundle'}
        </button>
      </div>

      {/* Export description */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-4 mb-4 text-sm text-zinc-400">
        Export includes: traces, emotion history, config snapshot, memory dump, chat history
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
      ) : metrics.length === 0 ? (
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-8 text-center text-zinc-500">
          No metrics found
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
                  <th className="px-4 py-3 font-medium text-right">S1 ms</th>
                  <th className="px-4 py-3 font-medium text-right">S2 ms</th>
                  <th className="px-4 py-3 font-medium text-right">S1 In</th>
                  <th className="px-4 py-3 font-medium text-right">S1 Out</th>
                  <th className="px-4 py-3 font-medium text-right">S2 In</th>
                  <th className="px-4 py-3 font-medium text-right">S2 Out</th>
                  <th className="px-4 py-3 font-medium text-center">Degraded</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((m, idx) => (
                  <tr
                    key={m.trace_id ?? idx}
                    className="border-b border-zinc-800/50 hover:bg-zinc-800/30"
                  >
                    <td className="px-4 py-3 font-mono text-zinc-400 whitespace-nowrap">
                      {formatTime(m.timestamp)}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {m.trigger.replace(/_/g, ' ')}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium text-white ${DECISION_COLORS[m.decision] ?? 'bg-zinc-600'}`}
                      >
                        {m.decision}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {m.duration_ms ?? '-'}ms
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {m.s1_ms != null ? `${m.s1_ms}ms` : '-'}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {m.s2_ms != null ? `${m.s2_ms}ms` : '-'}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {tokenVal(m.tokens?.s1_in)}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {tokenVal(m.tokens?.s1_out)}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {tokenVal(m.tokens?.s2_in)}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400 text-right">
                      {tokenVal(m.tokens?.s2_out)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {m.degraded ? (
                        <span className="text-yellow-400 text-xs font-medium">Yes</span>
                      ) : (
                        <span className="text-zinc-600 text-xs">No</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
