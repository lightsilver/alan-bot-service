import { describe, expect, it } from 'vitest';
import { planTests, selectCards } from '../test-planner.js';
import type { CardIndex, CardIndexEntry } from '../types.js';

function mkEntry(
  path: string,
  language: string,
  nsfw = false,
): CardIndexEntry {
  return {
    path,
    name: path.split('/').pop() ?? path,
    format: path.endsWith('.png') ? 'png' : 'json',
    size: 100,
    nsfw,
    detected_language: language,
    token_estimate: 50,
    tags: [],
    has_lorebook: false,
    wi_count: 0,
  };
}

describe('test-planner reproducibility', () => {
  it('selectCards is deterministic with same seed', () => {
    const entries: CardIndexEntry[] = [
      mkEntry('/cards/a1.json', 'en'),
      mkEntry('/cards/a2.json', 'en'),
      mkEntry('/cards/a3.json', 'en'),
      mkEntry('/cards/z1.json', 'zh'),
      mkEntry('/cards/z2.json', 'zh'),
      mkEntry('/cards/j1.json', 'ja'),
    ];

    const s1 = selectCards(entries, 4, undefined, 20260304);
    const s2 = selectCards(entries, 4, undefined, 20260304);
    expect(s1.map((x) => x.path)).toEqual(s2.map((x) => x.path));
  });

  it('selectCards changes sample with different seed', () => {
    const entries: CardIndexEntry[] = [
      mkEntry('/cards/a1.json', 'en'),
      mkEntry('/cards/a2.json', 'en'),
      mkEntry('/cards/a3.json', 'en'),
      mkEntry('/cards/a4.json', 'en'),
      mkEntry('/cards/z1.json', 'zh'),
      mkEntry('/cards/z2.json', 'zh'),
      mkEntry('/cards/z3.json', 'zh'),
      mkEntry('/cards/j1.json', 'ja'),
      mkEntry('/cards/j2.json', 'ja'),
    ];

    const s1 = selectCards(entries, 5, undefined, 1);
    const s2 = selectCards(entries, 5, undefined, 2);
    expect(s1.map((x) => x.path).join(',')).not.toBe(
      s2.map((x) => x.path).join(','),
    );
  });

  it('planTests propagates seed and filters NSFW consistently', () => {
    const index: CardIndex = {
      entries: [
        mkEntry('/cards/a1.json', 'en'),
        mkEntry('/cards/a2.json', 'en', true),
        mkEntry('/cards/a3.json', 'en'),
        mkEntry('/cards/z1.json', 'zh'),
      ],
      metadata: {
        scan_date: '2026-03-04T00:00:00.000Z',
        scan_path: '/cards',
        total: 4,
        by_language: { en: 3, zh: 1 },
        by_format: { json: 4 },
        errors: 0,
      },
    };

    const p1 = planTests(index, {
      maxCards: 2,
      targetUrl: 'http://localhost:7088',
      includeNsfw: false,
      seed: 42,
    });
    const p2 = planTests(index, {
      maxCards: 2,
      targetUrl: 'http://localhost:7088',
      includeNsfw: false,
      seed: 42,
    });

    expect(p1.cases.map((c) => c.card_path)).toEqual(
      p2.cases.map((c) => c.card_path),
    );
    expect(p1.cases.find((c) => c.card_path === '/cards/a2.json')).toBeFalsy();
  });
});
