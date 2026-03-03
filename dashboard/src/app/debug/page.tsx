'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  applyFaultPreset,
  explainWI,
  exportDebugBundle,
  getFaults,
  getFaultPresets,
  getRecentMetrics,
  getRecentTraces,
  getTraceById,
  setFaults,
  simulateRun,
} from '@/lib/api';
import type {
  CoordinatorMetric,
  DebugTraceRecord,
  FaultInjectionState,
  FaultPreset,
  SimulateResponse,
  TriggerType,
  WIExplainResponse,
} from '@/lib/types';
import { cn, timeAgo } from '@/lib/utils';

const TRIGGERS: TriggerType[] = [
  'user_message',
  'heartbeat',
  'cron',
  'direct_message',
  'social_notification',
  'fact_sync',
  'system_event',
];

interface PresetCheckResult {
  key: string;
  passed: boolean;
  message: string;
}

interface RegressionRunResult {
  run_index: number;
  trace_id: string;
  passed: boolean;
  duration_ms: number | null;
  failed_checks: string[];
}

interface RegressionReport {
  preset_id: string;
  preset_name: string;
  total_runs: number;
  passed_runs: number;
  pass_rate: number;
  avg_duration_ms: number | null;
  p95_duration_ms: number | null;
  anomaly_trace_ids: string[];
  runs: RegressionRunResult[];
}

function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

