import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const scriptPath = path.join(process.cwd(), 'scripts/dev-clawti-local.sh');

describe('clawti local dev script', () => {
  it('loads the base env and the clawti override env', () => {
    const source = fs.readFileSync(scriptPath, 'utf8');
    expect(source).toMatch(/\.env\.local/);
    expect(source).toMatch(/\.env\.clawti\.local/);
    expect(source).toMatch(/8090/);
  });
});
