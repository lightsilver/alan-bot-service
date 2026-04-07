export type SidecarSurface = 'debug' | 'admin' | 'automation' | 'research';

export interface SidecarTaskDefinition {
  id: string;
  surface: SidecarSurface;
  routeFamily: 'debug' | 'admin';
  requiredCapabilities: string[];
  description: string;
}

const SIDE_CAR_TASKS: SidecarTaskDefinition[] = [
  {
    id: 'debug-replay',
    surface: 'debug',
    routeFamily: 'debug',
    requiredCapabilities: ['trace_replay'],
    description: 'Replay debug stages without entering the main chat flow.',
  },
  {
    id: 'debug-state-override',
    surface: 'debug',
    routeFamily: 'debug',
    requiredCapabilities: ['state_override'],
    description: 'Apply temporary state overrides as a sidecar debug operation.',
  },
  {
    id: 'debug-simulate',
    surface: 'debug',
    routeFamily: 'debug',
    requiredCapabilities: ['state_snapshot'],
    description: 'Run explicit debug simulation without entering the main chat path.',
  },
  {
    id: 'debug-public-life-simulate',
    surface: 'debug',
    routeFamily: 'debug',
    requiredCapabilities: ['public_life_bridge'],
    description: 'Run public-life bridge simulation as a sidecar debug operation.',
  },
  {
    id: 'admin-simulate',
    surface: 'admin',
    routeFamily: 'admin',
    requiredCapabilities: ['admin_override'],
    description: 'Run admin-side simulation helpers outside the main product chat flow.',
  },
];

export function listSidecarTasks(surface?: SidecarSurface): SidecarTaskDefinition[] {
  return SIDE_CAR_TASKS.filter((task) => !surface || task.surface === surface);
}

export function getSidecarTaskDefinition(id: string): SidecarTaskDefinition | undefined {
  return SIDE_CAR_TASKS.find((task) => task.id === id);
}

export function requireSidecarTaskDefinition(
  id: string,
  surface?: SidecarSurface,
): SidecarTaskDefinition {
  const task = getSidecarTaskDefinition(id);
  if (!task) {
    throw new Error(`Unknown sidecar task: ${id}`);
  }
  if (surface && task.surface !== surface) {
    throw new Error(`Sidecar task ${id} is not registered for surface ${surface}`);
  }
  return task;
}