export default function DebugPage() {
  const defaultFaults: FaultInjectionState = {
    enabled: false,
    force_s1_degraded: false,
    force_s2_degraded: false,
    disable_wi: false,
    extra_latency_ms: 0,
    force_decision: null,
    force_reply_text: null,
  };

  const [trigger, setTrigger] = useState<TriggerType>('user_message');
  const [content, setContent] = useState('Hello from debug console.');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SimulateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<CoordinatorMetric[]>([]);
  const [traces, setTraces] = useState<DebugTraceRecord[]>([]);
  const [selectedTrace, setSelectedTrace] = useState<DebugTraceRecord | null>(null);
  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(null);
  const [traceError, setTraceError] = useState<string | null>(null);
  const [wiExplainResult, setWiExplainResult] = useState<WIExplainResponse | null>(null);
  const [wiLoading, setWiLoading] = useState(false);
  const [wiError, setWiError] = useState<string | null>(null);
  const [faults, setFaultsState] = useState<FaultInjectionState>(defaultFaults);
  const [faultPresets, setFaultPresets] = useState<FaultPreset[]>([]);
  const [activeFaultPresetId, setActiveFaultPresetId] = useState<string | null>(null);
  const [presetChecks, setPresetChecks] = useState<PresetCheckResult[] | null>(null);
  const [regressionRuns, setRegressionRuns] = useState(5);
  const [regressionRunning, setRegressionRunning] = useState(false);
  const [regressionCurrent, setRegressionCurrent] = useState(0);
  const [regressionReport, setRegressionReport] = useState<RegressionReport | null>(null);
  const [faultsLoading, setFaultsLoading] = useState(false);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [faultsError, setFaultsError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const loadFaults = useCallback(async () => {
    setFaultsError(null);
    setFaultsLoading(true);
    try {
      const state = await getFaults();
      setFaultsState(state);
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'load faults failed');
    } finally {
      setFaultsLoading(false);
    }
  }, []);

  const loadFaultPresets = useCallback(async () => {
    setPresetsLoading(true);
    try {
      const data = await getFaultPresets();
      setFaultPresets(data.presets);
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'load fault presets failed');
    } finally {
      setPresetsLoading(false);
    }
  }, []);

  const loadTraceDetail = useCallback(async (traceId: string) => {
    setTraceError(null);
    try {
      const trace = await getTraceById(traceId);
      setSelectedTrace(trace);
      setSelectedTraceId(trace.trace_id);
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : 'load trace failed');
    }
  }, []);

  const loadTraces = useCallback(async (focusTraceId?: string) => {
    setTraceError(null);
    try {
      const data = await getRecentTraces(30);
      setTraces(data.traces);
      const targetTraceId = focusTraceId ?? selectedTraceId ?? data.traces[0]?.trace_id ?? null;
      if (targetTraceId) {
        await loadTraceDetail(targetTraceId);
      } else {
        setSelectedTrace(null);
        setSelectedTraceId(null);
      }
    } catch (err) {
      setTraceError(err instanceof Error ? err.message : 'load traces failed');
    }
  }, [loadTraceDetail, selectedTraceId]);

  const loadMetrics = useCallback(async () => {
    try {
      const data = await getRecentMetrics(20);
      setMetrics(data.metrics);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadMetrics();
    loadTraces();
    loadFaults();
    loadFaultPresets();
  }, [loadMetrics, loadTraces, loadFaults, loadFaultPresets]);

  const runPresetChecks = useCallback((
    presetId: string,
    simulate: SimulateResponse,
    trace: DebugTraceRecord | null,
  ): PresetCheckResult[] => {
    const preset = faultPresets.find((p) => p.id === presetId);
    if (!preset) return [];

    const checks: PresetCheckResult[] = [];
    const metrics = (simulate.metrics ?? {}) as Record<string, unknown>;
    const metricsDegraded = metrics.degraded === true;
    const metricFaultInjection = (metrics.fault_injection ?? {}) as Record<string, unknown>;
    const metricApplied = Array.isArray(metricFaultInjection.applied)
      ? metricFaultInjection.applied.filter((x): x is string => typeof x === 'string')
      : [];
    const traceApplied = trace?.fault_injection?.applied ?? [];
    const applied = metricApplied.length > 0 ? metricApplied : traceApplied;
    const wiCandidateCount = trace?.wi?.candidate_ids?.length ?? -1;

    if (preset.checks.expect_metrics_degraded !== undefined) {
      const passed = metricsDegraded === preset.checks.expect_metrics_degraded;
      checks.push({
        key: 'expect_metrics_degraded',
        passed,
        message: passed
          ? `metrics.degraded = ${String(metricsDegraded)}`
          : `expected metrics.degraded=${String(preset.checks.expect_metrics_degraded)} but got ${String(metricsDegraded)}`,
      });
    }

    if (preset.checks.expect_decision) {
      const passed = simulate.decision === preset.checks.expect_decision;
      checks.push({
        key: 'expect_decision',
        passed,
        message: passed
          ? `decision = ${simulate.decision}`
          : `expected decision=${preset.checks.expect_decision} but got ${simulate.decision}`,
      });
    }

    if (preset.checks.expect_reply_equals !== undefined) {
      const reply = simulate.reply ?? '';
      const passed = reply === preset.checks.expect_reply_equals;
      checks.push({
        key: 'expect_reply_equals',
        passed,
        message: passed
          ? 'reply matched expected text'
          : `expected reply="${preset.checks.expect_reply_equals}" but got "${reply}"`,
      });
    }

    if (preset.checks.require_applied_faults && preset.checks.require_applied_faults.length > 0) {
      for (const expectedApplied of preset.checks.require_applied_faults) {
        const passed = applied.some((item) => item === expectedApplied);
        checks.push({
          key: `require_applied_fault:${expectedApplied}`,
          passed,
          message: passed
            ? `applied includes ${expectedApplied}`
            : `applied missing ${expectedApplied}; current=[${applied.join(', ')}]`,
        });
      }
    }

    if (preset.checks.expect_wi_candidates_max !== undefined) {
      const passed = wiCandidateCount >= 0
        && wiCandidateCount <= preset.checks.expect_wi_candidates_max;
      checks.push({
        key: 'expect_wi_candidates_max',
        passed,
        message: passed
          ? `wi candidate count = ${wiCandidateCount}`
          : wiCandidateCount < 0
            ? 'trace not available for WI candidate check'
            : `expected wi candidates <= ${preset.checks.expect_wi_candidates_max} but got ${wiCandidateCount}`,
      });
    }

    return checks;
  }, [faultPresets]);

  const extractDurationMs = useCallback((
    simulate: SimulateResponse,
    trace: DebugTraceRecord | null,
  ): number | null => {
    const metrics = (simulate.metrics ?? {}) as Record<string, unknown>;
    const direct = metrics.duration_ms;
    if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
    const traceMetrics = (trace?.metrics ?? {}) as Record<string, unknown>;
    const fromTrace = traceMetrics.duration_ms;
    if (typeof fromTrace === 'number' && Number.isFinite(fromTrace)) return fromTrace;
    return null;
  }, []);

  const onRun = async () => {
    setRunning(true);
    setError(null);
    try {
      const data = await simulateRun({ trigger, content });
      setResult(data);
      await loadMetrics();
      await loadTraces(data.trace_id);
      const trace = await getTraceById(data.trace_id).catch(() => null);
      if (trace) {
        setSelectedTrace(trace);
        setSelectedTraceId(trace.trace_id);
      }
      if (activeFaultPresetId) {
        const checks = runPresetChecks(activeFaultPresetId, data, trace);
        setPresetChecks(checks);
      } else {
        setPresetChecks(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'simulate failed');
    } finally {
      setRunning(false);
    }
  };

  const runPresetRegression = async () => {
    if (!activeFaultPresetId) {
      setFaultsError('Select a fault preset first.');
      return;
    }
    const totalRuns = Math.max(1, Math.min(50, Math.trunc(regressionRuns)));
    const preset = faultPresets.find((p) => p.id === activeFaultPresetId);
    if (!preset) {
      setFaultsError(`Unknown active preset: ${activeFaultPresetId}`);
      return;
    }

    setRegressionRunning(true);
    setRegressionCurrent(0);
    setRegressionReport(null);
    setFaultsError(null);
    setError(null);

    const runResults: RegressionRunResult[] = [];
    let lastTraceId: string | null = null;
    let lastSimulate: SimulateResponse | null = null;
    let lastTrace: DebugTraceRecord | null = null;

    try {
      for (let i = 1; i <= totalRuns; i++) {
        setRegressionCurrent(i);
        const data = await simulateRun({ trigger, content });
        const trace = await getTraceById(data.trace_id).catch(() => null);
        const checks = runPresetChecks(activeFaultPresetId, data, trace);
        const passed = checks.every((c) => c.passed);
        const failedChecks = checks.filter((c) => !c.passed).map((c) => c.message);
        const durationMs = extractDurationMs(data, trace);

        runResults.push({
          run_index: i,
          trace_id: data.trace_id,
          passed,
          duration_ms: durationMs,
          failed_checks: failedChecks,
        });

        lastTraceId = data.trace_id;
        lastSimulate = data;
        lastTrace = trace;
      }

      const passedRuns = runResults.filter((r) => r.passed).length;
      const durations = runResults
        .map((r) => r.duration_ms)
        .filter((d): d is number => typeof d === 'number');
      const avgDuration = durations.length > 0
        ? durations.reduce((sum, d) => sum + d, 0) / durations.length
        : null;
      const p95Duration = percentile(durations, 95);

      setRegressionReport({
        preset_id: preset.id,
        preset_name: preset.name,
        total_runs: totalRuns,
        passed_runs: passedRuns,
        pass_rate: totalRuns > 0 ? (passedRuns / totalRuns) * 100 : 0,
        avg_duration_ms: avgDuration,
        p95_duration_ms: p95Duration,
        anomaly_trace_ids: runResults.filter((r) => !r.passed).map((r) => r.trace_id),
        runs: runResults,
      });

      if (lastSimulate) {
        setResult(lastSimulate);
      }
      if (lastTrace) {
        setSelectedTrace(lastTrace);
        setSelectedTraceId(lastTrace.trace_id);
      }
      if (activeFaultPresetId && lastSimulate) {
        const checks = runPresetChecks(activeFaultPresetId, lastSimulate, lastTrace);
        setPresetChecks(checks);
      }
      if (lastTraceId) {
        await loadMetrics();
        await loadTraces(lastTraceId);
      }
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'preset regression failed');
    } finally {
      setRegressionRunning(false);
      setRegressionCurrent(0);
    }
  };

  const onExplainWI = async () => {
    setWiLoading(true);
    setWiError(null);
    try {
      const explained = await explainWI({
        content,
        timestamp: new Date().toISOString(),
        top_k: 20,
      });
      setWiExplainResult(explained);
    } catch (err) {
      setWiError(err instanceof Error ? err.message : 'WI explain failed');
    } finally {
      setWiLoading(false);
    }
  };

  const applyFaults = async () => {
    setFaultsError(null);
    setFaultsLoading(true);
    try {
      const res = await setFaults(faults);
      setFaultsState(res.faults);
      setActiveFaultPresetId(null);
      setPresetChecks(null);
      setRegressionReport(null);
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'set faults failed');
    } finally {
      setFaultsLoading(false);
    }
  };

  const resetFaults = async () => {
    setFaultsError(null);
    setFaultsLoading(true);
    try {
      const res = await setFaults({ reset: true });
      setFaultsState(res.faults);
      setActiveFaultPresetId('normal');
      setPresetChecks(null);
      setRegressionReport(null);
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'reset faults failed');
    } finally {
      setFaultsLoading(false);
    }
  };

  const downloadBundle = async () => {
    setExporting(true);
    setFaultsError(null);
    try {
      const bundle = await exportDebugBundle({
        metrics_last: 100,
        traces_last: 100,
        sessions_limit: 30,
        messages_limit: 500,
      });
      const text = JSON.stringify(bundle, null, 2);
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      a.href = url;
      a.download = `alan-debug-bundle-${ts}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'export bundle failed');
    } finally {
      setExporting(false);
    }
  };

  const applyPreset = async (presetId: string) => {
    setFaultsError(null);
    setFaultsLoading(true);
    try {
      const res = await applyFaultPreset(presetId);
      setFaultsState(res.faults);
      setActiveFaultPresetId(res.preset.id);
      setPresetChecks(null);
      setRegressionReport(null);
    } catch (err) {
      setFaultsError(err instanceof Error ? err.message : 'apply preset failed');
    } finally {
      setFaultsLoading(false);
    }
  };

  const shortTraceId = (traceId: string): string =>
    traceId.length > 12 ? `${traceId.slice(0, 12)}...` : traceId;
  const activeFaultPreset = activeFaultPresetId
    ? faultPresets.find((preset) => preset.id === activeFaultPresetId) ?? null
    : null;
  const presetPassedCount = (presetChecks ?? []).filter((c) => c.passed).length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-5xl mx-auto p-8 space-y-8">
        <section>
          <h1 className="text-xl font-semibold mb-4">Debug Console</h1>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="text-sm">
                <div className="text-xs text-[var(--text-muted)] mb-1">Trigger</div>
                <select
                  value={trigger}
                  onChange={(e) => setTrigger(e.target.value as TriggerType)}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none"
                >
                  {TRIGGERS.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <div className="text-sm">
                <div className="text-xs text-[var(--text-muted)] mb-1">Timestamp</div>
                <div className="bg-[var(--bg)] border border-[var(--border)] rounded px-3 py-2 text-sm text-[var(--text-muted)]">
                  auto-now
                </div>
              </div>
            </div>
            <label className="block">
              <div className="text-xs text-[var(--text-muted)] mb-1">Content</div>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={4}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none resize-y"
              />
            </label>
            <div className="flex items-center gap-3">
              <button
                onClick={onRun}
                disabled={running || regressionRunning}
                className="px-4 py-2 rounded bg-[var(--accent)] text-white text-sm hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {running ? 'Running...' : 'Simulate Run'}
              </button>
              <button
                onClick={onExplainWI}
                disabled={wiLoading || regressionRunning}
                className="px-4 py-2 rounded bg-[var(--bg-elevated)] text-sm text-[var(--text)] border border-[var(--border)] hover:bg-[var(--bg)] disabled:opacity-60"
              >
                {wiLoading ? 'Explaining...' : 'Explain WI'}
              </button>
              <button
                onClick={() => loadMetrics()}
                className="px-3 py-2 rounded bg-[var(--bg-elevated)] text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Refresh Metrics
              </button>
              <button
                onClick={() => loadTraces()}
                className="px-3 py-2 rounded bg-[var(--bg-elevated)] text-sm text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                Refresh Traces
              </button>
            </div>
            {error && <div className="text-sm text-[var(--danger)]">{error}</div>}
            {wiError && <div className="text-sm text-[var(--danger)]">{wiError}</div>}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Last Result
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4">
            {!result && <div className="text-sm text-[var(--text-dim)]">No simulation run yet.</div>}
            {result && (
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <span className="text-[var(--text-muted)]">Decision:</span>
                  <span className={cn(
                    'px-2 py-0.5 rounded text-xs',
                    result.decision === 'reply' && 'bg-green-900/30 text-green-400',
                    result.decision === 'hesitate' && 'bg-yellow-900/30 text-yellow-400',
                    result.decision === 'suppress' && 'bg-red-900/30 text-red-400',
                  )}>
                    {result.decision}
                  </span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Actions:</span>{' '}
                  <span className="font-mono text-xs">{result.action_types.join(', ') || '(none)'}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Trace ID:</span>{' '}
                  <button
                    onClick={() => loadTraceDetail(result.trace_id)}
                    className="font-mono text-xs text-[var(--accent)] hover:underline"
                  >
                    {result.trace_id}
                  </button>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Impulse:</span>{' '}
                  <span className="font-mono text-xs">
                    {result.impulse.value.toFixed(3)} / threshold {result.impulse.fire_threshold.toFixed(3)} ({result.impulse.fired ? 'fired' : 'held'})
                  </span>
                </div>
                {result.reply && (
                  <div>
                    <div className="text-[var(--text-muted)] mb-1">Reply</div>
                    <pre className="text-xs bg-[var(--bg)] border border-[var(--border)] rounded p-3 overflow-x-auto whitespace-pre-wrap">
                      {result.reply}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Fault Injection
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4 space-y-4">
            <div>
              <div className="text-xs text-[var(--text-muted)] mb-2">
                Quick Presets
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {faultPresets.map((preset) => (
                  <button
                    key={preset.id}
                    onClick={() => applyPreset(preset.id)}
                    disabled={faultsLoading || presetsLoading || regressionRunning || running}
                    className="px-3 py-1.5 rounded bg-[var(--bg-elevated)] text-xs text-[var(--text)] border border-[var(--border)] hover:bg-[var(--bg)] disabled:opacity-60"
                    title={preset.description}
                  >
                    {preset.name}
                  </button>
                ))}
                {faultPresets.length === 0 && (
                  <span className="text-xs text-[var(--text-dim)]">
                    {presetsLoading ? 'Loading presets...' : 'No presets available'}
                  </span>
                )}
              </div>
            </div>
            {activeFaultPreset && (
              <div className="bg-[var(--bg)] border border-[var(--border)] rounded p-3 space-y-2">
                <div className="text-xs">
                  <span className="text-[var(--text-muted)]">Active Preset:</span>{' '}
                  <span className="font-medium">{activeFaultPreset.name}</span>
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {activeFaultPreset.description}
                </div>
                {activeFaultPreset.expected.length > 0 && (
                  <div className="text-xs space-y-1">
                    {activeFaultPreset.expected.map((item, idx) => (
                      <div key={`${activeFaultPreset.id}-exp-${idx}`} className="text-[var(--text-dim)]">
                        - {item}
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <label className="text-xs text-[var(--text-muted)]">
                    Runs
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={regressionRuns}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setRegressionRuns(Number.isFinite(next) ? next : 5);
                    }}
                    className="w-20 bg-[var(--bg-surface)] border border-[var(--border)] rounded px-2 py-1 text-xs outline-none"
                  />
                  <button
                    onClick={runPresetRegression}
                    disabled={regressionRunning || running}
                    className="px-3 py-1.5 rounded bg-[var(--bg-elevated)] text-xs text-[var(--text)] border border-[var(--border)] hover:bg-[var(--bg)] disabled:opacity-60"
                  >
                    {regressionRunning
                      ? `Regression ${regressionCurrent}/${Math.max(1, Math.min(50, Math.trunc(regressionRuns)))}`
                      : 'Run Preset Regression'}
                  </button>
                </div>
                {presetChecks && (
                  <div className="text-xs space-y-1">
                    <div className="text-[var(--text-muted)]">
                      Last Check: {presetPassedCount}/{presetChecks.length} passed
                    </div>
                    {presetChecks.map((check) => (
                      <div
                        key={check.key}
                        className={cn(
                          check.passed ? 'text-green-400' : 'text-red-400',
                        )}
                      >
                        {check.passed ? 'PASS' : 'FAIL'}: {check.message}
                      </div>
                    ))}
                  </div>
                )}
                {regressionReport && (
                  <div className="text-xs space-y-1 border-t border-[var(--border)] pt-2">
                    <div className="text-[var(--text-muted)]">
                      Regression: {regressionReport.preset_name}
                    </div>
                    <div className="text-[var(--text-muted)]">
                      pass rate: {regressionReport.pass_rate.toFixed(1)}%
                      ({regressionReport.passed_runs}/{regressionReport.total_runs})
                    </div>
                    <div className="text-[var(--text-muted)]">
                      avg/p95 duration: {
                        regressionReport.avg_duration_ms !== null
                          ? `${regressionReport.avg_duration_ms.toFixed(1)}ms`
                          : 'n/a'
                      } / {
                        regressionReport.p95_duration_ms !== null
                          ? `${regressionReport.p95_duration_ms.toFixed(1)}ms`
                          : 'n/a'
                      }
                    </div>
                    <div className="text-[var(--text-muted)]">
                      anomaly traces: {regressionReport.anomaly_trace_ids.length}
                    </div>
                    {regressionReport.anomaly_trace_ids.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {regressionReport.anomaly_trace_ids.slice(0, 8).map((traceId) => (
                          <button
                            key={traceId}
                            onClick={() => loadTraceDetail(traceId)}
                            className="font-mono text-xs text-[var(--accent)] hover:underline"
                          >
                            {shortTraceId(traceId)}
                          </button>
                        ))}
                      </div>
                    )}
                    {regressionReport.runs.filter((run) => !run.passed).slice(0, 3).map((run) => (
                      <div key={`fail-${run.trace_id}`} className="text-red-400">
                        run #{run.run_index} failed: {run.failed_checks.join(' | ') || 'unknown reason'}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={faults.enabled}
                  onChange={(e) => setFaultsState((prev) => ({ ...prev, enabled: e.target.checked }))}
                />
                <span>Enable fault injection</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={faults.force_s1_degraded}
                  onChange={(e) => setFaultsState((prev) => ({ ...prev, force_s1_degraded: e.target.checked }))}
                />
                <span>Force S1 degraded</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={faults.force_s2_degraded}
                  onChange={(e) => setFaultsState((prev) => ({ ...prev, force_s2_degraded: e.target.checked }))}
                />
                <span>Force S2 degraded ("...")</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={faults.disable_wi}
                  onChange={(e) => setFaultsState((prev) => ({ ...prev, disable_wi: e.target.checked }))}
                />
                <span>Disable WI</span>
              </label>
              <label className="block">
                <div className="text-xs text-[var(--text-muted)] mb-1">Extra Latency (ms)</div>
                <input
                  type="number"
                  min={0}
                  max={15000}
                  value={faults.extra_latency_ms}
                  onChange={(e) =>
                    setFaultsState((prev) => ({
                      ...prev,
                      extra_latency_ms: Number.isFinite(Number(e.target.value))
                        ? Number(e.target.value)
                        : 0,
                    }))}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none"
                />
              </label>
              <label className="block">
                <div className="text-xs text-[var(--text-muted)] mb-1">Force Decision</div>
                <select
                  value={faults.force_decision ?? ''}
                  onChange={(e) =>
                    setFaultsState((prev) => ({
                      ...prev,
                      force_decision: e.target.value
                        ? (e.target.value as 'reply' | 'hesitate' | 'suppress')
                        : null,
                    }))}
                  className="w-full bg-[var(--bg)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none"
                >
                  <option value="">(none)</option>
                  <option value="reply">reply</option>
                  <option value="hesitate">hesitate</option>
                  <option value="suppress">suppress</option>
                </select>
              </label>
            </div>
            <label className="block">
              <div className="text-xs text-[var(--text-muted)] mb-1">Force Reply Text (optional)</div>
              <textarea
                value={faults.force_reply_text ?? ''}
                onChange={(e) => setFaultsState((prev) => ({ ...prev, force_reply_text: e.target.value.trim() ? e.target.value : null }))}
                rows={2}
                className="w-full bg-[var(--bg)] border border-[var(--border)] rounded px-3 py-2 text-sm outline-none resize-y"
              />
            </label>
            <div className="flex items-center gap-3">
              <button
                onClick={applyFaults}
                disabled={faultsLoading || regressionRunning || running}
                className="px-4 py-2 rounded bg-[var(--accent)] text-white text-sm hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {faultsLoading ? 'Applying...' : 'Apply Faults'}
              </button>
              <button
                onClick={resetFaults}
                disabled={faultsLoading || regressionRunning || running}
                className="px-3 py-2 rounded bg-[var(--bg-elevated)] text-sm text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-60"
              >
                Reset Faults
              </button>
              <button
                onClick={loadFaults}
                disabled={faultsLoading || regressionRunning || running}
                className="px-3 py-2 rounded bg-[var(--bg-elevated)] text-sm text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-60"
              >
                Refresh Faults
              </button>
            </div>
            <pre className="text-xs bg-[var(--bg)] border border-[var(--border)] rounded p-3 overflow-x-auto whitespace-pre-wrap">
              {JSON.stringify(faults, null, 2)}
            </pre>
            {faultsError && <div className="text-sm text-[var(--danger)]">{faultsError}</div>}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Export Bundle
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4">
            <div className="flex items-center gap-3">
              <button
                onClick={downloadBundle}
                disabled={exporting}
                className="px-4 py-2 rounded bg-[var(--bg-elevated)] text-sm text-[var(--text)] border border-[var(--border)] hover:bg-[var(--bg)] disabled:opacity-60"
              >
                {exporting ? 'Exporting...' : 'Download Debug Bundle'}
              </button>
              <span className="text-xs text-[var(--text-muted)]">
                includes config snapshot, faults, state, manifests, sessions, messages, metrics, traces
              </span>
            </div>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            WI Explain
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
            {!wiExplainResult && (
              <div className="text-sm text-[var(--text-dim)]">
                Click "Explain WI" to inspect candidate scoring for current content.
              </div>
            )}
            {wiExplainResult && (
              <>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-[var(--text-muted)]">
                    candidates: {wiExplainResult.candidate_count}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    activated: {wiExplainResult.activated_count}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    threshold: {wiExplainResult.threshold.toFixed(3)}
                  </span>
                  <span className="text-[var(--text-muted)]">
                    embedding: {wiExplainResult.embedding.available
                      ? `yes (${wiExplainResult.embedding.dimension})`
                      : 'no'}
                  </span>
                </div>
                <div className="overflow-x-auto border border-[var(--border)] rounded">
                  <table className="min-w-full text-xs">
                    <thead className="bg-[var(--bg)] text-[var(--text-muted)]">
                      <tr>
                        <th className="px-2 py-2 text-left font-medium">Entry</th>
                        <th className="px-2 py-2 text-right font-medium">Combined</th>
                        <th className="px-2 py-2 text-right font-medium">Text</th>
                        <th className="px-2 py-2 text-right font-medium">Semantic</th>
                        <th className="px-2 py-2 text-right font-medium">State</th>
                        <th className="px-2 py-2 text-right font-medium">Temporal</th>
                        <th className="px-2 py-2 text-left font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wiExplainResult.candidates.map((candidate) => (
                        <tr
                          key={candidate.id}
                          className="border-t border-[var(--border)]"
                        >
                          <td className="px-2 py-2 font-mono">{candidate.id}</td>
                          <td className="px-2 py-2 text-right font-mono">{candidate.combined.toFixed(3)}</td>
                          <td className="px-2 py-2 text-right font-mono">{candidate.text.toFixed(3)}</td>
                          <td className="px-2 py-2 text-right font-mono">{candidate.semantic.toFixed(3)}</td>
                          <td className="px-2 py-2 text-right font-mono">{candidate.state.toFixed(3)}</td>
                          <td className="px-2 py-2 text-right font-mono">{candidate.temporal.toFixed(3)}</td>
                          <td className="px-2 py-2">
                            <span className={cn(
                              'px-2 py-0.5 rounded',
                              candidate.activated
                                ? 'bg-green-900/30 text-green-400'
                                : 'bg-[var(--bg)] text-[var(--text-muted)]',
                            )}
                            >
                              {candidate.activated ? 'activated' : 'inactive'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <pre className="text-xs bg-[var(--bg)] border border-[var(--border)] rounded p-3 overflow-x-auto whitespace-pre-wrap">
                  {JSON.stringify(wiExplainResult, null, 2)}
                </pre>
              </>
            )}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Recent Traces
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-2">
            {traces.length === 0 && (
              <div className="text-sm text-[var(--text-dim)] p-2">No traces yet.</div>
            )}
            {traces.map((trace) => (
              <button
                key={trace.trace_id}
                className={cn(
                  'w-full text-left flex items-center justify-between px-3 py-2 border-b last:border-b-0 border-[var(--border)] text-xs hover:bg-[var(--bg)]',
                  selectedTraceId === trace.trace_id && 'bg-[var(--bg)]',
                )}
                onClick={() => loadTraceDetail(trace.trace_id)}
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[var(--text-muted)]">{trace.event.trigger}</span>
                  <span className="text-[var(--text-dim)]">{timeAgo(trace.timestamp)}</span>
                  <span className="font-mono text-[var(--text-dim)]">{shortTraceId(trace.trace_id)}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className={cn(
                    'px-2 py-0.5 rounded',
                    trace.decision === 'reply' && 'bg-green-900/30 text-green-400',
                    trace.decision === 'hesitate' && 'bg-yellow-900/30 text-yellow-400',
                    trace.decision === 'suppress' && 'bg-red-900/30 text-red-400',
                  )}>
                    {trace.decision}
                  </span>
                  <span className="font-mono text-[var(--text-muted)]">
                    {(trace.action_types ?? []).join(', ') || '(none)'}
                  </span>
                </div>
              </button>
            ))}
          </div>
          {traceError && <div className="mt-2 text-sm text-[var(--danger)]">{traceError}</div>}
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Trace Detail
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4">
            {!selectedTrace && (
              <div className="text-sm text-[var(--text-dim)]">Select a trace to inspect details.</div>
            )}
            {selectedTrace && (
              <pre className="text-xs bg-[var(--bg)] border border-[var(--border)] rounded p-3 overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(selectedTrace, null, 2)}
              </pre>
            )}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Recent Metrics
          </h2>
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-2">
            {metrics.length === 0 && (
              <div className="text-sm text-[var(--text-dim)] p-2">No metrics yet.</div>
            )}
            {metrics.map((m, idx) => (
              <div
                key={`${m.timestamp}-${idx}`}
                className="flex items-center justify-between px-3 py-2 border-b last:border-b-0 border-[var(--border)] text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="font-mono text-[var(--text-muted)]">{m.trigger}</span>
                  <span className="text-[var(--text-dim)]">{timeAgo(m.timestamp)}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[var(--text-muted)]">{m.duration_ms}ms</span>
                  <span className="font-mono">{(m.actions ?? []).join(', ') || '(none)'}</span>
                  {m.degraded && <span className="text-yellow-400">degraded</span>}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
