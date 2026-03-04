import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function createTempWorkspace(prefix = 'alan-test-'): string {
  const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
  return workspacePath;
}

export function removeTempWorkspace(workspacePath: string): void {
  fs.rmSync(workspacePath, { recursive: true, force: true });
}

