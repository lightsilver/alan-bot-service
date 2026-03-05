import { useState, useEffect, useCallback, useRef } from 'react';
import JSZip from 'jszip';
import { apiFetch } from '../lib/api';

const TABS = ['Models', 'Assets', 'Behavior Params', 'Advanced'] as const;
type Tab = (typeof TABS)[number];

type ApiFormat = 'anthropic' | 'openai';

interface ModelSectionFields {
  base_url: string;
  api_key: string;
  model: string;
  api_format: ApiFormat;
  timeout_ms: number;
  max_tokens?: number;
  degrade_style?: string;
}

const DEFAULT_FIELDS: ModelSectionFields = {
  base_url: '',
  api_key: '',
  model: '',
  api_format: 'openai',
  timeout_ms: 30000,
};

function ModelSection({
  role,
  fields,
  onChange,
  onProbe,
  probing,
  probeResult,
}: {
  role: 's1' | 's2';
  fields: ModelSectionFields;
  onChange: (f: ModelSectionFields) => void;
  onProbe: () => void;
  probing: boolean;
  probeResult: { status: string; error?: string; detected_format?: string; models?: string[] } | null;
}) {
  const [showKey, setShowKey] = useState(false);

  const set = (k: keyof ModelSectionFields, v: string | number) =>
    onChange({ ...fields, [k]: v });

  return (
    <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
      <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-4">
        {role.toUpperCase()} Configuration
      </h3>

      <div className="space-y-3">
        <label className="block">
          <span className="text-xs text-zinc-400">Base URL</span>
          <input
            type="text"
            value={fields.base_url}
            onChange={(e) => set('base_url', e.target.value)}
            placeholder="https://api.openai.com"
            className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
          />
        </label>

        <label className="block">
          <span className="text-xs text-zinc-400">API Key</span>
          <div className="relative mt-1">
            <input
              type={showKey ? 'text' : 'password'}
              value={fields.api_key}
              onChange={(e) => set('api_key', e.target.value)}
              placeholder="sk-..."
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm pr-16 focus:outline-none focus:border-violet-500"
            />
            <button
              type="button"
              onClick={() => setShowKey(!showKey)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-500 hover:text-zinc-300"
            >
              {showKey ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>

        <label className="block">
          <span className="text-xs text-zinc-400">Model Name</span>
          <input
            type="text"
            value={fields.model}
            onChange={(e) => set('model', e.target.value)}
            placeholder="gpt-4o / claude-sonnet-4-20250514"
            className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
          />
        </label>

        <label className="block">
          <span className="text-xs text-zinc-400">API Format</span>
          <select
            value={fields.api_format}
            onChange={(e) => set('api_format', e.target.value)}
            className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
          >
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
          </select>
        </label>

        <label className="block">
          <span className="text-xs text-zinc-400">Timeout (ms)</span>
          <input
            type="number"
            value={fields.timeout_ms}
            onChange={(e) => set('timeout_ms', parseInt(e.target.value) || 30000)}
            className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
          />
        </label>

        {role === 's2' && (
          <>
            <label className="block">
              <span className="text-xs text-zinc-400">Max Tokens</span>
              <input
                type="number"
                value={fields.max_tokens ?? 4096}
                onChange={(e) => set('max_tokens', parseInt(e.target.value) || 4096)}
                className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
              />
            </label>

            <label className="block">
              <span className="text-xs text-zinc-400">Degrade Style</span>
              <select
                value={fields.degrade_style ?? 'shorten'}
                onChange={(e) => set('degrade_style', e.target.value)}
                className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
              >
                <option value="shorten">Shorten</option>
                <option value="summarize">Summarize</option>
                <option value="drop_context">Drop Context</option>
              </select>
            </label>
          </>
        )}

        <div className="flex items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onProbe}
            disabled={probing || !fields.base_url}
            className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 rounded text-sm transition-colors"
          >
            {probing ? 'Probing...' : 'Probe Connection'}
          </button>
          {probeResult && (
            <span className={`text-sm ${probeResult.status === 'ok' ? 'text-green-400' : 'text-red-400'}`}>
              {probeResult.status === 'ok'
                ? `Connected (${probeResult.detected_format}${probeResult.models?.length ? `, ${probeResult.models.length} models` : ''})`
                : probeResult.error ?? 'Probe failed'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function QuickPastePanel({ onParsed }: { onParsed: (result: { base_url?: string; api_key?: string; model?: string; api_format?: ApiFormat }) => void }) {
  const [text, setText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const handleParse = async () => {
    if (!text.trim()) return;
    setParsing(true);
    setParseError(null);
    try {
      const res = await apiFetch('/models/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      const data = await res.json();
      if (data.status === 'ok' || data.base_url) {
        onParsed({
          base_url: data.base_url ?? undefined,
          api_key: data.api_key ?? undefined,
          model: data.model ?? undefined,
          api_format: data.api_format ?? undefined,
        });
        setText('');
      } else {
        setParseError(data.error ?? 'Parse failed');
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Parse failed');
    } finally {
      setParsing(false);
    }
  };

  return (
    <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
      <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-3">
        Quick Paste
      </h3>
      <p className="text-xs text-zinc-500 mb-3">
        Paste a config snippet, API docs, or curl command — fields will be auto-filled.
      </p>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder="e.g. BASE_URL=https://api.openai.com API_KEY=sk-... model=gpt-4o"
        className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm font-mono resize-y focus:outline-none focus:border-violet-500"
      />
      <div className="flex items-center gap-3 mt-2">
        <button
          type="button"
          onClick={handleParse}
          disabled={parsing || !text.trim()}
          className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded text-sm transition-colors"
        >
          {parsing ? 'Parsing...' : 'Parse & Fill'}
        </button>
        {parseError && <span className="text-sm text-red-400">{parseError}</span>}
      </div>
    </div>
  );
}

function ModelsTab() {
  const [s1, setS1] = useState<ModelSectionFields>({ ...DEFAULT_FIELDS });
  const [s2, setS2] = useState<ModelSectionFields>({ ...DEFAULT_FIELDS, max_tokens: 4096, degrade_style: 'shorten' });
  const [s1Probing, setS1Probing] = useState(false);
  const [s2Probing, setS2Probing] = useState(false);
  const [s1ProbeResult, setS1ProbeResult] = useState<{ status: string; error?: string; detected_format?: string; models?: string[] } | null>(null);
  const [s2ProbeResult, setS2ProbeResult] = useState<{ status: string; error?: string; detected_format?: string; models?: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadConfig = useCallback(async () => {
    try {
      const res = await apiFetch('/config');
      if (!res.ok) return;
      const data = await res.json();
      const cfg = data.data ?? data;

      if (cfg.s1_base_url || cfg.s1_api_key || cfg.s1_model || cfg.s1_api_format) {
        setS1((prev) => ({
          ...prev,
          base_url: cfg.s1_base_url ?? prev.base_url,
          api_key: cfg.s1_api_key ?? prev.api_key,
          model: cfg.s1_model ?? prev.model,
          api_format: cfg.s1_api_format ?? prev.api_format,
          timeout_ms: cfg.s1_timeout_ms ?? prev.timeout_ms,
        }));
      }
      if (cfg.s2_base_url || cfg.s2_api_key || cfg.s2_model || cfg.s2_api_format) {
        setS2((prev) => ({
          ...prev,
          base_url: cfg.s2_base_url ?? prev.base_url,
          api_key: cfg.s2_api_key ?? prev.api_key,
          model: cfg.s2_model ?? prev.model,
          api_format: cfg.s2_api_format ?? prev.api_format,
          timeout_ms: cfg.s2_timeout_ms ?? prev.timeout_ms,
          max_tokens: cfg.s2_max_tokens ?? prev.max_tokens,
          degrade_style: cfg.s2_degrade_style ?? prev.degrade_style,
        }));
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const probe = async (role: 's1' | 's2') => {
    const fields = role === 's1' ? s1 : s2;
    const setProbing = role === 's1' ? setS1Probing : setS2Probing;
    const setResult = role === 's1' ? setS1ProbeResult : setS2ProbeResult;

    setProbing(true);
    setResult(null);
    try {
      const res = await apiFetch('/models/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base_url: fields.base_url, api_key: fields.api_key }),
      });
      const data = await res.json();
      setResult(data);
    } catch (err) {
      setResult({ status: 'error', error: err instanceof Error ? err.message : 'Probe failed' });
    } finally {
      setProbing(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const config: Record<string, unknown> = {
        s1_base_url: s1.base_url || undefined,
        s1_api_key: s1.api_key || undefined,
        s1_model: s1.model || undefined,
        s1_api_format: s1.api_format,
        s1_timeout_ms: s1.timeout_ms,
        s2_base_url: s2.base_url || undefined,
        s2_api_key: s2.api_key || undefined,
        s2_model: s2.model || undefined,
        s2_api_format: s2.api_format,
        s2_timeout_ms: s2.timeout_ms,
        s2_max_tokens: s2.max_tokens,
        s2_degrade_style: s2.degrade_style,
      };
      const res = await apiFetch('/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      if (res.ok) {
        setSaveMsg('Saved');
        setTimeout(() => setSaveMsg(null), 2000);
      } else {
        const data = await res.json().catch(() => null);
        setSaveMsg(data?.error ?? 'Save failed');
      }
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleQuickPaste = (result: { base_url?: string; api_key?: string; model?: string; api_format?: ApiFormat }) => {
    // Apply to S1 first, if S1 already populated then apply to S2
    const target = s1.base_url ? setS2 : setS1;
    target((prev) => ({
      ...prev,
      base_url: result.base_url ?? prev.base_url,
      api_key: result.api_key ?? prev.api_key,
      model: result.model ?? prev.model,
      api_format: result.api_format ?? prev.api_format,
    }));
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        {[1, 2, 3].map((i) => (
          <div key={i} className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 h-40" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <QuickPastePanel onParsed={handleQuickPaste} />

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <ModelSection
          role="s1"
          fields={s1}
          onChange={setS1}
          onProbe={() => probe('s1')}
          probing={s1Probing}
          probeResult={s1ProbeResult}
        />
        <ModelSection
          role="s2"
          fields={s2}
          onChange={setS2}
          onProbe={() => probe('s2')}
          probing={s2Probing}
          probeResult={s2ProbeResult}
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="px-6 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded text-sm font-medium transition-colors"
        >
          {saving ? 'Saving...' : 'Save Configuration'}
        </button>
        {saveMsg && (
          <span className={`text-sm ${saveMsg === 'Saved' ? 'text-green-400' : 'text-red-400'}`}>
            {saveMsg}
          </span>
        )}
      </div>
    </div>
  );
}

// ---------- Assets Tab ----------

const REQUIRED_ZIP_FILES = [
  'IDENTITY.md',
  'SOUL.md',
  'emotion_state.md',
  'IMPULSE.md',
  'internal/card-data.json',
];

interface CardEntry {
  id: string;
  name: string;
  file: string;
  detected_language: string;
  wi_count: number;
  active: boolean;
  imported_at: string;
}

interface CardDetail extends CardEntry {
  files: {
    identity: string | null;
    soul: string | null;
    memory: string | null;
    impulse: string | null;
    emotion_state: string | null;
    card_data: Record<string, unknown> | null;
    greetings: string[];
  };
}

interface AssetEntry {
  id: string;
  name: string;
  file: string;
  active: boolean;
  enabled: boolean;
}

function AssetListSection({
  title,
  endpoint,
  accept,
  emptyText,
}: {
  title: string;
  endpoint: string;
  accept: string;
  emptyText: string;
}) {
  const [items, setItems] = useState<AssetEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadItems = useCallback(async () => {
    try {
      const res = await apiFetch(`/${endpoint}`);
      if (res.ok) {
        const data = await res.json();
        setItems(data[endpoint] ?? data.items ?? []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMsg(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch(`/${endpoint}/upload`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (res.ok) {
        setMsg({ type: 'ok', text: `Imported "${data.name ?? file.name}"` });
        loadItems();
      } else {
        setMsg({ type: 'err', text: data.error ?? 'Upload failed' });
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleToggle = async (item: AssetEntry) => {
    setTogglingId(item.id);
    const action = item.enabled ? 'disable' : 'enable';
    try {
      const res = await apiFetch(`/${endpoint}/${item.id}/${action}`, { method: 'POST' });
      if (res.ok) {
        loadItems();
      } else {
        const data = await res.json().catch(() => null);
        setMsg({ type: 'err', text: data?.error ?? `Failed to ${action}` });
      }
    } catch (err) {
      setMsg({ type: 'err', text: err instanceof Error ? err.message : `Failed to ${action}` });
    } finally {
      setTogglingId(null);
    }
  };

  if (loading) {
    return (
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 animate-pulse h-24" />
    );
  }

  return (
    <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider">
          {title}
        </h3>
        <label className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded text-sm cursor-pointer transition-colors">
          {uploading ? 'Uploading...' : `Upload ${title.slice(0, -1)}`}
          <input
            ref={fileInputRef}
            type="file"
            accept={accept}
            onChange={handleUpload}
            disabled={uploading}
            className="hidden"
          />
        </label>
      </div>

      {msg && (
        <div className={`mb-3 text-sm ${msg.type === 'ok' ? 'text-green-400' : 'text-red-400'}`}>
          {msg.text}
        </div>
      )}

      {items.length === 0 ? (
        <p className="text-zinc-500 text-sm">{emptyText}</p>
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className={`flex items-center justify-between p-3 rounded border transition-colors ${
                item.active
                  ? 'bg-violet-900/20 border-violet-700/50'
                  : 'bg-zinc-800/50 border-zinc-700/50'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-sm font-medium truncate">{item.name}</span>
                {item.active && (
                  <span className="text-xs px-2 py-0.5 bg-violet-600/40 text-violet-300 rounded shrink-0">
                    Active
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleToggle(item)}
                  disabled={togglingId === item.id}
                  className={`px-3 py-1 rounded text-xs transition-colors ${
                    item.enabled
                      ? 'bg-green-700/40 text-green-300 hover:bg-green-700/60'
                      : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'
                  } disabled:opacity-50`}
                >
                  {togglingId === item.id ? '...' : item.enabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AssetsTab() {
  const [cards, setCards] = useState<CardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [zipWarnings, setZipWarnings] = useState<string[] | null>(null);
  const [activating, setActivating] = useState<string | null>(null);
  const [selectedCard, setSelectedCard] = useState<CardDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadCards = useCallback(async () => {
    try {
      const res = await apiFetch('/cards');
      if (res.ok) {
        const data = await res.json();
        setCards(data.cards ?? []);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCards();
  }, [loadCards]);

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadMsg(null);
    setZipWarnings(null);

    // Client-side zip validation
    if (file.name.endsWith('.zip')) {
      try {
        const zip = await JSZip.loadAsync(file);
        const filenames = Object.keys(zip.files);
        const missing = REQUIRED_ZIP_FILES.filter(
          (req) => !filenames.some((f) => f === req || f.endsWith('/' + req))
        );
        if (missing.length > 0) {
          setZipWarnings(missing);
        }
      } catch {
        setUploadMsg({ type: 'err', text: 'Failed to read zip file' });
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }
    }

    // Upload
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('card', file);
      const res = await apiFetch('/cards/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (res.ok) {
        setUploadMsg({ type: 'ok', text: `Imported "${data.card?.name ?? file.name}"` });
        loadCards();
      } else {
        setUploadMsg({ type: 'err', text: data.error ?? 'Upload failed' });
      }
    } catch (err) {
      setUploadMsg({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed' });
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleActivate = async (card: CardEntry) => {
    setActivating(card.id);
    try {
      const res = await apiFetch(`/cards/${card.id}/activate`, { method: 'POST' });
      if (res.ok) {
        loadCards();
        setUploadMsg({ type: 'ok', text: `Activated "${card.name}"` });
      } else {
        const data = await res.json().catch(() => null);
        setUploadMsg({ type: 'err', text: data?.error ?? 'Activation failed' });
      }
    } catch (err) {
      setUploadMsg({ type: 'err', text: err instanceof Error ? err.message : 'Activation failed' });
    } finally {
      setActivating(null);
    }
  };

  const handleCardClick = async (card: CardEntry) => {
    if (selectedCard?.id === card.id) {
      setSelectedCard(null);
      return;
    }
    setLoadingDetail(true);
    try {
      const res = await apiFetch(`/cards/${card.id}`);
      if (res.ok) {
        setSelectedCard(await res.json());
      }
    } catch {
      // ignore
    } finally {
      setLoadingDetail(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        {[1, 2].map((i) => (
          <div key={i} className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 h-24" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Character Cards Section */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider">
            Character Cards
          </h3>
          <label className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded text-sm cursor-pointer transition-colors">
            {uploading ? 'Uploading...' : 'Upload Card'}
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.json,.zip"
              onChange={handleFileSelect}
              disabled={uploading}
              className="hidden"
            />
          </label>
        </div>

        {zipWarnings && (
          <div className="mb-3 p-3 bg-yellow-900/30 border border-yellow-700/50 rounded text-sm text-yellow-300">
            <p className="font-medium mb-1">Missing required files in zip:</p>
            <ul className="list-disc list-inside text-xs space-y-0.5">
              {zipWarnings.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        )}

        {uploadMsg && (
          <div className={`mb-3 text-sm ${uploadMsg.type === 'ok' ? 'text-green-400' : 'text-red-400'}`}>
            {uploadMsg.text}
          </div>
        )}

        {cards.length === 0 ? (
          <p className="text-zinc-500 text-sm">No cards imported yet. Upload a .png, .json, or .zip card file.</p>
        ) : (
          <div className="space-y-2">
            {cards.map((card) => (
              <div key={card.id}>
                <div className={`flex items-center justify-between p-3 rounded border transition-colors ${
                  card.active
                    ? 'bg-violet-900/20 border-violet-700/50'
                    : 'bg-zinc-800/50 border-zinc-700/50 hover:border-zinc-600'
                }`}>
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      onClick={() => handleCardClick(card)}
                      className="text-sm font-medium text-left truncate hover:text-violet-400 transition-colors"
                    >
                      {card.name}
                    </button>
                    {card.active && (
                      <span className="text-xs px-2 py-0.5 bg-violet-600/40 text-violet-300 rounded shrink-0">
                        Active
                      </span>
                    )}
                    <span className="text-xs text-zinc-500 shrink-0">
                      {card.wi_count} WI · {card.detected_language}
                    </span>
                  </div>
                  {!card.active && (
                    <button
                      onClick={() => handleActivate(card)}
                      disabled={activating === card.id}
                      className="px-3 py-1 bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 rounded text-xs transition-colors shrink-0"
                    >
                      {activating === card.id ? 'Activating...' : 'Activate'}
                    </button>
                  )}
                </div>

                {/* Detail panel */}
                {selectedCard?.id === card.id && (
                  <div className="mt-1 p-4 bg-zinc-800/70 rounded border border-zinc-700/50 space-y-3">
                    {loadingDetail ? (
                      <div className="animate-pulse h-20 bg-zinc-700/30 rounded" />
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                          <span className="text-zinc-500">Name</span>
                          <span>{selectedCard.name}</span>
                          <span className="text-zinc-500">Language</span>
                          <span>{selectedCard.detected_language}</span>
                          <span className="text-zinc-500">WI Count</span>
                          <span>{selectedCard.wi_count}</span>
                          <span className="text-zinc-500">Imported</span>
                          <span>{new Date(selectedCard.imported_at).toLocaleString()}</span>
                        </div>

                        {selectedCard.files.identity && (
                          <details className="text-xs">
                            <summary className="text-zinc-400 cursor-pointer hover:text-zinc-300">
                              IDENTITY.md
                            </summary>
                            <pre className="mt-1 p-2 bg-zinc-900 rounded overflow-auto max-h-40 whitespace-pre-wrap text-zinc-300">
                              {selectedCard.files.identity}
                            </pre>
                          </details>
                        )}

                        {selectedCard.files.soul && (
                          <details className="text-xs">
                            <summary className="text-zinc-400 cursor-pointer hover:text-zinc-300">
                              SOUL.md
                            </summary>
                            <pre className="mt-1 p-2 bg-zinc-900 rounded overflow-auto max-h-40 whitespace-pre-wrap text-zinc-300">
                              {selectedCard.files.soul}
                            </pre>
                          </details>
                        )}

                        {selectedCard.files.impulse && (
                          <details className="text-xs">
                            <summary className="text-zinc-400 cursor-pointer hover:text-zinc-300">
                              IMPULSE.md
                            </summary>
                            <pre className="mt-1 p-2 bg-zinc-900 rounded overflow-auto max-h-40 whitespace-pre-wrap text-zinc-300">
                              {selectedCard.files.impulse}
                            </pre>
                          </details>
                        )}

                        {selectedCard.files.emotion_state && (
                          <details className="text-xs">
                            <summary className="text-zinc-400 cursor-pointer hover:text-zinc-300">
                              emotion_state.md
                            </summary>
                            <pre className="mt-1 p-2 bg-zinc-900 rounded overflow-auto max-h-40 whitespace-pre-wrap text-zinc-300">
                              {selectedCard.files.emotion_state}
                            </pre>
                          </details>
                        )}

                        {selectedCard.files.card_data && (
                          <details className="text-xs">
                            <summary className="text-zinc-400 cursor-pointer hover:text-zinc-300">
                              card-data.json
                            </summary>
                            <pre className="mt-1 p-2 bg-zinc-900 rounded overflow-auto max-h-40 whitespace-pre-wrap text-zinc-300">
                              {JSON.stringify(selectedCard.files.card_data, null, 2)}
                            </pre>
                          </details>
                        )}

                        {selectedCard.files.greetings.length > 0 && (
                          <details className="text-xs">
                            <summary className="text-zinc-400 cursor-pointer hover:text-zinc-300">
                              Greetings ({selectedCard.files.greetings.length})
                            </summary>
                            <div className="mt-1 space-y-1">
                              {selectedCard.files.greetings.map((g, i) => (
                                <p key={i} className="p-2 bg-zinc-900 rounded text-zinc-300 whitespace-pre-wrap">
                                  {g}
                                </p>
                              ))}
                            </div>
                          </details>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Worldbooks Section */}
      <AssetListSection
        title="Worldbooks"
        endpoint="worldbooks"
        accept=".json"
        emptyText="No worldbooks imported yet. Upload a .json worldbook file."
      />

      {/* Presets Section */}
      <AssetListSection
        title="Presets"
        endpoint="presets"
        accept=".json"
        emptyText="No presets imported yet. Upload a .json preset file."
      />
    </div>
  );
}

// ---------- Behavior Params Tab ----------

interface SchemaParam {
  key: string;
  group: string;
  type: 'number' | 'enum' | 'boolean' | 'string';
  description: string;
  default: unknown;
  current?: unknown;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

const GROUP_LABELS: Record<string, string> = {
  s1: 'System 1',
  s2: 'System 2',
  impulse: 'Impulse',
  emotion: 'Emotion',
  wi: 'World Info',
  proactive: 'Proactive',
  output: 'Output',
  general: 'General',
};

function ParamRenderer({
  param,
  value,
  onChange,
  onReset,
}: {
  param: SchemaParam;
  value: unknown;
  onChange: (key: string, val: unknown) => void;
  onReset: (key: string) => void;
}) {
  const isDefault = JSON.stringify(value) === JSON.stringify(param.default);

  return (
    <div className="flex items-start gap-4 py-3 border-b border-zinc-800/50 last:border-0">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-sm font-medium text-zinc-200">{param.key}</span>
          {!isDefault && (
            <span className="text-[10px] px-1.5 py-0.5 bg-violet-600/30 text-violet-300 rounded">
              modified
            </span>
          )}
        </div>
        <p className="text-xs text-zinc-500 mb-2">{param.description}</p>

        {param.type === 'number' && (
          <div className="flex items-center gap-3">
            {param.min !== undefined && param.max !== undefined && (
              <input
                type="range"
                min={param.min}
                max={param.max}
                step={param.step ?? 1}
                value={Number(value ?? param.default)}
                onChange={(e) => onChange(param.key, parseFloat(e.target.value))}
                className="flex-1 accent-violet-500"
              />
            )}
            <input
              type="number"
              min={param.min}
              max={param.max}
              step={param.step ?? 1}
              value={Number(value ?? param.default)}
              onChange={(e) => onChange(param.key, parseFloat(e.target.value))}
              className="w-24 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-right focus:outline-none focus:border-violet-500"
            />
            {param.min !== undefined && (
              <span className="text-[10px] text-zinc-600 shrink-0">
                {param.min}–{param.max}
              </span>
            )}
          </div>
        )}

        {param.type === 'enum' && (
          <select
            value={String(value ?? param.default)}
            onChange={(e) => onChange(param.key, e.target.value)}
            className="bg-zinc-800 border border-zinc-700 rounded px-3 py-1.5 text-sm focus:outline-none focus:border-violet-500"
          >
            {param.options?.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        )}

        {param.type === 'boolean' && (
          <button
            type="button"
            onClick={() => onChange(param.key, !(value ?? param.default))}
            className={`relative w-10 h-5 rounded-full transition-colors ${
              (value ?? param.default) ? 'bg-violet-600' : 'bg-zinc-700'
            }`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                (value ?? param.default) ? 'translate-x-5' : ''
              }`}
            />
          </button>
        )}

        {param.type === 'string' && (
          <input
            type="text"
            value={String(value ?? param.default ?? '')}
            onChange={(e) => onChange(param.key, e.target.value)}
            className="w-full max-w-md bg-zinc-800 border border-zinc-700 rounded px-3 py-1.5 text-sm focus:outline-none focus:border-violet-500"
          />
        )}
      </div>

      <div className="flex items-center gap-2 pt-1 shrink-0">
        <span className="text-[10px] text-zinc-600">
          default: {JSON.stringify(param.default)}
        </span>
        {!isDefault && (
          <button
            type="button"
            onClick={() => onReset(param.key)}
            className="text-xs text-zinc-500 hover:text-zinc-300 px-2 py-0.5 border border-zinc-700 rounded transition-colors"
          >
            Reset
          </button>
        )}
      </div>
    </div>
  );
}

function BehaviorParamsTab() {
  const [groups, setGroups] = useState<Record<string, SchemaParam[]>>({});
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const loadSchema = useCallback(async () => {
    try {
      const res = await apiFetch('/schema');
      if (res.ok) {
        const data = await res.json();
        setGroups(data.groups ?? {});
        // Initialize values from current
        const vals: Record<string, unknown> = {};
        for (const params of Object.values(data.groups ?? {})) {
          for (const p of params as SchemaParam[]) {
            vals[p.key] = p.current ?? p.default;
          }
        }
        setValues(vals);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSchema();
  }, [loadSchema]);

  const handleChange = (key: string, val: unknown) => {
    setValues((prev) => ({ ...prev, [key]: val }));
  };

  const handleReset = (key: string) => {
    // Find the default from the schema
    for (const params of Object.values(groups)) {
      const param = params.find((p) => p.key === key);
      if (param) {
        setValues((prev) => ({ ...prev, [key]: param.default }));
        break;
      }
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      const res = await apiFetch('/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (res.ok) {
        setSaveMsg('Saved');
        setTimeout(() => setSaveMsg(null), 2000);
      } else {
        const data = await res.json().catch(() => null);
        setSaveMsg(data?.error ?? 'Save failed');
      }
    } catch (err) {
      setSaveMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const toggleGroup = (group: string) => {
    setCollapsed((prev) => ({ ...prev, [group]: !prev[group] }));
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        {[1, 2, 3].map((i) => (
          <div key={i} className="bg-zinc-900 rounded-lg border border-zinc-800 p-5 h-32" />
        ))}
      </div>
    );
  }

  const groupOrder = ['s1', 's2', 'impulse', 'emotion', 'wi', 'proactive', 'output', 'general'];
  const sortedGroups = groupOrder.filter((g) => groups[g]?.length);

  return (
    <div className="space-y-4">
      {sortedGroups.map((group) => {
        const params = groups[group]!;
        return (
          <div key={group} className="bg-zinc-900 rounded-lg border border-zinc-800">
            <button
              type="button"
              onClick={() => toggleGroup(group)}
              className="w-full flex items-center justify-between p-4 text-left hover:bg-zinc-800/50 transition-colors rounded-lg"
            >
              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-zinc-300 uppercase tracking-wider">
                  {GROUP_LABELS[group] ?? group}
                </span>
                <span className="text-xs text-zinc-600">
                  {params.length} param{params.length !== 1 ? 's' : ''}
                </span>
              </div>
              <span className="text-zinc-500 text-xs">
                {collapsed[group] ? '▶' : '▼'}
              </span>
            </button>

            {!collapsed[group] && (
              <div className="px-5 pb-4">
                {params.map((param) => (
                  <ParamRenderer
                    key={param.key}
                    param={param}
                    value={values[param.key]}
                    onChange={handleChange}
                    onReset={handleReset}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-6 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded text-sm font-medium transition-colors"
        >
          {saving ? 'Saving...' : 'Save All Parameters'}
        </button>
        {saveMsg && (
          <span className={`text-sm ${saveMsg === 'Saved' ? 'text-green-400' : 'text-red-400'}`}>
            {saveMsg}
          </span>
        )}
      </div>
    </div>
  );
}

// ---------- Advanced Tab ----------

type ReplyMode = 'normal' | 'force_reply' | 'force_canned';

interface FaultPreset {
  id: string;
  name: string;
  description?: string;
}

interface CustomEmotionDef {
  range: [number, number];
  baseline: number;
  projection?: Record<string, number>;
}

function AdvancedTab() {
  // Goals state
  const [primaryGoal, setPrimaryGoal] = useState('');
  const [secondaryGoal, setSecondaryGoal] = useState('');
  const [goalsJsonMode, setGoalsJsonMode] = useState(false);
  const [goalsJson, setGoalsJson] = useState('');
  const [goalsJsonError, setGoalsJsonError] = useState<string | null>(null);
  const [goalsSaving, setGoalsSaving] = useState(false);
  const [goalsMsg, setGoalsMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Reply mode state
  const [replyMode, setReplyMode] = useState<ReplyMode>('normal');
  const [cannedText, setCannedText] = useState('');
  const [replyModeSaving, setReplyModeSaving] = useState(false);
  const [replyModeMsg, setReplyModeMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Toggles
  const [companionMode, setCompanionMode] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const [toggleSaving, setToggleSaving] = useState<string | null>(null);

  // Fault injection
  const [faultPresets, setFaultPresets] = useState<FaultPreset[]>([]);
  const [selectedPreset, setSelectedPreset] = useState('');
  const [faultMsg, setFaultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Custom emotions
  const [customEmotions, setCustomEmotions] = useState<Record<string, CustomEmotionDef>>({});
  const [emotionsLoading, setEmotionsLoading] = useState(true);

  // Load initial data
  useEffect(() => {
    const load = async () => {
      try {
        const [goalsRes, replyRes, configRes, presetsRes, emotionsRes] = await Promise.all([
          apiFetch('/goals/config').catch(() => null),
          apiFetch('/testing/reply-mode').catch(() => null),
          apiFetch('/config').catch(() => null),
          apiFetch('/debug/faults/presets').catch(() => null),
          apiFetch('/custom-emotions').catch(() => null),
        ]);

        if (goalsRes?.ok) {
          const data = await goalsRes.json();
          if (data.config) {
            setGoalsJson(JSON.stringify(data.config, null, 2));
          }
        }

        if (replyRes?.ok) {
          const data = await replyRes.json();
          if (data.mode) setReplyMode(data.mode);
          if (data.canned_text) setCannedText(data.canned_text);
        }

        if (configRes?.ok) {
          const data = await configRes.json();
          setCompanionMode(!!data.companion_mode);
          setDebugMode(!!data.debug_mode);
        }

        if (presetsRes?.ok) {
          const data = await presetsRes.json();
          setFaultPresets(data.presets ?? []);
        }

        if (emotionsRes?.ok) {
          const data = await emotionsRes.json();
          setCustomEmotions(data.custom_emotions ?? {});
        }
      } catch {
        // ignore
      } finally {
        setEmotionsLoading(false);
      }
    };
    load();
  }, []);

  const handleGoalsSave = async () => {
    setGoalsSaving(true);
    setGoalsMsg(null);
    try {
      if (goalsJsonMode) {
        // Validate JSON first
        let parsed: unknown;
        try {
          parsed = JSON.parse(goalsJson);
        } catch {
          setGoalsMsg({ type: 'err', text: 'Invalid JSON' });
          setGoalsSaving(false);
          return;
        }
        const res = await apiFetch('/goals/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ config: parsed }),
        });
        if (res.ok) {
          setGoalsMsg({ type: 'ok', text: 'Goals config saved' });
        } else {
          const data = await res.json().catch(() => null);
          setGoalsMsg({ type: 'err', text: data?.message ?? 'Save failed' });
        }
      } else {
        if (!primaryGoal.trim()) {
          setGoalsMsg({ type: 'err', text: 'Primary goal ID is required' });
          setGoalsSaving(false);
          return;
        }
        const res = await apiFetch('/goals/mission', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            primary_goal_id: primaryGoal.trim(),
            secondary_goal_id: secondaryGoal.trim() || undefined,
          }),
        });
        if (res.ok) {
          setGoalsMsg({ type: 'ok', text: 'Mission goals set' });
        } else {
          const data = await res.json().catch(() => null);
          setGoalsMsg({ type: 'err', text: data?.message ?? 'Save failed' });
        }
      }
      setTimeout(() => setGoalsMsg(null), 3000);
    } catch (err) {
      setGoalsMsg({ type: 'err', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setGoalsSaving(false);
    }
  };

  const handleReplyModeChange = async (mode: ReplyMode) => {
    setReplyModeSaving(true);
    setReplyModeMsg(null);
    try {
      const res = await apiFetch('/testing/reply-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          ...(mode === 'force_canned' ? { canned_text: cannedText || undefined } : {}),
        }),
      });
      if (res.ok) {
        setReplyMode(mode);
        setReplyModeMsg({ type: 'ok', text: 'Reply mode updated' });
      } else {
        const data = await res.json().catch(() => null);
        setReplyModeMsg({ type: 'err', text: data?.message ?? 'Update failed' });
      }
      setTimeout(() => setReplyModeMsg(null), 3000);
    } catch (err) {
      setReplyModeMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed' });
    } finally {
      setReplyModeSaving(false);
    }
  };

  const handleToggle = async (key: string, value: boolean) => {
    setToggleSaving(key);
    try {
      const res = await apiFetch('/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      if (res.ok) {
        if (key === 'companion_mode') setCompanionMode(value);
        if (key === 'debug_mode') setDebugMode(value);
      }
    } catch {
      // revert on error
      if (key === 'companion_mode') setCompanionMode(!value);
      if (key === 'debug_mode') setDebugMode(!value);
    } finally {
      setToggleSaving(null);
    }
  };

  const handleApplyFaultPreset = async () => {
    if (!selectedPreset) return;
    setFaultMsg(null);
    try {
      const res = await apiFetch(`/debug/faults/presets/${selectedPreset}`, {
        method: 'POST',
      });
      if (res.ok) {
        setFaultMsg({ type: 'ok', text: 'Fault preset applied' });
      } else {
        const data = await res.json().catch(() => null);
        setFaultMsg({ type: 'err', text: data?.message ?? 'Apply failed' });
      }
      setTimeout(() => setFaultMsg(null), 3000);
    } catch (err) {
      setFaultMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed' });
    }
  };

  const goalsJsonValid = (() => {
    if (!goalsJsonMode) return true;
    try { JSON.parse(goalsJson); return true; } catch { return false; }
  })();

  useEffect(() => {
    if (goalsJsonMode) {
      try { JSON.parse(goalsJson); setGoalsJsonError(null); } catch (e) {
        setGoalsJsonError(e instanceof Error ? e.message : 'Invalid JSON');
      }
    } else {
      setGoalsJsonError(null);
    }
  }, [goalsJson, goalsJsonMode]);

  const Toggle = ({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) => (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className={`relative w-10 h-5 rounded-full transition-colors ${
        checked ? 'bg-violet-600' : 'bg-zinc-700'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
        checked ? 'translate-x-5' : ''
      }`} />
    </button>
  );

  return (
    <div className="space-y-6">
      {/* Goals Section */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider">Goals</h3>
          <button
            type="button"
            onClick={() => setGoalsJsonMode(!goalsJsonMode)}
            className="text-xs text-zinc-500 hover:text-zinc-300 px-2 py-1 border border-zinc-700 rounded transition-colors"
          >
            {goalsJsonMode ? 'Form Mode' : 'JSON Mode'}
          </button>
        </div>

        {goalsJsonMode ? (
          <div className="space-y-3">
            <textarea
              value={goalsJson}
              onChange={(e) => setGoalsJson(e.target.value)}
              rows={12}
              className={`w-full bg-zinc-800 border rounded px-3 py-2 text-sm font-mono focus:outline-none ${
                goalsJsonError ? 'border-red-500' : 'border-zinc-700 focus:border-violet-500'
              }`}
              placeholder='{"goals": { ... }}'
            />
            {goalsJsonError && (
              <p className="text-xs text-red-400">{goalsJsonError}</p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs text-zinc-400">Primary Goal ID</span>
              <input
                type="text"
                value={primaryGoal}
                onChange={(e) => setPrimaryGoal(e.target.value)}
                placeholder="e.g., emotional_support"
                className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
              />
            </label>
            <label className="block">
              <span className="text-xs text-zinc-400">Secondary Goal ID</span>
              <input
                type="text"
                value={secondaryGoal}
                onChange={(e) => setSecondaryGoal(e.target.value)}
                placeholder="e.g., daily_checkin (optional)"
                className="mt-1 w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
              />
            </label>
          </div>
        )}

        <div className="flex items-center gap-3 mt-4">
          <button
            type="button"
            onClick={handleGoalsSave}
            disabled={goalsSaving || (goalsJsonMode && !goalsJsonValid)}
            className="px-4 py-2 bg-violet-600 hover:bg-violet-500 disabled:opacity-50 rounded text-sm transition-colors"
          >
            {goalsSaving ? 'Saving...' : 'Save Goals'}
          </button>
          {goalsMsg && (
            <span className={`text-sm ${goalsMsg.type === 'ok' ? 'text-green-400' : 'text-red-400'}`}>
              {goalsMsg.text}
            </span>
          )}
        </div>
      </div>

      {/* Force Reply Mode */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-4">Force Reply Mode</h3>
        <div className="space-y-2">
          {([
            ['normal', 'Off (Normal)'],
            ['force_reply', 'Force Reply'],
            ['force_canned', 'Force Canned Response'],
          ] as [ReplyMode, string][]).map(([mode, label]) => (
            <label key={mode} className="flex items-center gap-3 cursor-pointer">
              <input
                type="radio"
                name="reply-mode"
                checked={replyMode === mode}
                onChange={() => handleReplyModeChange(mode)}
                disabled={replyModeSaving}
                className="accent-violet-500"
              />
              <span className="text-sm text-zinc-300">{label}</span>
            </label>
          ))}
        </div>

        {replyMode === 'force_canned' && (
          <div className="mt-3">
            <input
              type="text"
              value={cannedText}
              onChange={(e) => setCannedText(e.target.value)}
              placeholder="Canned response text"
              className="w-full bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
            />
            <button
              type="button"
              onClick={() => handleReplyModeChange('force_canned')}
              disabled={replyModeSaving}
              className="mt-2 px-3 py-1 bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 rounded text-xs transition-colors"
            >
              Update Text
            </button>
          </div>
        )}

        {replyModeMsg && (
          <p className={`mt-2 text-sm ${replyModeMsg.type === 'ok' ? 'text-green-400' : 'text-red-400'}`}>
            {replyModeMsg.text}
          </p>
        )}
      </div>

      {/* Toggles */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-4">Toggles</h3>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-zinc-200">Companion Mode</p>
              <p className="text-xs text-zinc-500">Enable companion-style interactions</p>
            </div>
            <Toggle
              checked={companionMode}
              onChange={(v) => handleToggle('companion_mode', v)}
              disabled={toggleSaving === 'companion_mode'}
            />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm text-zinc-200">Debug Mode</p>
              <p className="text-xs text-zinc-500">Enable verbose debug logging and trace storage</p>
            </div>
            <Toggle
              checked={debugMode}
              onChange={(v) => handleToggle('debug_mode', v)}
              disabled={toggleSaving === 'debug_mode'}
            />
          </div>
        </div>
      </div>

      {/* Fault Injection */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-4">Fault Injection</h3>
        <div className="flex items-center gap-3">
          <select
            value={selectedPreset}
            onChange={(e) => setSelectedPreset(e.target.value)}
            className="flex-1 bg-zinc-800 border border-zinc-700 rounded px-3 py-2 text-sm focus:outline-none focus:border-violet-500"
          >
            <option value="">Select a preset...</option>
            {faultPresets.map((p) => (
              <option key={p.id} value={p.id}>{p.name || p.id}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleApplyFaultPreset}
            disabled={!selectedPreset}
            className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 disabled:opacity-50 rounded text-sm transition-colors"
          >
            Apply
          </button>
        </div>
        {faultMsg && (
          <p className={`mt-2 text-sm ${faultMsg.type === 'ok' ? 'text-green-400' : 'text-red-400'}`}>
            {faultMsg.text}
          </p>
        )}
      </div>

      {/* Custom Emotions */}
      <div className="bg-zinc-900 rounded-lg border border-zinc-800 p-5">
        <h3 className="text-sm font-semibold text-zinc-300 uppercase tracking-wider mb-4">Custom Emotions</h3>
        {emotionsLoading ? (
          <div className="animate-pulse h-20 bg-zinc-800 rounded" />
        ) : Object.keys(customEmotions).length === 0 ? (
          <p className="text-zinc-500 text-sm">No custom emotions defined. Custom emotions are set in the character card.</p>
        ) : (
          <div className="space-y-3">
            {Object.entries(customEmotions).map(([name, def]) => (
              <div key={name} className="flex items-center justify-between p-3 bg-zinc-800/50 rounded border border-zinc-700/50">
                <div>
                  <p className="text-sm font-medium text-zinc-200">{name}</p>
                  <p className="text-xs text-zinc-500">
                    Range: [{def.range[0]}, {def.range[1]}] · Baseline: {def.baseline}
                  </p>
                  {def.projection && Object.keys(def.projection).length > 0 && (
                    <p className="text-xs text-zinc-600 mt-0.5">
                      Projection: {Object.entries(def.projection).map(([k, v]) => `${k}=${v}`).join(', ')}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Main Setup Component ----------

export function Setup() {
  const [activeTab, setActiveTab] = useState<Tab>('Models');

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-4">Configuration</h1>

      {/* Tab bar */}
      <div className="flex border-b border-zinc-800 mb-6">
        {TABS.map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm transition-colors border-b-2 -mb-px ${
              activeTab === tab
                ? 'border-violet-500 text-white font-medium'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Tab content */}
      {activeTab === 'Models' && <ModelsTab />}
      {activeTab === 'Assets' && <AssetsTab />}
      {activeTab === 'Behavior Params' && <BehaviorParamsTab />}
      {activeTab === 'Advanced' && <AdvancedTab />}
    </div>
  );
}
