/**
 * ClawtiEngine — Lightweight multi-tenant engine for clawti.
 *
 * Unlike AlanEngine (single-tenant, proactive scheduler, social layer),
 * this engine creates per-request PG-backed stores and runs the Pipeline.
 *
 * Usage:
 *   const engine = new ClawtiEngine(baseConfig);
 *   const result = await engine.run(workspaceKey, event);
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import type { AlanConfig } from '../../types/actions.js';
import type { CoordinatorEvent, ActionList } from '../../coordinator/types.js';
import { Pipeline } from '../../coordinator/pipeline.js';
import { makeEmotionState } from '../../emotion/calculator.js';
import { ClawtiEmotionStatePgStoreAsync } from './clawti-emotion-state-pg.js';
import { ClawtiChatHistoryPgStoreAsync } from './clawti-chat-history-pg.js';
import { ClawtiWIStorePgSync } from './clawti-wi-store-pg.js';
import { ClawtiStructuredMemoryPgStore } from './clawti-memory-pg.js';
import { prepareClawtiCardDataFromPg } from './clawti-card-data-pg.js';
import type { Action } from '../../types/actions.js';
import type { CommitmentMemory } from '../../memory/types.js';

type CommitmentAutoCloseStore = Pick<
  ClawtiStructuredMemoryPgStore,
  'autoCloseCommitmentFromUserMessage' | 'addEpisode'
>;

type UpdateMemoryStore = Pick<ClawtiStructuredMemoryPgStore, 'ingest'>;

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

export class ClawtiEngine {
  private workspaceRoot: string;

  constructor(private baseConfig: AlanConfig) {
    // Use a temp directory for workspace files (card-data.json, traces, etc.)
    this.workspaceRoot = path.join(os.tmpdir(), 'alan-clawti-workspaces');
    fs.mkdirSync(this.workspaceRoot, { recursive: true });
  }

  /**
   * Run the pipeline for a specific workspaceKey.
   * Creates PG-backed stores, pre-loads data, and executes.
   */
  async run(workspaceKey: string, event: CoordinatorEvent): Promise<ActionList> {
    // 1. Prepare workspace directory for this workspace
    const workspacePath = path.join(this.workspaceRoot, workspaceKey);
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });

    // 2. Build per-request config
    const config: AlanConfig = {
      ...this.baseConfig,
      workspace_path: workspacePath,
      agent_id: workspaceKey,
    };

    // 3. Create and pre-load PG stores
    const emotionStore = new ClawtiEmotionStatePgStoreAsync();
    const chatHistory = new ClawtiChatHistoryPgStoreAsync();
    const wiStore = new ClawtiWIStorePgSync(workspaceKey);
    const structuredMemoryStore = new ClawtiStructuredMemoryPgStore(workspaceKey);

    await Promise.all([
      emotionStore.preload(workspaceKey),
      chatHistory.preload(workspaceKey),
      wiStore.preload(),
      structuredMemoryStore.preload(),
      prepareClawtiCardDataFromPg(workspacePath, workspaceKey),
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
    // Pipeline expects: (config, wiStore?, chatHistory?, faultStore?, structuredMemory?)
    // Using duck typing — PG stores match the same method signatures
    const pipeline = new Pipeline(
      config,
      wiStore as any,           // WIStore compatible (getAllEntries, upsertEntry, etc.)
      chatHistory as any,       // ChatHistoryStore compatible (getRecent, write, etc.)
      undefined,                // No fault injection for clawti
      structuredMemoryStore as any,  // StructuredMemoryStore compatible (ingest, getPromptContext)
    );

    // 6. Override the internal emotion store with our PG-backed one
    // Pipeline creates its own EmotionStateStore internally — we need to replace it.
    // We do this by writing emotion_state.md to the workspace (Pipeline reads it).
    this.writeEmotionStateMd(workspacePath, emotionStore.read(workspaceKey)!);

    // Keep commitment closure behavior consistent with the default AlanEngine path.
    maybeCloseCommitmentFromEvent(structuredMemoryStore, event);

    // 7. Run the pipeline
    const result = await pipeline.run(event);

    // Execute memory writes emitted by pipeline decisions.
    ingestUpdateMemoryActions(structuredMemoryStore, result.actions, event.timestamp);

    // 8. Post-run: flush updated emotion state back to PG
    // Pipeline writes emotion_state.md — read it back and flush to PG
    const { EmotionStateStore } = await import('../emotion-state.js');
    const fileStore = new EmotionStateStore();
    const updatedSnapshot = fileStore.read(workspacePath);
    if (updatedSnapshot) {
      await emotionStore.flush(workspaceKey, updatedSnapshot);
    }

    // 9. Write chat history to PG (if pipeline produced a reply)
    if (result.reply) {
      // Note: user message is written by clawti's chat route
      // Assistant message may also be written by chat route
      // This is a safety net
    }

    return result;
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
