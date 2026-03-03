'use client';

import { useState, useEffect, useCallback } from 'react';
import { QuickSetup } from '@/components/models/QuickSetup';
import { getModels, setActiveModel, deleteModel } from '@/lib/api';
import type { ModelRegistry } from '@/lib/types';
import { Trash2, Zap } from 'lucide-react';

export default function ModelsPage() {
  const [registry, setRegistry] = useState<ModelRegistry>({ models: [], active: {} });

  const load = useCallback(async () => {
    try {
      setRegistry(await getModels());
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleSetActive = async (role: 's1' | 's2', id: string) => {
    await setActiveModel(role, id);
    await load();
  };

  const handleDelete = async (id: string) => {
    await deleteModel(id);
    await load();
  };

  const activeS1 = registry.models.find(m => m.id === registry.active.s1);
  const activeS2 = registry.models.find(m => m.id === registry.active.s2);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto p-8">
        <h1 className="text-xl font-semibold mb-6">Model Management</h1>

        {/* Quick Setup */}
        <QuickSetup onDone={load} />

        {/* Current Active */}
        <div className="mt-8">
          <h2 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
            Current Active
          </h2>
          <div className="space-y-2">
            {activeS1 ? (
              <ActiveModelRow
                role="S1"
                model={activeS1}
                onRemove={() => handleDelete(activeS1.id).then(load)}
              />
            ) : (
              <div className="text-sm text-[var(--text-dim)] py-2">
                S1: Using env default
              </div>
            )}
            {activeS2 ? (
              <ActiveModelRow
                role="S2"
                model={activeS2}
                onRemove={() => handleDelete(activeS2.id).then(load)}
              />
            ) : (
              <div className="text-sm text-[var(--text-dim)] py-2">
                S2: Using env default
              </div>
            )}
          </div>
        </div>

        {/* All models list */}
        {registry.models.length > 0 && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-3">
              All Models
            </h2>
            <div className="space-y-2">
              {registry.models.map((model) => {
                const isActiveS1 = model.id === registry.active.s1;
                const isActiveS2 = model.id === registry.active.s2;
                return (
                  <div
                    key={model.id}
                    className={`p-3 rounded-lg border transition-colors ${
                      isActiveS1 || isActiveS2
                        ? 'border-[var(--accent)]/30 bg-[var(--accent)]/5'
                        : 'border-[var(--border)] bg-[var(--bg-surface)]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        {(isActiveS1 || isActiveS2) && <Zap size={14} className="text-[var(--accent)]" />}
                        <span className="text-sm font-medium">{model.label}</span>
                        <span className="text-xs px-1.5 py-0.5 rounded bg-[var(--bg)] text-[var(--text-muted)]">
                          {model.role.toUpperCase()}
                        </span>
                        <span className="text-xs px-1.5 py-0.5 rounded bg-[var(--bg)] text-[var(--text-dim)]">
                          {model.api_format ?? 'anthropic'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {!isActiveS1 && model.role === 's1' && (
                          <button
                            onClick={() => handleSetActive('s1', model.id)}
                            className="text-xs px-2 py-1 rounded text-[var(--accent)] hover:bg-[var(--accent)]/10"
                          >
                            Activate
                          </button>
                        )}
                        {!isActiveS2 && model.role === 's2' && (
                          <button
                            onClick={() => handleSetActive('s2', model.id)}
                            className="text-xs px-2 py-1 rounded text-[var(--accent)] hover:bg-[var(--accent)]/10"
                          >
                            Activate
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(model.id)}
                          className="p-1 rounded text-[var(--text-dim)] hover:text-[var(--danger)] hover:bg-red-900/20"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                    <div className="text-xs text-[var(--text-muted)] mt-1 font-mono">{model.model_id}</div>
                    <div className="text-xs text-[var(--text-dim)] truncate">{model.base_url}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ActiveModelRow({ role, model, onRemove }: {
  role: string;
  model: { label: string; model_id: string; base_url: string; api_format?: string };
  onRemove: () => void;
}) {
  return (
    <div className="flex items-center justify-between p-3 rounded-lg border border-[var(--accent)]/20 bg-[var(--accent)]/5">
      <div>
        <div className="text-sm">
          <span className="font-semibold text-[var(--accent)]">{role}:</span>{' '}
          <span className="font-mono">{model.model_id}</span>
          <span className="text-[var(--text-dim)] ml-2">@ {new URL(model.base_url).hostname}</span>
        </div>
        <div className="text-xs text-[var(--text-dim)] mt-0.5">
          {model.api_format ?? 'anthropic'} format
        </div>
      </div>
      <button
        onClick={onRemove}
        className="text-xs px-2 py-1 rounded text-[var(--text-dim)] hover:text-[var(--danger)] hover:bg-red-900/20"
      >
        Remove
      </button>
    </div>
  );
}
