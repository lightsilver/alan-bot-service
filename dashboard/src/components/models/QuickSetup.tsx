'use client';

import { useState } from 'react';
import { parseConfig as llmParse, probeProvider, addModel, setActiveModel } from '@/lib/api';
import type { ProbeResult, ApiFormat } from '@/lib/types';
import { Loader2, CheckCircle2, XCircle, Pencil } from 'lucide-react';

interface Props {
  onDone: () => void;
}

type Phase = 'idle' | 'parsing' | 'parsed' | 'probing' | 'ready' | 'error';

export function QuickSetup({ onDone }: Props) {
  const [rawText, setRawText] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [modelId, setModelId] = useState('');
  const [apiFormat, setApiFormat] = useState<ApiFormat>('openai');
  const [editingUrl, setEditingUrl] = useState(false);
  const [editingKey, setEditingKey] = useState(false);

  const [phase, setPhase] = useState<Phase>('idle');
  const [statusMsg, setStatusMsg] = useState('');
  const [probeResult, setProbeResult] = useState<ProbeResult | null>(null);
  const [assigning, setAssigning] = useState<'s1' | 's2' | null>(null);

  const handleParse = async () => {
    if (!rawText.trim()) return;

    // Step 1: LLM parse
    setPhase('parsing');
    setStatusMsg('Parsing with LLM...');
    try {
      const parsed = await llmParse(rawText);
      if (parsed.status !== 'ok' || !parsed.base_url) {
        setPhase('error');
        setStatusMsg(parsed.error ?? 'Could not extract config from text');
        return;
      }

      setBaseUrl(parsed.base_url);
      if (parsed.api_key) setApiKey(parsed.api_key);
      if (parsed.model) setModelId(parsed.model);
      setApiFormat(parsed.api_format);
      setPhase('parsed');
      setStatusMsg('Parsed. Testing connectivity...');

      // Step 2: Auto-probe
      await runProbe(parsed.base_url, parsed.api_key ?? undefined);
    } catch (err) {
      setPhase('error');
      setStatusMsg(err instanceof Error ? err.message : 'Parse failed');
    }
  };

  const runProbe = async (url?: string, key?: string) => {
    const probeUrl = url ?? baseUrl;
    if (!probeUrl) return;

    setPhase('probing');
    setStatusMsg('Testing connectivity...');
    try {
      const result = await probeProvider({ base_url: probeUrl, api_key: key ?? (apiKey || undefined) });
      setProbeResult(result);
      if (result.status === 'ok') {
        // Update format if probe detected something different
        if (result.detected_format !== 'unknown') {
          setApiFormat(result.detected_format as ApiFormat);
        }
        // If model list available and no model selected, pick first
        if (result.models && result.models.length > 0 && !modelId) {
          setModelId(result.models[0]);
        }
        setPhase('ready');
        setStatusMsg('');
      } else {
        setPhase('error');
        setStatusMsg(result.error ?? 'Connection test failed');
      }
    } catch (err) {
      setPhase('error');
      setStatusMsg(err instanceof Error ? err.message : 'Probe failed');
    }
  };

  const handleAssign = async (role: 's1' | 's2') => {
    if (!baseUrl || !modelId) return;

    setAssigning(role);
    try {
      const label = `${modelId} @ ${new URL(baseUrl).hostname}`;
      const result = await addModel({
        label,
        base_url: baseUrl,
        api_key: apiKey || undefined,
        model_id: modelId,
        role,
        api_format: apiFormat,
      });
      await setActiveModel(role, result.model.id);
      onDone();
    } catch (err) {
      console.error('Failed to assign model:', err);
    }
    setAssigning(null);
  };

  return (
    <div className="space-y-5">
      {/* Paste area */}
      <div>
        <label className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider block mb-2">
          Quick Setup
        </label>
        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={`Paste anything — curl commands, env exports, JSON config...\n\ncurl --url https://api.example.com/v1/chat/completions \\\n  -H "Authorization: Bearer sk-xxx" \\\n  -d '{"model": "gpt-4o"}'`}
          rows={5}
          className="w-full bg-[var(--bg)] border border-[var(--border)] rounded-lg px-3 py-2 text-sm font-mono outline-none focus:border-[var(--accent)] resize-none"
        />
        <button
          onClick={handleParse}
          disabled={!rawText.trim() || phase === 'parsing' || phase === 'probing'}
          className="mt-2 px-4 py-2 text-sm bg-[var(--accent)] text-white rounded-lg hover:bg-[var(--accent-hover)] disabled:opacity-50 flex items-center gap-2"
        >
          {(phase === 'parsing' || phase === 'probing') && <Loader2 size={14} className="animate-spin" />}
          {phase === 'parsing' ? 'Parsing...' : phase === 'probing' ? 'Testing...' : 'Parse & Detect'}
        </button>
      </div>

      {/* Status message */}
      {phase !== 'idle' && statusMsg && (
        <div className={`text-sm flex items-center gap-2 ${phase === 'error' ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}>
          {phase === 'error' ? <XCircle size={14} /> : <Loader2 size={14} className="animate-spin" />}
          {statusMsg}
        </div>
      )}

      {/* Parsed result */}
      {(phase === 'parsed' || phase === 'probing' || phase === 'ready' || (phase === 'error' && baseUrl)) && (
        <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
          <h3 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider">
            Parsed Result
          </h3>

          {/* Base URL */}
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--text-muted)] w-16 shrink-0">Base URL:</span>
            {editingUrl ? (
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                onBlur={() => setEditingUrl(false)}
                onKeyDown={(e) => e.key === 'Enter' && setEditingUrl(false)}
                autoFocus
                className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-sm font-mono outline-none focus:border-[var(--accent)]"
              />
            ) : (
              <>
                <span className="font-mono truncate flex-1">{baseUrl || '—'}</span>
                <button onClick={() => setEditingUrl(true)} className="p-1 text-[var(--text-dim)] hover:text-[var(--text)]">
                  <Pencil size={12} />
                </button>
              </>
            )}
          </div>

          {/* API Key */}
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--text-muted)] w-16 shrink-0">API Key:</span>
            {editingKey ? (
              <input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                onBlur={() => setEditingKey(false)}
                onKeyDown={(e) => e.key === 'Enter' && setEditingKey(false)}
                autoFocus
                className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-sm font-mono outline-none focus:border-[var(--accent)]"
              />
            ) : (
              <>
                <span className="font-mono truncate flex-1">
                  {apiKey ? `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}` : '(none)'}
                </span>
                <button onClick={() => setEditingKey(true)} className="p-1 text-[var(--text-dim)] hover:text-[var(--text)]">
                  <Pencil size={12} />
                </button>
              </>
            )}
          </div>

          {/* Format */}
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--text-muted)] w-16 shrink-0">Format:</span>
            <select
              value={apiFormat}
              onChange={(e) => setApiFormat(e.target.value as ApiFormat)}
              className="bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-sm outline-none"
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
          </div>

          {/* Model selector */}
          <div className="flex items-center gap-2 text-sm">
            <span className="text-[var(--text-muted)] w-16 shrink-0">Model:</span>
            {probeResult?.models && probeResult.models.length > 0 ? (
              <select
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-sm font-mono outline-none"
              >
                {!probeResult.models.includes(modelId) && modelId && (
                  <option value={modelId}>{modelId}</option>
                )}
                {probeResult.models.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            ) : (
              <input
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                placeholder="e.g. claude-opus-4-6"
                className="flex-1 bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-sm font-mono outline-none"
              />
            )}
          </div>

          {/* Connection status */}
          {phase === 'ready' && (
            <div className="flex items-center gap-2 text-sm">
              <CheckCircle2 size={14} className="text-green-400" />
              <span className="text-green-400">Connected</span>
              {probeResult?.test_reply && (
                <span className="text-xs text-[var(--text-dim)] ml-2 truncate max-w-[200px]">
                  &quot;{probeResult.test_reply}&quot;
                </span>
              )}
            </div>
          )}

          {/* Assign buttons */}
          {(phase === 'ready' || phase === 'error') && (
            <div className="flex gap-2 pt-1">
              <button
                onClick={() => handleAssign('s1')}
                disabled={assigning !== null || !modelId || !baseUrl}
                className="px-4 py-2 text-sm bg-blue-600 text-white rounded-lg hover:bg-blue-500 disabled:opacity-50"
              >
                {assigning === 's1' ? 'Assigning...' : 'Assign as S1'}
              </button>
              <button
                onClick={() => handleAssign('s2')}
                disabled={assigning !== null || !modelId || !baseUrl}
                className="px-4 py-2 text-sm bg-purple-600 text-white rounded-lg hover:bg-purple-500 disabled:opacity-50"
              >
                {assigning === 's2' ? 'Assigning...' : 'Assign as S2'}
              </button>
            </div>
          )}

          {/* Re-probe button */}
          {baseUrl && (
            <button
              onClick={() => runProbe()}
              className="text-xs text-[var(--accent)] hover:underline"
            >
              Re-test connection
            </button>
          )}
        </div>
      )}
    </div>
  );
}
