import type { DomainProfile } from '../state/types.js';
import type { OptionalExecutionContext } from '../s2-execution/tool-result-context.js';
import type { ReplyBehaviorPlan } from '../planner/index.js';

export const TOOL_BROKER_PROTOCOL_VERSION = 1 as const;

export interface ToolBrokerExecutionContext {
  tenant_id: string;
  character_id: string;
  user_id: string;
  session_id: string;
  domain_profile: DomainProfile;
}

export interface ToolBrokerRequest {
  protocol_version: typeof TOOL_BROKER_PROTOCOL_VERSION;
  request_id: string;
  requested_at: string;
  execution_context: ToolBrokerExecutionContext;
  tool_blueprint: ReplyBehaviorPlan['tool_orchestration_blueprint'];
  optional_execution_context?: OptionalExecutionContext;
}

export interface ToolBrokerSuccessResult {
  status: 'success';
  result_summary: string;
  provenance_label?: string | null;
  broker_id?: string | null;
}

export interface ToolBrokerAbsentResult {
  status: 'absent';
  result_summary: string;
  provenance_label?: string | null;
  broker_id?: string | null;
}

export interface ToolBrokerFailedResult {
  status: 'failed';
  result_summary: string;
  broker_id?: string | null;
  error_code?: string | null;
  error_detail?: string | null;
}

export type ToolBrokerResult =
  | ToolBrokerSuccessResult
  | ToolBrokerAbsentResult
  | ToolBrokerFailedResult;

export interface ToolBroker {
  broker_id: string;
  supported_families: string[];
  execute(request: ToolBrokerRequest): Promise<ToolBrokerResult>;
}

export function buildToolBrokerRequest(input: Omit<ToolBrokerRequest, 'protocol_version'>): ToolBrokerRequest {
  return {
    protocol_version: TOOL_BROKER_PROTOCOL_VERSION,
    ...input,
  };
}

export function isTerminalToolBrokerResultStatus(status: ToolBrokerResult['status']): boolean {
  return status === 'success' || status === 'absent' || status === 'failed';
}
