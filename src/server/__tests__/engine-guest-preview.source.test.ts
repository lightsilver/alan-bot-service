import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../engine.ts', import.meta.url),
  'utf8',
);

describe('engine guest preview source guards', () => {
  it('routes guest preview chat through limited-first execution instead of waiting for the full pipeline', () => {
    expect(source).toMatch(/const guestPreviewLimitedExecution =/);
    expect(source).toMatch(/chatSurface === 'guest_preview'/);
    expect(source).toMatch(/runGuestPreviewLimitedResult\(/);
    expect(source).toMatch(
      /const result =\s*guestPreviewLimitedExecution\?\.result \?\?[\s\S]*this\.pipeline\.run\(enrichedEvent\)/
    );
  });
});
