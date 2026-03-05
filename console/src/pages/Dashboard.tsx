import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { apiFetch } from '../lib/api';

interface HealthData {
  status: string;
  agent_id: string;
  uptime_s: number;
}

interface EmotionValues {
  joy: number;
  sadness: number;
  anger: number;
  anxiety: number;
  longing: number;
  trust: number;
}

interface StateData {
  emotion: EmotionValues | null;
  impulse: string | null;
  wi: { total: number } | null;
  card: { name?: string; data?: { name?: string } } | null;
  models: {
    s1: { base_url: string; model: string };
    s2: { base_url: string; model: string };
  } | null;
  agent_id: string;
  uptime_s: number;
}

interface ParsedImpulse {
  value: number;
  fired: boolean;
  fire_threshold: number;
  components: {
    base_impulse: number;
    emotion_urgency: number;
    suppression_pressure: number;
    memory_pressure: number;
    time_pressure: number;
    event_importance: number;
    user_message_increment: number;
  };
}

interface Commitment {
  id: number;
  content: string;
  status: string;
  created_at: string;
}

interface TraceRecord {
  trace_id: string;
  timestamp: string;
  event: { trigger: string };
  decision: string;
  metrics: { duration_ms: number };
}

const BASELINE: EmotionValues = {
  joy: 0.5, sadness: 0.5, anger: 0.5,
  anxiety: 0.5, longing: 0.5, trust: 0.5,
};

const EMOTION_LABELS: (keyof EmotionValues)[] = [
  'joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust',
];

const COMPONENT_LABELS: Record<string, string> = {
  base_impulse: 'Base',
  emotion_urgency: 'Emotion',
  suppression_pressure: 'Suppress',
  memory_pressure: 'Memory',
  time_pressure: 'Time',
  event_importance: 'Event',
  user_message_increment: 'User Msg',
};

