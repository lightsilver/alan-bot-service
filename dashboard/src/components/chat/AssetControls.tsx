'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  activatePreset,
  activateWorldbook,
  disablePreset,
  disableWorldbook,
  enablePreset,
  enableWorldbook,
  getPresets,
  getWorldbooks,
} from '@/lib/api';
import type { PresetManifestEntry, WorldbookManifestEntry } from '@/lib/types';

interface Props {
  onChanged?: () => void;
}

export function AssetControls({ onChanged }: Props) {
  const [worldbooks, setWorldbooks] = useState<WorldbookManifestEntry[]>([]);
  const [presets, setPresets] = useState<PresetManifestEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'worldbook' | 'preset' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [worldbookData, presetData] = await Promise.all([
        getWorldbooks(),
        getPresets(),
      ]);
      setWorldbooks(worldbookData.worldbooks);
      setPresets(presetData.presets);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load assets');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeWorldbook = useMemo(
    () => worldbooks.find((entry) => entry.active) ?? null,
    [worldbooks],
  );
  const activePreset = useMemo(
    () => presets.find((entry) => entry.active) ?? null,
    [presets],
  );

  const handleActivateWorldbook = useCallback(async (id: string) => {
    setBusy('worldbook');
    try {
      await activateWorldbook(id);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate worldbook');
    } finally {
      setBusy(null);
    }
  }, [load, onChanged]);

  const handleToggleWorldbook = useCallback(async () => {
    if (!activeWorldbook) return;
    setBusy('worldbook');
    try {
      if (activeWorldbook.enabled) {
        await disableWorldbook(activeWorldbook.id);
      } else {
        await enableWorldbook(activeWorldbook.id);
      }
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle worldbook');
    } finally {
      setBusy(null);
    }
  }, [activeWorldbook, load, onChanged]);

  const handleActivatePreset = useCallback(async (id: string) => {
    setBusy('preset');
    try {
      await activatePreset(id);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to activate preset');
    } finally {
      setBusy(null);
    }
  }, [load, onChanged]);

  const handleTogglePreset = useCallback(async () => {
    if (!activePreset) return;
    setBusy('preset');
    try {
      if (activePreset.enabled) {
        await disablePreset(activePreset.id);
      } else {
        await enablePreset(activePreset.id);
      }
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to toggle preset');
    } finally {
      setBusy(null);
    }
  }, [activePreset, load, onChanged]);

  if (loading) {
    return (
      <div className="px-4 py-2 text-xs text-[var(--text-muted)]">
        Loading worldbook/preset controls...
      </div>
    );
  }

  return (
    <div className="px-4 py-3 border-t border-[var(--border)] bg-[var(--bg-surface)]">
      <div className="text-xs text-[var(--text-muted)]">
        Combo:
        {' '}
        <span className="text-[var(--text)]">
          WB {activeWorldbook?.name ?? '(none)'} [{activeWorldbook?.enabled ? 'on' : 'off'}]
        </span>
        {' · '}
        <span className="text-[var(--text)]">
          Preset {activePreset?.source_name ?? '(none)'} [{activePreset?.enabled ? 'on' : 'off'}]
        </span>
      </div>

      <div className="mt-2 flex flex-wrap gap-3 items-center">
        <label className="flex items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">Worldbook</span>
          <select
            className="bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-xs min-w-[180px]"
            value={activeWorldbook?.id ?? ''}
            onChange={(e) => {
              const next = e.target.value;
              if (next) void handleActivateWorldbook(next);
            }}
            disabled={busy !== null || worldbooks.length === 0}
          >
            <option value="" disabled>
              {worldbooks.length === 0 ? 'No worldbooks' : 'Select worldbook'}
            </option>
            {worldbooks.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          onClick={() => void handleToggleWorldbook()}
          disabled={busy !== null || !activeWorldbook}
        >
          {activeWorldbook?.enabled ? 'Disable WB' : 'Enable WB'}
        </button>

        <label className="flex items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">Preset</span>
          <select
            className="bg-[var(--bg)] border border-[var(--border)] rounded px-2 py-1 text-xs min-w-[180px]"
            value={activePreset?.id ?? ''}
            onChange={(e) => {
              const next = e.target.value;
              if (next) void handleActivatePreset(next);
            }}
            disabled={busy !== null || presets.length === 0}
          >
            <option value="" disabled>
              {presets.length === 0 ? 'No presets' : 'Select preset'}
            </option>
            {presets.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.source_name}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          onClick={() => void handleTogglePreset()}
          disabled={busy !== null || !activePreset}
        >
          {activePreset?.enabled ? 'Disable Preset' : 'Enable Preset'}
        </button>

        <button
          type="button"
          className="text-xs px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--bg-elevated)] disabled:opacity-50"
          onClick={() => void load()}
          disabled={busy !== null}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div className="mt-2 text-xs text-red-500">
          {error}
        </div>
      )}
    </div>
  );
}
