/**
 * SoulvaiEngine — Lightweight multi-tenant engine for soulvai.
 *
 * Unlike AlanEngine (single-tenant, proactive scheduler, social layer),
 * this engine creates per-request PG-backed stores and runs the Pipeline.
 *
 * Usage:
 *   const engine = new SoulvaiEngine(baseConfig);
 *   const result = await engine.run(workspaceKey, event);
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { AlanConfig } from '../../types/actions.js';
import type {
  CoordinatorEvent,
  ActionList,
  PipelineRunHooks,
} from '../../coordinator/types.js';
import { Pipeline } from '../../coordinator/pipeline.js';
import { makeEmotionState } from '../../emotion/calculator.js';
import { EmotionStatePgStoreAsync } from './emotion-state-pg.js';
import { ChatHistoryPgStoreAsync } from './chat-history-pg.js';
import { WIStorePgSync } from './wi-store-pg.js';
import { StructuredMemoryPgStore } from './memory-pg.js';
import { prepareCardDataFromPg } from './card-data-pg.js';
import type { Action } from '../../types/actions.js';
import type { CommitmentMemory } from '../../memory/types.js';
import { ActionDispatcher } from '../../action/dispatcher.js';
import { DeliveryAdapter } from '../../action/adapters/delivery.js';
import type { DeliveryPayload } from '../../action/adapters/delivery.js';
import { WorkspaceSerialQueue } from './workspace-serial-queue.js';
import { decideBehaviorKernelEntry } from '../../behavior/entry-guard.js';

type CommitmentAutoCloseStore = Pick<
  StructuredMemoryPgStore,
  'autoCloseCommitmentFromUserMessage' | 'addEpisode'
>;

type UpdateMemoryStore = Pick<StructuredMemoryPgStore, 'ingest'>;

export function maybeCloseCommitmentFromEvent(
  memoryStore: CommitmentAutoCloseStore,
  event: CoordinatorEvent,
): CommitmentMemory | null {
  if (event.trigger !== 'user_message') {
    return null;
  }
  const closed = memoryStore.autoCloseCommitmentFromUserMessage(
    event.content,
    { nowIso: event.timestamp },
  );
  if (!closed) {
    return null;
  }
  memoryStore.addEpisode(
    `Commitment closed by user confirmation: ${closed.content}`,
    {
      salience: 0.7,
      tags: ['commitment', 'closure'],
      source: 'commitment_auto_close',
      createdAt: event.timestamp,
    },
  );
  return closed;
}

export function ingestUpdateMemoryActions(
  memoryStore: UpdateMemoryStore,
  actions: Action[],
  timestamp: string,
): number {
  let count = 0;
  for (const action of actions) {
    if (action.type !== 'update_memory') continue;
    const content = action.content.trim();
    if (!content) continue;
    memoryStore.ingest(content, {
      timestamp,
      source: 'update_memory_action',
    });
    count += 1;
  }
  return count;
}

export class SoulvaiEngine {
  private workspaceRoot: string;
  private workspaceQueue = new WorkspaceSerialQueue();

  constructor(private baseConfig: AlanConfig) {
    // Use a temp directory for workspace files (card-data.json, traces, etc.)
    this.workspaceRoot = path.join(os.tmpdir(), 'alan-soulvai-workspaces');
    fs.mkdirSync(this.workspaceRoot, { recursive: true });
  }

  private resolveWorkspacePath(workspaceKey: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(workspaceKey)) {
      throw new Error('workspace_key contains unsafe characters');
    }
    const workspacePath = path.join(this.workspaceRoot, workspaceKey);
    fs.mkdirSync(workspacePath, { recursive: true });
    return workspacePath;
  }

  /**
   * Run the pipeline for a specific workspaceKey.
   * Creates PG-backed stores, pre-loads data, and executes.
   */
  async run(
    workspaceKey: string,
    event: CoordinatorEvent,
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    return this.workspaceQueue.run(workspaceKey, async () => {
      // 1. Prepare workspace directory for this workspace
      const workspacePath = this.resolveWorkspacePath(workspaceKey);
      fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });

      // 2. Build per-request config
      const config: AlanConfig = {
        ...this.baseConfig,
        workspace_path: workspacePath,
        agent_id: workspaceKey,
      };

      // 3. Create and pre-load PG stores
      const emotionStore = new EmotionStatePgStoreAsync();
      const chatHistory = new ChatHistoryPgStoreAsync();
      const wiStore = new WIStorePgSync(workspaceKey);
      const structuredMemoryStore = new StructuredMemoryPgStore(workspaceKey);

      await Promise.all([
        emotionStore.preload(workspaceKey),
        chatHistory.preload(workspaceKey),
        wiStore.preload(),
        structuredMemoryStore.preload(),
        prepareCardDataFromPg(workspacePath, workspaceKey),
      ]);

      // 4. Initialize emotion state if first interaction
      if (!emotionStore.read(workspaceKey)) {
        const now = new Date().toISOString();
        const defaultState = makeEmotionState(0.5);
        emotionStore.write(workspaceKey, {
          current: defaultState,
          baseline: defaultState,
          suppression: { count: 0, consecutive_hesitate: 0, accumulated: 0, last_suppress: null },
          memory_pools: { attachment_pool: 0, stress_pool: 0 },
          custom_state: {},
          last_interaction: now,
          session_start: now,
        });
        // Flush initial state to PG
        await emotionStore.flush(workspaceKey, emotionStore.read(workspaceKey)!);
      }

      // 5. Create Pipeline with PG stores
      const pipeline = new Pipeline(
        config,
        wiStore as any,
        chatHistory as any,
        undefined,
        structuredMemoryStore as any,
      );

      const kernelEntry = decideBehaviorKernelEntry({
        mode: config.behavior_kernel_entry_mode ?? 'off',
        public_life_side_effects_mode:
          config.behavior_public_life_side_effects_mode ?? 'inherit',
        trigger: event.trigger === 'heartbeat'
          ? 'heartbeat'
          : event.trigger as Parameters<typeof decideBehaviorKernelEntry>[0]['trigger'],
        runtime_state_available: false,
        planner_contract_available: false,
        s2_execution_available: true,
        policy_allows_entry: true,
        state_integrity_safe: event.content.trim().length > 0,
        execution_reliability_safe: true,
      });
      const enrichedEvent: CoordinatorEvent = {
        ...event,
        metadata: {
          ...(event.metadata ?? {}),
          kernel_entry: kernelEntry,
        },
      };

      // 6. Override the internal emotion store with our PG-backed one
      this.writeEmotionStateMd(workspacePath, emotionStore.read(workspaceKey)!);

      maybeCloseCommitmentFromEvent(structuredMemoryStore, enrichedEvent);

      // 7. Run the pipeline
      const result = await pipeline.run(enrichedEvent, hooks);
      result.kernel_entry = kernelEntry;

      ingestUpdateMemoryActions(structuredMemoryStore, result.actions, enrichedEvent.timestamp);

      const dispatcher = new ActionDispatcher(workspacePath);
      dispatcher.registerAdapter(new DeliveryAdapter());
      const dispatchResult = await dispatcher.dispatch(result.actions);
      for (const dispatchEntry of dispatchResult.results) {
        if (dispatchEntry.success && dispatchEntry.payload && 'segments' in (dispatchEntry.payload as object)) {
          const deliveryPayload = dispatchEntry.payload as DeliveryPayload;
          if (deliveryPayload.segments) {
            result.segments = deliveryPayload.segments;
            result.delivery_mode = deliveryPayload.delivery_mode;
            break;
          }
        }
      }

      // 8. Post-run: flush updated emotion state back to PG
      const { EmotionStateStore } = await import('../emotion-state.js');
      const fileStore = new EmotionStateStore();
      const updatedSnapshot = fileStore.read(workspacePath);
      if (updatedSnapshot) {
        await emotionStore.flush(workspaceKey, updatedSnapshot);
      }

      return result;
    });
  }

  /**
   * Write emotion snapshot as emotion_state.md for Pipeline to read.
   * This bridges the PG emotion store to Pipeline's file-based reader.
   */
  private writeEmotionStateMd(workspacePath: string, snapshot: import('../../types/index.js').EmotionSnapshot): void {
    const EMOTION_DIMS = ['joy', 'sadness', 'anger', 'anxiety', 'longing', 'trust'] as const;
    const pools = snapshot.memory_pools ?? { attachment_pool: 0, stress_pool: 0 };
    const customEntries = Object.entries(snapshot.custom_state ?? {});

    const lines: string[] = [
      '# Emotion State',
      '',
      '## Current',
      ...EMOTION_DIMS.map((d) => `- ${d}: ${snapshot.current[d].toFixed(3)}`),
      '',
      '## Baseline',
      ...EMOTION_DIMS.map((d) => `- ${d}: ${snapshot.baseline[d].toFixed(3)}`),
      '',
      '## Suppression',
      `- count: ${snapshot.suppression.count}`,
      `- consecutive_hesitate: ${snapshot.suppression.consecutive_hesitate}`,
      `- accumulated: ${snapshot.suppression.accumulated.toFixed(3)}`,
      `- last_suppress: ${snapshot.suppression.last_suppress ?? 'null'}`,
      '',
      '## Memory Pools',
      `- attachment_pool: ${pools.attachment_pool.toFixed(3)}`,
      `- stress_pool: ${pools.stress_pool.toFixed(3)}`,
      '',
      '## Custom State',
      `- data: ${JSON.stringify(Object.fromEntries(customEntries.map(([k, v]) => [k, Number(v.toFixed(3))])))}`,
      '',
      '## Meta',
      `- last_interaction: ${snapshot.last_interaction}`,
      `- session_start: ${snapshot.session_start}`,
      '',
      '## Directive History',
      `- entries: ${(snapshot.directive_history ?? []).slice(-3).join(',')}`,
      '',
      '## Banned Word Streak',
      `- data: ${JSON.stringify(snapshot.banned_word_streak ?? {})}`,
      '',
    ];

    fs.writeFileSync(path.join(workspacePath, 'emotion_state.md'), lines.join('\n'), 'utf-8');
  }
}
