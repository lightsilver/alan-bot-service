import { useEffect, useState } from 'react';
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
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

const BASELINE: EmotionValues = {
  joy: 0.5,
  sadness: 0.5,
  anger: 0.5,
  anxiety: 0.5,
  longing: 0.5,
  trust: 0.5,
};

const EMOTION_LABELS: (keyof EmotionValues)[] = [
  'joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust',
];

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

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
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function fetchData() {
      try {
        const [healthRes, stateRes] = await Promise.all([
          apiFetch('/health'),
          apiFetch('/state'),
        ]);

        if (!active) return;

        const healthJson = await healthRes.json();
        const stateJson = await stateRes.json();

        if (healthJson.ok) setHealth(healthJson.data);
        if (stateJson.ok) setState(stateJson.data);
        setError(null);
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
      </div>
    </div>
  );
}
