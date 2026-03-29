import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../engine.ts', import.meta.url), 'utf8');

describe('engine guest preview source guards', () => {
  it('falls back to guest user ids when explicit chat_surface metadata is missing', () => {
    expect(source).toMatch(/goalUserId\.startsWith\('guest_'\) \? 'guest_preview'/);
  });

  it('keeps guest preview on the main pipeline and skips the extra limited live S2 call', () => {
    expect(source).toMatch(/const isGuestPreviewSurface = chatSurface === 'guest_preview'/);
    expect(source).toMatch(/const limitedS2 = isGuestPreviewSurface/);
    expect(source).toMatch(/const candidateReply = isGuestPreviewSurface/);
  });
});
