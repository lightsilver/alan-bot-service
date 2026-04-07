import { describe, expect, it } from 'vitest';
import {
  getSidecarTaskDefinition,
  listSidecarTasks,
  requireSidecarTaskDefinition,
} from '../sidecar/task-registry.js';

describe('sidecar task registry', () => {
  it('lists declared debug and admin sidecar tasks', () => {
    expect(listSidecarTasks('debug').map((task) => task.id)).toEqual(
      expect.arrayContaining(['debug-replay', 'debug-state-override', 'debug-simulate', 'debug-public-life-simulate']),
    );
    expect(listSidecarTasks('admin').map((task) => task.id)).toEqual(
      expect.arrayContaining(['admin-simulate']),
    );
  });

  it('requires explicit sidecar task ownership by surface', () => {
    expect(getSidecarTaskDefinition('debug-replay')?.routeFamily).toBe('debug');
    expect(() => requireSidecarTaskDefinition('admin-simulate', 'debug')).toThrow(
      /not registered for surface debug/i,
    );
  });
});
