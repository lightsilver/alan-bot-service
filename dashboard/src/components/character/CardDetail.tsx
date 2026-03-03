'use client';

import { useState, useEffect } from 'react';
import { getCardDetail } from '@/lib/api';
import type { CardDetail as CardDetailType } from '@/lib/types';
import { X } from 'lucide-react';

const TABS = ['Overview', 'IDENTITY', 'SOUL', 'MEMORY', 'IMPULSE', 'Emotion', 'Greetings'] as const;

interface Props {
  cardId: string;
  onClose: () => void;
}

function EmotionBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-16 text-[var(--text-muted)]">{label}</span>
      <div className="flex-1 bg-[var(--bg)] rounded-full h-2 overflow-hidden">
        <div
          className="h-full bg-[var(--accent)] rounded-full transition-all"
          style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
        />
      </div>
      <span className="w-10 text-right font-mono">{value.toFixed(2)}</span>
    </div>
  );
}

function parseEmotionState(raw: string): Record<string, { current: number; baseline: number }> | null {
  try {
    // emotion_state.md is YAML-like: "joy: 0.5" per line, with sections
    const result: Record<string, { current: number; baseline: number }> = {};
    const dimensions = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'];
    let section = 'current';

    for (const line of raw.split('\n')) {
      const trimmed = line.trim().toLowerCase();
      if (trimmed.includes('baseline')) { section = 'baseline'; continue; }
      if (trimmed.includes('current')) { section = 'current'; continue; }

      for (const dim of dimensions) {
        const match = trimmed.match(new RegExp(`${dim}\\s*[:=]\\s*([\\d.]+)`));
        if (match) {
          if (!result[dim]) result[dim] = { current: 0.5, baseline: 0.5 };
          result[dim][section as 'current' | 'baseline'] = parseFloat(match[1]);
        }
      }
    }
    return Object.keys(result).length > 0 ? result : null;
  } catch {
    return null;
  }
}

export function CardDetail({ cardId, onClose }: Props) {
  const [card, setCard] = useState<CardDetailType | null>(null);
  const [tab, setTab] = useState<typeof TABS[number]>('Overview');

  useEffect(() => {
    getCardDetail(cardId).then(setCard).catch(() => {});
  }, [cardId]);

  if (!card) {
    return (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
        <div className="bg-[var(--bg-surface)] rounded-xl p-8 text-sm">Loading...</div>
      </div>
    );
  }

  // Use new files field if available, fall back to legacy flat fields
  const f = card.files ?? {
    identity: card.identity,
    soul: card.soul,
    memory: card.memory,
    impulse: null,
    emotion_state: null,
    card_data: card.card_data,
    greetings: [],
  };

  const renderContent = () => {
    switch (tab) {
      case 'Overview':
        return (
          <div className="space-y-3 text-sm">
            <div><span className="text-[var(--text-muted)]">Name:</span> {card.name}</div>
            <div><span className="text-[var(--text-muted)]">Language:</span> {card.detected_language}</div>
            <div><span className="text-[var(--text-muted)]">WI Entries:</span> {card.wi_count}</div>
            <div><span className="text-[var(--text-muted)]">Imported:</span> {new Date(card.imported_at).toLocaleString()}</div>
            {f.card_data?.system_prompt && (
              <div>
                <div className="text-[var(--text-muted)] mb-1">System Prompt:</div>
                <pre className="text-xs bg-[var(--bg)] rounded p-2 overflow-auto max-h-40 whitespace-pre-wrap">
                  {f.card_data.system_prompt}
                </pre>
              </div>
            )}
            {f.card_data?.post_history_instructions && (
              <div>
                <div className="text-[var(--text-muted)] mb-1">Post-History Instructions:</div>
                <pre className="text-xs bg-[var(--bg)] rounded p-2 overflow-auto max-h-40 whitespace-pre-wrap">
                  {f.card_data.post_history_instructions}
                </pre>
              </div>
            )}
          </div>
        );
      case 'IDENTITY':
        return <pre className="text-xs whitespace-pre-wrap">{f.identity ?? 'Not available'}</pre>;
      case 'SOUL':
        return <pre className="text-xs whitespace-pre-wrap">{f.soul ?? 'Not available'}</pre>;
      case 'MEMORY':
        return <pre className="text-xs whitespace-pre-wrap">{f.memory ?? 'Not available'}</pre>;
      case 'IMPULSE':
        return (
          <div className="space-y-3">
            <pre className="text-xs whitespace-pre-wrap bg-[var(--bg)] rounded p-3">
              {f.impulse ?? 'Not available'}
            </pre>
          </div>
        );
      case 'Emotion': {
        if (!f.emotion_state) return <div className="text-sm text-[var(--text-muted)]">Not available</div>;
        const parsed = parseEmotionState(f.emotion_state);
        if (!parsed) {
          return <pre className="text-xs whitespace-pre-wrap bg-[var(--bg)] rounded p-3">{f.emotion_state}</pre>;
        }
        return (
          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">Current</div>
              <div className="space-y-2">
                {Object.entries(parsed).map(([dim, vals]) => (
                  <EmotionBar key={dim} label={dim} value={vals.current} />
                ))}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-2">Baseline</div>
              <div className="space-y-2">
                {Object.entries(parsed).map(([dim, vals]) => (
                  <EmotionBar key={`b-${dim}`} label={dim} value={vals.baseline} />
                ))}
              </div>
            </div>
            <details className="text-xs">
              <summary className="text-[var(--text-muted)] cursor-pointer">Raw file</summary>
              <pre className="mt-1 whitespace-pre-wrap bg-[var(--bg)] rounded p-2">{f.emotion_state}</pre>
            </details>
          </div>
        );
      }
      case 'Greetings':
        if (!f.greetings || f.greetings.length === 0) {
          return <div className="text-sm text-[var(--text-muted)]">No greetings available</div>;
        }
        return (
          <div className="space-y-3">
            {f.greetings.map((g, i) => (
              <div key={i} className="bg-[var(--bg)] rounded-lg p-3">
                <div className="text-xs text-[var(--text-muted)] mb-1">#{i + 1}</div>
                <pre className="text-xs whitespace-pre-wrap">{g}</pre>
              </div>
            ))}
          </div>
        );
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex justify-end">
      <div className="w-[540px] bg-[var(--bg-surface)] h-full overflow-y-auto border-l border-[var(--border)]">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-[var(--border)]">
          <h2 className="font-semibold">{card.name}</h2>
          <button onClick={onClose} className="p-1 hover:bg-[var(--bg-elevated)] rounded">
            <X size={18} />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[var(--border)] overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-2 text-xs whitespace-nowrap border-b-2 transition-colors ${
                tab === t
                  ? 'border-[var(--accent)] text-[var(--text)]'
                  : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="p-4">{renderContent()}</div>
      </div>
    </div>
  );
}
