import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createTempWorkspace, removeTempWorkspace } from '../../../testkit/tmp-workspace.js';
import {
  DEFAULT_WORKBENCH_MEMORY,
  WORKBENCH_MEMORY_FILENAME,
  ensureWorkbenchMemoryFile,
  getWorkbenchMemoryPath,
  readWorkbenchMemoryFile,
} from '../workspace-backed-store.js';

let workspacePath = '';

afterEach(() => {
  if (workspacePath) {
    removeTempWorkspace(workspacePath);
    workspacePath = '';
  }
});

describe('workspace workbench memory helpers', () => {
  it('creates optional wrapper-only workbench memory for debug/research flows', () => {
    workspacePath = createTempWorkspace('alan-workbench-', {
      withWorkbenchMemory: true,
      workbenchMemoryContent: '# Notes\n\nWrapper-only support memory.',
    });

    const memoryPath = getWorkbenchMemoryPath(workspacePath);
    expect(memoryPath.endsWith(WORKBENCH_MEMORY_FILENAME)).toBe(true);
    expect(fs.existsSync(memoryPath)).toBe(true);
    expect(readWorkbenchMemoryFile(workspacePath)).toContain('Wrapper-only support memory.');
  });

  it('creates default workbench memory on demand and does not overwrite existing content', () => {
    workspacePath = createTempWorkspace('alan-workbench-');

    const createdPath = ensureWorkbenchMemoryFile(workspacePath);
    expect(fs.existsSync(createdPath)).toBe(true);
    expect(readWorkbenchMemoryFile(workspacePath)).toContain(DEFAULT_WORKBENCH_MEMORY.trim().split('\n')[0]!);

    fs.writeFileSync(createdPath, '# Custom\n\nKeep this.', 'utf8');
    ensureWorkbenchMemoryFile(workspacePath);

    expect(readWorkbenchMemoryFile(workspacePath)).toBe('# Custom\n\nKeep this.');
  });
});
