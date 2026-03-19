/**
 * WI Directory Index — Build a compact directory for S1 to browse.
 * S1 sees only id + keys + label, then selects which entries to load fully for S2.
 */

import type { WIEntry } from '../types/actions.js';

export interface WIDirectoryEntry {
  id: string;
  keys: string;    // keys.join(', ') or 'contextual'
  label: string;   // comment || firstLine(content), max 50 chars
}

/**
 * Build a compact directory of all non-constant, enabled WI entries.
 * S1 uses this directory to decide which entries to expand.
 */
export function buildWIDirectory(entries: WIEntry[]): WIDirectoryEntry[] {
  return entries
    .filter(e => e.enabled !== false && !e.constant)
    .map(e => ({
      id: e.id,
      keys: deriveKeys(e),
      label: deriveLabel(e),
    }));
}

function deriveKeys(entry: WIEntry): string {
  const all = [...entry.keys, ...(entry.secondary_keys ?? [])];
  if (all.length === 0) return 'contextual';
  return all.join(', ').slice(0, 80);
}

function deriveLabel(entry: WIEntry): string {
  if (entry.comment?.trim()) {
    return entry.comment.trim().slice(0, 50);
  }
  const firstLine = entry.content.split('\n')[0].trim();
  return firstLine.slice(0, 50);
}
