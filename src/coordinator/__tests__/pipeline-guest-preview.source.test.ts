import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../pipeline.ts', import.meta.url), 'utf8');

describe('pipeline guest preview source guards', () => {
  it('uses tighter S2 budgets for guest preview without forking to a separate execution architecture', () => {
    expect(source).toMatch(/const isGuestPreviewSurface = event\.metadata\?\.chat_surface === 'guest_preview'/);
    expect(source).toMatch(/isGuestPreviewSurface \? 220 : 4096/);
    expect(source).toMatch(/Math\.min\(this\.config\.s2_timeout_ms \?\? 20_000,\s*20_000\)/);
    expect(source).toMatch(/const sampler = isGuestPreviewSurface/);
  });
});
