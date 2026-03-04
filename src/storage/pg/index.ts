/**
 * PG Storage Adapter — Factory for creating PG-backed stores for soulvai.
 *
 * Usage in AlanEngine:
 *   if (process.env.SOULVAI_PG_URL) {
 *     const pgStores = await createPgStores(workspaceKey);
 *     // Use pgStores instead of SQLite stores
 *   }
 */

export { getPgPool, closePgPool } from './pool.js';
export { EmotionStatePgStoreAsync } from './emotion-state-pg.js';
export { ChatHistoryPgStoreAsync } from './chat-history-pg.js';
export { WIStorePgSync } from './wi-store-pg.js';
export { StructuredMemoryPgStore } from './memory-pg.js';
export { MetricsPgWriter } from './metrics-pg.js';
export { prepareCardDataFromPg } from './card-data-pg.js';

import { EmotionStatePgStoreAsync } from './emotion-state-pg.js';
import { ChatHistoryPgStoreAsync } from './chat-history-pg.js';
import { WIStorePgSync } from './wi-store-pg.js';
import { StructuredMemoryPgStore } from './memory-pg.js';
import { MetricsPgWriter } from './metrics-pg.js';

export interface PgStores {
  emotionStore: EmotionStatePgStoreAsync;
  chatHistory: ChatHistoryPgStoreAsync;
  wiStore: WIStorePgSync;
  structuredMemoryStore: StructuredMemoryPgStore;
  metricsWriter: MetricsPgWriter;
}

/**
 * Create and pre-load all PG stores for a given workspaceKey.
 * Call this before each pipeline run.
 */
export async function createPgStores(workspaceKey: string): Promise<PgStores> {
  const emotionStore = new EmotionStatePgStoreAsync();
  const chatHistory = new ChatHistoryPgStoreAsync();
  const wiStore = new WIStorePgSync(workspaceKey);
  const structuredMemoryStore = new StructuredMemoryPgStore(workspaceKey);
  const metricsWriter = new MetricsPgWriter(workspaceKey);

  // Pre-load all stores in parallel
  await Promise.all([
    emotionStore.preload(workspaceKey),
    chatHistory.preload(workspaceKey),
    wiStore.preload(),
    structuredMemoryStore.preload(),
  ]);

  return {
    emotionStore,
    chatHistory,
    wiStore,
    structuredMemoryStore,
    metricsWriter,
  };
}
