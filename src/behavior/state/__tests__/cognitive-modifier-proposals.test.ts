import { describe, expect, it } from 'vitest';
import { materializeCognitiveModifierProposals } from '../cognitive-modifier-proposals.js';

describe('cognitive modifier proposal materializer', () => {
  it('accepts and normalizes valid proposals into a staged shape', () => {
    const result = materializeCognitiveModifierProposals([
      {
        tag: 'feeling_ignored',
        intensity: 61.7,
        ttl_hours: 25.2,
        rationale: 'Recent silence is still carrying weight.',
      },
    ]);

    expect(result.accepted).toEqual([
      {
        tag: 'feeling_ignored',
        intensity: 62,
        ttl_hours: 25.2,
        rationale: 'Recent silence is still carrying weight.',
        accepted: true,
      },
    ]);
    expect(result.rejected).toEqual([]);
  });

  it('rejects invalid entries and duplicate tags', () => {
    const result = materializeCognitiveModifierProposals([
      {
        tag: '',
        intensity: 20,
        ttl_hours: 10,
        rationale: 'bad tag',
      },
      {
        tag: 'feeling_ignored',
        intensity: 200,
        ttl_hours: -1,
        rationale: 'bad ranges',
      },
      {
        tag: 'feeling_ignored',
        intensity: 40,
        ttl_hours: 12,
        rationale: 'duplicate',
      },
    ]);

    expect(result.accepted).toEqual([
      {
        tag: 'feeling_ignored',
        intensity: 40,
        ttl_hours: 12,
        rationale: 'duplicate',
        accepted: true,
      },
    ]);
    expect(result.rejected.map((item) => item.rejection_reason)).toEqual([
      'invalid_tag',
      'invalid_intensity',
    ]);
  });
});
