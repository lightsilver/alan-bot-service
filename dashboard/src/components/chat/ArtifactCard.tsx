'use client';

import type { DisplaySegment } from '@/lib/chat-stream-events';

interface Props {
  title?: string;
  segmentSource?: string;
  displaySegments: DisplaySegment[];
}

export function ArtifactCard({
  title = 'Display Segments',
  segmentSource,
  displaySegments,
}: Props) {
  if (displaySegments.length === 0) return null;

  return (
    <div className="mx-4 mt-2 rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <div className="font-medium text-[var(--text)]">{title}</div>
        <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--text-dim)]">
          {segmentSource ?? 'unknown'}
        </div>
      </div>
      <div className="mt-3 space-y-2">
        {displaySegments.map((segment, index) => (
          <div
            key={`${segment.type}-${index}`}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
          >
            <div className="text-[10px] uppercase tracking-[0.16em] text-[var(--text-dim)]">
              {segment.type}
            </div>
            <div className="mt-1 whitespace-pre-wrap text-[var(--text)]">
              {segment.content ?? segment.url ?? '(empty)'}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
