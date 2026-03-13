import type { ActionList, CoordinatorEvent } from '../coordinator/types.js';
import type { DeliveryPayload } from '../action/adapters/delivery.js';
import type { DeliveryAttempt } from '../behavior/delivery/commit.js';
import { commitDeliveryAttempt } from '../behavior/delivery/commit.js';
import { buildKernelDeliveryAudit, buildKernelOwnershipAudit } from './behavior-kernel-audit-helpers.js';
import { recordLimitedRetellingHookConsumption } from './behavior-kernel-limited-retelling-hook-flow.js';
import type { BehaviorKernelEntryAudit } from '../behavior/entry-guard.js';
import type { DeliveryMode } from '../types/actions.js';
import type { Action } from '../types/actions.js';

function applySingleReplyDeliveryScope(
  result: ActionList,
  deliveryScope: DeliveryMode,
): void {
  let replyKept = false;
  const nextActions: Action[] = result.actions.flatMap<Action>((action) => {
    if (action.type !== 'reply') {
      return [action];
    }
    if (replyKept) {
      return [];
    }
    replyKept = true;
    return [{ ...action, delivery_mode: deliveryScope }];
  });
  if (!replyKept && typeof result.reply === 'string' && result.reply.trim().length > 0) {
    nextActions.unshift({
      type: 'reply',
      content: result.reply,
      delivery_mode: deliveryScope,
    });
    replyKept = true;
  }
  result.actions = nextActions;
  result.delivery_mode = replyKept ? deliveryScope : undefined;
  if (replyKept) {
    const replyAction = nextActions.find((action) => action.type === 'reply');
    if (replyAction && 'content' in replyAction) {
      result.reply = replyAction.content;
    }
  }
}

function applySocialNotificationDeliveryScope(
  result: ActionList,
  deliveryScope: NonNullable<BehaviorKernelEntryAudit['social_notification_audit']>['delivery_scope'],
): void {
  applySingleReplyDeliveryScope(result, deliveryScope === 'none' ? 'single' : deliveryScope);
}

function applyMonetizationEventDeliveryScope(result: ActionList): void {
  applySingleReplyDeliveryScope(result, 'single');
}

export function applyBehaviorKernelDeliveryPolicies(input: {
  trigger: CoordinatorEvent['trigger'];
  result: ActionList;
}): void {
  if (
    input.trigger === 'social_notification'
    && input.result.kernel_entry?.accepted === true
    && input.result.kernel_entry.social_notification_audit?.visibility === 'visible'
  ) {
    applySocialNotificationDeliveryScope(
      input.result,
      input.result.kernel_entry.social_notification_audit.delivery_scope,
    );
  }
  if (
    input.trigger === 'monetization_event'
    && input.result.kernel_entry?.accepted === true
    && input.result.kernel_entry.monetization_event_audit?.delivery_scope === 'single'
  ) {
    applyMonetizationEventDeliveryScope(input.result);
  }
  if (
    input.trigger === 'proactive_authorized'
    && input.result.kernel_entry?.accepted === false
    && input.result.kernel_entry.reject_reasons.includes('policy_blocked')
  ) {
    input.result.reply = undefined;
    input.result.actions = [];
  }
}

export async function runBehaviorKernelDeliveryOrchestration(input: {
  dispatcher: {
    dispatch: (actions: ActionList['actions']) => Promise<{
      success: boolean;
      results: Array<{ success: boolean; payload?: unknown }>;
    }>;
  };
  result: ActionList;
  limitedDeliveryAttempt: DeliveryAttempt | null;
  behaviorRuntimeStore: {
    saveState: (state: DeliveryAttempt['next_state']) => Promise<unknown>;
  };
  publicLifeStore: unknown;
  proactiveRetellingConsumption: {
    hook: Parameters<typeof recordLimitedRetellingHookConsumption>[0]['hook'];
    retelling_hook_consumed: boolean;
  } | null;
  committed_at: string;
  recordLimitedRetellingHookConsumption?: typeof recordLimitedRetellingHookConsumption;
}): Promise<{
  dispatchResult: Awaited<ReturnType<typeof input.dispatcher.dispatch>>;
}> {
  const dispatchResult = await input.dispatcher.dispatch(input.result.actions);

  for (const dr of dispatchResult.results) {
    if (dr.success && dr.payload && 'segments' in (dr.payload as object)) {
      const deliveryPayload = dr.payload as DeliveryPayload;
      if (deliveryPayload.segments) {
        input.result.segments = deliveryPayload.segments;
        input.result.delivery_mode = deliveryPayload.delivery_mode;
        input.result.artifact_bundle = deliveryPayload.artifact_bundle ?? null;
        if (input.result.kernel_entry?.media_blueprint_audit && input.result.artifact_bundle) {
          input.result.kernel_entry.media_blueprint_audit = {
            ...input.result.kernel_entry.media_blueprint_audit,
            execution_status: 'artifact_bundle_staged',
          };
        }
        break;
      }
    }
  }

  if (input.limitedDeliveryAttempt && dispatchResult.success) {
    const committed = commitDeliveryAttempt(input.limitedDeliveryAttempt, {
      committed_at: input.committed_at,
    });
    await input.behaviorRuntimeStore.saveState(committed.next_state);
    if (input.result.kernel_entry?.ownership_audit) {
      input.result.kernel_entry.ownership_audit = buildKernelOwnershipAudit(
        [...input.result.kernel_entry.ownership_audit.stages, 'delivery_commit'],
        true,
      );
    }
    if (input.result.kernel_entry) {
      input.result.kernel_entry.delivery_audit = buildKernelDeliveryAudit('committed');
    }
    if (input.proactiveRetellingConsumption) {
      await (input.recordLimitedRetellingHookConsumption ?? recordLimitedRetellingHookConsumption)({
        store: input.publicLifeStore as Parameters<typeof recordLimitedRetellingHookConsumption>[0]['store'],
        hook: input.proactiveRetellingConsumption.hook,
        retelling_hook_consumed: input.proactiveRetellingConsumption.retelling_hook_consumed,
      });
    }
  } else if (input.limitedDeliveryAttempt && !dispatchResult.success && input.result.kernel_entry) {
    input.result.kernel_entry.delivery_audit = buildKernelDeliveryAudit('failed');
  }

  return {
    dispatchResult,
  };
}
