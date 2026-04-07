import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ensureWorkbenchMemoryFile } from '../behavior/runtime/workspace-backed-store.js';

interface TempWorkspaceOptions {
  withWorkbenchMemory?: boolean;
  workbenchMemoryContent?: string;
  withWorkspaceSkillsDir?: boolean;
}

export function createTempWorkspace(prefix = 'alan-test-', options: TempWorkspaceOptions = {}): string {
  const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });
  if (options.withWorkspaceSkillsDir) {
    fs.mkdirSync(path.join(workspacePath, '.agents', 'skills'), { recursive: true });
  }
  if (options.withWorkbenchMemory) {
    ensureWorkbenchMemoryFile(workspacePath, options.workbenchMemoryContent);
  }
  return workspacePath;
}

export function removeTempWorkspace(workspacePath: string): void {
  fs.rmSync(workspacePath, { recursive: true, force: true });
}
