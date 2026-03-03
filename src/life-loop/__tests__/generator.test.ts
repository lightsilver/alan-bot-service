import { describe, expect, it } from 'vitest';
import { maybeGenerateLifeEvent } from '../generator.js';

describe('maybeGenerateLifeEvent', () => {
  it('does not generate when interaction gap is short', () => {
    const evt = maybeGenerateLifeEvent({
      nowIso: '2026-03-03T10:00:00.000Z',
      localHour: 10,
      hoursSinceLastInteraction: 2,
      lastEventAt: null,
    });
    expect(evt).toBeNull();
  });

  it('does not generate during quiet night hours', () => {
    const evt = maybeGenerateLifeEvent({
      nowIso: '2026-03-03T02:00:00.000Z',
      localHour: 2,
      hoursSinceLastInteraction: 8,
      lastEventAt: null,
    });
    expect(evt).toBeNull();
  });

  it('generates low-frequency deterministic event when conditions pass', () => {
    const evt = maybeGenerateLifeEvent({
      nowIso: '2026-03-03T15:00:00.000Z',
      localHour: 15,
      hoursSinceLastInteraction: 10,
      lastEventAt: '2026-03-02T00:00:00.000Z',
    });
    expect(evt).not.toBeNull();
    expect(evt?.content.length).toBeGreaterThan(5);
    expect(evt?.tags).toContain('life_loop');
  });
});
