/**
 * ClawtiEngine — Lightweight multi-tenant engine for clawti.
 *
 * Follows the SoulvaiEngine pattern but reads from clawti's PG schema:
 * - Card data from `clawti.alan_profile` (JSONB card_data)
 * - Chat history from `clawti.vibe_message` via joins
 * - Emotion from `clawti.alan_emotion`
 * - WI entries from `clawti.alan_wi_entry`
 * - Structured memory from `clawti.alan_memory_*` tables
 *
 * Workspace locking via pg_advisory_lock(hashtext(workspace_key)).
 * Temp workspace dirs cleaned up after each run.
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
import type { EmotionSnapshot } from '../../types/index.js';
import { Pipeline } from '../../coordinator/pipeline.js';
import { makeEmotionState } from '../../emotion/calculator.js';
import { ClawtiChatHistoryPgStoreAsync } from './clawti-chat-history-pg.js';
import type { ChatMessage } from './clawti-chat-history-pg.js';
import { ClawtiEmotionStatePgStoreAsync } from './clawti-emotion-pg.js';
import { ClawtiWIStorePgSync } from './clawti-wi-pg.js';
import { ClawtiStructuredMemoryPgStore } from './clawti-memory-pg.js';
import { prepareClawtiCardData } from './clawti-card-data-pg.js';
import { getClawtiPool } from './clawti-pool.js';
import type { Action } from '../../types/actions.js';
import type { CommitmentMemory, StructuredMemorySnapshot } from '../../memory/types.js';
import { ActionDispatcher } from '../../action/dispatcher.js';
import { DeliveryAdapter } from '../../action/adapters/delivery.js';
import type { DeliveryPayload } from '../../action/adapters/delivery.js';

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

/** In-memory TTL cache entry */
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

function readCacheTtlMs(envName: string, fallbackMs: number): number {
  const raw = Number(process.env[envName] ?? fallbackMs);
  return Number.isFinite(raw) && raw > 0 ? raw : fallbackMs;
}

/** TTL for semi-static data: card data, WI entries */
const STATIC_CACHE_TTL_MS = readCacheTtlMs('CLAWTI_STATIC_CACHE_TTL_MS', 15 * 60 * 1000);
/** TTL for hot runtime data: emotion, chat history, structured memory */
const RUNTIME_CACHE_TTL_MS = readCacheTtlMs('CLAWTI_RUNTIME_CACHE_TTL_MS', 3 * 60 * 1000);

export class ClawtiEngine {
  private workspaceRoot: string;

  /** Cached card data per workspace_key (rarely changes) */
  private cardDataCache = new Map<string, CacheEntry<{
    cardData: import('../../card-import/mapper.js').CardData;
    soul: string;
    identity: string;
  }>>();

  /** Cached WI entries per workspace_key (rarely changes) */
  private wiCache = new Map<string, CacheEntry<import('../../types/actions.js').WIEntry[]>>();

  /** Cached emotion snapshot per workspace_key */
  private emotionCache = new Map<string, CacheEntry<EmotionSnapshot | null>>();

  /** Cached chat history query result per workspace_key + user */
  private chatHistoryCache = new Map<string, CacheEntry<ChatMessage[]>>();

  /** Cached structured memory snapshot per workspace_key */
  private structuredMemoryCache = new Map<string, CacheEntry<StructuredMemorySnapshot>>();

  constructor(private baseConfig: AlanConfig) {
    this.workspaceRoot = path.join(os.tmpdir(), 'alan-clawti-workspaces');
    fs.mkdirSync(this.workspaceRoot, { recursive: true });
  }

  /**
   * Run the pipeline for a specific workspace.
   * Acquires pg_advisory_lock, creates PG stores, runs pipeline, flushes state.
   */
  /**
   * Run the pipeline for a specific workspace.
   * @param workspaceKey - canonical workspace key (UUID)
   * @param event - coordinator event (user message)
   * @param userId - optional owner user ID for chat history isolation
   */
  async run(
    workspaceKey: string,
    event: CoordinatorEvent,
    userId?: string,
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    // Validate workspaceKey to prevent path traversal (should be UUID from DB)
    if (!/^[a-zA-Z0-9_-]+$/.test(workspaceKey)) {
      throw new Error('Invalid workspace_key: contains unsafe characters');
    }
    const workspacePath = path.join(this.workspaceRoot, workspaceKey);
    const resolved = path.resolve(workspacePath);
    if (!resolved.startsWith(path.resolve(this.workspaceRoot))) {
      throw new Error('workspace_key escapes workspace root');
    }

    // Acquire workspace-level advisory lock to prevent concurrent emotion overwrites
    const pool = getClawtiPool();
    const lockClient = await pool.connect();

    let lockAcquired = false;
    try {
      // Use pg_try_advisory_lock to fail fast instead of blocking indefinitely.
      // May return false through connection poolers (PgBouncer) due to stale session locks.
      try {
        const lockResult = await lockClient.query(
          'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
          [workspaceKey],
        );
        lockAcquired = !!lockResult.rows[0]?.acquired;
      } catch {
        // Lock query itself failed (pooler incompatibility) — proceed without lock
      }
      if (!lockAcquired) {
        console.warn(`[clawti-engine] advisory lock not acquired for ${workspaceKey}, proceeding without lock`);
      }

      try {
        return await this.runPipeline(
          workspaceKey,
          workspacePath,
          event,
          userId,
          hooks
        );
      } finally {
        // Clean up temp workspace dir
        try {
          fs.rmSync(workspacePath, { recursive: true, force: true });
        } catch {
          // Non-fatal cleanup failure
        }
      }
    } finally {
      // Release advisory lock if acquired, then return connection to pool
      if (lockAcquired) {
        try {
          await lockClient.query('SELECT pg_advisory_unlock(hashtext($1))', [workspaceKey]);
        } catch {
          // Lock auto-released when connection closes
        }
      }
      lockClient.release();
    }
  }

