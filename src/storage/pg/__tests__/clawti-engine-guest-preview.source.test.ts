import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../clawti-engine.ts', import.meta.url),
  'utf8',
);

describe('clawti engine guest preview source guards', () => {
  it('detects guest preview from explicit surface metadata or guest user ids', () => {
    expect(source).toMatch(/const explicitChatSurface = event\.metadata\?\.chat_surface === 'guest_preview'/);
    expect(source).toMatch(/runContext\.userId\?\.startsWith\('guest_'\) \? 'guest_preview'/);
    expect(source).toMatch(/chat_surface: chatSurface/);
  });

  it('reuses the main pipeline reply for guest preview instead of launching a second limited live S2 call', () => {
    expect(source).toMatch(/const isGuestPreviewSurface = chatSurface === 'guest_preview'/);
    expect(source).toMatch(/const limitedS2 = isGuestPreviewSurface/);
    expect(source).toMatch(/const candidateReply = isGuestPreviewSurface/);
  });
});
