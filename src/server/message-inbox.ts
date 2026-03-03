/**
 * MessageInbox — Batches rapid-fire user messages during LLM processing.
 *
 * When a pipeline is already running, new messages are queued. After the
 * current run completes, queued messages are merged into a single event
 * and processed in one pipeline run, avoiding duplicate processing.
 *
 * Merge format (language-aware):
 *   zh: "[你在Xs前说:] msg1\n[你又说:] msg2"
 *   en: "[You said Xs ago:] msg1\n[You continued:] msg2"
 *   ja: "[Xs前に:] msg1\n[続けて:] msg2"
 */

import type { CoordinatorEvent, ActionList } from '../coordinator/types.js';

interface PendingMessage {
  event: CoordinatorEvent;
  receivedAt: number;
  resolve: (result: ActionList) => void;
  reject: (err: Error) => void;
}

export class MessageInbox {
  private pending: PendingMessage[] = [];
  private processing = false;
  private mergeWindowMs: number;
  private language: 'zh' | 'en' | 'ja';
  private runPipeline: (event: CoordinatorEvent) => Promise<ActionList>;

  constructor(
    runPipeline: (event: CoordinatorEvent) => Promise<ActionList>,
    options: { mergeWindowMs?: number; language?: 'zh' | 'en' | 'ja' } = {},
  ) {
    this.runPipeline = runPipeline;
    this.mergeWindowMs = options.mergeWindowMs ?? 2000;
    this.language = options.language ?? 'zh';
  }

  /**
   * Submit a message for processing. If the pipeline is idle, runs immediately.
   * If the pipeline is busy, queues the message and returns a promise that
   * resolves when the merged batch completes.
   */
  async submit(event: CoordinatorEvent): Promise<ActionList> {
    if (!this.processing) {
      return this.processImmediate(event);
    }

    // Pipeline is busy — queue this message
    return new Promise<ActionList>((resolve, reject) => {
      this.pending.push({ event, receivedAt: Date.now(), resolve, reject });
    });
  }

  private async processImmediate(event: CoordinatorEvent): Promise<ActionList> {
    this.processing = true;
    try {
      const result = await this.runPipeline(event);

      // After pipeline completes, check for accumulated messages
      await this.drainPending();

      return result;
    } finally {
      this.processing = false;
    }
  }

  private async drainPending(): Promise<void> {
    if (this.pending.length === 0) return;

    // Wait for merge window to collect stragglers
    await this.sleep(this.mergeWindowMs);

    // Grab all accumulated messages
    const batch = this.pending.splice(0);
    if (batch.length === 0) return;

    // Merge into a single event
    const mergedEvent = this.mergeEvents(batch);

    try {
      const result = await this.runPipeline(mergedEvent);
      // Tag the result with merge count
      result.merged_messages = batch.length;

      // Resolve all queued promises
      for (const item of batch) {
        item.resolve(result);
      }

      // Recursively drain if more messages arrived during merge processing
      await this.drainPending();
    } catch (err) {
      for (const item of batch) {
        item.reject(err instanceof Error ? err : new Error(String(err)));
      }
    }
  }

  private mergeEvents(batch: PendingMessage[]): CoordinatorEvent {
    const now = Date.now();
    const firstEvent = batch[0].event;

    if (batch.length === 1) return firstEvent;

    const lines = batch.map((item, i) => {
      const ageSec = Math.round((now - item.receivedAt) / 1000);
      if (i === 0) {
        return this.formatFirst(ageSec, item.event.content);
      }
      return this.formatContinued(item.event.content);
    });

    return {
      trigger: firstEvent.trigger,
      content: lines.join('\n'),
      timestamp: new Date(now).toISOString(),
      metadata: {
        ...firstEvent.metadata,
        merged_count: batch.length,
        merge_timestamps: batch.map(b => b.event.timestamp),
      },
    };
  }

  private formatFirst(ageSec: number, content: string): string {
    switch (this.language) {
      case 'zh':
        return `[你在${ageSec}s前说:] ${content}`;
      case 'en':
        return `[You said ${ageSec}s ago:] ${content}`;
      case 'ja':
        return `[${ageSec}s前に:] ${content}`;
    }
  }

  private formatContinued(content: string): string {
    switch (this.language) {
      case 'zh':
        return `[你又说:] ${content}`;
      case 'en':
        return `[You continued:] ${content}`;
      case 'ja':
        return `[続けて:] ${content}`;
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /** For testing: current queue depth. */
  get queueDepth(): number {
    return this.pending.length;
  }
}
