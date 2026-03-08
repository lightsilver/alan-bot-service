import type { RuntimeState, AwaitContract } from '../state/types.js';

export interface AwaitContractBlueprint {
  expects_reply: boolean;
  kind: string;
  urgency: number;
  response_weight: number;
}

export interface AwaitContractMaterializeContext {
  created_at: string;
  cadence_baseline_hours: number;
  sleep_pause_enabled: boolean;
  target: 'user' | 'character';
}

export type StagedAwaitContract =
  | { status: 'none' }
  | {
      status: 'staged';
      target: 'user' | 'character';
      kind: string;
      urgency: number;
      response_weight: number;
      temporal_bounds: {
        created_at: string;
        soft_expires_at: string;
        hard_expires_at: string;
        sleep_pause_enabled: boolean;
      };
      breach_penalty: {
        rupture_weight: 'low' | 'medium' | 'high';
        safety_weight: 'low' | 'medium' | 'high';
      };
    };

const URGENCY_SOFT_MULTIPLIER: Record<number, number> = {
  1: 1.25,
  2: 1.0,
  3: 0.75,
  4: 0.5,
  5: 0.35,
};

function addHours(iso: string, hours: number): string {
  return new Date(new Date(iso).getTime() + hours * 3_600_000).toISOString();
}

function classifyPenalty(kind: string, responseWeight: number): { rupture_weight: 'low' | 'medium' | 'high'; safety_weight: 'low' | 'medium' | 'high' } {
  const normalized = kind.toLowerCase();
  if (normalized.includes('emotional') || normalized.includes('conflict')) {
    return {
      rupture_weight: responseWeight >= 0.75 ? 'high' : 'medium',
      safety_weight: responseWeight >= 0.5 ? 'medium' : 'low',
    };
  }
  if (normalized.includes('task')) {
    return { rupture_weight: 'low', safety_weight: 'low' };
  }
  return {
    rupture_weight: responseWeight >= 0.6 ? 'medium' : 'low',
    safety_weight: responseWeight >= 0.6 ? 'medium' : 'low',
  };
}

export function materializeAwaitContract(
  blueprint: AwaitContractBlueprint,
  context: AwaitContractMaterializeContext,
): StagedAwaitContract {
  if (!blueprint.expects_reply || blueprint.urgency <= 0) {
    return { status: 'none' };
  }

  const softMultiplier = URGENCY_SOFT_MULTIPLIER[blueprint.urgency] ?? 0.5;
  const softHours = Math.max(0.25, context.cadence_baseline_hours * softMultiplier);
  const hardHours = Math.max(softHours + 0.25, softHours * 2.5);

  return {
    status: 'staged',
    target: context.target,
    kind: blueprint.kind,
    urgency: blueprint.urgency,
    response_weight: blueprint.response_weight,
    temporal_bounds: {
      created_at: context.created_at,
      soft_expires_at: addHours(context.created_at, softHours),
      hard_expires_at: addHours(context.created_at, hardHours),
      sleep_pause_enabled: context.sleep_pause_enabled,
    },
    breach_penalty: classifyPenalty(blueprint.kind, blueprint.response_weight),
  };
}

export function activateAwaitContract(staged: StagedAwaitContract): AwaitContract {
  if (staged.status === 'none') return staged;
  return {
    ...staged,
    status: 'active',
  };
}

export function resolveAwaitContract(contract: AwaitContract): AwaitContract {
  if (contract.status !== 'active') return contract;
  return { ...contract, status: 'resolved' };
}

export function expireAwaitContract(contract: AwaitContract): AwaitContract {
  if (contract.status !== 'active') return contract;
  return { ...contract, status: 'expired' };
}

export function toAwaitingReplyFrom(contract: AwaitContract | StagedAwaitContract): 'none' | 'user' | 'character' {
  if (contract.status !== 'active') return 'none';
  return contract.target;
}

export function attachAwaitContractToState<TContract extends AwaitContract>(
  state: RuntimeState,
  contract: TContract,
): RuntimeState {
  const next = structuredClone(state);
  next.await_contract = contract;
  next.temporal_context.awaiting_reply_from = toAwaitingReplyFrom(contract);
  return next;
}

export function activateAwaitContractInState(state: RuntimeState, staged: StagedAwaitContract): RuntimeState {
  return attachAwaitContractToState(state, activateAwaitContract(staged));
}

export function resolveAwaitContractInState(state: RuntimeState): { next_state: RuntimeState; resolved: boolean } {
  if (state.await_contract.status !== 'active') {
    return { next_state: structuredClone(state), resolved: false };
  }
  return {
    next_state: attachAwaitContractToState(state, resolveAwaitContract(state.await_contract)),
    resolved: true,
  };
}

export function expireAwaitContractInState(state: RuntimeState): { next_state: RuntimeState; expired: boolean } {
  if (state.await_contract.status !== 'active') {
    return { next_state: structuredClone(state), expired: false };
  }
  return {
    next_state: attachAwaitContractToState(state, expireAwaitContract(state.await_contract)),
    expired: true,
  };
}
