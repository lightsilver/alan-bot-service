/**
 * MessageInbox — Batches rapid-fire user messages during LLM processing.
 *
 * For debounced user-facing triggers, messages are first collected within the
 * debounce window and only then passed into deep semantic processing as one
 * typed merged turn.
 */

import { mergeUserTurnBatch, type UserTurnFragment } from '../behavior/intake/turn-assembler.js';
import type {
  CoordinatorEvent,
  ActionList,
  PipelineRunHooks,
} from '../coordinator/types.js';

interface PendingMessage {
  event: CoordinatorEvent;
  receivedAt: number;
  resolve: (result: ActionList) => void;
  reject: (err: Error) => void;
  hooks?: PipelineRunHooks;
}

export class MessageInbox {
  private pending: PendingMessage[] = [];
  private processing = false;
  private mergeWindowMs: number;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private runPipeline: (
    event: CoordinatorEvent,
    hooks?: PipelineRunHooks
  ) => Promise<ActionList>;

  constructor(
    runPipeline: (
      event: CoordinatorEvent,
      hooks?: PipelineRunHooks
    ) => Promise<ActionList>,
    options: { mergeWindowMs?: number; language?: 'zh' | 'en' | 'ja' } = {},
  ) {
    this.runPipeline = runPipeline;
    this.mergeWindowMs = options.mergeWindowMs ?? 2000;
  }

  async submit(
    event: CoordinatorEvent,
    hooks?: PipelineRunHooks
  ): Promise<ActionList> {
    if (event.trigger === 'user_message' || event.trigger === 'direct_message') {
      return new Promise<ActionList>((resolve, reject) => {
        this.pending.push({
          event,
          receivedAt: Date.now(),
          resolve,
          reject,
          hooks,
        });
        this.scheduleFlush();
      });
    }

    if (!this.processing) {
      return this.processImmediate(event, hooks);
    }

    return new Promise<ActionList>((resolve, reject) => {
      this.pending.push({
        event,
        receivedAt: Date.now(),
        resolve,
        reject,
        hooks,
      });
    });
  }

  private scheduleFlush(): void {
    if (this.processing || this.debounceTimer) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flushPendingBatch();
    }, this.mergeWindowMs);
  }

  private async processImmediate(
    event: CoordinatorEvent,
    hooks?: PipelineRunHooks
  ): Promise<ActionList> {
    this.processing = true;
    try {
      const result = await this.runPipeline(event, hooks);
      return result;
    } finally {
      this.processing = false;
      if (this.pending.length > 0) {
        this.scheduleFlush();
      }
    }
  }

  private async flushPendingBatch(): Promise<void> {
    if (this.processing || this.pending.length === 0) return;

    this.processing = true;
    const batch = this.pending.splice(0);
    const mergedEvent = this.mergeEvents(batch);
    const mergedHooks = this.mergeHooks(batch.map((item) => item.hooks));

    try {
      const result = await this.runPipeline(mergedEvent, mergedHooks);
      if (batch.length > 1) {
        result.merged_messages = batch.length;
      }
      for (const item of batch) {
        item.resolve(result);
      }
    } catch (err) {
      for (const item of batch) {
        item.reject(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      this.processing = false;
      if (this.pending.length > 0) {
        this.scheduleFlush();
      }
    }
  }

  private mergeEvents(batch: PendingMessage[]): CoordinatorEvent {
    const firstEvent = batch[0].event;

    if (batch.length === 1) return firstEvent;
    if (firstEvent.trigger !== 'user_message' && firstEvent.trigger !== 'direct_message') {
      return {
        trigger: firstEvent.trigger,
        content: batch.map((item) => item.event.content).join('\n'),
        timestamp: batch[0].event.timestamp,
        metadata: {
          ...firstEvent.metadata,
          merged_count: batch.length,
          merge_timestamps: batch.map((item) => item.event.timestamp),
        },
      };
    }

    const mergedTurn = mergeUserTurnBatch(
      batch.map((item) => ({
        type: item.event.trigger,
        content: item.event.content,
        timestamp: item.event.timestamp,
      })) as UserTurnFragment[],
    );

    return {
      trigger: mergedTurn.trigger,
      content: mergedTurn.merged_content,
      timestamp: mergedTurn.first_arrival_at,
      metadata: {
        ...firstEvent.metadata,
        merged_count: batch.length,
        merge_timestamps: batch.map((item) => item.event.timestamp),
        merged_turn: mergedTurn,
      },
    };
  }

  private mergeHooks(hooks: Array<PipelineRunHooks | undefined>): PipelineRunHooks | undefined {
    const chunkHandlers = hooks
      .map((hook) => hook?.onSystem2Chunk)
      .filter(
        (
          fn,
        ): fn is NonNullable<PipelineRunHooks['onSystem2Chunk']> =>
          typeof fn === 'function',
      );

    if (chunkHandlers.length === 0) return undefined;

    return {
      onSystem2Chunk: async (chunk) => {
        for (const onChunk of chunkHandlers) {
          try {
            await onChunk(chunk);
          } catch (err) {
            console.warn('[message-inbox] onSystem2Chunk hook failed:', err);
          }
        }
      },
    };
  }

  get queueDepth(): number {
    return this.pending.length;
  }
}
