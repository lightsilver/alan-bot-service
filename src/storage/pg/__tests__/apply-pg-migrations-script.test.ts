import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const scriptPath = path.resolve(
  process.cwd(),
  'scripts',
  'apply-pg-migrations.sh',
);

describe('apply-pg-migrations.sh', () => {
  it('supports macOS checksum tooling as a fallback when sha256sum is unavailable', () => {
    expect(fs.existsSync(scriptPath)).toBe(true);

    const script = fs.readFileSync(scriptPath, 'utf-8');

    expect(script).toContain('sha256sum');
    expect(script).toContain('shasum -a 256');
  });
});
