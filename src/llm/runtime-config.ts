import type { AlanConfig } from '../types/actions.js';
import {
  inferProviderFromApiFormat,
  type ProviderAccessType,
  type ProviderApiFormat,
  type ProviderCatalogEntry,
} from './provider-catalog.js';

export type RuntimeModelRole = 'system1' | 'system2' | 'import_llm' | 'parse_llm';

export interface RuntimeModelEndpointConfig {
  role: RuntimeModelRole;
  baseUrl: string;
  model: string;
  apiKey?: string;
  apiFormat: ProviderApiFormat;
  provider: ProviderCatalogEntry['provider'];
  accessType: ProviderAccessType;
  usageShape: ProviderCatalogEntry['usageShape'];
}

export interface NonModelRuntimeConfig {
  workspacePath: string;
  embeddingUrl: string;
  eventBusUrl: string;
  agentId: string;
  fireThreshold: number;
  userMessageIncrement: number;
  sessionTimeoutHours: number;
  historyLimit?: number;
  debugMode: AlanConfig['debug_mode'];
  fieldAuditMode: AlanConfig['field_audit_mode'];
  explicitSegmentContract: boolean;
  fullPathBehaviorContextView: boolean;
}

function buildModelEndpoint(
  role: RuntimeModelRole,
  input: {
    baseUrl: string;
    model: string;
    apiKey?: string;
    apiFormat: ProviderApiFormat;
  },
): RuntimeModelEndpointConfig {
  const provider = inferProviderFromApiFormat(input.apiFormat);
  return {
    role,
    baseUrl: input.baseUrl,
    model: input.model,
    apiKey: input.apiKey,
    apiFormat: input.apiFormat,
    provider: provider.provider,
    accessType: provider.accessType,
    usageShape: provider.usageShape,
  };
}

export function splitRuntimeConfig(config: AlanConfig): {
  modelEndpoints: Record<RuntimeModelRole, RuntimeModelEndpointConfig>;
  nonModel: NonModelRuntimeConfig;
} {
  return {
    modelEndpoints: {
      system1: buildModelEndpoint('system1', {
        baseUrl: config.system1_base_url,
        model: config.system1_model,
        apiKey: config.s1_api_key,
        apiFormat: config.system1_api_format ?? 'anthropic',
      }),
      system2: buildModelEndpoint('system2', {
        baseUrl: config.system2_base_url,
        model: config.system2_model,
        apiKey: config.s2_api_key,
        apiFormat: config.system2_api_format ?? 'anthropic',
      }),
      import_llm: buildModelEndpoint('import_llm', {
        baseUrl: config.import_llm_base_url ?? config.system1_base_url,
        model: config.import_llm_model ?? config.system1_model,
        apiKey: config.import_llm_api_key ?? config.s1_api_key,
        apiFormat: config.import_llm_api_format ?? config.system1_api_format ?? 'anthropic',
      }),
      parse_llm: buildModelEndpoint('parse_llm', {
        baseUrl: config.parse_llm_base_url ?? config.system1_base_url,
        model: config.parse_llm_model ?? config.system1_model,
        apiKey: config.parse_llm_api_key,
        apiFormat: 'openai',
      }),
    },
    nonModel: {
      workspacePath: config.workspace_path,
      embeddingUrl: config.embedding_url,
      eventBusUrl: config.event_bus_url,
      agentId: config.agent_id,
      fireThreshold: config.fire_threshold,
      userMessageIncrement: config.user_message_increment,
      sessionTimeoutHours: config.session_timeout_hours,
      historyLimit: config.history_limit,
      debugMode: config.debug_mode,
      fieldAuditMode: config.field_audit_mode,
      explicitSegmentContract: config.explicit_segment_contract ?? true,
      fullPathBehaviorContextView: config.full_path_behavior_context_view ?? false,
    },
  };
}
