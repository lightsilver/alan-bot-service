import { describe, expect, it } from 'vitest';
import {
  evolveCustomEmotions,
  evolveMemoryPools,
  makeDefaultMemoryPools,
  mergeEmotionDeltas,
} from '../dynamics.js';

describe('emotion dynamics', () => {
  it('evolves custom emotions and projects into core deltas', () => {
    const evolved = evolveCustomEmotions({
      definitions: {
        kitty_affinity: {
          range: [0, 1],
          baseline: 0.4,
          type: 'preference',
          projection: {
            joy: 0.6,
            trust: 0.4,
            anxiety: -0.2,
          },
          max_step: 0.2,
        },
      },
      previousValues: { kitty_affinity: 0.3 },
      elapsedHours: 1,
      eventContent: 'I really love cats and kittens',
      trigger: 'user_message',
      s1CustomDeltas: { kitty_affinity: 0.1 },
    });

    expect(evolved.values.kitty_affinity).toBeGreaterThan(0.3);
    expect((evolved.projectedCoreDeltas.joy ?? 0)).toBeGreaterThan(0);
    expect((evolved.projectedCoreDeltas.trust ?? 0)).toBeGreaterThan(0);
    expect((evolved.projectedCoreDeltas.anxiety ?? 0)).toBeLessThan(0);
  });

  it('clips unsafe projection weights', () => {
    const evolved = evolveCustomEmotions({
      definitions: {
        over_weighted: {
          range: [0, 1],
          baseline: 0.5,
          projection: {
            joy: 2,
            trust: 2,
            longing: 2,
          },
        },
      },
      previousValues: { over_weighted: 0.2 },
      elapsedHours: 0.1,
      eventContent: 'over_weighted',
      trigger: 'user_message',
      s1CustomDeltas: { over_weighted: 0.2 },
    });

    const merged = mergeEmotionDeltas({}, evolved.projectedCoreDeltas);
    expect(Math.abs(merged.joy ?? 0)).toBeLessThanOrEqual(0.3);
    expect(Math.abs(merged.trust ?? 0)).toBeLessThanOrEqual(0.3);
    expect(Math.abs(merged.longing ?? 0)).toBeLessThanOrEqual(0.3);
  });

  it('evolves memory pools by decision outcome', () => {
    const start = makeDefaultMemoryPools();
    const afterSuppress = evolveMemoryPools({
      previous: start,
      elapsedHours: 0.1,
      decision: 'suppress',
      trigger: 'user_message',
    });
    const afterReply = evolveMemoryPools({
      previous: afterSuppress,
      elapsedHours: 0.1,
      decision: 'reply',
      trigger: 'user_message',
    });

    expect(afterSuppress.stress_pool).toBeGreaterThan(start.stress_pool);
    expect(afterReply.attachment_pool).toBeGreaterThan(afterSuppress.attachment_pool);
    expect(afterReply.stress_pool).toBeLessThan(afterSuppress.stress_pool);
  });
});
