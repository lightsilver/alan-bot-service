import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const source = readFileSync(
  new URL('../shared/pg-chat-routes.ts', import.meta.url),
  'utf8',
);

describe('soulvai2 guest preview stream source guards', () => {
  it('buffers guest preview chat until the final enforced reply instead of streaming raw full-S2 chunks', () => {
    expect(source).toMatch(/const chatSurface =/);
    expect(source).toMatch(/eventMetadata\?\.chat_surface === 'guest_preview'/);
    expect(source).toMatch(/chatSurface === 'guest_preview'\s*\?\s*undefined\s*:/);
  });
});