  private async runPipeline(
    workspaceKey: string,
    workspacePath: string,
    event: CoordinatorEvent,
    userId?: string,
    hooks?: PipelineRunHooks,
  ): Promise<ActionList> {
    // 1. Prepare workspace directory
    fs.mkdirSync(path.join(workspacePath, 'internal'), { recursive: true });

    // 2. Build per-request config
    const config: AlanConfig = {
      ...this.baseConfig,
      workspace_path: workspacePath,
      agent_id: workspaceKey,
    };

    // 3. Create PG stores (all using clawti schema)
    const emotionStore = new ClawtiEmotionStatePgStoreAsync();
    const chatHistory = new ClawtiChatHistoryPgStoreAsync();
    const wiStore = new ClawtiWIStorePgSync(workspaceKey);
    const structuredMemoryStore = new ClawtiStructuredMemoryPgStore(workspaceKey);

    // 4. Preload stores — use cached card data + WI entries when warm
    const preloadStart = Date.now();
    const now = Date.now();
    const cachedCard = this.cardDataCache.get(workspaceKey);
    const cachedWI = this.wiCache.get(workspaceKey);
    const historyCacheKey = `${workspaceKey}:${userId ?? 'anon'}`;
    const cachedEmotion = this.emotionCache.get(workspaceKey);
    const cachedHistory = this.chatHistoryCache.get(historyCacheKey);
    const cachedStructuredMemory = this.structuredMemoryCache.get(workspaceKey);
    const cardCacheHit = cachedCard && cachedCard.expiresAt > now;
    const wiCacheHit = cachedWI && cachedWI.expiresAt > now;
    const emotionCacheHit = cachedEmotion && cachedEmotion.expiresAt > now;
    const historyCacheHit = cachedHistory && cachedHistory.expiresAt > now;
    const structuredMemoryCacheHit =
      cachedStructuredMemory && cachedStructuredMemory.expiresAt > now;

    // Always preload per-request stores; conditionally skip cached ones
    const preloadTasks: Promise<unknown>[] = [];

    if (emotionCacheHit) {
      emotionStore.setCacheDirectly(workspaceKey, cachedEmotion.data);
    } else {
      preloadTasks.push(emotionStore.preload(workspaceKey));
    }

    if (historyCacheHit) {
      chatHistory.setCacheDirectly(workspaceKey, cachedHistory.data);
    } else {
      preloadTasks.push(chatHistory.preload(workspaceKey, userId));
    }

    if (structuredMemoryCacheHit) {
      structuredMemoryStore.primeFromSnapshot(cachedStructuredMemory.data);
    } else {
      preloadTasks.push(structuredMemoryStore.preload());
    }

    if (!wiCacheHit) {
      preloadTasks.push(wiStore.preload());
    }
    if (!cardCacheHit) {
      preloadTasks.push(prepareClawtiCardData(workspacePath, workspaceKey));
    }

    await Promise.all(preloadTasks);

    if (!emotionCacheHit) {
      this.emotionCache.set(workspaceKey, {
        data: emotionStore.getCachedSnapshot(workspaceKey),
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    if (!historyCacheHit) {
      this.chatHistoryCache.set(historyCacheKey, {
        data: chatHistory.getCachedMessages(workspaceKey),
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    if (!structuredMemoryCacheHit) {
      this.structuredMemoryCache.set(workspaceKey, {
        data: structuredMemoryStore.exportSnapshot(),
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    // Apply cached WI entries if cache hit (skip PG query)
    if (wiCacheHit) {
      wiStore.setCacheDirectly(cachedWI.data);
    } else {
      // Cache the freshly loaded WI entries
      this.wiCache.set(workspaceKey, {
        data: wiStore.getAllEntries(),
        expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
      });
    }

    // Apply cached card data if cache hit (write files from cache)
    if (cardCacheHit) {
      const internalDir = path.join(workspacePath, 'internal');
      fs.mkdirSync(internalDir, { recursive: true });
      fs.writeFileSync(
        path.join(internalDir, 'card-data.json'),
        JSON.stringify(cachedCard.data.cardData, null, 2),
        'utf-8',
      );
      fs.writeFileSync(path.join(workspacePath, 'SOUL.md'), cachedCard.data.soul, 'utf-8');
      fs.writeFileSync(path.join(workspacePath, 'IDENTITY.md'), cachedCard.data.identity, 'utf-8');
    } else {
      // Cache the freshly loaded card data by reading back from files
      try {
        const cardJson = fs.readFileSync(path.join(workspacePath, 'internal', 'card-data.json'), 'utf-8');
        const soul = fs.readFileSync(path.join(workspacePath, 'SOUL.md'), 'utf-8');
        const identity = fs.readFileSync(path.join(workspacePath, 'IDENTITY.md'), 'utf-8');
        this.cardDataCache.set(workspaceKey, {
          data: { cardData: JSON.parse(cardJson), soul, identity },
          expiresAt: Date.now() + STATIC_CACHE_TTL_MS,
        });
      } catch {
        // Card data not available — non-fatal
      }
    }

    const cacheInfo =
      `card:${cardCacheHit ? 'hit' : 'miss'} ` +
      `wi:${wiCacheHit ? 'hit' : 'miss'} ` +
      `emotion:${emotionCacheHit ? 'hit' : 'miss'} ` +
      `history:${historyCacheHit ? 'hit' : 'miss'} ` +
      `memory:${structuredMemoryCacheHit ? 'hit' : 'miss'}`;
    console.info(`[clawti-engine] preload: ${Date.now() - preloadStart}ms (${cacheInfo})`);

    // 5. Initialize emotion state if first interaction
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
      await emotionStore.flush(workspaceKey, emotionStore.read(workspaceKey)!);
    }

    // 6. Create Pipeline with PG stores (duck typing via `as any`)
    const pipeline = new Pipeline(
      config,
      wiStore as any,
      chatHistory as any,
      undefined,
      structuredMemoryStore as any,
    );

    // 7. Write emotion_state.md for Pipeline to read
    this.writeEmotionStateMd(workspacePath, emotionStore.read(workspaceKey)!);

    // 8. Auto-close commitments from user message (before pipeline)
    maybeCloseCommitmentFromEvent(structuredMemoryStore, event);

    // 9. Run the pipeline
    const pipelineStart = Date.now();
    const result = await pipeline.run(event, hooks);
    console.info(`[clawti-engine] pipeline.run: ${Date.now() - pipelineStart}ms`);

    // 10. Ingest update_memory actions from pipeline results
    ingestUpdateMemoryActions(structuredMemoryStore, result.actions, event.timestamp);

    // 11. Extract delivery segments (one-send multi-touch metadata)
    const dispatcher = new ActionDispatcher(workspacePath);
    dispatcher.registerAdapter(new DeliveryAdapter());
    const dispatchResult = await dispatcher.dispatch(result.actions);
    for (const dr of dispatchResult.results) {
      if (dr.success && dr.payload && 'segments' in (dr.payload as object)) {
        const deliveryPayload = dr.payload as DeliveryPayload;
        if (deliveryPayload.segments) {
          result.segments = deliveryPayload.segments;
          result.delivery_mode = deliveryPayload.delivery_mode;
          break;
        }
      }
    }

    // 12. Post-run: flush updated emotion state back to PG
    const { EmotionStateStore } = await import('../emotion-state.js');
    const fileStore = new EmotionStateStore();
    const updatedSnapshot = fileStore.read(workspacePath);
    if (updatedSnapshot) {
      await emotionStore.flush(workspaceKey, updatedSnapshot);
      this.emotionCache.set(workspaceKey, {
        data: updatedSnapshot,
        expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
      });
    }

    this.structuredMemoryCache.set(workspaceKey, {
      data: structuredMemoryStore.exportSnapshot(),
      expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
    });

    const cachedHistoryMessages = chatHistory.getCachedMessages(workspaceKey);
    const nextHistory = [
      ...cachedHistoryMessages,
      {
        id: cachedHistoryMessages.length,
        session_id: workspaceKey,
        role: 'user',
        content: event.content,
        timestamp: event.timestamp,
      },
    ];
    if (result.reply) {
      nextHistory.push({
        id: nextHistory.length,
        session_id: workspaceKey,
        role: 'assistant',
        content: result.reply,
        timestamp: new Date().toISOString(),
      });
    }
    this.chatHistoryCache.set(historyCacheKey, {
      data: nextHistory.slice(-50),
      expiresAt: Date.now() + RUNTIME_CACHE_TTL_MS,
    });

    return result;
  }

  /**
   * Write emotion snapshot as emotion_state.md for Pipeline to read.
   * Bridges the PG emotion store to Pipeline's file-based reader.
   */
  private writeEmotionStateMd(workspacePath: string, snapshot: EmotionSnapshot): void {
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