function parseImpulseMd(raw: string): ParsedImpulse | null {
  const valMatch = raw.match(/value:\s*([\d.]+)/);
  const firedMatch = raw.match(/fired:\s*(true|false)/);
  if (!valMatch) return null;
  return {
    value: parseFloat(valMatch[1] ?? '0'),
    fired: firedMatch?.[1] === 'true',
    fire_threshold: 0.6,
    components: {
      base_impulse: 0, emotion_urgency: 0, suppression_pressure: 0,
      memory_pressure: 0, time_pressure: 0, event_importance: 0,
      user_message_increment: 0,
    },
  };
}

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatTime(ts: string): string {
  try {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch {
    return ts;
  }
}

const DECISION_COLORS: Record<string, string> = {
  reply: 'bg-green-600',
  hesitate: 'bg-yellow-600',
  suppress: 'bg-red-600',
};

function SkeletonCard() {
  return (
    <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 animate-pulse">
      <div className="h-4 bg-zinc-800 rounded w-1/3 mb-4" />
      <div className="space-y-3">
        <div className="h-3 bg-zinc-800 rounded w-2/3" />
        <div className="h-3 bg-zinc-800 rounded w-1/2" />
        <div className="h-3 bg-zinc-800 rounded w-3/4" />
      </div>
    </div>
  );
}

export function Dashboard() {
  const [health, setHealth] = useState<HealthData | null>(null);
  const [state, setState] = useState<StateData | null>(null);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [traces, setTraces] = useState<TraceRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function fetchData() {
      try {
        const [healthRes, stateRes, commitmentsRes, tracesRes] = await Promise.all([
          apiFetch('/health'),
          apiFetch('/state'),
          apiFetch('/memory/commitments?limit=5').catch(() => null),
          apiFetch('/debug/traces?last=5').catch(() => null),
        ]);

        if (!active) return;

        const healthJson = await healthRes.json();
        const stateJson = await stateRes.json();

        if (healthJson.ok) setHealth(healthJson.data);
        if (stateJson.ok) setState(stateJson.data);
        setError(null);

        if (commitmentsRes?.ok) {
          const cJson = await commitmentsRes.json();
          setCommitments(cJson.data?.commitments ?? cJson.commitments ?? []);
        }
        if (tracesRes?.ok) {
          const tJson = await tracesRes.json();
          setTraces(tJson.data?.traces ?? tJson.traces ?? []);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to fetch');
      } finally {
        if (active) setLoading(false);
      }
    }

    fetchData();
    const interval = setInterval(fetchData, 3000);
    return () => { active = false; clearInterval(interval); };
  }, []);

  if (error && !health && !state) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-bold mb-4">Dashboard</h1>
        <div className="bg-red-900/30 border border-red-700 rounded-lg p-4 text-red-300">
          Engine not reachable: {error}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-bold mb-4">Dashboard</h1>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }

  const characterName =
    (state?.card as Record<string, unknown>)?.name as string
    ?? (state?.card?.data as Record<string, unknown>)?.name as string
    ?? 'No character';

  const emotionData = EMOTION_LABELS.map((key) => ({
    dimension: key.charAt(0).toUpperCase() + key.slice(1),
    current: state?.emotion?.[key] ?? 0.5,
    baseline: BASELINE[key],
  }));

  const impulse = state?.impulse ? parseImpulseMd(state.impulse) : null;

  const impulseBarData = impulse
    ? Object.entries(impulse.components).map(([key, val]) => ({
        name: COMPONENT_LABELS[key] ?? key,
        value: val,
      }))
    : [];

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-4">Dashboard</h1>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Engine Status Card */}
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
          <h2 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-4">
            Engine Status
          </h2>
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-zinc-400">Status</span>
              <span className="flex items-center gap-2">
                <span className={`w-2 h-2 rounded-full ${health?.status === 'ok' ? 'bg-green-500' : 'bg-red-500'}`} />
                {health?.status ?? 'unknown'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Uptime</span>
              <span>{formatUptime(health?.uptime_s ?? state?.uptime_s ?? 0)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Agent ID</span>
              <span className="font-mono text-sm truncate max-w-[200px]">
                {health?.agent_id ?? state?.agent_id ?? '-'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">Character</span>
              <span>{characterName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">S1 Model</span>
              <span className="font-mono text-sm truncate max-w-[200px]">
                {state?.models?.s1?.model ?? '-'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-400">S2 Model</span>
              <span className="font-mono text-sm truncate max-w-[200px]">
                {state?.models?.s2?.model ?? '-'}
              </span>
            </div>
          </div>
        </div>

        {/* Emotion Radar Card */}
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
          <h2 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-4">
            Emotion Radar
          </h2>
          {state?.emotion ? (
            <ResponsiveContainer width="100%" height={280}>
              <RadarChart data={emotionData}>
                <PolarGrid stroke="#3f3f46" />
                <PolarAngleAxis
                  dataKey="dimension"
                  tick={{ fill: '#a1a1aa', fontSize: 12 }}
                />
                <PolarRadiusAxis
                  angle={30}
                  domain={[0, 1]}
                  tick={{ fill: '#71717a', fontSize: 10 }}
                  tickCount={5}
                />
                <Radar
                  name="Baseline"
                  dataKey="baseline"
                  stroke="#6b7280"
                  fill="#6b7280"
                  fillOpacity={0.1}
                  strokeDasharray="4 4"
                />
                <Radar
                  name="Current"
                  dataKey="current"
                  stroke="#8b5cf6"
                  fill="#8b5cf6"
                  fillOpacity={0.3}
                />
              </RadarChart>
            </ResponsiveContainer>
          ) : (
            <div className="flex items-center justify-center h-[280px] text-zinc-500">
              No emotion data available
            </div>
          )}
        </div>

        {/* Impulse Gauge Card */}
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
          <h2 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-4">
            Impulse Gauge
          </h2>
          {impulse ? (
            <div>
              {/* Current value indicator */}
              <div className="flex items-center gap-3 mb-4">
                <div className="flex-1">
                  <div className="relative h-6 bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${impulse.fired ? 'bg-red-500' : 'bg-violet-500'}`}
                      style={{ width: `${impulse.value * 100}%` }}
                    />
                    {/* Fire threshold marker */}
                    <div
                      className="absolute top-0 h-full w-0.5 bg-yellow-400"
                      style={{ left: `${impulse.fire_threshold * 100}%` }}
                    />
                  </div>
                </div>
                <span className="text-lg font-mono font-bold w-16 text-right">
                  {impulse.value.toFixed(3)}
                </span>
              </div>
              <div className="flex items-center gap-4 mb-4 text-xs text-zinc-500">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 bg-yellow-400 inline-block" /> Threshold: {impulse.fire_threshold}
                </span>
                <span>Fired: {impulse.fired ? 'Yes' : 'No'}</span>
              </div>
              {/* Component bar chart */}
              {impulseBarData.some(d => d.value > 0) ? (
                <ResponsiveContainer width="100%" height={180}>
                  <BarChart data={impulseBarData} layout="vertical" margin={{ left: 10, right: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#27272a" />
                    <XAxis type="number" domain={[0, 0.5]} tick={{ fill: '#71717a', fontSize: 10 }} />
                    <YAxis type="category" dataKey="name" width={65} tick={{ fill: '#a1a1aa', fontSize: 11 }} />
                    <Tooltip
                      contentStyle={{ background: '#18181b', border: '1px solid #3f3f46', borderRadius: '6px' }}
                      labelStyle={{ color: '#a1a1aa' }}
                    />
                    <Bar dataKey="value" fill="#8b5cf6" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="text-zinc-500 text-sm">No component breakdown available</div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-[200px] text-zinc-500">
              No impulse data available
            </div>
          )}
        </div>

        {/* Memory Overview Card */}
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
          <h2 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-4">
            Memory Overview
          </h2>
          <div className="mb-3 flex items-center gap-2 text-sm text-zinc-400">
            <span>WI Entries:</span>
            <span className="font-mono font-bold text-zinc-200">{state?.wi?.total ?? 0}</span>
          </div>
          <h3 className="text-xs font-semibold text-zinc-500 uppercase mb-2">Recent Commitments</h3>
          {commitments.length > 0 ? (
            <ul className="space-y-2">
              {commitments.slice(0, 5).map((c) => (
                <li key={c.id} className="flex items-start gap-2 text-sm">
                  <span className={`mt-1 w-2 h-2 rounded-full shrink-0 ${
                    c.status === 'open' ? 'bg-blue-500' : c.status === 'done' ? 'bg-green-500' : 'bg-zinc-500'
                  }`} />
                  <span className="text-zinc-300 line-clamp-2">{c.content}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="text-zinc-500 text-sm">No commitments recorded</div>
          )}
        </div>

        {/* Recent Activity Card - full width */}
        <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 lg:col-span-2">
          <h2 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-4">
            Recent Activity
          </h2>
          {traces.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-zinc-500 text-left border-b border-zinc-800">
                    <th className="pb-2 pr-4 font-medium">Time</th>
                    <th className="pb-2 pr-4 font-medium">Trigger</th>
                    <th className="pb-2 pr-4 font-medium">Decision</th>
                    <th className="pb-2 pr-4 font-medium text-right">Duration</th>
                    <th className="pb-2 font-medium" />
                  </tr>
                </thead>
                <tbody>
                  {traces.map((t) => (
                    <tr key={t.trace_id} className="border-b border-zinc-800/50 hover:bg-zinc-800/30">
                      <td className="py-2 pr-4 font-mono text-zinc-400">{formatTime(t.timestamp)}</td>
                      <td className="py-2 pr-4 text-zinc-300">{t.event.trigger}</td>
                      <td className="py-2 pr-4">
                        <span className={`px-2 py-0.5 rounded text-xs font-medium text-white ${DECISION_COLORS[t.decision] ?? 'bg-zinc-600'}`}>
                          {t.decision}
                        </span>
                      </td>
                      <td className="py-2 pr-4 font-mono text-zinc-400 text-right">
                        {t.metrics?.duration_ms ?? '-'}ms
                      </td>
                      <td className="py-2">
                        <Link
                          to={`/traces/${t.trace_id}`}
                          className="text-violet-400 hover:text-violet-300 text-xs"
                        >
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-zinc-500 text-sm">No recent traces</div>
          )}
        </div>
      </div>
    </div>
  );
}
