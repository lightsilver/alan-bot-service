import { describe, expect, it } from 'vitest';

import { WorkspaceSerialQueue } from '../workspace-serial-queue.js';

describe('WorkspaceSerialQueue', () => {
  it('serializes tasks for the same workspace key', async () => {
    const queue = new WorkspaceSerialQueue();
    const events: string[] = [];

    const taskA = queue.run('ws-1', async () => {
      events.push('a:start');
      await new Promise((resolve) => setTimeout(resolve, 20));
      events.push('a:end');
      return 'a';
    });

    const taskB = queue.run('ws-1', async () => {
      events.push('b:start');
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push('b:end');
      return 'b';
    });

    const [resultA, resultB] = await Promise.all([taskA, taskB]);
    expect(resultA).toBe('a');
    expect(resultB).toBe('b');
    expect(events).toEqual(['a:start', 'a:end', 'b:start', 'b:end']);
  });

  it('allows different workspace keys to run concurrently', async () => {
    const queue = new WorkspaceSerialQueue();
    const events: string[] = [];

    await Promise.all([
      queue.run('ws-1', async () => {
        events.push('a:start');
        await new Promise((resolve) => setTimeout(resolve, 20));
        events.push('a:end');
      }),
      queue.run('ws-2', async () => {
        events.push('b:start');
        await new Promise((resolve) => setTimeout(resolve, 5));
        events.push('b:end');
      }),
    ]);

    expect(events[0]).toBe('a:start');
    expect(events[1]).toBe('b:start');
    expect(events).toContain('a:end');
    expect(events).toContain('b:end');
  });
});
