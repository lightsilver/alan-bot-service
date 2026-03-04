'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { getCustomEmotions, updateCustomEmotions } from '@/lib/api';
import type {
  CustomEmotionConfigItem,
  CustomEmotionConfigResponse,
  EmotionState,
} from '@/lib/types';

const EMOTION_DIMS: Array<keyof EmotionState> = [
  'joy',
  'sadness',
  'anger',
  'anxiety',
  'longing',
  'trust',
];

interface EmotionFormRow {
  id: string;
  name: string;
  rangeMin: string;
  rangeMax: string;
  baseline: string;
  deltaGain: string;
  projection: Record<keyof EmotionState, string>;
}

interface ParsedPayload {
  custom_emotions: Record<string, CustomEmotionConfigItem>;
  profile_gains: Record<string, number>;
}

export default function CustomEmotionsPage() {
  const [data, setData] = useState<CustomEmotionConfigResponse | null>(null);
  const [rows, setRows] = useState<EmotionFormRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [initialPayload, setInitialPayload] = useState<string>('');

  const load = useCallback(async () => {
    try {
      const result = await getCustomEmotions();
      const loadedRows = mapResponseToRows(result);
      const parsed = parseRows(loadedRows);
      setData(result);
      setRows(loadedRows);
      setInitialPayload(JSON.stringify(parsed));
      setValidationErrors([]);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed to load custom emotions');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const parseResult = useMemo(() => parseRows(rows), [rows]);

  const hasChanges = useMemo(() => {
    if (parseResult.errors.length > 0) return true;
    return JSON.stringify(parseResult.payload) !== initialPayload;
  }, [parseResult.errors.length, parseResult.payload, initialPayload]);

  const currentState = useMemo(
    () => Object.entries(data?.current_state ?? {}).sort((a, b) => b[1] - a[1]),
    [data],
  );

  const orphanProfileEntries = useMemo(() => {
    if (!data) return [];
    return Object.keys(data.profile.emotions).filter((name) => !rows.some((row) => row.name === name));
  }, [data, rows]);

  function updateRow(id: string, patch: Partial<EmotionFormRow>) {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function updateProjection(id: string, dim: keyof EmotionState, value: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.id === id
          ? { ...row, projection: { ...row.projection, [dim]: value } }
          : row,
      ),
    );
  }

  function addRow() {
    const index = rows.length + 1;
    setRows((prev) => [...prev, makeEmptyRow(`custom_${index}`)]);
  }

  function removeRow(id: string) {
    setRows((prev) => prev.filter((row) => row.id !== id));
  }

  async function onSave() {
    const { payload, errors } = parseRows(rows);
    setValidationErrors(errors);
    if (errors.length > 0) {
      setError('Please fix validation errors before saving.');
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await updateCustomEmotions(payload as ParsedPayload);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'save failed');
    } finally {
      setSaving(false);
    }
  }

  function onReset() {
    if (!data) return;
    const loadedRows = mapResponseToRows(data);
    setRows(loadedRows);
    const parsed = parseRows(loadedRows);
    setValidationErrors(parsed.errors);
    setError(null);
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-6xl mx-auto p-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Custom Emotions</h1>
            <p className="text-sm text-[var(--text-muted)] mt-1">
              Structured editor for custom emotion config and profile gains.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {hasChanges && (
              <span className="text-xs text-amber-300 bg-amber-800/30 border border-amber-700/40 rounded px-2 py-1">
                Unsaved changes
              </span>
            )}
            <button
              type="button"
              onClick={onReset}
              className="px-3 py-1.5 rounded-md bg-[var(--bg-elevated)] text-sm"
            >
              Reset
            </button>
            <button
              type="button"
              onClick={onSave}
              disabled={saving}
              className="px-3 py-1.5 rounded-md bg-[var(--accent)] text-white text-sm disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded border border-red-600/40 bg-red-900/20 text-red-200 text-sm">
            {error}
          </div>
        )}

        {validationErrors.length > 0 && (
          <div className="p-3 rounded border border-amber-600/40 bg-amber-900/20 text-amber-100 text-sm space-y-1">
            <div className="font-semibold">Validation Errors</div>
            {validationErrors.map((item) => (
              <div key={item}>- {item}</div>
            ))}
          </div>
        )}

        <section className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Emotion Definitions
            </h2>
            <button
              type="button"
              onClick={addRow}
              className="text-xs px-3 py-1 rounded bg-[var(--bg-elevated)] text-[var(--accent)] hover:bg-[var(--accent)]/10 transition-colors"
            >
              Add Emotion
            </button>
          </div>

          {rows.length === 0 && (
            <div className="text-sm text-[var(--text-muted)]">No custom emotions configured.</div>
          )}

          <div className="space-y-4">
            {rows.map((row, idx) => (
              <div
                key={row.id}
                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider">Emotion #{idx + 1}</div>
                  <button
                    type="button"
                    onClick={() => removeRow(row.id)}
                    className="text-xs px-2.5 py-1 rounded bg-red-900/20 text-red-300 border border-red-700/40"
                  >
                    Remove
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <LabeledInput
                    label="Name"
                    value={row.name}
                    onChange={(value) => updateRow(row.id, { name: value })}
                    placeholder="hello_kitty"
                  />
                  <LabeledInput
                    label="Range Min"
                    value={row.rangeMin}
                    onChange={(value) => updateRow(row.id, { rangeMin: value })}
                    placeholder="0"
                  />
                  <LabeledInput
                    label="Range Max"
                    value={row.rangeMax}
                    onChange={(value) => updateRow(row.id, { rangeMax: value })}
                    placeholder="1"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <LabeledInput
                    label="Baseline"
                    value={row.baseline}
                    onChange={(value) => updateRow(row.id, { baseline: value })}
                    placeholder="0.5"
                  />
                  <LabeledInput
                    label="Delta Gain"
                    value={row.deltaGain}
                    onChange={(value) => updateRow(row.id, { deltaGain: value })}
                    placeholder="1.0"
                  />
                </div>

                <div className="space-y-2">
                  <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">
                    Projection Weights (-1 to 1)
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {EMOTION_DIMS.map((dim) => (
                      <LabeledInput
                        key={dim}
                        label={dim}
                        value={row.projection[dim]}
                        onChange={(value) => updateProjection(row.id, dim, value)}
                        placeholder="0"
                      />
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4">
            <h2 className="text-sm font-semibold mb-3">Current Custom State</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {currentState.length === 0 && (
                <div className="text-sm text-[var(--text-muted)]">No custom state yet.</div>
              )}
              {currentState.map(([name, value]) => (
                <div
                  key={name}
                  className="rounded border border-[var(--border)] p-2 bg-[var(--bg)]"
                >
                  <div className="text-xs text-[var(--text-muted)] font-mono">{name}</div>
                  <div className="text-sm font-mono">{value.toFixed(3)}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[var(--bg-surface)] border border-[var(--border)] rounded-lg p-4 space-y-3">
            <h2 className="text-sm font-semibold">Profile Overview</h2>
            <div className="text-xs text-[var(--text-muted)]">
              Version: {data?.profile.version ?? '-'}
            </div>
            <div className="text-xs text-[var(--text-muted)] break-all">
              Updated: {data?.profile.updated_at ?? '-'}
            </div>
            {orphanProfileEntries.length > 0 && (
              <div className="text-xs text-amber-200 bg-amber-900/20 border border-amber-700/40 rounded p-2">
                Profile has historical entries not in current config: {orphanProfileEntries.join(', ')}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function makeEmptyRow(name = ''): EmotionFormRow {
  return {
    id: crypto.randomUUID(),
    name,
    rangeMin: '0',
    rangeMax: '1',
    baseline: '0.5',
    deltaGain: '1.0',
    projection: {
      joy: '0',
      sadness: '0',
      anger: '0',
      anxiety: '0',
      longing: '0',
      trust: '0',
    },
  };
}

function mapResponseToRows(data: CustomEmotionConfigResponse): EmotionFormRow[] {
  const names = Object.keys(data.custom_emotions).sort((a, b) => a.localeCompare(b));
  return names.map((name) => {
    const cfg = data.custom_emotions[name];
    const profileEntry = data.profile.emotions[name];
    const projection = {} as Record<keyof EmotionState, string>;
    for (const dim of EMOTION_DIMS) {
      projection[dim] = String(cfg.projection?.[dim] ?? 0);
    }

    return {
      id: crypto.randomUUID(),
      name,
      rangeMin: String(cfg.range[0]),
      rangeMax: String(cfg.range[1]),
      baseline: String(cfg.baseline),
      deltaGain: String(profileEntry?.delta_gain ?? 1),
      projection,
    };
  });
}

function parseRows(rows: EmotionFormRow[]): { payload: ParsedPayload; errors: string[] } {
  const errors: string[] = [];
  const payload: ParsedPayload = {
    custom_emotions: {},
    profile_gains: {},
  };

  const usedNames = new Set<string>();

  rows.forEach((row, idx) => {
    const rowNo = idx + 1;
    const name = row.name.trim();
    if (name.length === 0) {
      errors.push(`Emotion #${rowNo}: name is required.`);
      return;
    }
    if (name.length > 64) {
      errors.push(`Emotion #${rowNo}: name must be <= 64 chars.`);
      return;
    }
    if (usedNames.has(name)) {
      errors.push(`Emotion #${rowNo}: duplicated name '${name}'.`);
      return;
    }
    usedNames.add(name);

    const min = Number(row.rangeMin);
    const max = Number(row.rangeMax);
    const baseline = Number(row.baseline);
    const deltaGain = Number(row.deltaGain);

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      errors.push(`Emotion '${name}': range min/max must be numbers.`);
      return;
    }
    if (min >= max) {
      errors.push(`Emotion '${name}': range min must be less than max.`);
      return;
    }
    if (!Number.isFinite(baseline)) {
      errors.push(`Emotion '${name}': baseline must be a number.`);
      return;
    }
    if (baseline < min || baseline > max) {
      errors.push(`Emotion '${name}': baseline must be between min and max.`);
      return;
    }
    if (!Number.isFinite(deltaGain) || deltaGain < 0.5 || deltaGain > 1.8) {
      errors.push(`Emotion '${name}': delta gain must be within [0.5, 1.8].`);
      return;
    }

    const projection: Partial<EmotionState> = {};
    for (const dim of EMOTION_DIMS) {
      const raw = row.projection[dim].trim();
      if (raw.length === 0) continue;
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        errors.push(`Emotion '${name}': projection '${dim}' must be a number.`);
        return;
      }
      if (value < -1 || value > 1) {
        errors.push(`Emotion '${name}': projection '${dim}' must be within [-1, 1].`);
        return;
      }
      if (Math.abs(value) > 0.000001) {
        projection[dim] = value;
      }
    }

    payload.custom_emotions[name] = {
      range: [min, max],
      baseline,
      projection: Object.keys(projection).length > 0 ? projection : undefined,
    };
    payload.profile_gains[name] = deltaGain;
  });

  return { payload, errors };
}

function LabeledInput(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="space-y-1 block">
      <div className="text-xs uppercase tracking-wider text-[var(--text-muted)]">{props.label}</div>
      <input
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        placeholder={props.placeholder}
        className="w-full rounded-md bg-[var(--bg-surface)] border border-[var(--border)] px-2.5 py-1.5 text-sm font-mono"
      />
    </label>
  );
}
