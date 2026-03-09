import { AlanEngine } from '../server/engine.js';
import type { AlanConfig } from '../types/actions.js';
import {
  DEFAULT_WI_ACTIVATION_THRESHOLD,
  DEFAULT_WI_WEIGHTS,
} from '../types/actions.js';

interface CreateTestAlanEngineOptions {
  workspacePath: string;
  config?: Partial<AlanConfig>;
}

export function createTestAlanConfig(
  workspacePath: string,
  overrides: Partial<AlanConfig> = {},
): AlanConfig {
  const base: AlanConfig = {
    port: 3099,
    workspace_path: workspacePath,
    system1_base_url: 'http://localhost:19991',
    system2_base_url: 'http://localhost:19992',
    system1_model: 'test-s1',
    system2_model: 'test-s2',
    embedding_url: '',
    event_bus_url: '',
    event_bus_key: '',
    agent_id: 'api-v1-test-agent',
    fire_threshold: 0.1,
    user_message_increment: 0.1,
    session_timeout_hours: 4,
    wi_weights: DEFAULT_WI_WEIGHTS,
    wi_activation_threshold: DEFAULT_WI_ACTIVATION_THRESHOLD,
    s2_max_tokens: 300,
    character_language: 'en',
    debug_mode: true,
    behavior_kernel_entry_mode: 'canary',
  };

  return {
    ...base,
    ...overrides,
    workspace_path: workspacePath,
  };
}

export function createTestAlanEngine(
  opts: CreateTestAlanEngineOptions,
): AlanEngine {
  const config = createTestAlanConfig(opts.workspacePath, opts.config);
  return new AlanEngine(config);
}
