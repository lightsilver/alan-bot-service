import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const scriptPath = path.resolve(
  process.cwd(),
  'deploy.sh',
);

describe('deploy.sh healthcheck', () => {
  it('accepts the current clawti pg health route as a valid deployment health signal', () => {
    expect(fs.existsSync(scriptPath)).toBe(true);

    const script = fs.readFileSync(scriptPath, 'utf-8');

    expect(script).toContain('/health');
    expect(script).toContain('/api/v1/health');
    expect(script).toContain('/clawti/health');
  });
});
