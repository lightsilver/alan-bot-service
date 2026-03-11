import { describe, expect, it } from 'vitest';
import { assertGoldenAcceptance } from '../assertions.js';
import { advanceSyntheticTime } from '../time-harness.js';
import { executeGoldenCase, loadGoldenCaseFixtures } from '../cases.js';

describe('regression helpers', () => {
  it('packages golden acceptance checks into one reusable helper', () => {
    const loaded = loadGoldenCaseFixtures('BR-001');
    const run = executeGoldenCase('BR-001');
    const acceptance = assertGoldenAcceptance({
      run,
      expected: loaded.expected,
      event: loaded.event,
    });

    expect(acceptance.ok).toBe(true);
    expect(acceptance.timeSync.ok).toBe(true);
    expect(acceptance.planner.ok).toBe(true);
    expect(acceptance.structural.ok).toBe(true);
    expect(acceptance.antiPatterns.ok).toBe(true);
  });

  it('advances synthetic time through multiple checkpoints with stable state carry-forward', () => {
    const loaded = loadGoldenCaseFixtures('BR-003');
    const run = executeGoldenCase('BR-003');
    const checkpoints = [
      loaded.event.now,
      '2026-03-08T06:00:00.000Z',
    ];

    const results = advanceSyntheticTime(run.before_state, checkpoints);

    expect(results).toHaveLength(2);
    expect(results[0]?.debug.dt_hours).toBeGreaterThanOrEqual(0);
    expect(results[1]?.state?.temporal_context.last_state_settled_at).toBe('2026-03-08T06:00:00.000Z');
  });
});
